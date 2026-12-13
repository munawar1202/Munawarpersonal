"""Tests run against a real PostgreSQL database (a separate `_test` one) and the real storage service."""

import os
import uuid
from datetime import datetime, timedelta, timezone

import pyotp
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

_dev_url = make_url(os.environ["DATABASE_URL"])
_test_url = _dev_url.set(database=f"{_dev_url.database}_test")
# Must happen before anything imports app.config.
os.environ["DATABASE_URL"] = _test_url.render_as_string(hide_password=False)
# Tests run inside the container network, so links must use the internal storage address.
os.environ.pop("S3_PUBLIC_ENDPOINT_URL", None)
# Tests never reach the real Wix site, even when the laptop has a key set.
os.environ.pop("WIX_API_KEY", None)
os.environ.pop("WIX_SITE_ID", None)

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import models, security  # noqa: E402
from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.settings_defaults import DEFAULT_SETTINGS  # noqa: E402

ADMIN_EMAIL = "owner@example.test"
ADMIN_PASSWORD = "correct horse battery staple"


@pytest.fixture(scope="session", autouse=True)
def _database():
    admin_engine = create_engine(_dev_url, isolation_level="AUTOCOMMIT")
    with admin_engine.connect() as connection:
        connection.execute(text(f'DROP DATABASE IF EXISTS "{_test_url.database}" WITH (FORCE)'))
        connection.execute(text(f'CREATE DATABASE "{_test_url.database}"'))
    admin_engine.dispose()
    # Building the schema through the real migrations means the migrations are tested too.
    command.upgrade(Config("alembic.ini"), "head")
    # The migrations also fill in the starting task types; every test begins with them.
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE starting_task_types AS SELECT * FROM task_types"))
    yield
    engine.dispose()


@pytest.fixture(autouse=True)
def _clean_tables(_database):
    tables = [t.name for t in models.Base.metadata.sorted_tables if t.name != "settings"]
    with engine.begin() as connection:
        connection.execute(text(f"TRUNCATE {', '.join(tables)} RESTART IDENTITY CASCADE"))
        connection.execute(text("INSERT INTO task_types SELECT * FROM starting_task_types"))
    with SessionLocal() as db:
        settings_row = db.get(models.Settings, 1)
        settings_row.data = dict(DEFAULT_SETTINGS)
        db.commit()


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


def totp_code(secret: str, *, steps_from_now: int = 0) -> str:
    return pyotp.TOTP(secret).at(datetime.now(timezone.utc) + timedelta(seconds=30 * steps_from_now))


@pytest.fixture
def admin_user(db):
    user = models.AdminUser(
        id=uuid.uuid4(),
        email=ADMIN_EMAIL,
        password_hash=security.hash_password(ADMIN_PASSWORD),
        totp_secret=pyotp.random_base32(),
    )
    db.add(user)
    db.commit()
    return user


@pytest.fixture
def admin_headers(client, admin_user):
    response = client.post(
        "/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD, "totp": totp_code(admin_user.totp_secret)},
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


@pytest.fixture
def device_headers(client, admin_headers):
    login = {"username": "test-captain", "password": "test-captain-password"}
    assert client.post("/admin/phone-users", json=login, headers=admin_headers).status_code == 201
    response = client.post("/devices/login", json=login | {"device_name": "Cody's iPhone"})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['device_token']}"}


def now_iso(offset_seconds: int = 0) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=offset_seconds)).isoformat()


def synced(**fields) -> dict:
    """A phone-side record: client-made id and timestamps plus the given fields."""
    stamp = now_iso()
    return {"id": str(uuid.uuid4()), "created_at": stamp, "updated_at": stamp, "deleted_at": None, **fields}
