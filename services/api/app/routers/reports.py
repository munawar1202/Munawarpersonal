import uuid
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.encoders import jsonable_encoder

from .. import reports
from ..deps import CurrentAdminSession, Db

router = APIRouter(prefix="/admin", tags=["Back office reports"])

Day = Annotated[date | None, Query(description="YYYY-MM-DD, in the business time zone. Leave out for no limit.")]


def _json(result: Any) -> Any:
    return jsonable_encoder(reports.to_plain(result))


@router.get("/charters", summary="Charters in a date range, with money per trip")
def charters(db: Db, session: CurrentAdminSession, start: Day = None, end: Day = None) -> Any:
    return _json(reports.charters(db, start, end))


@router.get("/charters/{charter_id}", summary="Everything about one charter")
def charter_detail(charter_id: uuid.UUID, db: Db, session: CurrentAdminSession) -> Any:
    detail = reports.charter_detail(db, charter_id)
    if detail is None:
        raise HTTPException(404, "No such charter.")
    return _json(detail)


@router.get("/reports/hours", summary="Hours worked, by week and month")
def hours(db: Db, session: CurrentAdminSession, start: Day = None, end: Day = None) -> Any:
    return _json(reports.hours(db, start, end))


@router.get("/reports/expenses", summary="Expenses by category, with receipts")
def expenses(db: Db, session: CurrentAdminSession, start: Day = None, end: Day = None) -> Any:
    return _json(reports.expenses(db, start, end))


@router.get("/reports/pnl", summary="Profit and loss by month")
def profit_and_loss(db: Db, session: CurrentAdminSession, year: Annotated[int, Query(ge=2000, le=2100)]) -> Any:
    return _json(reports.profit_and_loss(db, year))


@router.get("/export/{name}.csv", summary="Download charters, payments or expenses as a spreadsheet file")
def export_csv(name: str, db: Db, session: CurrentAdminSession, start: Day = None, end: Day = None) -> Response:
    if name not in reports.EXPORTS:
        raise HTTPException(404, "No such export.")
    suffix = f"-{start or 'start'}-to-{end or 'today'}"
    return Response(
        reports.EXPORTS[name](db, start, end),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}{suffix}.csv"'},
    )
