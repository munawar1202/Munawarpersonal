"""Offline-first sync.

Push: the phone sends whole records. Each one is stored if it is newer than what the server has
(by the phone's own `updated_at`), otherwise left alone. Sending the same batch again is harmless.

Pull: every stored write takes the next number from one shared counter (`server_seq`). The phone
remembers the last number it saw and asks for everything after it.
"""

import uuid
from datetime import datetime
from typing import Any

from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ValidationError
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from . import models, schemas

# Order matters only for readability of results; there are no database links between these tables.
SYNCED: dict[str, tuple[type[models.Synced], type[schemas.SyncedIn]]] = {
    "media": (models.Media, schemas.MediaIn),
    "customers": (models.Customer, schemas.CustomerIn),
    "charters": (models.Charter, schemas.CharterIn),
    "shifts": (models.Shift, schemas.ShiftIn),
    "payments": (models.Payment, schemas.PaymentIn),
    "engine_readings": (models.EngineReading, schemas.EngineReadingIn),
    "expenses": (models.Expense, schemas.ExpenseIn),
    "signoffs": (models.Signoff, schemas.SignoffIn),
    "work_days": (models.WorkDay, schemas.WorkDayIn),
    "charter_events": (models.CharterEvent, schemas.CharterEventIn),
    "post_updates": (models.PostUpdate, schemas.PostUpdateIn),
}

# Written only by the server (the back office); phones receive them but cannot send them.
PULL_ONLY: dict[str, type[models.Synced]] = {
    "posts": models.Post,
    "post_files": models.PostFile,
}

MAX_PUSH_RECORDS = 2000
DEFAULT_PULL_LIMIT = 500
MAX_PULL_LIMIT = 1000

_HIDDEN_COLUMNS = {"s3_key"}


def _describe(error: ValidationError) -> str:
    first = error.errors()[0]
    field = ".".join(str(part) for part in first["loc"]) or "record"
    return f"{field}: {first['msg']}"


def _frozen_by_lock(table: str, existing: Any, incoming: BaseModel, locks: dict[uuid.UUID, datetime]) -> bool:
    """Once the customer has signed off, their sign-off and tip can no longer change.

    A sign-off or tip made on the phone at or before the lock moment may still arrive later (poor
    signal can split one moment across several pushes), but only as a first save, never as an edit.
    The phone must therefore stamp the sign-off, the tip and the lock with one shared timestamp.
    """
    kinds = {incoming.kind, getattr(existing, "kind", None)}
    protected = (table == "signoffs" and "completion" in kinds) or (table == "payments" and "tip" in kinds)
    locked_at = [locks[c] for c in (incoming.charter_id, getattr(existing, "charter_id", None)) if c in locks]
    if not protected or not locked_at:
        return False
    return existing is not None or incoming.created_at > min(locked_at)


def push(db: Session, device: models.Device, changes: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    applied: dict[str, list[str]] = {}
    unchanged: dict[str, list[str]] = {}
    rejected: list[dict[str, Any]] = []

    parsed: dict[str, list[BaseModel]] = {}
    for table, records in changes.items():
        if table not in SYNCED:
            rejected += [{"table": table, "id": r.get("id"), "reason": "unknown table"} for r in records]
            continue
        schema = SYNCED[table][1]
        for record in records:
            try:
                parsed.setdefault(table, []).append(schema.model_validate(record))
            except ValidationError as error:
                rejected.append({"table": table, "id": record.get("id"), "reason": _describe(error)})

    # Locks are judged as they stood before this batch, so a sign-off, its tip and the lock itself
    # can all arrive together in one push.
    touched_charters = {r.charter_id for t in ("signoffs", "payments") for r in parsed.get(t, [])}
    for table in ("signoffs", "payments"):
        # Also the trips these records belong to right now, so one cannot be moved off a locked trip.
        model, ids = SYNCED[table][0], [r.id for r in parsed.get(table, [])]
        touched_charters |= set(db.scalars(select(model.charter_id).where(model.id.in_(ids))))
    locks: dict[uuid.UUID, datetime] = dict(
        db.execute(
            select(models.Charter.id, models.Charter.locked_at).where(
                models.Charter.id.in_(touched_charters), models.Charter.locked_at.is_not(None)
            )
        ).all()
    )

    for table in SYNCED:
        model = SYNCED[table][0]
        for incoming in parsed.get(table, []):
            record_id = str(incoming.id)
            existing = db.get(model, incoming.id)
            if existing is not None and incoming.updated_at <= existing.updated_at:
                unchanged.setdefault(table, []).append(record_id)
                continue
            if table in ("signoffs", "payments") and _frozen_by_lock(table, existing, incoming, locks):
                rejected.append({"table": table, "id": record_id, "reason": "charter is locked"})
                continue

            values = incoming.model_dump()
            if table == "charters" and existing is not None and existing.locked_at is not None:
                values["locked_at"], values["status"] = existing.locked_at, existing.status

            row = existing or model(id=incoming.id)
            for field, value in values.items():
                setattr(row, field, value)
            row.device_id = device.id
            row.server_seq = models.sync_seq.next_value()
            db.add(row)
            applied.setdefault(table, []).append(record_id)

    db.commit()
    return {"applied": applied, "unchanged": unchanged, "rejected": rejected}


def as_dict(row: Any) -> dict[str, Any]:
    columns = (c.key for c in inspect(type(row)).column_attrs)
    return {key: getattr(row, key) for key in columns if key not in _HIDDEN_COLUMNS}


def pull(db: Session, cursor: int, limit: int) -> dict[str, Any]:
    found: list[tuple[int, str, Any]] = []
    for table, model in [(name, pair[0]) for name, pair in SYNCED.items()] + list(PULL_ONLY.items()) + [("settings", models.Settings)]:
        rows = db.scalars(
            select(model).where(model.server_seq > cursor).order_by(model.server_seq).limit(limit + 1)
        )
        found += [(row.server_seq, table, row) for row in rows]
    found.sort(key=lambda item: item[0])

    page = found[:limit]
    changes: dict[str, list[dict[str, Any]]] = {}
    for _, table, row in page:
        changes.setdefault(table, []).append(as_dict(row))
    return jsonable_encoder(
        {
            "changes": changes,
            "cursor": page[-1][0] if page else cursor,
            "has_more": len(found) > limit,
        }
    )
