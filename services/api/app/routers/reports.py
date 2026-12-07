import uuid
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.encoders import jsonable_encoder

from .. import reports, work_reports
from ..access import CALENDAR, CHARTERS, EXPENSES, MONEY, Owner, Viewer, needs
from ..deps import Db

router = APIRouter(prefix="/admin", tags=["Back office reports"])

Day = Annotated[date | None, Query(description="YYYY-MM-DD, in the business time zone. Leave out for no limit.")]


def _json(result: Any, viewer: Viewer | None = None) -> Any:
    plain = jsonable_encoder(reports.to_plain(result))
    return viewer.shape(plain) if viewer else plain


def _need(*permissions: str):
    return Annotated[Viewer, Depends(needs(*permissions))]


@router.get("/charters", summary="Charters in a date range, with money per trip")
def charters(db: Db, viewer: _need(CHARTERS), start: Day = None, end: Day = None) -> Any:
    return _json(reports.charters(db, start, end), viewer)


@router.get("/charters/{charter_id}", summary="Everything about one charter")
def charter_detail(charter_id: uuid.UUID, db: Db, viewer: _need(CHARTERS)) -> Any:
    detail = reports.charter_detail(db, charter_id)
    if detail is None:
        raise HTTPException(404, "No such charter.")
    if not viewer.can(EXPENSES):
        detail["expenses"] = []
    return _json(detail, viewer)


@router.get("/reports/hours", summary="Hours worked, by week and month")
def hours(db: Db, viewer: _need(CALENDAR), start: Day = None, end: Day = None) -> Any:
    return _json(reports.hours(db, start, end))


@router.get("/reports/expenses", summary="Expenses by category, with receipts")
def expenses(db: Db, viewer: _need(EXPENSES), start: Day = None, end: Day = None) -> Any:
    return _json(reports.expenses(db, start, end), viewer)


@router.get("/reports/pnl", summary="Profit and loss by month")
def profit_and_loss(db: Db, viewer: _need(MONEY), year: Annotated[int, Query(ge=2000, le=2100)]) -> Any:
    return _json(reports.profit_and_loss(db, year))


Required = Annotated[date, Query(description="YYYY-MM-DD, in the business time zone.")]
Today = Annotated[date | None, Query(description="Treat this day as today (for checking past weeks). Leave out for today.")]


@router.get("/reports/days", summary="What every day was: charter, project, maintenance, off, or nothing logged")
def days(db: Db, viewer: _need(CALENDAR), start: Required, end: Required, today: Today = None) -> Any:
    if end < start or (end - start).days > 400:
        raise HTTPException(422, "Pick an end date on or after the start, at most about a year later.")
    return _json(work_reports.days(db, start, end, today), viewer)


@router.get("/reports/weekly", summary="The Monday-to-Sunday report: trips, cash, spending, days and what needs attention")
def weekly(db: Db, viewer: _need(MONEY), week: Required, today: Today = None) -> Any:
    return _json(work_reports.weekly(db, week, today), viewer)


@router.get("/reports/checks", summary="Shared repairs against the cap, the maintenance set-aside, and dock cash not yet deposited")
def checks(db: Db, viewer: _need(MONEY), today: Today = None) -> Any:
    return _json(work_reports.checks(db, today), viewer)


@router.get("/export/{name}.csv", summary="Download charters, payments or expenses as a spreadsheet file (owner only)")
def export_csv(name: str, db: Db, owner: Owner, start: Day = None, end: Day = None) -> Response:
    if name not in reports.EXPORTS:
        raise HTTPException(404, "No such export.")
    suffix = f"-{start or 'start'}-to-{end or 'today'}"
    return Response(
        reports.EXPORTS[name](db, start, end),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}{suffix}.csv"'},
    )
