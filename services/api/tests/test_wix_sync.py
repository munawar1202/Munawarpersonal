"""Wix bookings become charters. Wix is replaced by a stand-in that returns pages shaped like the
Query Extended Bookings reply (bookings-reader v2, with withEcomOrder)."""

import copy
import uuid
from datetime import datetime, timezone

import pytest

from app import models, wix_sync
from tests.conftest import synced
from tests.test_reports import get, push

NOW = datetime(2026, 12, 2, 15, 0, tzinfo=timezone.utc)
BOOKING_ID = "0f8c9b2e-1111-4a2b-9c3d-000000000001"


def wix_booking(**overrides):
    item = {
        "booking": {
            "id": BOOKING_ID,
            "status": "CONFIRMED",
            "paymentStatus": "PARTIALLY_PAID",
            "startDate": "2026-12-28T13:00:00.000Z",
            "endDate": "2026-12-28T17:00:00.000Z",
            "createdDate": "2026-11-27T10:00:00.000Z",
            "updatedDate": "2026-11-27T10:00:00.000Z",
            "totalParticipants": 3,
            "contactDetails": {"firstName": "Sam", "lastName": "Booker", "email": "sam@example.test", "phone": "555-0177"},
            "bookedEntity": {"title": "In-Shore Near-Shore", "slot": {"serviceId": "svc-1"}},
        },
        "order": {"number": 10042, "totalPrice": {"amount": "599.00"}, "balance": {"amount": "449.00"}},
    }
    booking = overrides.pop("booking", {})
    order = overrides.pop("order", None)
    item["booking"].update(booking)
    if order is not None:
        item["order"] = order
    return item


class FakeWix:
    """Serves pages of bookings and remembers what it was asked."""

    def __init__(self, *pages, error=None):
        self.pages = [list(page) for page in pages] or [[]]
        self.error = error
        self.requests = []

    def __call__(self, body):
        self.requests.append(copy.deepcopy(body))
        if self.error:
            raise wix_sync.WixError(self.error)
        index = len(self.requests) - 1
        more = index + 1 < len(self.pages)
        cursors = {"next": f"page-{index + 1}"} if more else {}
        return {"extendedBookings": self.pages[index], "pagingMetadata": {"cursors": cursors}}


def run(db, fake):
    return wix_sync.sync(db, fake, NOW)


def charter_for(db, booking_id=BOOKING_ID):
    return db.query(models.Charter).filter(models.Charter.external_id == booking_id).one()


def test_a_new_wix_booking_becomes_a_scheduled_charter_with_its_customer_and_online_payment(db):
    result = run(db, FakeWix([wix_booking()]))

    trip = charter_for(db)
    assert result | {"created": 1, "updated": 0, "cancelled": 0} == result
    assert (trip.source, trip.status, trip.booking_ref, trip.trip_type, trip.party_size, trip.price_cents) == (
        "wix", "scheduled", "10042", "In-Shore Near-Shore", 3, 59900,
    )
    assert trip.scheduled_start == datetime(2026, 12, 28, 13, 0, tzinfo=timezone.utc)
    customer = db.get(models.Customer, trip.customer_id)
    assert (customer.name, customer.phone, customer.email) == ("Sam Booker", "555-0177", "sam@example.test")
    [paid] = db.query(models.Payment).filter(models.Payment.charter_id == trip.id).all()
    assert (paid.kind, paid.method, paid.amount_cents) == ("deposit", "paid online via Wix", 15000)


def test_it_asks_wix_for_bookings_from_a_month_back_to_a_year_ahead_with_their_orders(db):
    fake = FakeWix([wix_booking()])

    run(db, fake)

    body = fake.requests[0]
    assert body["withEcomOrder"] is True
    # Real Wix rejects two operators on one field ("unsupported operator"), so each end is its own condition.
    assert body["query"]["filter"] == {
        "$and": [
            {"booking.startDate": {"$gte": "2026-11-02T15:00:00.000Z"}},
            {"booking.startDate": {"$lt": "2028-01-06T15:00:00.000Z"}},
        ]
    }
    assert body["query"]["cursorPaging"]["limit"] == 100


def test_every_page_is_read(db):
    second = wix_booking(booking={"id": "0f8c9b2e-1111-4a2b-9c3d-000000000002"}, order={"number": 10043})
    fake = FakeWix([wix_booking()], [second])

    result = run(db, fake)

    assert result["created"] == 2
    assert fake.requests[1]["query"]["cursorPaging"] == {"limit": 100, "cursor": "page-1"}


def test_running_again_with_nothing_changed_changes_nothing(db):
    run(db, FakeWix([wix_booking()]))
    seq = charter_for(db).server_seq

    result = run(db, FakeWix([wix_booking()]))

    assert result | {"created": 0, "updated": 0, "unchanged": 1} == result
    assert charter_for(db).server_seq == seq
    assert db.query(models.Charter).count() == 1


def test_a_booking_moved_in_wix_moves_the_charter_and_the_phone_gets_it(client, db, device_headers):
    run(db, FakeWix([wix_booking()]))
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]

    moved = wix_booking(booking={"startDate": "2026-12-29T13:00:00.000Z", "updatedDate": "2026-12-01T09:00:00.000Z", "totalParticipants": 4})
    result = run(db, FakeWix([moved]))

    assert result["updated"] == 1
    [trip] = client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()["changes"]["charters"]
    assert (trip["scheduled_start"][:16], trip["party_size"]) == ("2026-12-29T13:00", 4)


