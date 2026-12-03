"""Back office reports. Dates and months are judged in the business time zone, not UTC."""

import csv
import io
import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import models


def business_tz(db: Session) -> ZoneInfo:
    return ZoneInfo(db.get(models.Settings, 1).data["time_zone"])


def _between(column, tz: ZoneInfo, start: date | None, end: date | None) -> list:
    """SQL conditions for: local calendar day of `column` is within start..end, both inclusive."""
    conditions = []
    if start is not None:
        conditions.append(column >= datetime.combine(start, time.min, tz))
    if end is not None:
        conditions.append(column < datetime.combine(end + timedelta(days=1), time.min, tz))
    return conditions


def _live(model) -> Any:
    return model.deleted_at.is_(None)


def _is_business(expense: models.Expense) -> bool:
    """The captain's own costs are recorded for the record, but they are not the business's spending."""
    return expense.paid_by != "captain"


def _money(payments: list[models.Payment], expenses: list[models.Expense]) -> dict[str, int]:
    received = sum(p.amount_cents for p in payments if p.kind in ("deposit", "balance"))
    refunded = sum(p.amount_cents for p in payments if p.kind == "refund")
    revenue = received - refunded
    tips = sum(p.amount_cents for p in payments if p.kind == "tip")
    spent = sum(e.amount_cents for e in expenses if _is_business(e))
    return {"revenue_cents": revenue, "tip_cents": tips, "expense_cents": spent, "net_cents": revenue + tips - spent}


def _total(rows: list[dict[str, int]]) -> dict[str, int]:
    keys = ("revenue_cents", "tip_cents", "expense_cents", "net_cents")
    return {key: sum(row[key] for row in rows) for key in keys}


_charter_date = func.coalesce(models.Charter.scheduled_start, models.Charter.actual_start, models.Charter.created_at)


def charters(db: Session, start: date | None, end: date | None) -> dict[str, Any]:
    tz = business_tz(db)
    trips = db.scalars(
        select(models.Charter).where(_live(models.Charter), *_between(_charter_date, tz, start, end)).order_by(_charter_date.desc())
    ).all()
    ids = [t.id for t in trips]

    payments, expenses, ratings = defaultdict(list), defaultdict(list), {}
    for p in db.scalars(select(models.Payment).where(_live(models.Payment), models.Payment.charter_id.in_(ids))):
        payments[p.charter_id].append(p)
    for e in db.scalars(select(models.Expense).where(_live(models.Expense), models.Expense.charter_id.in_(ids))):
        expenses[e.charter_id].append(e)
    for s in db.scalars(
        select(models.Signoff).where(_live(models.Signoff), models.Signoff.kind == "completion", models.Signoff.charter_id.in_(ids))
    ):
        ratings[s.charter_id] = s.rating
    names = dict(
        db.execute(select(models.Customer.id, models.Customer.name).where(models.Customer.id.in_([t.customer_id for t in trips]))).all()
    )

    rows = [
        {
            "id": t.id,
            "date": (t.scheduled_start or t.actual_start or t.created_at).astimezone(tz).date(),
            "scheduled_start": t.scheduled_start,
            "status": t.status,
            "trip_type": t.trip_type,
            "party_size": t.party_size,
            "source": t.source,
            "customer_name": names.get(t.customer_id, ""),
            "rating": ratings.get(t.id),
            "locked": t.locked_at is not None,
            "booking_ref": t.booking_ref,
            **_money(payments[t.id], expenses[t.id]),
        }
        for t in trips
    ]
    return {"charters": rows, "totals": _total(rows)}


def charter_detail(db: Session, charter_id: uuid.UUID) -> dict[str, Any] | None:
    trip = db.get(models.Charter, charter_id)
    if trip is None or trip.deleted_at is not None:
        return None

    def children(model, order):
        return db.scalars(select(model).where(_live(model), model.charter_id == charter_id).order_by(order)).all()

    payments = children(models.Payment, models.Payment.received_at)
    expenses = children(models.Expense, models.Expense.spent_at)
    readings = children(models.EngineReading, models.EngineReading.created_at)
    signoffs = children(models.Signoff, models.Signoff.signed_at)
    events = children(models.CharterEvent, models.CharterEvent.at)

    by_engine: dict[str, dict[str, float]] = defaultdict(dict)
    for reading in readings:
        by_engine[reading.engine][reading.phase] = float(reading.hours)
    engine_hours = [
        {
            "engine": engine,
            "start": phases.get("start"),
            "end": phases.get("end"),
            "used": round(phases["end"] - phases["start"], 1) if {"start", "end"} <= phases.keys() else None,
        }
        for engine, phases in sorted(by_engine.items())
    ]
    return {
        "charter": trip,
        "customer": db.get(models.Customer, trip.customer_id) if trip.customer_id else None,
        "payments": payments,
        "expenses": expenses,
        "engine_readings": readings,
        "signoffs": signoffs,
        "events": events,
        "summary": {**_money(payments, expenses), "engine_hours": engine_hours},
    }


