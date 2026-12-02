import uuid
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select

from .. import models, schemas, security, storage
from ..deps import CurrentAdminSession, Db, utcnow

router = APIRouter(prefix="/admin", tags=["Back office"])

SESSION_HOURS = 12
PAIRING_CODE_MINUTES = 15
MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15


@router.post("/login", summary="Sign in with email and password (plus authenticator code, if one is set up)")
def login(body: schemas.LoginIn, db: Db) -> dict[str, Any]:
    now = utcnow()
    user = db.scalar(
        select(models.AdminUser).where(models.AdminUser.email == body.email.strip().lower()).with_for_update()
    )
    if user is not None and user.locked_until is not None and user.locked_until > now:
        raise HTTPException(429, "Too many failed attempts. Try again in a few minutes.")

    password_ok = security.verify_password(user.password_hash if user else None, body.password)
    if user is None or user.totp_secret is None:
        step = user.last_totp_step if user else None
        code_ok = True
    else:
        step = security.matching_totp_step(user.totp_secret, body.totp, now) if body.totp else None
        code_ok = step is not None and step > user.last_totp_step
    if not (user and password_ok and code_ok):
        if user is not None:
            user.failed_logins += 1
            if user.failed_logins >= MAX_FAILED_LOGINS:
                user.failed_logins = 0
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
            db.commit()
        # One message for every kind of failure, so it reveals nothing about which part was wrong.
        raise HTTPException(401, "Those sign-in details are incorrect.")

    user.failed_logins, user.locked_until, user.last_totp_step = 0, None, step
    token = security.new_token("cca")
    expires_at = now + timedelta(hours=SESSION_HOURS)
    db.add(
        models.AdminSession(
            id=uuid.uuid4(), admin_user_id=user.id, token_hash=security.hash_token(token), expires_at=expires_at
        )
    )
    db.commit()
    return {"token": token, "expires_at": expires_at}


@router.post("/logout", status_code=204, summary="End the current session")
def logout(db: Db, session: CurrentAdminSession) -> Response:
    db.delete(session)
    db.commit()
    return Response(status_code=204)


@router.get("/me", summary="Who is signed in")
def me(db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    user = db.get(models.AdminUser, session.admin_user_id)
    return {"email": user.email, "session_expires_at": session.expires_at}


@router.post("/pairing-codes", status_code=201, summary="Create a one-time code to pair a phone")
def create_pairing_code(db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    code = security.new_pairing_code()
    expires_at = utcnow() + timedelta(minutes=PAIRING_CODE_MINUTES)
    db.add(
        models.PairingCode(
            id=uuid.uuid4(),
            code_hash=security.hash_token(security.normalize_pairing_code(code)),
            expires_at=expires_at,
        )
    )
    db.commit()
    return {"code": code, "expires_at": expires_at}


@router.get("/devices", response_model=list[schemas.DeviceOut], summary="Paired phones")
def list_devices(db: Db, session: CurrentAdminSession) -> Any:
    return db.scalars(select(models.Device).order_by(models.Device.paired_at)).all()


@router.post("/devices/{device_id}/revoke", response_model=schemas.DeviceOut, summary="Lock a phone out")
def revoke_device(device_id: uuid.UUID, db: Db, session: CurrentAdminSession) -> Any:
    device = db.get(models.Device, device_id)
    if device is None:
        raise HTTPException(404, "No such device.")
    device.revoked_at = device.revoked_at or utcnow()
    db.commit()
    return device


@router.get("/settings", response_model=schemas.AppSettings, summary="App settings")
def get_settings(db: Db, session: CurrentAdminSession) -> Any:
    return db.get(models.Settings, 1).data


@router.put("/settings", response_model=schemas.AppSettings, summary="Change app settings")
def put_settings(body: schemas.AppSettings, db: Db, session: CurrentAdminSession) -> Any:
    row = db.get(models.Settings, 1, with_for_update=True)
    data = body.model_dump(mode="json")
    waiver_changed = data["waiver_text"] != row.data.get("waiver_text", "")
    data["waiver_version"] = row.data.get("waiver_version", 0) + (1 if waiver_changed else 0)
    row.data = data
    row.updated_at = utcnow()
    row.server_seq = models.sync_seq.next_value()
    db.commit()
    return data


@router.get("/media/{media_id}/url", summary="Get a short-lived private link to view one photo")
def media_view_url(media_id: uuid.UUID, db: Db, session: CurrentAdminSession) -> dict[str, Any]:
    media = db.get(models.Media, media_id)
    if media is None or media.upload_status != "uploaded":
        raise HTTPException(404, "No such photo, or it has not finished uploading.")
    return {"url": storage.view_link(media.s3_key), "expires_in": storage.VIEW_LINK_SECONDS}
