import uuid
from typing import Annotated, Any

from datetime import timedelta

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select

from .. import models, schemas, security, storage, sync
from ..deps import CurrentDevice, Db, utcnow

router = APIRouter(tags=["Phone"])


MAX_FAILED_SIGN_INS = 5
SIGN_IN_LOCKOUT_MINUTES = 15
WRONG_SIGN_IN = "That user ID or password is not right."


@router.post("/devices/login", summary="Sign a phone in with the user ID and password the owner set up")
def login(body: schemas.PhoneLoginIn, db: Db) -> dict[str, str]:
    now = utcnow()
    user = db.scalar(select(models.PhoneUser).where(models.PhoneUser.username == body.username).with_for_update())
    if user is not None and user.locked_until is not None and user.locked_until > now:
        raise HTTPException(429, f"Too many wrong tries. Wait {SIGN_IN_LOCKOUT_MINUTES} minutes and try again.")

    password_ok = security.verify_password(user.password_hash if user else None, body.password)
    if not (user and password_ok and user.disabled_at is None):
        if user is not None and not password_ok:
            user.failed_logins += 1
            if user.failed_logins >= MAX_FAILED_SIGN_INS:
                user.failed_logins = 0
                user.locked_until = now + timedelta(minutes=SIGN_IN_LOCKOUT_MINUTES)
            db.commit()
        # One message for every kind of failure, so it reveals nothing about which part was wrong.
        raise HTTPException(401, WRONG_SIGN_IN)

    user.failed_logins, user.locked_until = 0, None
    token = security.new_token("ccd")
    device = models.Device(id=uuid.uuid4(), name=body.device_name, token_hash=security.hash_token(token), phone_user_id=user.id)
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
        fingerprint = storage.stored_fingerprint(key, storage.max_bytes(media.content_type))
        if fingerprint is None:
            raise HTTPException(409, "Nothing has been uploaded for this photo yet.")
        if fingerprint != (media.size_bytes, media.sha256):
            raise HTTPException(409, "The uploaded file does not match the photo on the phone. Upload it again.")
        media.s3_key = key
        media.upload_status = "uploaded"
        media.uploaded_at = utcnow()
        media.server_seq = models.sync_seq.next_value()
        sync.link_uploaded(db, media)
    db.commit()
    return {"upload_status": "uploaded"}