def hours(db: Session, start: date | None, end: date | None) -> dict[str, Any]:
    tz = business_tz(db)
    shifts = db.scalars(
        select(models.Shift).where(_live(models.Shift), *_between(models.Shift.clock_in_at, tz, start, end)).order_by(models.Shift.clock_in_at)
    ).all()

    rows, by_week, by_month = [], defaultdict(float), defaultdict(float)
    for shift in shifts:
        worked = None
        if shift.clock_out_at is not None:
            worked = round((shift.clock_out_at - shift.clock_in_at).total_seconds() / 3600, 2)
            day = shift.clock_in_at.astimezone(tz).date()
            by_week[day - timedelta(days=day.weekday())] += worked
            by_month[day.strftime("%Y-%m")] += worked
        rows.append(
            {"id": shift.id, "clock_in_at": shift.clock_in_at, "clock_out_at": shift.clock_out_at,
             "hours": worked, "edited": shift.edited, "notes": shift.notes}
        )
    return {
        "shifts": rows,
        "by_week": [{"week_start": week, "hours": round(total, 2)} for week, total in sorted(by_week.items())],
        "by_month": [{"month": month, "hours": round(total, 2)} for month, total in sorted(by_month.items())],
        "total_hours": round(sum(by_month.values()), 2),
    }


def expenses(db: Session, start: date | None, end: date | None) -> dict[str, Any]:
    tz = business_tz(db)
    rows = db.scalars(
        select(models.Expense).where(_live(models.Expense), *_between(models.Expense.spent_at, tz, start, end)).order_by(models.Expense.spent_at.desc())
    ).all()
    totals: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    business = [row for row in rows if _is_business(row)]
    for row in business:
        totals[row.category][0] += row.amount_cents
        totals[row.category][1] += 1
    by_category = [
        {"category": category, "total_cents": cents, "count": count}
        for category, (cents, count) in sorted(totals.items(), key=lambda item: (-item[1][0], item[0]))
    ]
    return {"by_category": by_category, "expenses": rows, "total_cents": sum(r.amount_cents for r in business)}


def profit_and_loss(db: Session, year: int) -> dict[str, Any]:
    tz = business_tz(db)
    start, end = date(year, 1, 1), date(year, 12, 31)
    payments, spent = defaultdict(list), defaultdict(list)
    for p in db.scalars(select(models.Payment).where(_live(models.Payment), *_between(models.Payment.received_at, tz, start, end))):
        payments[p.received_at.astimezone(tz).month].append(p)
    for e in db.scalars(select(models.Expense).where(_live(models.Expense), *_between(models.Expense.spent_at, tz, start, end))):
        spent[e.spent_at.astimezone(tz).month].append(e)
    months = [{"month": f"{year}-{m:02d}", **_money(payments[m], spent[m])} for m in range(1, 13)]
    return {"year": year, "months": months, "totals": _total(months)}


# --- CSV ----------------------------------------------------------------------------------------


def _dollars(cents: int) -> str:
    return f"{cents / 100:.2f}"


def _safe(value: Any) -> Any:
    """Text typed by people must not be run as a formula when the file is opened in a spreadsheet."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def _to_csv(header: list[str], rows: list[list[Any]]) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows([[_safe(cell) for cell in row] for row in rows])
    return out.getvalue()


def _local(moment: datetime | None, tz: ZoneInfo) -> str:
    return moment.astimezone(tz).strftime("%Y-%m-%d %H:%M") if moment else ""


def charters_csv(db: Session, start: date | None, end: date | None) -> str:
    rows = charters(db, start, end)["charters"]
    return _to_csv(
        ["date", "customer", "trip_type", "party_size", "status", "source", "revenue", "tip", "expenses", "net", "rating"],
        [
            [r["date"].isoformat(), r["customer_name"], r["trip_type"], r["party_size"] or "", r["status"], r["source"],
             _dollars(r["revenue_cents"]), _dollars(r["tip_cents"]), _dollars(r["expense_cents"]), _dollars(r["net_cents"]),
             r["rating"] or ""]
            for r in rows
        ],
    )


def payments_csv(db: Session, start: date | None, end: date | None) -> str:
    tz = business_tz(db)
    rows = db.execute(
        select(models.Payment, models.Customer.name)
        .outerjoin(models.Charter, models.Charter.id == models.Payment.charter_id)
        .outerjoin(models.Customer, models.Customer.id == models.Charter.customer_id)
        .where(_live(models.Payment), *_between(models.Payment.received_at, tz, start, end))
        .order_by(models.Payment.received_at)
    ).all()
    return _to_csv(
        ["received", "customer", "kind", "method", "amount", "charter_id"],
        [[_local(p.received_at, tz), name or "", p.kind, p.method, _dollars(p.amount_cents), p.charter_id] for p, name in rows],
    )


def expenses_csv(db: Session, start: date | None, end: date | None) -> str:
    tz = business_tz(db)
    rows = expenses(db, start, end)["expenses"]
    return _to_csv(
        ["spent", "category", "vendor", "payment_method", "amount", "notes", "charter_id", "has_receipt"],
        [
            [_local(e.spent_at, tz), e.category, e.vendor, e.payment_method, _dollars(e.amount_cents), e.notes,
             e.charter_id or "", "yes" if e.photo_id else "no"]
            for e in rows
        ],
    )


EXPORTS = {"charters": charters_csv, "payments": payments_csv, "expenses": expenses_csv}


def to_plain(value: Any) -> Any:
    """Turn database rows nested anywhere in a report into plain dictionaries."""
    from .sync import as_dict

    if isinstance(value, models.Base):
        return as_dict(value)
    if isinstance(value, dict):
        return {key: to_plain(item) for key, item in value.items()}
    if isinstance(value, list):
        return [to_plain(item) for item in value]
    return value
