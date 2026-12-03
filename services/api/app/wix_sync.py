"""Copies bookings from the Wix website into charters.

Every run reads all Wix bookings from a month ago to a year ahead (a few hundred at most) and makes
each one a charter. Re-running is always safe: a booking is matched by its Wix ID, so nothing is
duplicated, and a charter is only changed when Wix itself reports a newer change to the booking.

Who wins:
- Wix owns the booking details (customer, date and time, trip type, party size, price) and its
  online payment. They are copied again only when the booking's own update time in Wix moves on, so
  an edit Cody made on the phone stays until Wix changes the booking again.
- The phone owns everything that happens on the day. A charter that has started, been completed or
  signed off is never touched; a cancellation in Wix only cancels a charter still waiting to start.

Reads only. Nothing is ever written back to Wix.
"""

import json
import logging
import threading
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from . import models
from .config import settings
from .db import SessionLocal
from .deps import utcnow
from .server_records import customer_for, stamp

log = logging.getLogger("capt_cody.wix")

QUERY_URL = "https://www.wixapis.com/_api/bookings-reader/v2/extended-bookings/query"
SOURCE = "wix"
PAYMENT_METHOD = "paid online via Wix"
LOOKBACK_DAYS = 30
LOOKAHEAD_DAYS = 400
PAGE_SIZE = 100
MAX_PAGES = 50
TIMEOUT_SECONDS = 30
ACTIVE = {"CREATED", "CONFIRMED", "PENDING", "WAITING_LIST"}
CANCELLED = {"CANCELED", "DECLINED"}
# Lets two server copies share one database without both checking Wix at once.
LOCK_KEY = 704_201
# Stable IDs, so a booking always maps to the same charter and payment however often it is read.
ID_SPACE = uuid.UUID("6f1c0d3e-5b57-4c5e-9a4b-7a1d2f9c0b11")

FetchPage = Callable[[dict[str, Any]], dict[str, Any]]


class WixError(Exception):
    """Wix could not be reached or refused the request. The message says which, for the owner."""


