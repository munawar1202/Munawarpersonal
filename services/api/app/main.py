import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import storage, wix_sync
from .config import settings
from .db import engine
from .routers import admin, content, devices, owner_records, people, reports, tasks, wix

log = logging.getLogger("capt_cody.api")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Checks the Wix website for bookings in the background, if a Wix key is set.
    wix_sync.start_background_checks()
    yield


app = FastAPI(
    title="Capt Cody API",
    docs_url="/docs" if settings.api_docs else None,
    redoc_url=None,
    openapi_url="/openapi.json" if settings.api_docs else None,
    lifespan=lifespan,
)
app.include_router(devices.router)
app.include_router(admin.router)
app.include_router(reports.router)
app.include_router(owner_records.router)
app.include_router(wix.router)
app.include_router(content.router)
app.include_router(people.router)
app.include_router(tasks.router)
app.include_router(tasks.types_router)
app.include_router(tasks.phone_router)

# The back office is a separate web page, so the browser needs permission to call this server from it.
# Only the listed addresses get it; sessions travel in a header, never in cookies.
if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[origin.strip() for origin in settings.cors_origins.split(",")],
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Content-Disposition"],
    )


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
