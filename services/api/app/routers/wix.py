from typing import Any

from fastapi import APIRouter, HTTPException

from .. import wix_sync
from ..config import settings
from ..deps import CurrentAdminSession, Db

router = APIRouter(prefix="/admin/wix", tags=["Wix bookings"])


def _run(run: Any) -> dict[str, Any] | None:
    if run is None:
        return None
    return {
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "ok": run.ok,
        "error": run.error,
        "created": run.created,
        "updated": run.updated,
        "cancelled": run.cancelled,
        "unchanged": run.unchanged,
    }


@router.get("/status", summary="Whether Wix bookings are being copied in, and how the last check went")
def status(db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    return {"configured": wix_sync.configured(), "every_minutes": settings.wix_sync_minutes, "last_run": _run(wix_sync.last_run(db))}


@router.post("/sync", summary="Check Wix for new, changed and cancelled bookings now")
def sync_now(db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    if not wix_sync.configured():
        raise HTTPException(409, "Wix is not connected yet: the server needs a Wix access key and site ID.")
    try:
        return wix_sync.sync(db, wix_sync.fetch_page_from_wix)
    except wix_sync.WixError as error:
        raise HTTPException(502, str(error)) from error
