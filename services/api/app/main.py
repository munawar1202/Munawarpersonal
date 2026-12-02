import logging

import boto3
from botocore.config import Config
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import create_engine, text

from .config import settings

log = logging.getLogger("capt_cody.api")

engine = create_engine(settings.database_url, pool_pre_ping=True)
# boto3 still signs presigned URLs the old (v2) way by default; S3-compatible stores reject that.
s3 = boto3.client(
    "s3",
    endpoint_url=settings.s3_endpoint_url,
    config=Config(signature_version="s3v4"),
)

app = FastAPI(title="Capt Cody API")


def ping_database() -> None:
    with engine.connect() as connection:
        connection.execute(text("select 1"))


def ping_storage() -> None:
    s3.head_bucket(Bucket=settings.s3_bucket)


def _check(name: str, ping) -> str:
    try:
        ping()
        return "ok"
    except Exception:
        log.exception("health check failed: %s", name)
        return "down"


@app.get("/health")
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
