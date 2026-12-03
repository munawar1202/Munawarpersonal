"""Days, the weekly report and the money checks. Every rule comes from the owner's settings; with a
rule unset, the report shows plain counts and says nothing about it."""

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models
from .reports import _between, _charter_date, _is_business, _live, _money, business_tz

CANCELLED = "cancelled"
COMPLETED = "completed"
CASH = "cash"


def _settings(db: Session) -> dict[str, Any]:
    return db.get(models.Settings, 1).data


def _local_date(moment: datetime, tz: ZoneInfo) -> date:
    return moment.astimezone(tz).date()


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def project_result(work_day: models.WorkDay, settings: dict[str, Any], tz: ZoneInfo) -> str:
    """'full' or 'half' by the owner's rules, or 'open' while the day has not been ended."""
    if work_day.started_at is None or work_day.ended_at is None:
        return "open"
    started = work_day.started_at.astimezone(tz)
    latest = settings.get("project_day_latest_start") or ""
    on_time = True
    if latest:
        hour, minute = map(int, latest.split(":"))
        on_time = started.hour * 60 + started.minute <= hour * 60 + minute
    hours = (work_day.ended_at - work_day.started_at).total_seconds() / 3600
    long_enough = hours >= float(settings.get("project_day_min_hours") or 0)
    return "full" if on_time and long_enough else "half"


def _hours(work_day: models.WorkDay | None) -> float | None:
    """A project day's hours from its start and end; a maintenance day's as the captain typed them."""
    if work_day is None:
        return None
    if work_day.kind == "project":
        if work_day.started_at is None or work_day.ended_at is None:
            return None
        return round((work_day.ended_at - work_day.started_at).total_seconds() / 3600, 1)
    return work_day.hours if work_day.kind == "maintenance" else None


def _missing_notes(work_day: models.WorkDay | None) -> bool:
    """Days logged before notes were required, or by an older phone. A running project day is not done yet."""
    if work_day is None or work_day.kind not in ("project", "maintenance") or work_day.notes.strip():
        return False
    return work_day.kind == "maintenance" or work_day.ended_at is not None


def _charter_row(trip: models.Charter, names: dict, tz: ZoneInfo) -> dict[str, Any]:
    when = trip.scheduled_start or trip.actual_start or trip.created_at
    return {
        "id": trip.id,
        "date": _local_date(when, tz),
        "start": when,
        "customer_name": names.get(trip.customer_id, ""),
        "customer_id": trip.customer_id,
        "trip_type": trip.trip_type,
        "party_size": trip.party_size,
        "price_cents": trip.price_cents,
        "status": trip.status,
        "source": trip.source,
        "booking_ref": trip.booking_ref,
        "notes": trip.notes,
        "locked": trip.locked_at is not None,
        "cancel_reason": trip.cancel_reason,
        "cancel_note": trip.cancel_note,
    }


def _charters_between(db: Session, tz: ZoneInfo, start: date, end: date) -> list[dict[str, Any]]:
    trips = db.scalars(
        select(models.Charter).where(_live(models.Charter), *_between(_charter_date, tz, start, end)).order_by(_charter_date)
    ).all()
    names = dict(
        db.execute(select(models.Customer.id, models.Customer.name).where(models.Customer.id.in_([t.customer_id for t in trips]))).all()
    )
    return [_charter_row(t, names, tz) for t in trips]


def _work_days_between(db: Session, start: date, end: date) -> dict[date, models.WorkDay]:
    """One per day: if two phones logged the same day, the latest change wins, as everywhere else."""
    rows = db.scalars(
        select(models.WorkDay).where(_live(models.WorkDay), models.WorkDay.day >= start, models.WorkDay.day <= end).order_by(models.WorkDay.updated_at)
    ).all()
    return {row.day: row for row in rows}


