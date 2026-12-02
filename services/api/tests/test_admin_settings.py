def test_admin_reads_the_default_settings(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()

    assert settings["engines"] == 1
    assert settings["trip_types"] == ["inshore", "offshore", "sunset"]
    assert settings["waiver_text"] == ""


def test_a_settings_change_reaches_the_phone(client, admin_headers, device_headers):
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]
    settings = client.get("/admin/settings", headers=admin_headers).json()

    response = client.put("/admin/settings", json=settings | {"engines": 2}, headers=admin_headers)

    assert response.status_code == 200
    changes = client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()["changes"]
    assert changes["settings"][0]["data"]["engines"] == 2


def test_engines_must_be_one_or_two(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()

    assert client.put("/admin/settings", json=settings | {"engines": 3}, headers=admin_headers).status_code == 422


def test_changing_the_waiver_text_starts_a_new_waiver_version(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()

    updated = client.put(
        "/admin/settings", json=settings | {"waiver_text": "Owner-supplied wording."}, headers=admin_headers
    ).json()

    assert updated["waiver_version"] == settings["waiver_version"] + 1


def test_settings_need_an_admin_session(client, device_headers):
    assert client.get("/admin/settings").status_code == 401
    assert client.get("/admin/settings", headers=device_headers).status_code == 401
