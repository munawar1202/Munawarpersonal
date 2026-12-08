"""Back office logins for people other than the owner, and what each of them may see."""

import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import delete, func, select

from .. import models, schemas, security
from ..access import MEMBER, PERMISSIONS, CurrentViewer, Owner
from ..deps import CurrentAdminSession, Db, utcnow

router = APIRouter(prefix="/admin", tags=["People and permissions"])


def _out(db: Db, user: models.AdminUser) -> schemas.PersonOut:
    last = db.scalar(select(func.max(models.AdminSession.created_at)).where(models.AdminSession.admin_user_id == user.id))
    return schemas.PersonOut(
        id=user.id, email=user.email, name=user.name, role=user.role, permissions=user.permissions or [],
        active=user.disabled_at is None, created_at=user.created_at, last_signed_in_at=last,
    )


def _member_or_404(db: Db, person_id: uuid.UUID) -> models.AdminUser:
    user = db.get(models.AdminUser, person_id)
    if user is None:
        raise HTTPException(404, "No such person.")
    if user.role != MEMBER:
        raise HTTPException(409, "The owner's login cannot be changed here.")
    return user


def _sign_out(db: Db, user: models.AdminUser) -> None:
    db.execute(delete(models.AdminSession).where(models.AdminSession.admin_user_id == user.id))


def _ordered(permissions: list[str]) -> list[str]:
    return [p for p in PERMISSIONS if p in permissions]


@router.get("/people", response_model=list[schemas.PersonOut], summary="Everyone who can sign in to the back office")
def list_people(db: Db, owner: Owner) -> Any:
    users = db.scalars(select(models.AdminUser).order_by(models.AdminUser.created_at))
    return [_out(db, user) for user in users]


@router.post("/people", status_code=201, response_model=schemas.PersonOut, summary="Add a login that sees only the areas ticked")
def add_person(body: schemas.PersonIn, db: Db, owner: Owner) -> Any:
    if db.scalar(select(models.AdminUser).where(models.AdminUser.email == body.email)) is not None:
        raise HTTPException(409, "Someone already signs in with that email.")
    user = models.AdminUser(
        id=uuid.uuid4(), email=body.email, name=body.name, password_hash=security.hash_password(body.password),
        role=MEMBER, permissions=_ordered(body.permissions), created_at=utcnow(),
    )
    db.add(user)
    db.commit()
    return _out(db, user)


@router.put("/people/{person_id}", response_model=schemas.PersonOut, summary="Change a person's name or what they can see")
def change_person(person_id: uuid.UUID, body: schemas.PersonChangeIn, db: Db, owner: Owner) -> Any:
    user = _member_or_404(db, person_id)
    user.name, user.permissions = body.name, _ordered(body.permissions)
    db.commit()
    return _out(db, user)


@router.post("/people/{person_id}/password", response_model=schemas.PersonOut, summary="Set a new password; they are signed out")
def reset_password(person_id: uuid.UUID, body: schemas.AdminPasswordIn, db: Db, owner: Owner) -> Any:
    user = _member_or_404(db, person_id)
    user.password_hash, user.failed_logins, user.locked_until = security.hash_password(body.password), 0, None
    _sign_out(db, user)
    db.commit()
    return _out(db, user)


@router.post("/people/{person_id}/disable", response_model=schemas.PersonOut, summary="Switch a login off and sign it out")
def disable_person(person_id: uuid.UUID, db: Db, owner: Owner) -> Any:
    user = _member_or_404(db, person_id)
    user.disabled_at = user.disabled_at or utcnow()
    _sign_out(db, user)
    db.commit()
    return _out(db, user)


@router.post("/people/{person_id}/enable", response_model=schemas.PersonOut, summary="Switch a login back on")
def enable_person(person_id: uuid.UUID, db: Db, owner: Owner) -> Any:
    user = _member_or_404(db, person_id)
    user.disabled_at = None
    db.commit()
    return _out(db, user)


@router.post("/me/password", status_code=204, summary="Change your own password; your other sessions are signed out")
def change_own_password(body: schemas.OwnPasswordIn, db: Db, viewer: CurrentViewer, session: CurrentAdminSession) -> Response:
    user = viewer.user
    if not security.verify_password(user.password_hash, body.current_password):
        raise HTTPException(400, "Your current password is not right.")
    user.password_hash = security.hash_password(body.new_password)
    db.execute(
        delete(models.AdminSession).where(models.AdminSession.admin_user_id == user.id, models.AdminSession.id != session.id)
    )
    db.commit()
    return Response(status_code=204)