def test_codys_own_edits_stay_until_wix_itself_changes_the_booking(client, db, device_headers):
    run(db, FakeWix([wix_booking()]))
    trip = client.get("/sync/pull", headers=device_headers).json()["changes"]["charters"][0]
    push(client, device_headers, charters=[trip | {"updated_at": "2099-01-01T00:00:00+00:00", "notes": "Wants to target redfish", "party_size": 5}])

    run(db, FakeWix([wix_booking()]))
    assert (charter_for(db).notes, charter_for(db).party_size) == ("Wants to target redfish", 5)

    run(db, FakeWix([wix_booking(booking={"updatedDate": "2026-12-03T09:00:00.000Z", "totalParticipants": 6})]))
    assert (charter_for(db).notes, charter_for(db).party_size) == ("Wants to target redfish", 6)


def test_a_cancellation_in_wix_cancels_the_charter(db):
    run(db, FakeWix([wix_booking()]))

    result = run(db, FakeWix([wix_booking(booking={"status": "CANCELED", "updatedDate": "2026-12-01T09:00:00.000Z"})]))

    assert result["cancelled"] == 1
    assert charter_for(db).status == "cancelled"


def test_a_booking_cancelled_before_it_was_ever_seen_is_not_added(db):
    result = run(db, FakeWix([wix_booking(booking={"status": "DECLINED"})]))

    assert result["created"] == 0
    assert db.query(models.Charter).count() == 0


def test_a_trip_already_under_way_or_signed_off_is_left_alone(client, db, device_headers):
    run(db, FakeWix([wix_booking()]))
    trip = client.get("/sync/pull", headers=device_headers).json()["changes"]["charters"][0]
    push(client, device_headers, charters=[trip | {"updated_at": "2099-01-01T00:00:00+00:00", "status": "in_progress"}])

    run(db, FakeWix([wix_booking(booking={"status": "CANCELED", "updatedDate": "2026-12-28T14:00:00.000Z"})]))
    assert charter_for(db).status == "in_progress"

    push(client, device_headers, charters=[trip | {"updated_at": "2099-01-02T00:00:00+00:00", "status": "completed", "locked_at": "2099-01-02T00:00:00+00:00"}])
    run(db, FakeWix([wix_booking(booking={"startDate": "2027-01-05T13:00:00.000Z", "updatedDate": "2026-12-29T09:00:00.000Z"})]))
    assert charter_for(db).scheduled_start.date().isoformat() == "2026-12-28"


def test_a_booking_typed_in_by_hand_with_the_same_number_is_linked_not_duplicated(client, admin_headers, db):
    typed = client.post(
        "/admin/charters",
        json={"customer_name": "Sam Booker", "scheduled_start": "2026-12-28T13:00:00+00:00", "booking_ref": "10042"},
        headers=admin_headers,
    ).json()

    result = run(db, FakeWix([wix_booking()]))

    assert result | {"created": 0, "updated": 1} == result
    assert db.query(models.Charter).count() == 1
    assert (charter_for(db).id, charter_for(db).source) == (uuid.UUID(typed["id"]), "wix")


def test_the_online_payment_follows_what_is_left_to_pay(db):
    run(db, FakeWix([wix_booking()]))

    paid_off = wix_booking(booking={"paymentStatus": "PAID", "updatedDate": "2026-12-01T09:00:00.000Z"}, order={"number": 10042, "totalPrice": {"amount": "599.00"}, "balance": {"amount": "0"}})
    run(db, FakeWix([paid_off]))

    [paid] = db.query(models.Payment).filter(models.Payment.deleted_at.is_(None)).all()
    assert paid.amount_cents == 59900


def test_an_unpaid_booking_gets_no_payment_record(db):
    run(db, FakeWix([wix_booking(order={"number": 10042, "totalPrice": {"amount": "599.00"}, "balance": {"amount": "599.00"}})]))

    assert db.query(models.Payment).count() == 0
    assert charter_for(db).price_cents == 59900


def test_a_failed_check_is_recorded_and_changes_nothing(db):
    with pytest.raises(wix_sync.WixError):
        run(db, FakeWix(error="Wix said 401: the access key is not valid"))

    [last] = db.query(models.IntegrationRun).all()
    assert (last.ok, last.error) == (False, "Wix said 401: the access key is not valid")
    assert db.query(models.Charter).count() == 0


def test_the_owner_sees_the_last_check_and_can_check_now(client, admin_headers, db, monkeypatch):
    monkeypatch.setattr(wix_sync.settings, "wix_api_key", None)
    status = get(client, admin_headers, "/admin/wix/status")
    assert status == {"configured": False, "every_minutes": 120, "last_run": None}
    assert client.post("/admin/wix/sync", headers=admin_headers).status_code == 409

    monkeypatch.setattr(wix_sync.settings, "wix_api_key", "test-key")
    monkeypatch.setattr(wix_sync.settings, "wix_site_id", "test-site")
    monkeypatch.setattr(wix_sync, "fetch_page_from_wix", FakeWix([wix_booking()]))

    response = client.post("/admin/wix/sync", headers=admin_headers)

    assert response.status_code == 200
    assert response.json() | {"ok": True, "created": 1} == response.json()
    assert get(client, admin_headers, "/admin/wix/status")["last_run"]["created"] == 1


def test_only_the_owner_can_see_or_start_a_check(client, device_headers):
    assert client.get("/admin/wix/status", headers=device_headers).status_code == 401
    assert client.post("/admin/wix/sync", headers=device_headers).status_code == 401
