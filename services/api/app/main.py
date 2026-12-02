import logging

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import storage
from .db import engine
from .routers import admin, devices

log = logging.getLogger("capt_cody.api")

app = FastAPI(title="Capt Cody API")
app.include_router(devices.router)
app.include_router(admin.router)


def ping_database() -> None:
    with engine.connect() as connection:
        connection.execute(text("select 1"))


def ping_storage() -> None:
    storage.ping()


def _check(name: str, ping) -> str:
    try:
        ping()
        return "ok"
    except Exception:
        log.exception("health check failed: %s", name)
        return "down"


@app.get("/health", tags=["Status"], summary="Is the server, its database and its storage working?")
def health() -> JSONResponse:
    checks = {
        "database": _check("database", lambda: ping_database()),
        "storage": _check("storage", lambda: ping_storage()),
    }
    healthy = all(result == "ok" for result in checks.values())
    return JSONResponse(
        {"status": "ok" if healthy else "degraded", **checks},
        status_code=200 if healthy else 503,
    )
