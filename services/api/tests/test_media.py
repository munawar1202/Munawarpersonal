import hashlib
import uuid

import httpx

from tests.conftest import synced

PHOTO = b"\xff\xd8\xff\xe0 pretend this is a jpeg " * 50


def a_media_record(content: bytes = PHOTO, **overrides):
    return (
        synced(
            kind="receipt",
            content_type="image/jpeg",
            size_bytes=len(content),
            sha256=hashlib.sha256(content).hexdigest(),
        )
        | overrides
    )


def register(client, headers, record):
    response = client.post("/sync/push", json={"changes": {"media": [record]}}, headers=headers)
    assert response.json()["rejected"] == [], response.text


def upload(client, headers, record, content: bytes = PHOTO):
    link = client.post(f"/media/{record['id']}/upload-url", headers=headers)
    assert link.status_code == 200, link.text
    assert httpx.put(link.json()["url"], content=content).status_code == 200
    return client.post(f"/media/{record['id']}/complete", headers=headers)


def stored(client, headers, media_id):
    rows = client.get("/sync/pull", headers=headers).json()["changes"]["media"]
    return next(r for r in rows if r["id"] == media_id)


def test_a_photo_uploads_through_a_signed_link_and_is_confirmed(client, device_headers):
    record = a_media_record()
    register(client, device_headers, record)

    response = upload(client, device_headers, record)

    assert response.status_code == 200
    assert stored(client, device_headers, record["id"])["upload_status"] == "uploaded"


def test_a_photo_is_pending_until_its_upload_is_confirmed(client, device_headers):
    record = a_media_record()
    register(client, device_headers, record)

    assert stored(client, device_headers, record["id"])["upload_status"] == "pending"


def test_a_photo_that_arrives_damaged_is_not_confirmed(client, device_headers):
    record = a_media_record()
    register(client, device_headers, record)

    response = upload(client, device_headers, record, content=PHOTO[:-10] + b"corrupted!")

    assert response.status_code == 409
    assert stored(client, device_headers, record["id"])["upload_status"] == "pending"


def test_confirming_before_uploading_fails(client, device_headers):
    record = a_media_record()
    register(client, device_headers, record)

    assert client.post(f"/media/{record['id']}/complete", headers=device_headers).status_code == 409


def test_confirming_twice_is_harmless(client, device_headers):
    record = a_media_record()
    register(client, device_headers, record)
    upload(client, device_headers, record)

    assert client.post(f"/media/{record['id']}/complete", headers=device_headers).status_code == 200


def test_no_upload_link_for_a_photo_the_server_has_not_been_told_about(client, device_headers):
    assert client.post(f"/media/{uuid.uuid4()}/upload-url", headers=device_headers).status_code == 404


def test_upload_links_need_a_paired_device(client):
    assert client.post(f"/media/{uuid.uuid4()}/upload-url").status_code == 401


def test_stored_photos_are_private(client, device_headers):
    record = a_media_record()
    register(client, device_headers, record)
    link = client.post(f"/media/{record['id']}/upload-url", headers=device_headers).json()["url"]
    upload(client, device_headers, record)

    unsigned = link.split("?")[0]

    assert httpx.get(unsigned).status_code in (401, 403)


def test_the_phone_cannot_mark_its_own_photo_as_uploaded(client, device_headers):
    record = a_media_record(upload_status="uploaded")
    register(client, device_headers, record)

    assert stored(client, device_headers, record["id"])["upload_status"] == "pending"


def test_the_admin_gets_a_short_lived_link_to_view_a_photo(client, admin_headers, device_headers):
    record = a_media_record()
    register(client, device_headers, record)
    upload(client, device_headers, record)

    link = client.get(f"/admin/media/{record['id']}/url", headers=admin_headers)

    assert link.status_code == 200
    assert httpx.get(link.json()["url"]).content == PHOTO


def test_a_device_cannot_use_the_admin_photo_link(client, device_headers):
    assert client.get(f"/admin/media/{uuid.uuid4()}/url", headers=device_headers).status_code == 401