def days(db: Session, start: date, end: date, today: date | None = None) -> dict[str, Any]:
    tz = business_tz(db)
    settings = _settings(db)
    today = today or datetime.now(tz).date()
    charters = _charters_between(db, tz, start, end)
    work = _work_days_between(db, start, end)
    by_date: dict[date, list] = defaultdict(list)
    for row in charters:
        by_date[row["date"]].append(row)

    rows = []
    totals = dict.fromkeys(("charter", "project_full", "project_half", "project_open", "maintenance", "off", "unlogged", "upcoming"), 0)
    current = start
    while current <= end:
        on_day = by_date.get(current, [])
        worked = work.get(current)
        project = project_result(worked, settings, tz) if worked is not None and worked.kind == "project" else None
        if any(c["status"] != CANCELLED for c in on_day):
            kind = "charter"
            totals["charter"] += 1
        elif worked is not None:
            kind = worked.kind
            totals[f"project_{project}" if kind == "project" else kind] += 1
        elif current >= today:
            kind = "upcoming"
            totals["upcoming"] += 1
        else:
            kind = "unlogged"
            totals["unlogged"] += 1
        rows.append(
            {
                "date": current,
                "kind": kind,
                "project": project,
                "work_day": worked,
                "hours": _hours(worked),
                "notes": worked.notes if worked is not None else "",
                "missing_notes": _missing_notes(worked),
                "charters": on_day,
            }
        )
        current += timedelta(days=1)

    scale = settings.get("project_days_by_charters") or []
    busy = int(settings.get("busy_week_charters") or 0)
    weeks = []
    for monday in sorted({_monday(r["date"]) for r in rows}):
        week = [r for r in rows if _monday(r["date"]) == monday]
        trips = [c for r in week for c in r["charters"] if c["status"] != CANCELLED]
        completed = sum(1 for c in trips if c["status"] == COMPLETED)
        weeks.append(
            {
                "week_start": monday,
                "charters_booked": len(trips),
                "charters_completed": completed,
                "extra_charters": max(0, completed - busy) if busy else 0,
                "project_days_due": scale[min(len(trips), len(scale) - 1)] if scale else None,
                "project_full": sum(1 for r in week if r["project"] == "full"),
                "project_half": sum(1 for r in week if r["project"] == "half"),
            }
        )

    allowed = int(settings.get("maintenance_days_per_month") or 0)
    months: dict[str, int] = defaultdict(int)
    for r in rows:
        months[r["date"].strftime("%Y-%m")] += 1 if r["kind"] == "maintenance" else 0
    return {
        "days": rows,
        "totals": totals,
        "weeks": weeks,
        "months": [{"month": m, "maintenance": n, "maintenance_allowed": allowed} for m, n in sorted(months.items())],
    }


def weekly(db: Session, any_day: date, today: date | None = None) -> dict[str, Any]:
    tz = business_tz(db)
    settings = _settings(db)
    monday = _monday(any_day)
    sunday = monday + timedelta(days=6)

    trips = [c for c in _charters_between(db, tz, monday, sunday) if c["status"] != CANCELLED]
    payments, spent = defaultdict(list), defaultdict(list)
    ids = [t["id"] for t in trips]
    for p in db.scalars(select(models.Payment).where(_live(models.Payment), models.Payment.charter_id.in_(ids))):
        payments[p.charter_id].append(p)
    for e in db.scalars(select(models.Expense).where(_live(models.Expense), models.Expense.charter_id.in_(ids))):
        spent[e.charter_id].append(e)
    charters = [t | _money(payments[t["id"]], spent[t["id"]]) for t in trips]

    cash = [
        {"id": p.id, "charter_id": p.charter_id, "received_at": p.received_at, "amount_cents": p.amount_cents, "kind": p.kind, "deposited": p.deposited_at is not None}
        for p in db.scalars(
            select(models.Payment).where(_live(models.Payment), *_between(models.Payment.received_at, tz, monday, sunday)).order_by(models.Payment.received_at)
        )
        if p.method.strip().lower() == CASH
    ]
    expenses = db.scalars(
        select(models.Expense).where(_live(models.Expense), *_between(models.Expense.spent_at, tz, monday, sunday)).order_by(models.Expense.spent_at)
    ).all()
    expense_rows = [
        {
            "id": e.id, "spent_at": e.spent_at, "category": e.category, "vendor": e.vendor, "amount_cents": e.amount_cents,
            "paid_by": e.paid_by, "receipt": e.photo_id is not None, "needs_approval": e.needs_approval, "approval": e.approval,
            "charter_id": e.charter_id, "photo_id": e.photo_id, "estimate_photo_id": e.estimate_photo_id,
        }
        for e in expenses
    ]
    receipts_required = settings.get("receipts_required", True)
    week_days = days(db, monday, sunday, today)
    events = db.scalars(
        select(models.CharterEvent).where(_live(models.CharterEvent), *_between(models.CharterEvent.at, tz, monday, sunday)).order_by(models.CharterEvent.at)
    ).all()
    refunds = db.scalars(
        select(models.Payment)
        .where(_live(models.Payment), models.Payment.kind == "refund", *_between(models.Payment.received_at, tz, monday, sunday))
        .order_by(models.Payment.received_at)
    ).all()
    involved = {e.charter_id for e in events} | {r.charter_id for r in refunds}
    who = dict(
        db.execute(
            select(models.Charter.id, models.Customer.name)
            .outerjoin(models.Customer, models.Customer.id == models.Charter.customer_id)
            .where(models.Charter.id.in_(involved))
        ).all()
    )
    return {
        "changes": [
            {
                "id": e.id, "charter_id": e.charter_id, "customer_name": who.get(e.charter_id) or "", "kind": e.kind,
                "reason": e.reason, "note": e.note, "by": e.by, "at": e.at, "from_start": e.from_start, "to_start": e.to_start,
            }
            for e in events
        ],
        "refunds": [
            {
                "id": r.id, "charter_id": r.charter_id, "customer_name": who.get(r.charter_id) or "", "amount_cents": r.amount_cents,
                "method": r.method, "note": r.note, "received_at": r.received_at, "photo_id": r.photo_id,
            }
            for r in refunds
        ],
        "week_start": monday,
        "week_end": sunday,
        "charters": charters,
        "cash": cash,
        "cash_total_cents": sum(c["amount_cents"] for c in cash),
        "expenses": expense_rows,
        "business_expense_cents": sum(e.amount_cents for e in expenses if _is_business(e)),
        "days": week_days,
        "attention": {
            "charters_without_booking": [t["id"] for t in trips if not (t["booking_ref"] or "").strip()],
            "expenses_without_receipt": [
                e.id for e in expenses if receipts_required and e.paid_by == "company" and e.photo_id is None
            ],
            "repairs_awaiting_approval": [e.id for e in expenses if e.needs_approval and e.approval is None],
            "days_without_notes": [d["date"] for d in week_days["days"] if d["missing_notes"]],
        },
    }


