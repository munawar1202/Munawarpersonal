"""Changes the owner makes from the back office to records the phone also holds.

A charter the owner adds or edits is stamped with the server's clock and a new change number, so the
phone receives it on its next sync; whichever side changed it last wins, as with every synced record.
Approvals and deposits live in columns the phone never sends, so a later phone edit cannot undo them.
"""

import re
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from .. import models, schemas
from ..deps import CurrentAdminSession, Db, utcnow
from ..sync import as_dict

router = APIRouter(prefix="/admin", tags=["Back office changes"])

BACK_OFFICE = "back_office"
SCHEDULED = "scheduled"
CANCELLED = "cancelled"


def _digits(phone: str) -> str:
    return re.sub(r"\D", "", phone)


def _tidy(name: str) -> str:
    return " ".join(name.split())


def _stamp(row: Any) -> None:
    row.updated_at = utcnow()
    row.server_seq = models.sync_seq.next_value()


def _customer_for(db: Db, name: str, phone: str) -> uuid.UUID | None:
    """Same person if the name matches and the phone numbers do not disagree. Mirrors the phone's rule."""
    name = _tidy(name)
    if not name:
        return None
    same_name = db.scalars(
        select(models.Customer).where(models.Customer.deleted_at.is_(None), models.Customer.name.ilike(name)).order_by(models.Customer.created_at)
    ).all()
    for customer in same_name:
        if not _digits(customer.phone) or not _digits(phone) or _digits(customer.phone) == _digits(phone):
            if phone and not customer.phone:
                customer.phone = phone
                _stamp(customer)
            return customer.id
    now = utcnow()
    customer = models.Customer(id=uuid.uuid4(), name=name, phone=phone, email="", created_at=now)
    _stamp(customer)
    db.add(customer)
    return customer.id


def _editable(db: Db, charter_id: uuid.UUID) -> models.Charter:
    trip = db.get(models.Charter, charter_id, with_for_update=True)
    if trip is None or trip.deleted_at is not None:
        raise HTTPException(404, "No such charter.")
    if trip.locked_at is not None:
        raise HTTPException(409, "This charter was signed off by the customer and can no longer be changed.")
    return trip


def _apply(trip: models.Charter, body: schemas.CharterAdminIn, customer_id: uuid.UUID | None) -> None:
    trip.customer_id = customer_id
    trip.scheduled_start = body.scheduled_start
    trip.trip_type = body.trip_type
    trip.party_size = body.party_size
    trip.price_cents = body.price_cents
    trip.booking_ref = body.booking_ref
    trip.notes = body.notes.strip()


@router.post("/charters", status_code=201, summary="Add a charter; the phone gets it on its next sync")
def add_charter(body: schemas.CharterAdminIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    now = utcnow()
    trip = models.Charter(id=uuid.uuid4(), created_at=now, status=SCHEDULED, source=BACK_OFFICE)
    _apply(trip, body, _customer_for(db, body.customer_name, body.customer_phone))
    _stamp(trip)
    db.add(trip)
    db.commit()
    return as_dict(trip)


@router.put("/charters/{charter_id}", summary="Change a charter that has not been signed off")
def change_charter(charter_id: uuid.UUID, body: schemas.CharterAdminIn, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    trip = _editable(db, charter_id)
    _apply(trip, body, _customer_for(db, body.customer_name, body.customer_phone))
    _stamp(trip)
    db.commit()
    return as_dict(trip)


@router.post("/charters/{charter_id}/cancel", summary="Mark a booking cancelled; it stays on the calendar")
def cancel_charter(charter_id: uuid.UUID, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    trip = _editable(db, charter_id)
    if trip.status != SCHEDULED:
        raise HTTPException(409, "Only a charter that has not started can be cancelled.")
    trip.status = CANCELLED
    _stamp(trip)
    db.commit()
    return as_dict(trip)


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
