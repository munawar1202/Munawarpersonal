"""Tasks for Cody: text and files the owner, the agency or Cody himself puts on his list.

A task of a social type also has a caption and the apps to post it on. Phones receive tasks by sync
and send back answers (`post_updates`) and Cody's own tasks. Why the tables say "posts": see `models.Task`.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select

from .. import models, schemas, storage
from ..access import CONTENT, TASKS, Owner, Viewer, needs
from ..deps import CurrentDevice, Db, utcnow
from ..reports import business_tz
from ..server_records import stamp
from .content import TRIP_KINDS, UPLOADED, _file_name

router = APIRouter(prefix="/admin/tasks", tags=["Tasks"])
types_router = APIRouter(prefix="/admin/task-types", tags=["Tasks"])
phone_router = APIRouter(tags=["Phone"])

TasksViewer = Annotated[Viewer, Depends(needs(TASKS))]

PENDING = "pending"
DRAFT = "draft"
WAITING = "waiting"
MADE_IN_OFFICE = "back_office"
MAX_FILES = 20
SAME_NAME = "There is already a task type with that name."
NOT_UPLOADED = "{count} file(s) have not finished uploading. Remove them or upload them again."


def _task_or_404(db: Db, task_id: uuid.UUID) -> models.Task:
    task = db.get(models.Task, task_id)
    if task is None or task.deleted_at is not None:
        raise HTTPException(404, "No such task.")
    return task


def _file_or_404(db: Db, task: models.Task, file_id: uuid.UUID) -> models.TaskFile:
    row = db.get(models.TaskFile, file_id)
    if row is None or row.deleted_at is not None or row.post_id != task.id:
        raise HTTPException(404, "No such file in this task.")
    return row


def _files(db: Db, task_ids: list[uuid.UUID]) -> list[models.TaskFile]:
    return list(db.scalars(
        select(models.TaskFile)
        .where(models.TaskFile.post_id.in_(task_ids), models.TaskFile.deleted_at.is_(None))
        .order_by(models.TaskFile.position, models.TaskFile.created_at)
    ))


def _new_row(model: type[models.Synced], **fields: Any) -> Any:
    row = model(id=uuid.uuid4(), created_at=utcnow(), **fields)
    stamp(row)
    return row


def _type_or_404(db: Db, type_id: uuid.UUID) -> models.TaskType:
    kind = db.get(models.TaskType, type_id)
    if kind is None or kind.deleted_at is not None:
        raise HTTPException(404, "No such task type.")
    return kind


def _fields(db: Db, body: schemas.TaskChangeIn) -> dict[str, Any]:
    """What the form sets. Caption and platforms only mean something for a social type."""
    social = _type_or_404(db, body.type_id).social
    if social and not body.platforms:
        raise HTTPException(422, "Choose at least one place to post.")
    return {
        "title": body.title, "type_id": body.type_id, "note": body.note, "post_by": body.post_by,
        "caption": body.caption if social else "", "platforms": list(dict.fromkeys(body.platforms)) if social else [],
    }


def _out(db: Db, tasks: list[models.Task]) -> list[dict[str, Any]]:
    ids = [p.id for p in tasks]
    files: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for row in _files(db, ids):
        uploaded = row.upload_status == UPLOADED
        files.setdefault(row.post_id, []).append({
            "id": row.id,
            "file_name": row.file_name,
            "content_type": row.content_type,
            "size_bytes": row.size_bytes,
            "uploaded": uploaded,
            "url": storage.view_link(row.s3_key, named=row.file_name) if uploaded else None,
        })
    latest: dict[uuid.UUID, models.TaskUpdate] = {}
    updates = db.scalars(
        select(models.TaskUpdate)
        .where(models.TaskUpdate.post_id.in_(ids), models.TaskUpdate.deleted_at.is_(None))
        .order_by(models.TaskUpdate.at)
    )
    for update in updates:
        latest[update.post_id] = update

    types = {t.id: t for t in db.scalars(select(models.TaskType))}
    result = []
    for task in tasks:
        answer, kind = latest.get(task.id), types.get(task.type_id)
        result.append({
            "id": task.id,
            "title": task.title,
            "type": {"id": task.type_id, "name": kind.name if kind else "", "social": bool(kind and kind.social)},
            "origin": task.origin,
            "caption": task.caption,
            "platforms": task.platforms,
            "post_by": task.post_by,
            "note": task.note,
            "created_by": task.created_by,
            "created_at": task.created_at,
            "updated_at": task.updated_at,
            "sent_at": task.sent_at,
            "status": answer.status if answer else (WAITING if task.sent_at else DRAFT),
            "answer": {"link": answer.link, "note": answer.note, "at": answer.at} if answer else None,
            "files": files.get(task.id, []),
        })
    return result


def _trip_file(db: Db, media_id: uuid.UUID, task: models.Task, position: int, tz: Any) -> models.TaskFile:
    media = db.get(models.Media, media_id)
    if media is None or media.deleted_at is not None or media.kind not in TRIP_KINDS or media.upload_status != UPLOADED:
        raise HTTPException(404, "One of the trip photos is gone or has not finished uploading.")
    trip = db.get(models.Charter, media.charter_id) if media.charter_id else None
    if trip is not None and trip.photo_consent is False:
        raise HTTPException(409, "The customer on that trip said no to posting their photos.")
    return _new_row(
        models.TaskFile, post_id=task.id, position=position, media_id=media.id, file_name=_file_name(media, trip, tz),
        content_type=media.content_type, size_bytes=media.size_bytes, s3_key=media.s3_key, upload_status=UPLOADED,
    )


@router.get("", summary="Tasks, newest first")
def list_tasks(db: Db, viewer: TasksViewer) -> list[dict[str, Any]]:
    tasks = db.scalars(
        select(models.Task).where(models.Task.deleted_at.is_(None)).order_by(models.Task.created_at.desc()).limit(200)
    ).all()
    return _out(db, list(tasks))


@router.post("", status_code=201, summary="Start a task; add files, then send it")
def create_task(body: schemas.TaskNewIn, db: Db, viewer: TasksViewer) -> dict[str, Any]:
    if body.media_ids and not viewer.can(CONTENT):
        raise HTTPException(403, "Your login does not include trip photos and videos. Ask the owner.")
    task = _new_row(
        models.Task, **_fields(db, body), origin=MADE_IN_OFFICE, created_by=viewer.user.name or viewer.user.email,
    )
    db.add(task)
    tz = business_tz(db)
    for position, media_id in enumerate(dict.fromkeys(body.media_ids)):
        db.add(_trip_file(db, media_id, task, position, tz))
    db.commit()
    return _out(db, [task])[0]


@router.put("/{task_id}", summary="Change a task's words, type, date or platforms")
def change_task(task_id: uuid.UUID, body: schemas.TaskChangeIn, db: Db, viewer: TasksViewer) -> dict[str, Any]:
    task = _task_or_404(db, task_id)
    for field, value in _fields(db, body).items():
        setattr(task, field, value)
    stamp(task)
    db.commit()
    return _out(db, [task])[0]


@router.delete("/{task_id}", status_code=204, summary="Remove a task, from the phone too")
def delete_task(task_id: uuid.UUID, db: Db, viewer: TasksViewer) -> Response:
    task = _task_or_404(db, task_id)
    now = utcnow()
    for row in [task, *_files(db, [task.id])]:
        row.deleted_at = now
        stamp(row)
    db.commit()
    return Response(status_code=204)


@router.post("/{task_id}/files", status_code=201, summary="Add a file to a task; returns a link to upload it to")
def add_file(task_id: uuid.UUID, body: schemas.TaskUploadIn, db: Db, viewer: TasksViewer) -> dict[str, Any]:
    task = _task_or_404(db, task_id)
    existing = _files(db, [task.id])
    if len(existing) >= MAX_FILES:
        raise HTTPException(409, f"A task can have at most {MAX_FILES} files.")
    row = _new_row(
        models.TaskFile, post_id=task.id, position=max((f.position for f in existing), default=-1) + 1,
        file_name=body.file_name, content_type=body.content_type, size_bytes=body.size_bytes, upload_status=PENDING,
    )
    db.add(row)
    db.commit()
    return {
        "id": row.id,
        "url": storage.upload_link(storage.task_file_key(task.id, row.id)),
        "method": "PUT",
        "expires_in": storage.UPLOAD_LINK_SECONDS,
    }


@router.post("/{task_id}/files/{file_id}/complete", summary="Confirm a file arrived")
def complete_file(task_id: uuid.UUID, file_id: uuid.UUID, db: Db, viewer: TasksViewer) -> dict[str, str]:
    task = _task_or_404(db, task_id)
    row = _file_or_404(db, task, file_id)
    if row.upload_status != UPLOADED:
        key = storage.task_file_key(task.id, row.id)
        size = storage.stored_size(key)
        if size is None:
            raise HTTPException(409, "Nothing has been uploaded for this file yet.")
        if size != row.size_bytes:
            raise HTTPException(409, "The uploaded file is not complete. Upload it again.")
        row.s3_key, row.upload_status = key, UPLOADED
        stamp(row)
    db.commit()
    return {"upload_status": UPLOADED}


@router.delete("/{task_id}/files/{file_id}", status_code=204, summary="Take a file out of a task")
def remove_file(task_id: uuid.UUID, file_id: uuid.UUID, db: Db, viewer: TasksViewer) -> Response:
    row = _file_or_404(db, _task_or_404(db, task_id), file_id)
    row.deleted_at = utcnow()
    stamp(row)
    db.commit()
    return Response(status_code=204)


@router.post("/{task_id}/send", summary="Send a task to Cody's phone")
def send_task(task_id: uuid.UUID, db: Db, viewer: TasksViewer) -> dict[str, Any]:
    task = _task_or_404(db, task_id)
    files = _files(db, [task.id])
    if not files and _type_or_404(db, task.type_id).social:
        raise HTTPException(409, "Add at least one photo or video first.")
    waiting = [f for f in files if f.upload_status != UPLOADED]
    if waiting:
        raise HTTPException(409, NOT_UPLOADED.format(count=len(waiting)))
    if task.sent_at is None:
        task.sent_at = utcnow()
        stamp(task)
    db.commit()
    return _out(db, [task])[0]


@router.get("/{task_id}/files/{file_id}/download", summary="A short-lived link that downloads one file of a task")
def download_file(task_id: uuid.UUID, file_id: uuid.UUID, db: Db, viewer: TasksViewer) -> dict[str, Any]:
    row = _file_or_404(db, _task_or_404(db, task_id), file_id)
    if row.upload_status != UPLOADED:
        raise HTTPException(404, "That file has not finished uploading.")
    return {"url": storage.view_link(row.s3_key, download_as=row.file_name), "file_name": row.file_name}


@phone_router.post("/post-files/{file_id}/download-url", summary="A short-lived link for the phone to download one task file")
def phone_download_url(file_id: uuid.UUID, db: Db, device: CurrentDevice) -> dict[str, Any]:
    row = db.get(models.TaskFile, file_id)
    task = db.get(models.Task, row.post_id) if row else None
    if row is None or row.deleted_at is not None or row.upload_status != UPLOADED or task is None or task.deleted_at is not None or task.sent_at is None:
        raise HTTPException(404, "No such file. Sync and try again.")
    db.commit()
    return {"url": storage.view_link(row.s3_key, named=row.file_name), "expires_in": storage.VIEW_LINK_SECONDS}


def _type_out(kind: models.TaskType) -> dict[str, Any]:
    return {"id": kind.id, "name": kind.name, "social": kind.social, "hidden": kind.hidden}


def _check_name(db: Db, name: str, own_id: uuid.UUID | None = None) -> None:
    same = select(models.TaskType.id).where(
        func.lower(models.TaskType.name) == name.lower(), models.TaskType.deleted_at.is_(None), models.TaskType.id != own_id
    )
    if db.scalar(same.limit(1)):
        raise HTTPException(409, SAME_NAME)


@types_router.get("", summary="Task types, hidden ones included")
def list_types(db: Db, viewer: TasksViewer) -> list[dict[str, Any]]:
    kinds = db.scalars(select(models.TaskType).where(models.TaskType.deleted_at.is_(None)).order_by(models.TaskType.created_at, models.TaskType.name))
    return [_type_out(kind) for kind in kinds]


@types_router.post("", status_code=201, summary="Add a task type")
def add_type(body: schemas.TaskTypeNewIn, db: Db, viewer: TasksViewer) -> dict[str, Any]:
    _check_name(db, body.name)
    kind = _new_row(models.TaskType, name=body.name, social=False, hidden=False)
    db.add(kind)
    db.commit()
    return _type_out(kind)


@types_router.put("/{type_id}", summary="Rename, hide or show a task type")
def change_type(type_id: uuid.UUID, body: schemas.TaskTypeChangeIn, db: Db, owner: Owner) -> dict[str, Any]:
    kind = _type_or_404(db, type_id)
    _check_name(db, body.name, kind.id)
    kind.name, kind.hidden = body.name, body.hidden
    stamp(kind)
    db.commit()
    return _type_out(kind)
