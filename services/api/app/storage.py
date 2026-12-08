import hashlib
import uuid

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from .config import settings

UPLOAD_LINK_SECONDS = 15 * 60
VIEW_LINK_SECONDS = 5 * 60
MAX_PHOTO_BYTES = 15 * 1024 * 1024
# About four minutes of 1080p video; the phone stops recording at one minute.
MAX_VIDEO_BYTES = 500 * 1024 * 1024


def max_bytes(content_type: str) -> int:
    return MAX_VIDEO_BYTES if content_type.startswith("video/") else MAX_PHOTO_BYTES

# boto3 still signs presigned URLs the old (v2) way by default; S3-compatible stores reject that.
_config = Config(signature_version="s3v4")
s3 = boto3.client("s3", endpoint_url=settings.s3_endpoint_url, config=_config)
# Links handed to phones and browsers must carry the address *they* use to reach storage.
_link_signer = boto3.client(
    "s3", endpoint_url=settings.s3_public_endpoint_url or settings.s3_endpoint_url, config=_config
)


def media_key(media_id: uuid.UUID) -> str:
    return f"media/{media_id}"


def post_file_key(post_id: uuid.UUID, file_id: uuid.UUID) -> str:
    return f"posts/{post_id}/{file_id}"


def ping() -> None:
    s3.head_bucket(Bucket=settings.s3_bucket)


def upload_link(key: str) -> str:
    return _link_signer.generate_presigned_url(
        "put_object", Params={"Bucket": settings.s3_bucket, "Key": key}, ExpiresIn=UPLOAD_LINK_SECONDS
    )


def view_link(key: str, download_as: str | None = None) -> str:
    params = {"Bucket": settings.s3_bucket, "Key": key}
    if download_as:
        params["ResponseContentDisposition"] = f'attachment; filename="{download_as}"'
    return _link_signer.generate_presigned_url("get_object", Params=params, ExpiresIn=VIEW_LINK_SECONDS)


def stored_fingerprint(key: str, limit: int) -> tuple[int, str] | None:
    """Size and SHA-256 of what is actually in storage, or None if nothing is there."""
    try:
        body = s3.get_object(Bucket=settings.s3_bucket, Key=key)["Body"]
    except ClientError as error:
        if error.response["Error"]["Code"] in ("NoSuchKey", "404"):
            return None
        raise
    digest, size = hashlib.sha256(), 0
    for chunk in body.iter_chunks(1024 * 1024):
        size += len(chunk)
        if size > limit:
            break
        digest.update(chunk)
    return size, digest.hexdigest()


def stored_size(key: str) -> int | None:
    """Size of what is in storage, or None if nothing is there. For uploads from a browser, which sends no checksum."""
    try:
        return s3.head_object(Bucket=settings.s3_bucket, Key=key)["ContentLength"]
    except ClientError as error:
        if error.response["Error"]["Code"] in ("NoSuchKey", "404", "NotFound"):
            return None
        raise


def allow_browser_uploads(origins: list[str]) -> None:
    """Lets the back office, at these web addresses, upload post files straight to storage. Run once per bucket."""
    rule = {"AllowedOrigins": origins, "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600}
    s3.put_bucket_cors(Bucket=settings.s3_bucket, CORSConfiguration={"CORSRules": [rule]})
