from datetime import datetime, timedelta, timezone

from app import models


def _new_code(client, admin_headers) -> str:
    response = client.post("/admin/pairing-codes", headers=admin_headers)
    assert response.status_code == 201
    return response.json()["code"]


def _pair(client, code, name="Cody's iPhone"):
    return client.post("/devices/pair", json={"code": code, "device_name": name})


def test_only_the_admin_can_create_a_pairing_code(client):
    assert client.post("/admin/pairing-codes").status_code == 401


def test_pairing_with_a_fresh_code_gives_the_phone_a_working_token(client, admin_headers):
    response = _pair(client, _new_code(client, admin_headers))

    assert response.status_code == 200
    headers = {"Authorization": f"Bearer {response.json()['device_token']}"}
    assert client.get("/sync/pull", headers=headers).status_code == 200


def test_pairing_accepts_the_code_typed_in_lowercase_without_the_dash(client, admin_headers):
    code = _new_code(client, admin_headers)

    assert _pair(client, code.replace("-", "").lower()).status_code == 200


def test_a_pairing_code_works_only_once(client, admin_headers):
    code = _new_code(client, admin_headers)
    _pair(client, code)

    assert _pair(client, code, name="Someone else").status_code == 400


def test_a_wrong_pairing_code_is_rejected(client, admin_headers):
    _new_code(client, admin_headers)

    assert _pair(client, "AAAA-AAAA").status_code == 400


def test_an_expired_pairing_code_is_rejected(client, admin_headers, db):
    code = _new_code(client, admin_headers)
    row = db.query(models.PairingCode).one()
    row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.commit()

    assert _pair(client, code).status_code == 400


def test_the_phone_api_needs_a_device_token(client):
    assert client.get("/sync/pull").status_code == 401
    assert client.get("/sync/pull", headers={"Authorization": "Bearer made-up"}).status_code == 401


def test_admin_sees_paired_devices(client, admin_headers, device_headers):
    devices = client.get("/admin/devices", headers=admin_headers).json()

    assert [d["name"] for d in devices] == ["Cody's iPhone"]
    assert devices[0]["revoked_at"] is None


def test_a_revoked_device_is_locked_out(client, admin_headers, device_headers):
    device_id = client.get("/admin/devices", headers=admin_headers).json()[0]["id"]

    assert client.post(f"/admin/devices/{device_id}/revoke", headers=admin_headers).status_code == 200
    assert client.get("/sync/pull", headers=device_headers).status_code == 401


def test_the_device_token_is_not_stored_in_readable_form(client, admin_headers, device_headers, db):
    token = device_headers["Authorization"].removeprefix("Bearer ")

    assert token not in db.query(models.Device).one().token_hash


def test_an_admin_session_cannot_be_used_as_a_device_token(client, admin_headers):
    assert client.get("/sync/pull", headers=admin_headers).status_code == 401
