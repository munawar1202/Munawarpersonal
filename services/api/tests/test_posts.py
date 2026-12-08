import httpx

from tests.conftest import now_iso, synced
from tests.test_people import a_trip_with_a_photo, member
from tests.test_trip_content import PHOTO, VIDEO, a_trip, push, trip_media
from tests.test_media import upload

EDITED = b"\xff\xd8\xff\xe0 an edited photo from the agency " * 40


def new_post(client, headers, **fields):
    body = {"caption": "Big snook today!", "platforms": ["instagram", "tiktok"], "note": "Post before Friday"} | fields
    response = client.post("/admin/posts", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def add_file(client, headers, post, content=EDITED, name="snook-edit.jpg", content_type="image/jpeg", size=None):
    body = {"file_name": name, "content_type": content_type, "size_bytes": len(content) if size is None else size}
    response = client.post(f"/admin/posts/{post['id']}/files", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def upload_file(client, headers, post, content=EDITED, **options):
    link = add_file(client, headers, post, content, **options)
    assert httpx.put(link["url"], content=content).status_code == 200
    complete = client.post(f"/admin/posts/{post['id']}/files/{link['id']}/complete", headers=headers)
    assert complete.status_code == 200, complete.text
    return link["id"]


def send(client, headers, post):
    return client.post(f"/admin/posts/{post['id']}/send", headers=headers)


def pulled(client, device_headers, table):
    return client.get("/sync/pull", headers=device_headers).json()["changes"].get(table, [])


def posts(client, headers):
    response = client.get("/admin/posts", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def answer(post_id, status, at_offset=0, **fields):
    return synced(post_id=post_id, status=status, at=now_iso(at_offset), **fields)


def test_the_agency_sends_a_post_with_a_trip_photo_and_an_edited_file_to_the_phone(client, admin_headers, device_headers):
    _, photo = a_trip_with_a_photo(client, device_headers)
    agency = member(client, admin_headers, "content", "posts")

    post = new_post(client, agency, media_ids=[photo["id"]])
    assert post["status"] == "draft" and post["created_by"] == "Agency"
    upload_file(client, agency, post)
    assert pulled(client, device_headers, "posts")[0]["sent_at"] is None

    sent = send(client, agency, post)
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
    post = new_post(client, admin_headers)
    assert send(client, admin_headers, post).status_code == 409

    link = add_file(client, admin_headers, post)
    refused = send(client, admin_headers, post)
    assert refused.status_code == 409
    assert "1 file(s)" in refused.json()["detail"]
    [pending] = pulled(client, device_headers, "post_files")
    assert client.post(f"/post-files/{pending['id']}/download-url", headers=device_headers).status_code == 404

    assert client.delete(f"/admin/posts/{post['id']}/files/{link['id']}", headers=admin_headers).status_code == 204
    upload_file(client, admin_headers, post)
    assert send(client, admin_headers, post).status_code == 200


def test_an_upload_is_only_accepted_once_the_whole_file_arrived(client, admin_headers):
    post = new_post(client, admin_headers)
    link = add_file(client, admin_headers, post)
    complete = f"/admin/posts/{post['id']}/files/{link['id']}/complete"
    assert client.post(complete, headers=admin_headers).status_code == 409

    httpx.put(link["url"], content=EDITED[:100])
    assert client.post(complete, headers=admin_headers).status_code == 409

    httpx.put(link["url"], content=EDITED)
    assert client.post(complete, headers=admin_headers).status_code == 200
    [shown] = posts(client, admin_headers)[0]["files"]
    assert shown["uploaded"] is True
    assert httpx.get(shown["url"]).content == EDITED


def test_files_must_be_photos_or_videos_within_the_size_limit(client, admin_headers):
    post = new_post(client, admin_headers)
    url = f"/admin/posts/{post['id']}/files"
    base = {"file_name": "x", "size_bytes": 10}
    assert client.post(url, json=base | {"content_type": "application/pdf"}, headers=admin_headers).status_code == 422
    too_big = base | {"content_type": "image/jpeg", "size_bytes": 16 * 1024 * 1024}
    assert client.post(url, json=too_big, headers=admin_headers).status_code == 422
    video = base | {"content_type": "video/mp4", "size_bytes": 400 * 1024 * 1024}
    assert client.post(url, json=video, headers=admin_headers).status_code == 201
    assert client.post("/admin/posts", json={"caption": "x", "platforms": []}, headers=admin_headers).status_code == 422


def test_photos_of_a_customer_who_said_no_cannot_be_posted(client, admin_headers, device_headers):
    trip = a_trip(client, device_headers, photo_consent=False, photo_consent_version=1)
    photo = trip_media(trip["id"], PHOTO)
    push(client, device_headers, media=[photo])
    assert upload(client, device_headers, photo, PHOTO).status_code == 200

    body = {"caption": "", "platforms": ["facebook"], "media_ids": [photo["id"]]}
    refused = client.post("/admin/posts", json=body, headers=admin_headers)
    assert refused.status_code == 409
    assert posts(client, admin_headers) == []


def test_trip_photos_in_a_post_need_the_photos_area(client, admin_headers, device_headers):
    _, photo = a_trip_with_a_photo(client, device_headers)
    posts_only = member(client, admin_headers, "posts")
    body = {"caption": "", "platforms": ["facebook"], "media_ids": [photo["id"]]}
    assert client.post("/admin/posts", json=body, headers=posts_only).status_code == 403
    new_post(client, posts_only)


def test_posts_need_the_posts_area(client, admin_headers):
    looker = member(client, admin_headers, "content")
    assert client.get("/admin/posts", headers=looker).status_code == 403
    body = {"caption": "", "platforms": ["facebook"]}
    assert client.post("/admin/posts", json=body, headers=looker).status_code == 403


def test_codys_answer_from_the_phone_shows_in_the_back_office(client, admin_headers, device_headers):
    post = new_post(client, admin_headers)
    upload_file(client, admin_headers, post)
    send(client, admin_headers, post)

    push(client, device_headers, post_updates=[answer(post["id"], "cant_post", note="Video will not open")])
    push(client, device_headers, post_updates=[answer(post["id"], "posted", 5, link="https://www.instagram.com/p/abc")])

    [shown] = posts(client, admin_headers)
    assert shown["status"] == "posted"
    assert shown["answer"]["link"] == "https://www.instagram.com/p/abc"

    push(client, device_headers, post_updates=[answer(post["id"], "waiting", 10)])
    assert posts(client, admin_headers)[0]["status"] == "waiting"


def test_the_phone_cannot_write_post_jobs(client, admin_headers, device_headers):
    fake = synced(caption="Mine", platforms=["instagram"], note="", created_by="", post_by=None, sent_at=now_iso())
    response = client.post("/sync/push", json={"changes": {"posts": [fake]}}, headers=device_headers)
    assert response.json()["rejected"][0]["reason"] == "unknown table"
    assert posts(client, admin_headers) == []


def test_changes_and_removal_reach_the_phone(client, admin_headers, device_headers):
    post = new_post(client, admin_headers)
    file_id = upload_file(client, admin_headers, post)
    send(client, admin_headers, post)
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]

    changed = {"caption": "New words", "platforms": ["facebook"], "post_by": "2026-12-20", "note": ""}
    assert client.put(f"/admin/posts/{post['id']}", json=changed, headers=admin_headers).status_code == 200
    later = client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()
    [phone_post] = later["changes"]["posts"]
    assert phone_post["caption"] == "New words" and phone_post["post_by"] == "2026-12-20"

    assert client.delete(f"/admin/posts/{post['id']}", headers=admin_headers).status_code == 204
    removed = client.get("/sync/pull", params={"cursor": later["cursor"]}, headers=device_headers).json()["changes"]
    assert removed["posts"][0]["deleted_at"] is not None
    assert removed["post_files"][0]["deleted_at"] is not None
    assert client.post(f"/post-files/{file_id}/download-url", headers=device_headers).status_code == 404
    assert posts(client, admin_headers) == []


def test_a_video_is_downloaded_under_its_own_name(client, admin_headers):
    post = new_post(client, admin_headers)
    file_id = upload_file(client, admin_headers, post, VIDEO, name="reel final.mp4", content_type="video/mp4")
    link = client.get(f"/admin/posts/{post['id']}/files/{file_id}/download", headers=admin_headers).json()
    assert link["file_name"] == "reel final.mp4"
    response = httpx.get(link["url"])
    assert response.content == VIDEO
    assert 'filename="reel final.mp4"' in response.headers["content-disposition"]