def _business_days_after(start: date, end: date) -> int:
    """Weekdays after `start`, up to and including `end`."""
    count, current = 0, start
    while current < end:
        current += timedelta(days=1)
        count += 1 if current.weekday() < 5 else 0
    return count


def _months_before(day: date, months: int) -> date:
    month_index = day.year * 12 + day.month - 1 - months
    year, month = divmod(month_index, 12)
    for candidate in range(day.day, 0, -1):
        try:
            return date(year, month + 1, candidate)
        except ValueError:
            continue
    raise ValueError(day)


def checks(db: Session, today: date | None = None) -> dict[str, Any]:
    tz = business_tz(db)
    settings = _settings(db)
    today = today or datetime.now(tz).date()

    months = int(settings.get("shared_repair_cap_months") or 6)
    since = _months_before(today, months)
    shared = [
        e for e in db.scalars(select(models.Expense).where(_live(models.Expense), *_between(models.Expense.spent_at, tz, since, today)))
        if e.paid_by == "shared"
    ]
    total = sum(e.amount_cents for e in shared)
    percent = int(settings.get("shared_repair_company_percent") or 0)
    cap = int(settings.get("shared_repair_cap_cents") or 0)
    company = round(total * percent / 100) if percent else None

    per_charter = int(settings.get("maintenance_set_aside_cents") or 0)
    completed = sum(
        1 for c in _charters_between(db, tz, date(today.year, 1, 1), today) if c["status"] == COMPLETED
    )

    deadline = int(settings.get("cash_deposit_business_days") or 0)
    waiting = [
        p for p in db.scalars(
            select(models.Payment).where(_live(models.Payment), models.Payment.deposited_at.is_(None)).order_by(models.Payment.received_at)
        )
        if p.method.strip().lower() == CASH
    ]
    return {
        "shared_repairs": {
            "since": since,
            "total_cents": total,
            "company_share_cents": company,
            "cap_cents": cap or None,
            "over_cap": bool(cap and company is not None and company > cap),
        },
        "set_aside": {
            "year": today.year,
            "charters": completed,
            "per_charter_cents": per_charter or None,
            "total_cents": completed * per_charter if per_charter else None,
        },
        "cash_not_deposited": [
            {
                "id": p.id, "charter_id": p.charter_id, "received_at": p.received_at, "amount_cents": p.amount_cents,
                "overdue": bool(deadline) and _business_days_after(_local_date(p.received_at, tz), today) > deadline,
            }
            for p in waiting
        ],
    }
