import pytest

from tests.test_media import upload
from tests.test_sync import a_charter, a_customer
from tests.test_trip_content import PHOTO, push, trip_media

MEMBER_PASSWORD = "a long member password"


def add_person(client, admin_headers, email="agency@example.test", permissions=(), password=MEMBER_PASSWORD):
    response = client.post(
        "/admin/people", json={"email": email, "name": "Agency", "password": password, "permissions": list(permissions)},
        headers=admin_headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def sign_in(client, email="agency@example.test", password=MEMBER_PASSWORD):
    response = client.post("/admin/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


def member(client, admin_headers, *permissions):
    add_person(client, admin_headers, permissions=permissions)
    return sign_in(client)


def a_trip_with_a_photo(client, device_headers):
    customer = a_customer(name="Sam Example", phone="555-0199")
    trip = a_charter(customer_id=customer["id"], price_cents=60000)
    photo = trip_media(trip["id"], PHOTO)
    push(client, device_headers, customers=[customer], charters=[trip], media=[photo])
    assert upload(client, device_headers, photo, PHOTO).status_code == 200
    return trip, photo


# Every back office page the server serves, and the area it needs (None = owner only).
READS = [
    ("/admin/reports/days?start=2026-01-01&end=2026-01-31", "calendar"),
    ("/admin/reports/hours", "calendar"),
    ("/admin/charters", "charters"),
    ("/admin/reports/expenses", "expenses"),
    ("/admin/reports/pnl?year=2026", "money"),
    ("/admin/reports/weekly?week=2026-01-05", "money"),
    ("/admin/reports/checks", "money"),
    ("/admin/content", "content"),
    ("/admin/tasks", "posts"),
    ("/admin/task-types", "posts"),
    ("/admin/settings", None),
    ("/admin/phone-users", None),
    ("/admin/devices", None),
    ("/admin/people", None),
    ("/admin/wix/status", None),
    ("/admin/export/charters.csv", None),
]


@pytest.mark.parametrize(("path", "area"), READS)
def test_each_page_needs_its_area(client, admin_headers, path, area):
    without = member(client, admin_headers)
    assert client.get(path, headers=without).status_code == 403
    assert client.get(path, headers=admin_headers).status_code == 200
    if area:
        add_person(client, admin_headers, email="second@example.test", permissions=[area])
        assert client.get(path, headers=sign_in(client, "second@example.test")).status_code == 200


def test_a_member_cannot_change_anything(client, admin_headers, device_headers):
    trip, _ = a_trip_with_a_photo(client, device_headers)
    everything = member(client, admin_headers, "calendar", "charters", "customers", "money", "expenses", "content")
    settings = client.get("/admin/settings", headers=admin_headers).json()

    assert client.put("/admin/settings", json=settings, headers=everything).status_code == 403
    assert client.post(f"/admin/charters/{trip['id']}/cancel", json={"reason": "Weather", "note": ""}, headers=everything).status_code == 403
    assert client.post("/admin/phone-users", json={"username": "x", "password": "long enough"}, headers=everything).status_code == 403
    assert client.post("/admin/people", json={"email": "z@example.test", "password": MEMBER_PASSWORD}, headers=everything).status_code == 403
    assert client.post("/admin/wix/sync", headers=everything).status_code == 403


def test_customer_details_are_hidden_without_that_area(client, admin_headers, device_headers):
    trip, _ = a_trip_with_a_photo(client, device_headers)
    headers = member(client, admin_headers, "charters", "content")

    detail = client.get(f"/admin/charters/{trip['id']}", headers=headers).json()
    listed = client.get("/admin/charters", headers=headers).json()
    content = client.get("/admin/content", headers=headers).json()

    assert detail["customer"] is None
    assert all(row["customer_name"] == "" for row in listed["charters"])
    assert content["trips"][0]["customer_name"] == ""
    assert "Sam Example" not in str(detail) + str(listed) + str(content)
    assert "555-0199" not in str(detail)


def test_money_is_hidden_without_that_area(client, admin_headers, device_headers):
    trip, _ = a_trip_with_a_photo(client, device_headers)
    headers = member(client, admin_headers, "charters", "customers")

    detail = client.get(f"/admin/charters/{trip['id']}", headers=headers).json()

    assert detail["payments"] == []
    assert detail["charter"]["price_cents"] is None
    assert all(value is None for key, value in detail["summary"].items() if key.endswith("_cents"))
    assert detail["customer"]["name"] == "Sam Example"


def test_photos_follow_their_area(client, admin_headers, device_headers):
    _, photo = a_trip_with_a_photo(client, device_headers)
    marketing = member(client, admin_headers, "content")

    assert client.get(f"/admin/media/{photo['id']}/url", headers=marketing).status_code == 200
    assert client.get(f"/admin/content/{photo['id']}/download", headers=marketing).status_code == 200

    add_person(client, admin_headers, email="books@example.test", permissions=["expenses"])
    books = sign_in(client, "books@example.test")
    assert client.get(f"/admin/media/{photo['id']}/url", headers=books).status_code == 403


def test_me_says_what_the_person_may_see(client, admin_headers):
    headers = member(client, admin_headers, "content")

    assert client.get("/admin/me", headers=headers).json() | {"session_expires_at": None} == {
        "email": "agency@example.test", "name": "Agency", "role": "member", "permissions": ["content"], "session_expires_at": None,
    }
    assert client.get("/admin/me", headers=admin_headers).json()["role"] == "owner"


def test_switching_a_login_off_signs_it_out_and_keeps_it_out(client, admin_headers):
    person = add_person(client, admin_headers, permissions=["content"])
    headers = sign_in(client)

    assert client.post(f"/admin/people/{person['id']}/disable", headers=admin_headers).json()["active"] is False
    assert client.get("/admin/content", headers=headers).status_code == 401
    assert client.post("/admin/login", json={"email": "agency@example.test", "password": MEMBER_PASSWORD}).status_code == 401

    client.post(f"/admin/people/{person['id']}/enable", headers=admin_headers)
    sign_in(client)


def test_the_owner_changes_what_a_person_sees(client, admin_headers):
    person = add_person(client, admin_headers, permissions=["content"])
    headers = sign_in(client)
    assert client.get("/admin/charters", headers=headers).status_code == 403

    changed = client.put(f"/admin/people/{person['id']}", json={"name": "Cody", "permissions": ["content", "charters", "charters"]}, headers=admin_headers)

    assert changed.json()["permissions"] == ["charters", "content"]
    assert client.get("/admin/charters", headers=headers).status_code == 200


def test_a_new_password_from_the_owner_signs_the_person_out(client, admin_headers):
    person = add_person(client, admin_headers)
    headers = sign_in(client)

    client.post(f"/admin/people/{person['id']}/password", json={"password": "another long password"}, headers=admin_headers)

    assert client.get("/admin/me", headers=headers).status_code == 401
    sign_in(client, password="another long password")


def test_everyone_can_change_their_own_password(client, admin_headers):
    add_person(client, admin_headers)
    headers = sign_in(client)
    other_session = sign_in(client)

    wrong = client.post("/admin/me/password", json={"current_password": "nope", "new_password": "a brand new password"}, headers=headers)
    right = client.post("/admin/me/password", json={"current_password": MEMBER_PASSWORD, "new_password": "a brand new password"}, headers=headers)

    assert wrong.status_code == 400
    assert right.status_code == 204
    assert client.get("/admin/me", headers=headers).status_code == 200
    assert client.get("/admin/me", headers=other_session).status_code == 401
    sign_in(client, password="a brand new password")


def test_the_owner_login_cannot_be_changed_or_switched_off_here(client, admin_headers, admin_user):
    assert client.post(f"/admin/people/{admin_user.id}/disable", headers=admin_headers).status_code == 409
    assert client.put(f"/admin/people/{admin_user.id}", json={"permissions": []}, headers=admin_headers).status_code == 409


def test_people_need_a_unique_email_a_long_password_and_known_areas(client, admin_headers):
    add_person(client, admin_headers)
    base = {"email": "new@example.test", "password": MEMBER_PASSWORD}

    assert client.post("/admin/people", json=base | {"email": "AGENCY@example.test"}, headers=admin_headers).status_code == 409
    assert client.post("/admin/people", json=base | {"password": "short"}, headers=admin_headers).status_code == 422
    assert client.post("/admin/people", json=base | {"permissions": ["settings"]}, headers=admin_headers).status_code == 422
