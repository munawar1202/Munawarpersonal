"""The owner adds and changes charters in the back office; the phone receives them on its next sync."""

from tests.test_reports import get, push
from tests.test_work_reports import at

NEW = {
    "customer_name": "Sam Booker",
    "customer_phone": "555-0177",
    "scheduled_start": "2026-07-14T11:00:00+00:00",
    "trip_type": "offshore",
    "party_size": 3,
    "price_cents": 65000,
    "booking_ref": "W-3003",
    "notes": "Booked on the website",
}


def add(client, admin_headers, **overrides):
    response = client.post("/admin/charters", json=NEW | overrides, headers=admin_headers)
    assert response.status_code == 201, response.text
    return response.json()


def pull(client, device_headers, cursor=0):
    return client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()


def test_a_charter_added_in_the_back_office_reaches_the_phone(client, admin_headers, device_headers):
    created = add(client, admin_headers)

    changes = pull(client, device_headers)["changes"]

    [trip] = changes["charters"]
    assert trip["id"] == created["id"]
    assert trip | {"status": "scheduled", "source": "back_office", "booking_ref": "W-3003", "price_cents": 65000, "party_size": 3} == trip
    assert [(c["id"], c["name"], c["phone"]) for c in changes["customers"]] == [(trip["customer_id"], "Sam Booker", "555-0177")]


def test_a_returning_customer_is_reused_and_a_walk_up_needs_no_name(client, admin_headers):
    first = add(client, admin_headers)
    again = add(client, admin_headers, customer_name=" sam booker ", customer_phone="(555) 0177")
    walk_up = add(client, admin_headers, customer_name="", customer_phone="")

    assert again["customer_id"] == first["customer_id"]
    assert walk_up["customer_id"] is None


def test_the_owner_changes_a_charter_and_the_phone_gets_the_change(client, admin_headers, device_headers):
    created = add(client, admin_headers)
    cursor = pull(client, device_headers)["cursor"]

    response = client.put(f"/admin/charters/{created['id']}", json=NEW | {"party_size": 5, "scheduled_start": "2026-07-15T12:00:00+00:00", "change_reason": "Customer asked"}, headers=admin_headers)

    assert response.status_code == 200
    [trip] = pull(client, device_headers, cursor)["changes"]["charters"]
    assert (trip["party_size"], trip["scheduled_start"][:16]) == (5, "2026-07-15T12:00")
    assert trip["updated_at"] > created["updated_at"]


def test_a_change_made_on_the_phone_afterwards_still_wins(client, admin_headers, device_headers):
    created = add(client, admin_headers)
    trip = pull(client, device_headers)["changes"]["charters"][0]

    push(client, device_headers, charters=[trip | {"updated_at": "2099-01-01T00:00:00+00:00", "status": "in_progress"}])

    assert get(client, admin_headers, f"/admin/charters/{created['id']}")["charter"]["status"] == "in_progress"


def test_a_signed_off_charter_cannot_be_changed_from_the_back_office(client, admin_headers, device_headers):
    created = add(client, admin_headers)
    trip = pull(client, device_headers)["changes"]["charters"][0]
    push(client, device_headers, charters=[trip | {"updated_at": "2099-01-01T00:00:00+00:00", "status": "completed", "locked_at": "2099-01-01T00:00:00+00:00"}])

    assert client.put(f"/admin/charters/{created['id']}", json=NEW, headers=admin_headers).status_code == 409
    assert client.post(f"/admin/charters/{created['id']}/cancel", json={"reason": "Weather"}, headers=admin_headers).status_code == 409


def test_the_owner_cancels_a_booking_and_it_stays_on_the_calendar_marked_cancelled(client, admin_headers):
    created = add(client, admin_headers)

    assert client.post(f"/admin/charters/{created['id']}/cancel", json={"reason": "Customer asked"}, headers=admin_headers).status_code == 200

    days = get(client, admin_headers, "/admin/reports/days", start="2026-07-14", end="2026-07-14")["days"]
    assert [(c["id"], c["status"]) for c in days[0]["charters"]] == [(created["id"], "cancelled")]


def test_the_calendar_shows_charters_and_work_days_together(client, admin_headers, device_headers):
    created = add(client, admin_headers)
    push(
        client,
        device_headers,
        work_days=[
            {"id": "5f1d6b6e-1a7c-4c55-9a0a-000000000001", "created_at": at("2026-07-13", "08:00"), "updated_at": at("2026-07-13", "08:00"), "day": "2026-07-13", "kind": "off"},
        ],
    )

    days = get(client, admin_headers, "/admin/reports/days", start="2026-07-13", end="2026-07-14")["days"]

    assert days[0]["kind"] == "off" and days[0]["work_day"]["kind"] == "off"
    assert days[1]["kind"] == "charter"
    assert days[1]["charters"][0] | {"customer_name": "Sam Booker", "booking_ref": "W-3003", "status": "scheduled"} == days[1]["charters"][0]
    assert days[1]["charters"][0]["id"] == created["id"]


def test_a_charter_needs_a_start_time_with_a_time_zone(client, admin_headers):
    response = client.post("/admin/charters", json=NEW | {"scheduled_start": "2026-07-14 07:00"}, headers=admin_headers)

    assert response.status_code == 422


def test_only_the_owner_adds_charters(client, device_headers):
    assert client.post("/admin/charters", json=NEW, headers=device_headers).status_code == 401
