from datetime import datetime, timedelta, timezone

import pytest

from app import models

PASSWORD = "harbor-light-42"


def _add_user(client, admin_headers, username="Cody", password=PASSWORD):
    return client.post("/admin/phone-users", json={"username": username, "password": password}, headers=admin_headers)


def _sign_in(client, username="cody", password=PASSWORD, device_name="Cody's iPhone"):
    return client.post("/devices/login", json={"username": username, "password": password, "device_name": device_name})


def _phone(response) -> dict:
    return {"Authorization": f"Bearer {response.json()['device_token']}"}


@pytest.fixture
def cody(client, admin_headers):
    response = _add_user(client, admin_headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_the_owner_adds_a_login_and_the_phone_signs_in_with_it(client, admin_headers, cody):
    response = _sign_in(client)

    assert response.status_code == 200
    assert client.get("/sync/pull", headers=_phone(response)).status_code == 200
    users = client.get("/admin/phone-users", headers=admin_headers).json()
    assert [(u["username"], u["active"], u["phones"]) for u in users] == [("cody", True, 1)]


def test_the_user_id_is_not_case_sensitive_and_ignores_stray_spaces(client, cody):
    assert _sign_in(client, username="  CODY ").status_code == 200


@pytest.mark.parametrize(
    "username, password",
    [("cody", "wrong password"), ("nobody", PASSWORD), ("cody", PASSWORD.upper())],
)
def test_a_wrong_user_id_or_password_is_refused_with_one_message(client, cody, username, password):
    response = _sign_in(client, username=username, password=password)

    assert response.status_code == 401
    assert response.json() == {"detail": "That user ID or password is not right."}


def test_signing_in_locks_for_a_while_after_five_wrong_tries(client, cody, db):
    for _ in range(5):
        _sign_in(client, password="wrong password")

    assert _sign_in(client).status_code == 429

    db.query(models.PhoneUser).one().locked_until = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.commit()
    assert _sign_in(client).status_code == 200


def test_a_right_password_clears_earlier_wrong_tries(client, cody, db):
    for _ in range(4):
        _sign_in(client, password="wrong password")
    _sign_in(client)

    assert db.query(models.PhoneUser).one().failed_logins == 0


def test_resetting_the_password_signs_every_phone_out(client, admin_headers, cody):
    old_phone = _phone(_sign_in(client))

    response = client.post(f"/admin/phone-users/{cody['id']}/password", json={"password": "new-tide-chart-7"}, headers=admin_headers)

    assert response.status_code == 200
    assert client.get("/sync/pull", headers=old_phone).status_code == 401
    assert _sign_in(client).status_code == 401
    assert _sign_in(client, password="new-tide-chart-7").status_code == 200


def test_turning_a_login_off_signs_its_phones_out_and_stops_new_sign_ins(client, admin_headers, cody):
    phone = _phone(_sign_in(client))

    assert client.post(f"/admin/phone-users/{cody['id']}/disable", headers=admin_headers).status_code == 200

    assert client.get("/sync/pull", headers=phone).status_code == 401
    assert _sign_in(client).status_code == 401
    assert client.post(f"/admin/phone-users/{cody['id']}/enable", headers=admin_headers).status_code == 200
    assert _sign_in(client).status_code == 200


def test_the_same_user_id_cannot_be_added_twice(client, admin_headers, cody):
    assert _add_user(client, admin_headers, username=" CODY").status_code == 409


@pytest.mark.parametrize("username, password", [("co", PASSWORD), ("cody smith", PASSWORD), ("cody", "short")])
def test_a_user_id_or_password_that_makes_no_sense_is_refused(client, admin_headers, username, password):
    assert _add_user(client, admin_headers, username=username, password=password).status_code == 422


def test_passwords_are_never_stored_or_shown_in_readable_form(client, admin_headers, cody, db):
    listed = client.get("/admin/phone-users", headers=admin_headers).text

    assert PASSWORD not in db.query(models.PhoneUser).one().password_hash
    assert PASSWORD not in listed and "password" not in listed


def test_only_the_owner_manages_logins(client, device_headers, cody):
    assert client.get("/admin/phone-users").status_code == 401
    assert client.post("/admin/phone-users", json={"username": "x", "password": PASSWORD}, headers=device_headers).status_code == 401
