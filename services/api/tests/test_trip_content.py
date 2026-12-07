import hashlib

import httpx

from app import storage
from tests.conftest import synced
from tests.test_media import register, upload
from tests.test_sync import a_charter, a_customer

VIDEO = b"\x00\x00\x00\x18ftypmp42 pretend this is a video " * 200
PHOTO = b"\xff\xd8\xff\xe0 pretend this is a trip photo " * 50


def trip_media(charter_id, content: bytes, kind="trip_photo", content_type="image/jpeg", **overrides):
    return synced(
        kind=kind, charter_id=charter_id, content_type=content_type,
        size_bytes=len(content), sha256=hashlib.sha256(content).hexdigest(),
    ) | overrides


def push(client, headers, **changes):
    response = client.post("/sync/push", json={"changes": changes}, headers=headers)
    assert response.json()["rejected"] == [], response.text
    return response


def a_trip(client, headers, **overrides):
    customer = a_customer(name="Sam Example")
    trip = a_charter(customer_id=customer["id"], **overrides)
    push(client, headers, customers=[customer], charters=[trip])
    return trip


def content(client, admin_headers, **params):
    response = client.get("/admin/content", params=params, headers=admin_headers)
    assert response.status_code == 200, response.text
    return response.json()["trips"]


def test_trip_photos_and_videos_show_in_the_back_office_grouped_by_trip(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers, trip_type="offshore")
    photo = trip_media(trip["id"], PHOTO)
    video = trip_media(trip["id"], VIDEO, kind="trip_video", content_type="video/quicktime")
    push(client, device_headers, media=[photo, video])
    assert upload(client, device_headers, photo, PHOTO).status_code == 200

    [group] = content(client, admin_headers)

    assert group["charter_id"] == trip["id"]
    assert group["customer_name"] == "Sam Example"
    assert group["trip_type"] == "offshore"
    by_id = {item["id"]: item for item in group["items"]}
    assert by_id[photo["id"]]["uploaded"] is True
    assert httpx.get(by_id[photo["id"]]["url"]).content == PHOTO
    assert by_id[video["id"]]["uploaded"] is False
    assert by_id[video["id"]]["url"] is None


def test_receipts_and_signatures_are_not_trip_content(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers)
    push(client, device_headers, media=[trip_media(trip["id"], PHOTO, kind="receipt")])

    assert content(client, admin_headers) == []


def test_content_deleted_on_the_phone_disappears(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers)
    photo = trip_media(trip["id"], PHOTO)
    push(client, device_headers, media=[photo])
    later = synced()["updated_at"]
    push(client, device_headers, media=[photo | {"updated_at": later, "deleted_at": later}])

    assert content(client, admin_headers) == []


def test_content_can_be_filtered_by_the_day_it_was_taken(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers)
    push(client, device_headers, media=[trip_media(trip["id"], PHOTO, created_at="2026-03-01T15:00:00+00:00")])

    assert len(content(client, admin_headers, start="2026-03-01", end="2026-03-01")) == 1
    assert content(client, admin_headers, start="2026-03-02") == []


def test_a_video_uploads_and_downloads_under_a_readable_name(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers, trip_type="sunset")
    video = trip_media(trip["id"], VIDEO, kind="trip_video", content_type="video/mp4")
    register(client, device_headers, video)
    assert upload(client, device_headers, video, VIDEO).status_code == 200

    link = client.get(f"/admin/content/{video['id']}/download", headers=admin_headers).json()

    assert link["file_name"].endswith(f"-sunset-{video['id'][:8]}.mp4")
    response = httpx.get(link["url"])
    assert response.content == VIDEO
    assert link["file_name"] in response.headers["content-disposition"]


def test_a_video_may_be_much_bigger_than_a_photo(client, device_headers):
    big = storage.MAX_PHOTO_BYTES + 1
    video = synced(kind="trip_video", content_type="video/mp4", size_bytes=big, sha256="0" * 64)
    photo = synced(kind="trip_photo", content_type="image/jpeg", size_bytes=big, sha256="0" * 64)
    too_big = synced(kind="trip_video", content_type="video/mp4", size_bytes=storage.MAX_VIDEO_BYTES + 1, sha256="0" * 64)

    result = client.post("/sync/push", json={"changes": {"media": [video, photo, too_big]}}, headers=device_headers).json()

    assert result["applied"]["media"] == [video["id"]]
    assert {r["id"] for r in result["rejected"]} == {photo["id"], too_big["id"]}


def test_downloads_need_an_admin_and_an_uploaded_trip_file(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers)
    photo = trip_media(trip["id"], PHOTO)
    push(client, device_headers, media=[photo])

    assert client.get("/admin/content", headers=device_headers).status_code == 401
    assert client.get(f"/admin/content/{photo['id']}/download", headers=admin_headers).status_code == 404


def test_the_customers_photo_answer_comes_from_the_phone(client, device_headers, admin_headers):
    trip = a_trip(client, device_headers, photo_consent=False, photo_consent_version=2)
    push(client, device_headers, media=[trip_media(trip["id"], PHOTO)])

    [group] = content(client, admin_headers)

    assert group["photo_consent"] is False


def test_changing_the_photo_question_starts_a_new_version(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()
    assert settings["photo_consent_text"] == ""

    updated = client.put("/admin/settings", json=settings | {"photo_consent_text": "Owner wording."}, headers=admin_headers).json()
    unchanged = client.put("/admin/settings", json=updated, headers=admin_headers).json()

    assert updated["photo_consent_version"] == settings["photo_consent_version"] + 1
    assert unchanged["photo_consent_version"] == updated["photo_consent_version"]
