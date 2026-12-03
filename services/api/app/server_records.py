"""Helpers for records the server itself creates or changes (back office edits, the Wix import).

Each change gets the server's clock and a new change number, so phones receive it on their next sync.
"""

import re
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models
from .deps import utcnow


def _digits(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")


def tidy_name(name: str) -> str:
    return " ".join((name or "").split())


def stamp(row: Any) -> None:
    row.updated_at = utcnow()
    row.server_seq = models.sync_seq.next_value()


def customer_for(db: Session, name: str, phone: str, email: str = "") -> uuid.UUID | None:
    """Same person if the name matches and the phone numbers do not disagree. Mirrors the phone's rule."""
    name = tidy_name(name)
    if not name:
        return None
    same_name = db.scalars(
        select(models.Customer).where(models.Customer.deleted_at.is_(None), models.Customer.name.ilike(name)).order_by(models.Customer.created_at)
    ).all()
    for customer in same_name:
        if not _digits(customer.phone) or not _digits(phone) or _digits(customer.phone) == _digits(phone):
            filled = False
            if phone and not customer.phone:
                customer.phone, filled = phone, True
            if email and not customer.email:
                customer.email, filled = email, True
            if filled:
                stamp(customer)
            return customer.id
    customer = models.Customer(id=uuid.uuid4(), name=name, phone=phone or "", email=email or "", created_at=utcnow())
    stamp(customer)
    db.add(customer)
    db.flush()
    return customer.id
