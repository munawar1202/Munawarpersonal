import httpx

from tests.conftest import now_iso, synced
from tests.test_people import a_trip_with_a_photo, member
from tests.test_trip_content import PHOTO, VIDEO, a_trip, push, trip_media
from tests.test_media import upload

EDITED = b"\xff\xd8\xff\xe0 an edited photo from the agency " * 40


def type_id(client, headers, name="Social media post"):
    return next(t["id"] for t in client.get("/admin/task-types", headers=headers).json() if t["name"] == name)


def social(client, headers, **fields):
    return {"title": "Snook post", "type_id": type_id(client, headers), "caption": "", "platforms": ["facebook"]} | fields


def new_task(client, headers, **fields):
    body = social(client, headers, caption="Big snook today!", platforms=["instagram", "tiktok"], note="Post before Friday") | fields
    response = client.post("/admin/tasks", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def add_file(client, headers, task, content=EDITED, name="snook-edit.jpg", content_type="image/jpeg", size=None):
    body = {"file_name": name, "content_type": content_type, "size_bytes": len(content) if size is None else size}
    response = client.post(f"/admin/tasks/{task['id']}/files", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def upload_file(client, headers, task, content=EDITED, **options):
    link = add_file(client, headers, task, content, **options)
    assert httpx.put(link["url"], content=content).status_code == 200
    complete = client.post(f"/admin/tasks/{task['id']}/files/{link['id']}/complete", headers=headers)
    assert complete.status_code == 200, complete.text
    return link["id"]


def send(client, headers, task):
    return client.post(f"/admin/tasks/{task['id']}/send", headers=headers)


def pulled(client, device_headers, table):
    return client.get("/sync/pull", headers=device_headers).json()["changes"].get(table, [])


def tasks(client, headers):
    response = client.get("/admin/tasks", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def answer(post_id, status, at_offset=0, **fields):
    return synced(post_id=post_id, status=status, at=now_iso(at_offset), **fields)


def test_the_agency_sends_a_post_with_a_trip_photo_and_an_edited_file_to_the_phone(client, admin_headers, device_headers):
    _, photo = a_trip_with_a_photo(client, device_headers)
    agency = member(client, admin_headers, "content", "posts")

    task = new_task(client, agency, media_ids=[photo["id"]])
    assert task["status"] == "draft" and task["created_by"] == "Agency"
    upload_file(client, agency, task)
    assert pulled(client, device_headers, "posts")[0]["sent_at"] is None

    sent = send(client, agency, task)
    assert sent.status_code == 200, sent.text
    assert sent.json()["status"] == "waiting"

    [phone_post] = pulled(client, device_headers, "posts")
    assert phone_post["caption"] == "Big snook today!"
    assert phone_post["platforms"] == ["instagram", "tiktok"]
    assert phone_post["sent_at"] is not None
    files = pulled(client, device_headers, "post_files")
    assert [f["file_name"].endswith(".jpg") for f in files] == [True, True]
    assert all("s3_key" not in f for f in files)

    contents = []
    for f in sorted(files, key=lambda f: f["position"]):
        link = client.post(f"/post-files/{f['id']}/download-url", headers=device_headers)
        assert link.status_code == 200, link.text
        contents.append(httpx.get(link.json()["url"]).content)
    assert contents == [PHOTO, EDITED]


def test_a_post_cannot_be_sent_without_files_or_with_files_still_uploading(client, admin_headers, device_headers):
    task = new_task(client, admin_headers)
    assert send(client, admin_headers, task).status_code == 409

    link = add_file(client, admin_headers, task)
    refused = send(client, admin_headers, task)
    assert refused.status_code == 409
    assert "1 file(s)" in refused.json()["detail"]
    [pending] = pulled(client, device_headers, "post_files")
    assert client.post(f"/post-files/{pending['id']}/download-url", headers=device_headers).status_code == 404

    assert client.delete(f"/admin/tasks/{task['id']}/files/{link['id']}", headers=admin_headers).status_code == 204
    upload_file(client, admin_headers, task)
    assert send(client, admin_headers, task).status_code == 200


def test_an_upload_is_only_accepted_once_the_whole_file_arrived(client, admin_headers):
    task = new_task(client, admin_headers)
    link = add_file(client, admin_headers, task)
    complete = f"/admin/tasks/{task['id']}/files/{link['id']}/complete"
    assert client.post(complete, headers=admin_headers).status_code == 409

    httpx.put(link["url"], content=EDITED[:100])
    assert client.post(complete, headers=admin_headers).status_code == 409

    httpx.put(link["url"], content=EDITED)
    assert client.post(complete, headers=admin_headers).status_code == 200
    [shown] = tasks(client, admin_headers)[0]["files"]
    assert shown["uploaded"] is True
    assert httpx.get(shown["url"]).content == EDITED


def test_files_must_be_photos_videos_or_documents_within_the_size_limit(client, admin_headers):
    task = new_task(client, admin_headers)
    url = f"/admin/tasks/{task['id']}/files"
    base = {"file_name": "x", "size_bytes": 10}
    assert client.post(url, json=base | {"content_type": "application/zip"}, headers=admin_headers).status_code == 422
    assert client.post(url, json=base | {"content_type": "text/html"}, headers=admin_headers).status_code == 422
    too_big = base | {"content_type": "image/jpeg", "size_bytes": 16 * 1024 * 1024}
    assert client.post(url, json=too_big, headers=admin_headers).status_code == 422
    video = base | {"content_type": "video/mp4", "size_bytes": 400 * 1024 * 1024}
    assert client.post(url, json=video, headers=admin_headers).status_code == 201
    assert client.post("/admin/tasks", json=social(client, admin_headers, platforms=[]), headers=admin_headers).status_code == 422


def test_photos_of_a_customer_who_said_no_cannot_be_posted(client, admin_headers, device_headers):
    trip = a_trip(client, device_headers, photo_consent=False, photo_consent_version=1)
    photo = trip_media(trip["id"], PHOTO)
    push(client, device_headers, media=[photo])
    assert upload(client, device_headers, photo, PHOTO).status_code == 200

    body = social(client, admin_headers, media_ids=[photo["id"]])
    refused = client.post("/admin/tasks", json=body, headers=admin_headers)
    assert refused.status_code == 409
    assert tasks(client, admin_headers) == []


def test_trip_photos_in_a_post_need_the_photos_area(client, admin_headers, device_headers):
    _, photo = a_trip_with_a_photo(client, device_headers)
    posts_only = member(client, admin_headers, "posts")
    body = social(client, admin_headers, media_ids=[photo["id"]])
    assert client.post("/admin/tasks", json=body, headers=posts_only).status_code == 403
    new_task(client, posts_only)


def test_posts_need_the_posts_area(client, admin_headers):
    looker = member(client, admin_headers, "content")
    assert client.get("/admin/tasks", headers=looker).status_code == 403
    body = social(client, admin_headers)
    assert client.post("/admin/tasks", json=body, headers=looker).status_code == 403


def test_codys_answer_from_the_phone_shows_in_the_back_office(client, admin_headers, device_headers):
    task = new_task(client, admin_headers)
    upload_file(client, admin_headers, task)
    send(client, admin_headers, task)

    push(client, device_headers, post_updates=[answer(task["id"], "cant_post", note="Video will not open")])
    push(client, device_headers, post_updates=[answer(task["id"], "posted", 5, link="https://www.instagram.com/p/abc")])

    [shown] = tasks(client, admin_headers)
    assert shown["status"] == "posted"
    assert shown["answer"]["link"] == "https://www.instagram.com/p/abc"

    push(client, device_headers, post_updates=[answer(task["id"], "waiting", 10)])
    assert tasks(client, admin_headers)[0]["status"] == "waiting"


def a_phone_task(client, admin_headers, **fields):
    return synced(**{"origin": "phone", "title": "Buy new dock lines", "type_id": type_id(client, admin_headers, "Errand"), "note": "Two, 20 ft",
                     "caption": None, "platforms": None, "post_by": None, "sent_at": now_iso()} | fields)


def refused(client, headers, **changes):
    response = client.post("/sync/push", json={"changes": changes}, headers=headers)
    assert response.status_code == 200, response.text
    return [r["reason"] for r in response.json()["rejected"]]


def test_a_task_of_another_type_needs_no_files_and_keeps_no_caption(client, admin_headers, device_headers):
    paperwork = type_id(client, admin_headers, "Paperwork")
    task = new_task(client, admin_headers, title="Sign the dock lease", type_id=paperwork, note="Bring it to the office")
    assert task["caption"] == "" and task["platforms"] == []
    assert task["type"] == {"id": paperwork, "name": "Paperwork", "social": False}
    assert send(client, admin_headers, task).json()["status"] == "waiting"
    [phone_task] = pulled(client, device_headers, "posts")
    assert (phone_task["title"], phone_task["note"], phone_task["type_id"]) == ("Sign the dock lease", "Bring it to the office", paperwork)
    assert client.post("/admin/tasks", json=social(client, admin_headers, title="  "), headers=admin_headers).status_code == 422
    assert client.post("/admin/tasks", json=social(client, admin_headers, type_id=task["id"]), headers=admin_headers).status_code == 404


def test_a_document_reaches_the_phone_under_its_own_name(client, admin_headers, device_headers):
    task = new_task(client, admin_headers, type_id=type_id(client, admin_headers, "Paperwork"))
    file_id = upload_file(client, admin_headers, task, b"%PDF-1.7 lease", name="Dock lease – José.pdf", content_type="application/pdf")
    send(client, admin_headers, task)
    link = client.post(f"/post-files/{file_id}/download-url", headers=device_headers).json()["url"]
    response = httpx.get(link)
    assert response.content == b"%PDF-1.7 lease"
    assert response.headers["content-disposition"].startswith("inline;")
    assert "Jos%C3%A9.pdf" in response.headers["content-disposition"]


def test_cody_makes_his_own_task_with_a_document(client, admin_headers, device_headers):
    content = b"%PDF-1.7 receipt for the lines"
    media = trip_media(None, content, kind="task_file", content_type="application/pdf")
    task = a_phone_task(client, admin_headers)
    file = synced(post_id=task["id"], position=0, media_id=media["id"], file_name="lines.pdf", content_type="application/pdf", size_bytes=len(content))
    push(client, device_headers, media=[media], posts=[task], post_files=[file])

    [shown] = tasks(client, admin_headers)
    assert (shown["title"], shown["origin"], shown["created_by"], shown["status"]) == ("Buy new dock lines", "phone", "test-captain", "waiting")
    assert shown["files"][0]["uploaded"] is False

    assert upload(client, device_headers, media, content).status_code == 200
    [shown] = tasks(client, admin_headers)
    assert httpx.get(shown["files"][0]["url"]).content == content
    assert pulled(client, device_headers, "post_files")[0]["upload_status"] == "uploaded"
    # The owner can read it through the general private file link too, but only with the tasks area.
    assert client.get(f"/admin/media/{media['id']}/url", headers=member(client, admin_headers, "content")).status_code in (403, 404)

    push(client, device_headers, posts=[task | {"title": "Buy dock lines today", "updated_at": now_iso(5)}])
    assert tasks(client, admin_headers)[0]["title"] == "Buy dock lines today"
    push(client, device_headers, posts=[task | {"updated_at": now_iso(10), "deleted_at": now_iso(10)}])
    assert tasks(client, admin_headers) == []


def test_the_phone_cannot_change_tasks_from_the_back_office(client, admin_headers, device_headers):
    task = new_task(client, admin_headers)
    fake = a_phone_task(client, admin_headers, updated_at=now_iso(60)) | {"id": task["id"]}
    file = synced(post_id=task["id"], media_id=fake["id"], file_name="x.pdf", content_type="application/pdf", size_bytes=5)
    assert refused(client, device_headers, posts=[fake], post_files=[file]) == ["this task belongs to the back office"] * 2
    assert "origin" in refused(client, device_headers, posts=[fake | {"origin": "back_office"}])[0]

    own = a_phone_task(client, admin_headers)
    own_file = file | {"post_id": own["id"], "id": own["type_id"]}
    push(client, device_headers, posts=[own], post_files=[own_file])
    moved = own_file | {"post_id": task["id"], "updated_at": now_iso(60)}
    assert refused(client, device_headers, post_files=[moved]) == ["this task belongs to the back office"]
    [shown] = [t for t in tasks(client, admin_headers) if t["id"] == task["id"]]
    assert shown["title"] == "Snook post" and shown["files"] == []


def test_task_types_anyone_adds_and_only_the_owner_changes(client, admin_headers, device_headers):
    agency = member(client, admin_headers, "posts")
    names = [t["name"] for t in client.get("/admin/task-types", headers=agency).json()]
    assert names == ["Social media post", "Boat maintenance", "Paperwork", "Errand", "Other"]

    added = client.post("/admin/task-types", json={"name": " Tackle order "}, headers=agency)
    assert added.status_code == 201 and added.json()["name"] == "Tackle order"
    assert client.post("/admin/task-types", json={"name": "tackle ORDER"}, headers=agency).status_code == 409
    change = {"name": "Tackle shopping", "hidden": True}
    url = f"/admin/task-types/{added.json()['id']}"
    assert client.put(url, json=change, headers=agency).status_code == 403
    assert client.put(url, json=change, headers=admin_headers).json()["hidden"] is True
    on_phone = {t["name"]: t["hidden"] for t in pulled(client, device_headers, "task_types")}
    assert on_phone["Tackle shopping"] is True and on_phone["Errand"] is False

    from_cody = synced(name="Boat wash", social=True, hidden=True)
    push(client, device_headers, task_types=[from_cody])
    [shown] = [t for t in client.get("/admin/task-types", headers=admin_headers).json() if t["name"] == "Boat wash"]
    assert shown["social"] is False and shown["hidden"] is False
    renamed = from_cody | {"name": "Wash", "updated_at": now_iso(60)}
    assert refused(client, device_headers, task_types=[renamed]) == ["only the owner can change a task type"]


def test_a_browser_may_ask_to_remove_a_task(client):
    """The back office is on another address, so the browser asks first."""
    from app.config import settings

    asked = {"Origin": settings.cors_origins.split(",")[0].strip(), "Access-Control-Request-Method": "DELETE"}
    assert client.options("/admin/tasks/x", headers=asked).status_code == 200


def test_changes_and_removal_reach_the_phone(client, admin_headers, device_headers):
    task = new_task(client, admin_headers)
    file_id = upload_file(client, admin_headers, task)
    send(client, admin_headers, task)
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]

    changed = social(client, admin_headers, caption="New words", post_by="2026-12-20")
    assert client.put(f"/admin/tasks/{task['id']}", json=changed, headers=admin_headers).status_code == 200
    later = client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()
    [phone_post] = later["changes"]["posts"]
    assert phone_post["caption"] == "New words" and phone_post["post_by"] == "2026-12-20"

    assert client.delete(f"/admin/tasks/{task['id']}", headers=admin_headers).status_code == 204
    removed = client.get("/sync/pull", params={"cursor": later["cursor"]}, headers=device_headers).json()["changes"]
    assert removed["posts"][0]["deleted_at"] is not None
    assert removed["post_files"][0]["deleted_at"] is not None
    assert client.post(f"/post-files/{file_id}/download-url", headers=device_headers).status_code == 404
    assert tasks(client, admin_headers) == []


def test_a_video_is_downloaded_under_its_own_name(client, admin_headers):
    task = new_task(client, admin_headers)
    file_id = upload_file(client, admin_headers, task, VIDEO, name="reel final.mp4", content_type="video/mp4")
    link = client.get(f"/admin/tasks/{task['id']}/files/{file_id}/download", headers=admin_headers).json()
    assert link["file_name"] == "reel final.mp4"
    response = httpx.get(link["url"])
    assert response.content == VIDEO
    assert 'filename="reel final.mp4"' in response.headers["content-disposition"]
