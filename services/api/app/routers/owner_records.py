"""Changes the owner makes from the back office to records the phone also holds.

A charter the owner adds or edits is stamped with the server's clock and a new change number, so the
phone receives it on its next sync; whichever side changed it last wins, as with every synced record.
Approvals and deposits live in columns the phone never sends, so a later phone edit cannot undo them.
"""

import uuid
from typing import Any

from fastapi import APIRouter, HTTPException

from .. import models, schemas
from ..deps import CurrentAdminSession, Db, utcnow
from ..server_records import customer_for as _customer_for
from ..server_records import stamp as _stamp
from ..sync import as_dict

router = APIRouter(prefix="/admin", tags=["Back office changes"])

BACK_OFFICE = "back_office"
SCHEDULED = "scheduled"
CANCELLED = "cancelled"


def _editable(db: Db, charter_id: uuid.UUID) -> models.Charter:
    trip = db.get(models.Charter, charter_id, with_for_update=True)
    if trip is None or trip.deleted_at is not None:
        raise HTTPException(404, "No such charter.")
    if trip.locked_at is not None:
        raise HTTPException(409, "This charter was signed off by the customer and can no longer be changed.")
    return trip


WIX = "wix"
IN_WIX = "This booking came from Wix. {} it in Wix; the app follows at its next Wix check."


def _apply(trip: models.Charter, body: schemas.CharterAdminIn, customer_id: uuid.UUID | None) -> None:
    trip.customer_id = customer_id
    trip.scheduled_start = body.scheduled_start
    trip.trip_type = body.trip_type
    trip.party_size = body.party_size
    trip.price_cents = body.price_cents
    trip.booking_ref = body.booking_ref
    trip.notes = body.notes.strip()


def _log(db: Db, trip: models.Charter, kind: str, reason: str = "", note: str = "", from_start=None, to_start=None) -> None:
    """Who changed a charter's date or status, when and why. Phones receive it with the charter."""
    now = utcnow()
    event = models.CharterEvent(
        id=uuid.uuid4(), created_at=now, charter_id=trip.id, kind=kind, reason=reason, note=note.strip(),
        from_start=from_start, to_start=to_start, at=now, by=BACK_OFFICE,
    )
    _stamp(event)
    db.add(event)


@router.post("/charters", status_code=201, summary="Add a charter; the phone gets it on its next sync")
def add_charter(body: schemas.CharterAdminIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    now = utcnow()
    trip = models.Charter(id=uuid.uuid4(), created_at=now, status=SCHEDULED, source=BACK_OFFICE)
    _apply(trip, body, _customer_for(db, body.customer_name, body.customer_phone))
    _stamp(trip)
    db.add(trip)
    db.commit()
    return as_dict(trip)


@router.put("/charters/{charter_id}", summary="Change a charter that has not been signed off. Moving it needs a reason.")
def change_charter(charter_id: uuid.UUID, body: schemas.CharterAdminIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    trip = _editable(db, charter_id)
    moved = trip.scheduled_start != body.scheduled_start
    if moved and trip.source == WIX:
        raise HTTPException(409, IN_WIX.format("Move"))
    if moved and not body.change_reason.strip():
        raise HTTPException(422, "Moving a charter to another date or time needs a reason.")
    old_start = trip.scheduled_start
    _apply(trip, body, _customer_for(db, body.customer_name, body.customer_phone))
    if moved:
        _log(db, trip, "rescheduled", body.change_reason.strip(), body.change_note, from_start=old_start, to_start=body.scheduled_start)
    _stamp(trip)
    db.commit()
    return as_dict(trip)


@router.post("/charters/{charter_id}/cancel", summary="Cancel a charter with a reason; it stays on the calendar")
def cancel_charter(charter_id: uuid.UUID, body: schemas.CancelIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    trip = _editable(db, charter_id)
    if trip.source == WIX:
        raise HTTPException(409, IN_WIX.format("Cancel"))
    if trip.status != SCHEDULED:
        raise HTTPException(409, "Only a charter that has not started can be cancelled.")
    trip.status, trip.cancel_reason, trip.cancel_note, trip.cancelled_at = CANCELLED, body.reason, body.note.strip(), utcnow()
    _log(db, trip, "cancelled", body.reason, body.note)
    _stamp(trip)
    db.commit()
    return as_dict(trip)


@router.post("/charters/{charter_id}/restore", summary="Put a cancelled charter back on the calendar")
def restore_charter(charter_id: uuid.UUID, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    trip = _editable(db, charter_id)
    if trip.status != CANCELLED:
        raise HTTPException(409, "Only a cancelled charter can be put back.")
    if trip.source == WIX:
        raise HTTPException(409, IN_WIX.format("Re-book"))
    trip.status, trip.cancel_reason, trip.cancel_note, trip.cancelled_at = SCHEDULED, "", "", None
    _log(db, trip, "restored")
    _stamp(trip)
    db.commit()
    return as_dict(trip)


@router.post("/charters/{charter_id}/refunds", status_code=201, summary="Record money paid back to the customer")
def record_refund(charter_id: uuid.UUID, body: schemas.RefundIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    """Record-only: the money itself goes back through Wix, Zelle, cash or however it was paid."""
    trip = db.get(models.Charter, charter_id)
    if trip is None or trip.deleted_at is not None:
        raise HTTPException(404, "No such charter.")
    now = utcnow()
    refund = models.Payment(
        id=uuid.uuid4(), created_at=now, charter_id=trip.id, kind="refund", amount_cents=body.amount_cents,
        method=body.method, received_at=now, note=body.note.strip(),
    )
    _stamp(refund)
    db.add(refund)
    db.commit()
    return as_dict(refund)


@router.post("/expenses/{expense_id}/approval", summary="Approve or decline a repair that needed approval")
def decide_expense(expense_id: uuid.UUID, body: schemas.ApprovalIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    expense = db.get(models.Expense, expense_id, with_for_update=True)
    if expense is None or expense.deleted_at is not None:
        raise HTTPException(404, "No such expense.")
    expense.approval, expense.approval_at = body.decision, utcnow()
    # A new change number, not a new edit time: the phone takes it without treating it as a newer edit.
    expense.server_seq = models.sync_seq.next_value()
    db.commit()
    return as_dict(expense)


@router.post("/payments/{payment_id}/deposited", summary="Mark dock cash as seen in the bank, or undo that")
def mark_deposited(payment_id: uuid.UUID, body: schemas.DepositIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    payment = db.get(models.Payment, payment_id, with_for_update=True)
    if payment is None or payment.deleted_at is not None:
        raise HTTPException(404, "No such payment.")
    payment.deposited_at = (payment.deposited_at or utcnow()) if body.deposited else None
    db.commit()
    return as_dict(payment)
