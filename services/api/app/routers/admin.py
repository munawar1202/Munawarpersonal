import uuid
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select

from .. import models, schemas, security, storage
from ..access import MEDIA_AREAS, NOT_ALLOWED, CurrentViewer, Owner
from ..deps import CurrentAdminSession, Db, utcnow

router = APIRouter(prefix="/admin", tags=["Back office"])

SESSION_HOURS = 12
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
    switched_off = user is not None and user.disabled_at is not None
    if not (user and password_ok and code_ok) or switched_off:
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
def me(viewer: CurrentViewer, session: CurrentAdminSession) -> dict[str, Any]:
    user = viewer.user
    return {
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "permissions": user.permissions or [],
        "session_expires_at": session.expires_at,
    }


def _phone_user_out(db, user: models.PhoneUser) -> schemas.PhoneUserOut:
    devices = db.scalars(
        select(models.Device).where(models.Device.phone_user_id == user.id, models.Device.revoked_at.is_(None))
    ).all()
    seen = [d.last_seen_at for d in devices if d.last_seen_at is not None]
    return schemas.PhoneUserOut(
        id=user.id,
        username=user.username,
        active=user.disabled_at is None,
        created_at=user.created_at,
        phones=len(devices),
        last_seen_at=max(seen, default=None),
    )


def _phone_user_or_404(db, user_id: uuid.UUID) -> models.PhoneUser:
    user = db.get(models.PhoneUser, user_id, with_for_update=True)
    if user is None:
        raise HTTPException(404, "No such login.")
    return user


def _sign_out_phones(db, user: models.PhoneUser) -> None:
    """A signed-out phone keeps its unsent work; it syncs again once someone signs in with a valid login."""
    now = utcnow()
    for device in db.scalars(
        select(models.Device).where(models.Device.phone_user_id == user.id, models.Device.revoked_at.is_(None))
    ):
        device.revoked_at = now


@router.get("/phone-users", response_model=list[schemas.PhoneUserOut], summary="Logins for the phone app")
def list_phone_users(db: Db, owner: Owner) -> Any:
    users = db.scalars(select(models.PhoneUser).order_by(models.PhoneUser.created_at)).all()
    return [_phone_user_out(db, user) for user in users]


@router.post("/phone-users", status_code=201, response_model=schemas.PhoneUserOut, summary="Add a login for the phone app")
def create_phone_user(body: schemas.PhoneUserIn, db: Db, owner: Owner) -> Any:
    if db.scalar(select(models.PhoneUser).where(models.PhoneUser.username == body.username)) is not None:
        raise HTTPException(409, f"There is already a login called {body.username}.")
    user = models.PhoneUser(
        id=uuid.uuid4(), username=body.username, password_hash=security.hash_password(body.password), created_at=utcnow()
    )
    db.add(user)
    db.commit()
    return _phone_user_out(db, user)


@router.post(
    "/phone-users/{user_id}/password",
    response_model=schemas.PhoneUserOut,
    summary="Set a new password and sign every phone out",
)
def reset_phone_password(user_id: uuid.UUID, body: schemas.PasswordIn, db: Db, owner: Owner) -> Any:
    user = _phone_user_or_404(db, user_id)
    user.password_hash = security.hash_password(body.password)
    user.failed_logins, user.locked_until = 0, None
    _sign_out_phones(db, user)
    db.commit()
    return _phone_user_out(db, user)


@router.post("/phone-users/{user_id}/disable", response_model=schemas.PhoneUserOut, summary="Turn a login off and sign its phones out")
def disable_phone_user(user_id: uuid.UUID, db: Db, owner: Owner) -> Any:
    user = _phone_user_or_404(db, user_id)
    user.disabled_at = user.disabled_at or utcnow()
    _sign_out_phones(db, user)
    db.commit()
    return _phone_user_out(db, user)


@router.post("/phone-users/{user_id}/enable", response_model=schemas.PhoneUserOut, summary="Turn a login back on")
def enable_phone_user(user_id: uuid.UUID, db: Db, owner: Owner) -> Any:
    user = _phone_user_or_404(db, user_id)
    user.disabled_at = None
    db.commit()
    return _phone_user_out(db, user)


@router.get("/devices", response_model=list[schemas.DeviceOut], summary="Paired phones")
def list_devices(db: Db, owner: Owner) -> Any:
    return db.scalars(select(models.Device).order_by(models.Device.paired_at)).all()


@router.post("/devices/{device_id}/revoke", response_model=schemas.DeviceOut, summary="Lock a phone out")
def revoke_device(device_id: uuid.UUID, db: Db, owner: Owner) -> Any:
    device = db.get(models.Device, device_id)
    if device is None:
        raise HTTPException(404, "No such device.")
    device.revoked_at = device.revoked_at or utcnow()
    db.commit()
    return device


@router.get("/settings", response_model=schemas.AppSettings, summary="App settings")
def get_settings(db: Db, owner: Owner) -> Any:
    return db.get(models.Settings, 1).data


@router.put("/settings", response_model=schemas.AppSettings, summary="Change app settings")
def put_settings(body: schemas.AppSettings, db: Db, owner: Owner) -> Any:
    row = db.get(models.Settings, 1, with_for_update=True)
    data = body.model_dump(mode="json")
    waiver_changed = data["waiver_text"] != row.data.get("waiver_text", "")
    data["waiver_version"] = row.data.get("waiver_version", 0) + (1 if waiver_changed else 0)
    consent_changed = data["photo_consent_text"] != row.data.get("photo_consent_text", "")
    data["photo_consent_version"] = row.data.get("photo_consent_version", 0) + (1 if consent_changed else 0)
    row.data = data
    row.updated_at = utcnow()
    row.server_seq = models.sync_seq.next_value()
    db.commit()
    return data


@router.get("/media/{media_id}/url", summary="Get a short-lived private link to view one photo")
def media_view_url(media_id: uuid.UUID, db: Db, viewer: CurrentViewer) -> dict[str, Any]:
    media = db.get(models.Media, media_id)
    if media is None or media.upload_status != "uploaded":
        raise HTTPException(404, "No such photo, or it has not finished uploading.")
    area = MEDIA_AREAS.get(media.kind)
    if not (viewer.is_owner or (area is not None and viewer.can(area))):
        raise HTTPException(403, NOT_ALLOWED)
    return {"url": storage.view_link(media.s3_key), "expires_in": storage.VIEW_LINK_SECONDS}
