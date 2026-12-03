def test_the_phone_api_needs_a_device_token(client):
    assert client.get("/sync/pull").status_code == 401
    assert client.get("/sync/pull", headers={"Authorization": "Bearer made-up"}).status_code == 401


def test_the_old_pairing_code_routes_are_gone(client, admin_headers):
    assert client.post("/admin/pairing-codes", headers=admin_headers).status_code == 404
    assert client.post("/devices/pair", json={"code": "AAAA-AAAA", "device_name": "x"}).status_code == 404


def test_a_phone_the_owner_signs_out_is_refused(client, admin_headers, device_headers):
    device = client.get("/admin/devices", headers=admin_headers).json()[0]

    client.post(f"/admin/devices/{device['id']}/revoke", headers=admin_headers)

    assert client.get("/sync/pull", headers=device_headers).status_code == 401
