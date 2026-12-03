import pytest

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


def test_day_and_expense_rules_start_switched_off(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()

    assert settings["project_day_latest_start"] == ""
    assert settings["project_day_min_hours"] == 0
    assert settings["project_days_by_charters"] == []
    assert settings["maintenance_days_per_month"] == 0
    assert settings["off_days_per_week"] == 0
    assert settings["shared_expense_categories"] == []
    assert settings["captain_expense_categories"] == []
    assert settings["shared_expense_approval_cents"] == 0
    assert settings["receipts_required"] is True


def test_the_owner_sets_the_day_and_expense_rules(client, admin_headers, device_headers):
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]
    settings = client.get("/admin/settings", headers=admin_headers).json()
    rules = {
        "project_day_latest_start": "09:30", "project_day_min_hours": 5.5, "project_days_by_charters": [3, 2, 1],
        "maintenance_days_per_month": 1, "off_days_per_week": 2, "project_sites": ["Yard", "Workshop"],
        "shared_expense_categories": ["engine"], "captain_expense_categories": ["cleaning"],
        "shared_expense_approval_cents": 25000, "receipts_required": False,
    }

    response = client.put("/admin/settings", json=settings | rules, headers=admin_headers)

    assert response.status_code == 200
    sent = client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()["changes"]["settings"][0]["data"]
    assert sent | rules == sent


@pytest.mark.parametrize(
    "bad", [{"project_day_latest_start": "25:00"}, {"project_day_latest_start": "11am"}, {"project_day_min_hours": -1}, {"project_days_by_charters": [8]}]
)
def test_rules_that_make_no_sense_are_refused(client, admin_headers, bad):
    settings = client.get("/admin/settings", headers=admin_headers).json()

    assert client.put("/admin/settings", json=settings | bad, headers=admin_headers).status_code == 422
