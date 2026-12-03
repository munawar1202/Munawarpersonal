import uuid

import pyotp
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models, security

MIN_PASSWORD_LENGTH = 12


class AdminUserError(ValueError):
    pass


def create_admin(db: Session, email: str, password: str, *, authenticator: bool = False) -> str | None:
    """Create a back office user. With an authenticator, return the secret to load into the app."""
    email = email.strip().lower()
    if len(password) < MIN_PASSWORD_LENGTH:
        raise AdminUserError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    if db.scalar(select(models.AdminUser).where(models.AdminUser.email == email)) is not None:
        raise AdminUserError(f"An admin with email {email} already exists.")

    secret = pyotp.random_base32() if authenticator else None
    db.add(
        models.AdminUser(
            id=uuid.uuid4(), email=email, password_hash=security.hash_password(password), totp_secret=secret
        )
    )
    db.commit()
    return secret
