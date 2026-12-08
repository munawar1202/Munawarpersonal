"""Photos and videos Cody takes on trips, for the back office to look through and download."""

import uuid
from datetime import date, datetime
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from .. import models, storage
from ..access import CONTENT, Viewer, needs
from ..deps import Db
from ..reports import _between, business_tz

router = APIRouter(prefix="/admin", tags=["Trip photos and videos"])

ContentViewer = Annotated[Viewer, Depends(needs(CONTENT))]

TRIP_PHOTO = "trip_photo"
TRIP_VIDEO = "trip_video"
TRIP_KINDS = (TRIP_PHOTO, TRIP_VIDEO)
UPLOADED = "uploaded"
EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "video/mp4": "mp4", "video/quicktime": "mov"}


def _file_name(media: models.Media, trip: models.Charter | None, tz: ZoneInfo) -> str:
    taken = media.created_at.astimezone(tz).strftime("%Y-%m-%d-%H%M")
    label = "".join(c if c.isalnum() else "-" for c in (trip.trip_type if trip else "")) or "trip"
    return f"{taken}-{label}-{str(media.id)[:8]}.{EXTENSIONS.get(media.content_type, 'bin')}"


@router.get("/content", summary="Trip photos and videos, grouped by charter, newest first")
def list_content(db: Db, viewer: ContentViewer, start: date | None = None, end: date | None = None) -> dict[str, Any]:
    tz = business_tz(db)
    items = db.scalars(
        select(models.Media)
        .where(models.Media.kind.in_(TRIP_KINDS), models.Media.deleted_at.is_(None), *_between(models.Media.created_at, tz, start, end))
        .order_by(models.Media.created_at.desc())
    ).all()

    trip_ids = {m.charter_id for m in items if m.charter_id}
    trips = {t.id: t for t in db.scalars(select(models.Charter).where(models.Charter.id.in_(trip_ids)))}
    customer_ids = {t.customer_id for t in trips.values() if t.customer_id}
    names = dict(db.execute(select(models.Customer.id, models.Customer.name).where(models.Customer.id.in_(customer_ids))).all())

    groups: dict[uuid.UUID | None, dict[str, Any]] = {}
    for media in items:
        trip = trips.get(media.charter_id)
        group = groups.get(media.charter_id)
        if group is None:
            group = groups[media.charter_id] = {
                "charter_id": media.charter_id,
                "scheduled_start": trip.scheduled_start if trip else None,
                "trip_type": trip.trip_type if trip else "",
                "status": trip.status if trip else "",
                "customer_name": names.get(trip.customer_id, "") if trip else "",
                "party_size": trip.party_size if trip else None,
                "photo_consent": trip.photo_consent if trip else None,
                "items": [],
            }
        uploaded = media.upload_status == UPLOADED
        group["items"].append({
            "id": media.id,
            "kind": media.kind,
            "content_type": media.content_type,
            "size_bytes": media.size_bytes,
            "taken_at": media.created_at,
            "uploaded": uploaded,
            "url": storage.view_link(media.s3_key) if uploaded else None,
        })

    def newest(group: dict[str, Any]) -> datetime:
        return group["scheduled_start"] or group["items"][0]["taken_at"]

    trips = viewer.shape(sorted(groups.values(), key=newest, reverse=True))
    return {"trips": trips, "link_seconds": storage.VIEW_LINK_SECONDS}


@router.get("/content/{media_id}/download", summary="A short-lived link that downloads one trip photo or video")
def download_link(media_id: uuid.UUID, db: Db, viewer: ContentViewer) -> dict[str, Any]:
    media = db.get(models.Media, media_id)
    if media is None or media.deleted_at is not None or media.kind not in TRIP_KINDS or media.upload_status != UPLOADED:
        raise HTTPException(404, "No such photo or video, or it has not finished uploading.")
    trip = db.get(models.Charter, media.charter_id) if media.charter_id else None
    name = _file_name(media, trip, business_tz(db))
    return {"url": storage.view_link(media.s3_key, download_as=name), "file_name": name}
