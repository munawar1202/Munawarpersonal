"""Post jobs: photos, videos and a caption the marketing agency (or the owner) sends Cody to post.

The server writes posts and their files and phones receive them by sync. Cody's answers
(posted, could not post) come back from the phone as `post_updates`.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select

from .. import models, schemas, storage
from ..access import CONTENT, POSTS, Viewer, needs
from ..deps import CurrentDevice, Db, utcnow
from ..reports import business_tz
from ..server_records import stamp
from .content import TRIP_KINDS, UPLOADED, _file_name

router = APIRouter(prefix="/admin/posts", tags=["Posts"])
phone_router = APIRouter(tags=["Phone"])

PostsViewer = Annotated[Viewer, Depends(needs(POSTS))]

PENDING = "pending"
DRAFT = "draft"
WAITING = "waiting"
MAX_FILES = 20
NOT_UPLOADED = "{count} file(s) have not finished uploading. Remove them or upload them again."


def _post_or_404(db: Db, post_id: uuid.UUID) -> models.Post:
    post = db.get(models.Post, post_id)
    if post is None or post.deleted_at is not None:
        raise HTTPException(404, "No such post.")
    return post


def _file_or_404(db: Db, post: models.Post, file_id: uuid.UUID) -> models.PostFile:
    row = db.get(models.PostFile, file_id)
    if row is None or row.deleted_at is not None or row.post_id != post.id:
        raise HTTPException(404, "No such file in this post.")
    return row


def _files(db: Db, post_ids: list[uuid.UUID]) -> list[models.PostFile]:
    return list(db.scalars(
        select(models.PostFile)
        .where(models.PostFile.post_id.in_(post_ids), models.PostFile.deleted_at.is_(None))
        .order_by(models.PostFile.position, models.PostFile.created_at)
    ))


def _new_row(model: type[models.Synced], **fields: Any) -> Any:
    row = model(id=uuid.uuid4(), created_at=utcnow(), **fields)
    stamp(row)
    return row


def _out(db: Db, posts: list[models.Post]) -> list[dict[str, Any]]:
    ids = [p.id for p in posts]
    files: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for row in _files(db, ids):
        uploaded = row.upload_status == UPLOADED
        files.setdefault(row.post_id, []).append({
            "id": row.id,
            "file_name": row.file_name,
            "content_type": row.content_type,
            "size_bytes": row.size_bytes,
            "from_trip": row.media_id is not None,
            "uploaded": uploaded,
            "url": storage.view_link(row.s3_key) if uploaded else None,
        })
    latest: dict[uuid.UUID, models.PostUpdate] = {}
    updates = db.scalars(
        select(models.PostUpdate)
        .where(models.PostUpdate.post_id.in_(ids), models.PostUpdate.deleted_at.is_(None))
        .order_by(models.PostUpdate.at)
    )
    for update in updates:
        latest[update.post_id] = update

    result = []
    for post in posts:
        answer = latest.get(post.id)
        result.append({
            "id": post.id,
            "caption": post.caption,
            "platforms": post.platforms,
            "post_by": post.post_by,
            "note": post.note,
            "created_by": post.created_by,
            "created_at": post.created_at,
            "sent_at": post.sent_at,
            "status": answer.status if answer else (WAITING if post.sent_at else DRAFT),
            "answer": {"link": answer.link, "note": answer.note, "at": answer.at} if answer else None,
            "files": files.get(post.id, []),
        })
    return result


def _trip_file(db: Db, media_id: uuid.UUID, post: models.Post, position: int, tz: Any) -> models.PostFile:
    media = db.get(models.Media, media_id)
    if media is None or media.deleted_at is not None or media.kind not in TRIP_KINDS or media.upload_status != UPLOADED:
        raise HTTPException(404, "One of the trip photos is gone or has not finished uploading.")
    trip = db.get(models.Charter, media.charter_id) if media.charter_id else None
    if trip is not None and trip.photo_consent is False:
        raise HTTPException(409, "The customer on that trip said no to posting their photos.")
    return _new_row(
        models.PostFile, post_id=post.id, position=position, media_id=media.id, file_name=_file_name(media, trip, tz),
        content_type=media.content_type, size_bytes=media.size_bytes, s3_key=media.s3_key, upload_status=UPLOADED,
    )


@router.get("", summary="Post jobs, newest first")
def list_posts(db: Db, viewer: PostsViewer) -> list[dict[str, Any]]:
    posts = db.scalars(
        select(models.Post).where(models.Post.deleted_at.is_(None)).order_by(models.Post.created_at.desc()).limit(200)
    ).all()
    return _out(db, list(posts))


@router.post("", status_code=201, summary="Start a post job; add files, then send it")
def create_post(body: schemas.PostIn, db: Db, viewer: PostsViewer) -> dict[str, Any]:
    if body.media_ids and not viewer.can(CONTENT):
        raise HTTPException(403, "Your login does not include trip photos and videos. Ask the owner.")
    post = _new_row(
        models.Post, caption=body.caption, platforms=list(dict.fromkeys(body.platforms)), post_by=body.post_by,
        note=body.note, created_by=viewer.user.name or viewer.user.email,
    )
    db.add(post)
    tz = business_tz(db)
    for position, media_id in enumerate(dict.fromkeys(body.media_ids)):
        db.add(_trip_file(db, media_id, post, position, tz))
    db.commit()
    return _out(db, [post])[0]


@router.put("/{post_id}", summary="Change a post job's caption, platforms, date or note")
def change_post(post_id: uuid.UUID, body: schemas.PostChangeIn, db: Db, viewer: PostsViewer) -> dict[str, Any]:
    post = _post_or_404(db, post_id)
    post.caption, post.platforms, post.post_by, post.note = body.caption, list(dict.fromkeys(body.platforms)), body.post_by, body.note
    stamp(post)
    db.commit()
    return _out(db, [post])[0]


@router.delete("/{post_id}", status_code=204, summary="Remove a post job, from the phone too")
def delete_post(post_id: uuid.UUID, db: Db, viewer: PostsViewer) -> Response:
    post = _post_or_404(db, post_id)
    now = utcnow()
    for row in [post, *_files(db, [post.id])]:
        row.deleted_at = now
        stamp(row)
    db.commit()
    return Response(status_code=204)


@router.post("/{post_id}/files", status_code=201, summary="Add a file to a post job; returns a link to upload it to")
def add_file(post_id: uuid.UUID, body: schemas.PostFileIn, db: Db, viewer: PostsViewer) -> dict[str, Any]:
    post = _post_or_404(db, post_id)
    existing = _files(db, [post.id])
    if len(existing) >= MAX_FILES:
        raise HTTPException(409, f"A post can have at most {MAX_FILES} files.")
    row = _new_row(
        models.PostFile, post_id=post.id, position=max((f.position for f in existing), default=-1) + 1,
        file_name=body.file_name, content_type=body.content_type, size_bytes=body.size_bytes, upload_status=PENDING,
    )
    db.add(row)
    db.commit()
    return {
        "id": row.id,
        "url": storage.upload_link(storage.post_file_key(post.id, row.id)),
        "method": "PUT",
        "expires_in": storage.UPLOAD_LINK_SECONDS,
    }


@router.post("/{post_id}/files/{file_id}/complete", summary="Confirm a file arrived")
def complete_file(post_id: uuid.UUID, file_id: uuid.UUID, db: Db, viewer: PostsViewer) -> dict[str, str]:
    post = _post_or_404(db, post_id)
    row = _file_or_404(db, post, file_id)
    if row.upload_status != UPLOADED:
        key = storage.post_file_key(post.id, row.id)
        size = storage.stored_size(key)
        if size is None:
            raise HTTPException(409, "Nothing has been uploaded for this file yet.")
        if size != row.size_bytes:
            raise HTTPException(409, "The uploaded file is not complete. Upload it again.")
        row.s3_key, row.upload_status = key, UPLOADED
        stamp(row)
    db.commit()
    return {"upload_status": UPLOADED}


@router.delete("/{post_id}/files/{file_id}", status_code=204, summary="Take a file out of a post job")
def remove_file(post_id: uuid.UUID, file_id: uuid.UUID, db: Db, viewer: PostsViewer) -> Response:
    row = _file_or_404(db, _post_or_404(db, post_id), file_id)
    row.deleted_at = utcnow()
    stamp(row)
    db.commit()
    return Response(status_code=204)


@router.post("/{post_id}/send", summary="Send a post job to Cody's phone")
def send_post(post_id: uuid.UUID, db: Db, viewer: PostsViewer) -> dict[str, Any]:
    post = _post_or_404(db, post_id)
    files = _files(db, [post.id])
    if not files:
        raise HTTPException(409, "Add at least one photo or video first.")
    waiting = [f for f in files if f.upload_status != UPLOADED]
    if waiting:
        raise HTTPException(409, NOT_UPLOADED.format(count=len(waiting)))
    if post.sent_at is None:
        post.sent_at = utcnow()
        stamp(post)
    db.commit()
    return _out(db, [post])[0]


@router.get("/{post_id}/files/{file_id}/download", summary="A short-lived link that downloads one file of a post job")
def download_file(post_id: uuid.UUID, file_id: uuid.UUID, db: Db, viewer: PostsViewer) -> dict[str, Any]:
    row = _file_or_404(db, _post_or_404(db, post_id), file_id)
    if row.upload_status != UPLOADED:
        raise HTTPException(404, "That file has not finished uploading.")
    return {"url": storage.view_link(row.s3_key, download_as=row.file_name), "file_name": row.file_name}


@phone_router.post("/post-files/{file_id}/download-url", summary="A short-lived link for the phone to download one post file")
def phone_download_url(file_id: uuid.UUID, db: Db, device: CurrentDevice) -> dict[str, Any]:
    row = db.get(models.PostFile, file_id)
    post = db.get(models.Post, row.post_id) if row else None
    if row is None or row.deleted_at is not None or row.upload_status != UPLOADED or post is None or post.deleted_at is not None or post.sent_at is None:
        raise HTTPException(404, "No such file. Sync and try again.")
    db.commit()
    return {"url": storage.view_link(row.s3_key), "expires_in": storage.VIEW_LINK_SECONDS}
