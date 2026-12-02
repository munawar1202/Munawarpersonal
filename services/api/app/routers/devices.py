import uuid
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select

from .. import models, schemas, security, storage, sync
from ..deps import CurrentDevice, Db, utcnow

router = APIRouter(tags=["Phone"])


@router.post("/devices/pair", summary="Pair a phone using a one-time code from the back office")
def pair(body: schemas.PairIn, db: Db) -> dict[str, str]:
    now = utcnow()
    code = db.scalar(
        select(models.PairingCode)
        .where(
            models.PairingCode.code_hash == security.hash_token(security.normalize_pairing_code(body.code)),
            models.PairingCode.used_at.is_(None),
            models.PairingCode.expires_at > now,
        )
        .with_for_update()
    )
    if code is None:
        raise HTTPException(400, "That pairing code is wrong, already used, or expired.")
    code.used_at = now

    token = security.new_token("ccd")
    device = models.Device(id=uuid.uuid4(), name=body.device_name, token_hash=security.hash_token(token))
    db.add(device)
    db.commit()
    return {"device_id": str(device.id), "device_token": token}


@router.post("/sync/push", summary="Send the phone's new and changed records")
def sync_push(body: schemas.PushIn, db: Db, device: CurrentDevice) -> dict[str, Any]:
    if sum(len(records) for records in body.changes.values()) > sync.MAX_PUSH_RECORDS:
        raise HTTPException(413, f"Send at most {sync.MAX_PUSH_RECORDS} records per push.")
    return sync.push(db, device, body.changes)


@router.get("/sync/pull", summary="Get everything that changed since the phone last asked")
def sync_pull(
    db: Db,
    device: CurrentDevice,
    cursor: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=sync.MAX_PULL_LIMIT)] = sync.DEFAULT_PULL_LIMIT,
) -> dict[str, Any]:
    result = sync.pull(db, cursor, limit)
    db.commit()
    return result


def _media_or_404(db: Db, media_id: uuid.UUID) -> models.Media:
    media = db.get(models.Media, media_id)
    if media is None or media.deleted_at is not None:
        raise HTTPException(404, "No such photo. Sync its record first.")
    return media


@router.post("/media/{media_id}/upload-url", summary="Get a short-lived private link to upload one photo")
def media_upload_url(media_id: uuid.UUID, db: Db, device: CurrentDevice) -> dict[str, Any]:
    media = _media_or_404(db, media_id)
    db.commit()
    return {
        "url": storage.upload_link(storage.media_key(media.id)),
        "method": "PUT",
        "expires_in": storage.UPLOAD_LINK_SECONDS,
    }


@router.post("/media/{media_id}/complete", summary="Confirm a photo arrived intact")
def media_complete(media_id: uuid.UUID, db: Db, device: CurrentDevice) -> dict[str, str]:
    media = _media_or_404(db, media_id)
    if media.upload_status != "uploaded":
        key = storage.media_key(media.id)
        fingerprint = storage.stored_fingerprint(key)
        if fingerprint is None:
            raise HTTPException(409, "Nothing has been uploaded for this photo yet.")
        if fingerprint != (media.size_bytes, media.sha256):
            raise HTTPException(409, "The uploaded file does not match the photo on the phone. Upload it again.")
        media.s3_key = key
        media.upload_status = "uploaded"
        media.uploaded_at = utcnow()
        media.server_seq = models.sync_seq.next_value()
    db.commit()
    return {"upload_status": "uploaded"}
