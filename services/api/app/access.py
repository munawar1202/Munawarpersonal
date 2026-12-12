"""Who may see what in the back office.

The owner sees and changes everything. Everyone else is a member: they only see the areas the owner
ticked for them, and change nothing, except tasks for Cody when "posts" is ticked. The server enforces
this on every request; hiding a menu item in the back office is only a convenience.
"""

from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, HTTPException

from . import models
from .deps import CurrentAdminSession, Db

OWNER = "owner"
MEMBER = "member"

CALENDAR = "calendar"
CHARTERS = "charters"
CUSTOMERS = "customers"
MONEY = "money"
EXPENSES = "expenses"
CONTENT = "content"
# Saved as "posts" on every login since tasks were only social media posts.
TASKS = "posts"
PERMISSIONS = (CALENDAR, CHARTERS, CUSTOMERS, MONEY, EXPENSES, CONTENT, TASKS)

# Which area each kind of private photo belongs to.
MEDIA_AREAS = {
    "receipt": EXPENSES,
    "estimate": EXPENSES,
    "refund_proof": MONEY,
    "engine_photo": CHARTERS,
    "signature": CHARTERS,
    "trip_photo": CONTENT,
    "trip_video": CONTENT,
    "task_file": TASKS,
}

_CUSTOMER_TEXT = {"customer_name", "signer_name"}
_HIDDEN = {"customer": None}

NOT_ALLOWED = "Your login does not include this part of the back office. Ask the owner."


@dataclass(frozen=True)
class Viewer:
    user: models.AdminUser

    @property
    def is_owner(self) -> bool:
        return self.user.role == OWNER

    def can(self, permission: str) -> bool:
        return self.is_owner or permission in (self.user.permissions or [])

    def shape(self, data: Any) -> Any:
        """Blanks out customer details and money the viewer may not see, anywhere in a report."""
        hide_customers, hide_money = not self.can(CUSTOMERS), not self.can(MONEY)
        if not (hide_customers or hide_money):
            return data

        def walk(value: Any) -> Any:
            if isinstance(value, list):
                return [walk(item) for item in value]
            if not isinstance(value, dict):
                return value
            shaped = {}
            for key, item in value.items():
                if hide_customers and key in _CUSTOMER_TEXT:
                    shaped[key] = ""
                elif hide_customers and key in _HIDDEN:
                    shaped[key] = _HIDDEN[key]
                elif hide_money and key.endswith("_cents"):
                    shaped[key] = None
                elif hide_money and key == "payments":
                    shaped[key] = []
                else:
                    shaped[key] = walk(item)
            return shaped

        return walk(data)


def current_viewer(db: Db, session: CurrentAdminSession) -> Viewer:
    user = db.get(models.AdminUser, session.admin_user_id)
    if user is None or user.disabled_at is not None:
        raise HTTPException(401, "Not authorized", headers={"WWW-Authenticate": "Bearer"})
    return Viewer(user)


CurrentViewer = Annotated[Viewer, Depends(current_viewer)]


def owner_only(viewer: CurrentViewer) -> Viewer:
    if not viewer.is_owner:
        raise HTTPException(403, NOT_ALLOWED)
    return viewer


def needs(*permissions: str):
    """A dependency that lets the request through only if the viewer has every one of these areas."""

    def check(viewer: CurrentViewer) -> Viewer:
        if not all(viewer.can(p) for p in permissions):
            raise HTTPException(403, NOT_ALLOWED)
        return viewer

    return check


Owner = Annotated[Viewer, Depends(owner_only)]
