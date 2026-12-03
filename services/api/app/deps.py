from datetime import datetime, timezone
from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models, security
from .db import get_db

Db = Annotated[Session, Depends(get_db)]

_device_bearer = HTTPBearer(auto_error=False, scheme_name="Device token", description="Token a phone gets when paired.")
_admin_bearer = HTTPBearer(auto_error=False, scheme_name="Admin session", description="Token returned by /admin/login.")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _unauthorized() -> HTTPException:
    return HTTPException(401, "Not authorized", headers={"WWW-Authenticate": "Bearer"})


def current_device(
    db: Db, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_device_bearer)]
) -> models.Device:
    if credentials is None:
        raise _unauthorized()
    device = db.scalar(
        select(models.Device).where(
            models.Device.token_hash == security.hash_token(credentials.credentials),
            models.Device.revoked_at.is_(None),
        )
    )
    if device is None:
        raise _unauthorized()
    device.last_seen_at = utcnow()
    return device


def current_admin_session(
    db: Db, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_admin_bearer)]
) -> models.AdminSession:
    if credentials is None:
        raise _unauthorized()
    session = db.scalar(
        select(models.AdminSession).where(
            models.AdminSession.token_hash == security.hash_token(credentials.credentials),
            models.AdminSession.expires_at > utcnow(),
        )
    )
    if session is None:
        raise _unauthorized()
    return session


CurrentDevice = Annotated[models.Device, Depends(current_device)]
CurrentAdminSession = Annotated[models.AdminSession, Depends(current_admin_session)]