def fetch_page_from_wix(body: dict[str, Any]) -> dict[str, Any]:
    request = urllib.request.Request(
        QUERY_URL,
        data=json.dumps(body).encode(),
        method="POST",
        headers={
            "Authorization": settings.wix_api_key or "",
            "wix-site-id": settings.wix_site_id or "",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        if error.code in (401, 403):
            raise WixError(f"Wix refused the access key ({error.code}). Check the key and its Bookings permissions.") from error
        raise WixError(f"Wix answered with an error ({error.code}). It will be tried again at the next check.") from error
    except (urllib.error.URLError, TimeoutError) as error:
        raise WixError("Wix could not be reached. It will be tried again at the next check.") from error


def configured() -> bool:
    return bool(settings.wix_api_key and settings.wix_site_id)


def _wix_time(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _parse_time(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def _cents(value: Any) -> int | None:
    try:
        return int((Decimal(str(value)) * 100).to_integral_value()) if value not in (None, "") else None
    except InvalidOperation:
        return None


def _bookings(fetch_page: FetchPage, now: datetime) -> list[dict[str, Any]]:
    # Wix accepts only one operator per field, so the two ends of the window are separate conditions.
    window = {
        "$and": [
            {"booking.startDate": {"$gte": _wix_time(now - timedelta(days=LOOKBACK_DAYS))}},
            {"booking.startDate": {"$lt": _wix_time(now + timedelta(days=LOOKAHEAD_DAYS))}},
        ]
    }
    found, cursor = [], None
    for _ in range(MAX_PAGES):
        paging: dict[str, Any] = {"limit": PAGE_SIZE} | ({"cursor": cursor} if cursor else {})
        reply = fetch_page({"query": {"filter": window, "cursorPaging": paging}, "withEcomOrder": True, "withEcomTransactions": True})
        found += reply.get("extendedBookings") or []
        cursor = ((reply.get("pagingMetadata") or {}).get("cursors") or {}).get("next")
        if not cursor:
            break
    return found


def _details(item: dict[str, Any]) -> dict[str, Any]:
    """The parts of a Wix booking the app uses."""
    booking = item["booking"]
    order = item.get("order") or {}
    contact = booking.get("contactDetails") or {}
    total = _cents((order.get("totalPrice") or {}).get("amount"))
    balance = _cents((order.get("balance") or {}).get("amount"))
    refunded = _cents((item.get("transactions") or {}).get("refundSumAmounts")) or 0
    # Wix's balance is the total minus what was paid, net of refunds. The app keeps the money that came
    # in and the money paid back as two records, so what came in is the net paid plus the refunds.
    # To confirm against the first real refunded booking.
    if total is not None and balance is not None:
        paid = max(0, total - balance) + refunded
    else:
        paid = total if booking.get("paymentStatus") == "PAID" and total else 0
    participants = booking.get("totalParticipants")
    return {
        "id": booking["id"],
        "status": booking.get("status", ""),
        "updated": booking.get("updatedDate") or booking.get("createdDate") or "",
        "created": _parse_time(booking.get("createdDate")),
        "start": _parse_time(booking.get("startDate")),
        "end": _parse_time(booking.get("endDate")),
        "name": " ".join(part for part in (contact.get("firstName"), contact.get("lastName")) if part),
        "phone": contact.get("phone") or "",
        "email": contact.get("email") or "",
        "trip_type": ((booking.get("bookedEntity") or {}).get("title") or "")[:100],
        "party_size": participants if isinstance(participants, int) and participants > 0 else None,
        "price_cents": total,
        "paid_cents": paid or 0,
        "refunded_cents": refunded,
        "booking_ref": str(order["number"]) if order.get("number") else booking["id"][:8],
    }


def _find_charter(db: Session, booking: dict[str, Any]) -> models.Charter | None:
    trip = db.scalar(
        select(models.Charter).where(models.Charter.deleted_at.is_(None), models.Charter.external_id == booking["id"]).with_for_update()
    )
    if trip is None:
        # A booking the owner typed in by hand before the import existed, with the same booking number.
        trip = db.scalar(
            select(models.Charter)
            .where(models.Charter.deleted_at.is_(None), models.Charter.external_id.is_(None), models.Charter.booking_ref == booking["booking_ref"])
            .order_by(models.Charter.created_at)
            .with_for_update()
        )
    return trip


def _apply(db: Session, trip: models.Charter, booking: dict[str, Any]) -> None:
    trip.source, trip.external_id = SOURCE, booking["id"]
    trip.customer_id = customer_for(db, booking["name"], booking["phone"], booking["email"]) or trip.customer_id
    trip.scheduled_start, trip.scheduled_end = booking["start"], booking["end"]
    trip.trip_type = booking["trip_type"] or trip.trip_type
    trip.party_size = booking["party_size"] or trip.party_size
    trip.price_cents = booking["price_cents"] if booking["price_cents"] is not None else trip.price_cents
    trip.booking_ref = booking["booking_ref"]
    trip.external_payload = {"wix_updated": booking["updated"], "wix_status": booking["status"]}


def _sync_one_payment(db: Session, trip: models.Charter, booking: dict[str, Any], kind: str, amount: int) -> None:
    payment_id = uuid.uuid5(ID_SPACE, f"wix-{'paid' if kind == 'deposit' else kind}:{booking['id']}")
    payment = db.get(models.Payment, payment_id)
    if amount <= 0:
        if payment is not None and payment.deleted_at is None:
            payment.deleted_at = utcnow()
            stamp(payment)
        return
    if payment is None:
        payment = models.Payment(id=payment_id, created_at=utcnow(), kind=kind, method=PAYMENT_METHOD)
        db.add(payment)
    elif payment.amount_cents == amount and payment.deleted_at is None and payment.charter_id == trip.id:
        return
    payment.charter_id, payment.amount_cents, payment.deleted_at = trip.id, amount, None
    payment.received_at = (booking["created"] if kind == "deposit" else _parse_time(booking["updated"])) or utcnow()
    if kind == "refund":
        payment.note = "Refunded in Wix"
    stamp(payment)


def _sync_payment(db: Session, trip: models.Charter, booking: dict[str, Any]) -> None:
    _sync_one_payment(db, trip, booking, "deposit", booking["paid_cents"])
    _sync_one_payment(db, trip, booking, "refund", booking["refunded_cents"])


def _log(db: Session, trip: models.Charter, kind: str, reason: str, booking: dict[str, Any], from_start=None, to_start=None) -> None:
    at = _parse_time(booking["updated"]) or utcnow()
    event = models.CharterEvent(
        id=uuid.uuid5(ID_SPACE, f"wix-event:{booking['id']}:{kind}:{booking['updated']}"),
        created_at=utcnow(), charter_id=trip.id, kind=kind, reason=reason, note="",
        from_start=from_start, to_start=to_start, at=at, by=SOURCE,
    )
    stamp(event)
    db.merge(event)


def _import(db: Session, item: dict[str, Any], counts: dict[str, int]) -> None:
    booking = _details(item)
    if booking["start"] is None:
        return
    trip = _find_charter(db, booking)
    is_cancelled = booking["status"] in CANCELLED

    if trip is None:
        if is_cancelled or booking["status"] not in ACTIVE:
            return
        trip = models.Charter(id=uuid.uuid5(ID_SPACE, f"wix-booking:{booking['id']}"), created_at=utcnow(), status="scheduled", notes="")
        _apply(db, trip, booking)
        stamp(trip)
        db.add(trip)
        db.flush()
        _sync_payment(db, trip, booking)
        counts["created"] += 1
        return

    # Started, finished or signed off: the day belongs to the phone now.
    if trip.locked_at is not None or trip.status in ("in_progress", "completed"):
        counts["unchanged"] += 1
        return
    already_seen = trip.external_id == booking["id"] and (trip.external_payload or {}).get("wix_updated") == booking["updated"]
    if already_seen:
        counts["unchanged"] += 1
        return

    old_start = trip.scheduled_start
    _apply(db, trip, booking)
    if old_start is not None and booking["start"] != old_start and not is_cancelled:
        _log(db, trip, "rescheduled", "Moved in Wix", booking, from_start=old_start, to_start=booking["start"])
    if is_cancelled and trip.status == "scheduled":
        trip.status = "cancelled"
        trip.cancel_reason, trip.cancel_note, trip.cancelled_at = "Cancelled in Wix", "", _parse_time(booking["updated"]) or utcnow()
        _log(db, trip, "cancelled", "Cancelled in Wix", booking)
        counts["cancelled"] += 1
    else:
        if not is_cancelled and trip.status == "cancelled":
            trip.status, trip.cancel_reason, trip.cancel_note, trip.cancelled_at = "scheduled", "", "", None
            _log(db, trip, "restored", "Re-booked in Wix", booking)
        counts["updated"] += 1
    stamp(trip)
    _sync_payment(db, trip, booking)


def sync(db: Session, fetch_page: FetchPage | None = None, now: datetime | None = None) -> dict[str, Any]:
    """One check of Wix. Records the outcome either way; raises WixError if Wix could not be read."""
    started = utcnow()
    now = now or started
    counts = {"created": 0, "updated": 0, "cancelled": 0, "unchanged": 0}
    run = models.IntegrationRun(id=uuid.uuid4(), source=SOURCE, started_at=started)
    try:
        for item in _bookings(fetch_page or fetch_page_from_wix, now):
            if (item.get("booking") or {}).get("id"):
                _import(db, item, counts)
    except WixError as error:
        db.rollback()
        run.ok, run.error, run.finished_at = False, str(error), utcnow()
        db.add(run)
        db.commit()
        raise
    run.ok, run.finished_at = True, utcnow()
    run.created, run.updated, run.cancelled, run.unchanged = counts["created"], counts["updated"], counts["cancelled"], counts["unchanged"]
    db.add(run)
    db.commit()
    return {"ok": True, **counts, "finished_at": run.finished_at}


def last_run(db: Session) -> models.IntegrationRun | None:
    return db.scalar(
        select(models.IntegrationRun).where(models.IntegrationRun.source == SOURCE).order_by(models.IntegrationRun.started_at.desc()).limit(1)
    )


def _check_once() -> None:
    with SessionLocal() as db:
        if not db.scalar(text("select pg_try_advisory_lock(:key)"), {"key": LOCK_KEY}):
            return
        try:
            sync(db)
        except WixError:
            log.warning("Wix check failed; will retry at the next interval", exc_info=True)
        except Exception:
            db.rollback()
            log.exception("Wix check crashed; will retry at the next interval")
        finally:
            db.execute(text("select pg_advisory_unlock(:key)"), {"key": LOCK_KEY})
            db.commit()


def start_background_checks() -> threading.Thread | None:
    """Checks Wix every few minutes (settings.wix_sync_minutes) for as long as the server runs."""
    if not configured() or settings.wix_sync_minutes <= 0:
        return None

    def loop() -> None:
        while True:
            _check_once()
            time.sleep(settings.wix_sync_minutes * 60)

    thread = threading.Thread(target=loop, name="wix-sync", daemon=True)
    thread.start()
    return thread
