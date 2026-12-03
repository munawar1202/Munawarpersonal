"""Days, the weekly report and the money checks. The rules here are made-up test values; the real
ones are set by the owner in the back office."""

import pytest

from tests.conftest import synced
from tests.test_reports import charter, expense, get, payment, push

# Monday July 6 to Sunday July 12, 2026. Eastern time is UTC-4 in July.
WEEK = {"start": "2026-07-06", "end": "2026-07-12"}
RULES = {
    "project_day_latest_start": "09:30",
    "project_day_min_hours": 5,
    "project_days_by_charters": [3, 2, 1],
    "maintenance_days_per_month": 1,
    "busy_week_charters": 2,
    "maintenance_set_aside_cents": 5000,
    "shared_repair_company_percent": 50,
    "shared_repair_cap_cents": 100000,
    "shared_repair_cap_months": 6,
    "cash_deposit_business_days": 2,
}


@pytest.fixture
def rules(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()
    response = client.put("/admin/settings", json=settings | RULES, headers=admin_headers)
    assert response.status_code == 200, response.text


def day(date, kind, **fields):
    return synced(day=date, kind=kind) | fields


def at(date, clock):
    """A moment in Eastern summer time, written in UTC."""
    hour, minute = map(int, clock.split(":"))
    return f"{date}T{hour + 4:02d}:{minute:02d}:00+00:00"


@pytest.fixture
def a_week(client, device_headers, rules):
    push(
        client,
        device_headers,
        charters=[
            charter(scheduled_start=at("2026-07-06", "07:00"), booking_ref="W-1001"),
            charter(scheduled_start=at("2026-07-12", "07:00"), status="cancelled"),
        ],
        work_days=[
            day("2026-07-07", "project", started_at=at("2026-07-07", "09:00"), ended_at=at("2026-07-07", "15:00")),
            day("2026-07-08", "project", started_at=at("2026-07-08", "09:45"), ended_at=at("2026-07-08", "17:00")),
            day("2026-07-09", "maintenance"),
            day("2026-07-10", "off"),
        ],
    )


def test_every_day_of_a_stretch_says_what_it_was(client, admin_headers, a_week):
    report = get(client, admin_headers, "/admin/reports/days", **WEEK)

    assert [(d["date"], d["kind"], d["project"]) for d in report["days"]] == [
        ("2026-07-06", "charter", None),
        ("2026-07-07", "project", "full"),
        ("2026-07-08", "project", "half"),
        ("2026-07-09", "maintenance", None),
        ("2026-07-10", "off", None),
        ("2026-07-11", "unlogged", None),
        # A cancelled charter does not make it a charter day.
        ("2026-07-12", "unlogged", None),
    ]
    assert report["totals"] == {
        "charter": 1, "project_full": 1, "project_half": 1, "project_open": 0, "maintenance": 1, "off": 1, "unlogged": 2, "upcoming": 0,
    }


def test_each_week_shows_project_days_due_against_done(client, admin_headers, a_week):
    [week] = get(client, admin_headers, "/admin/reports/days", **WEEK)["weeks"]

    assert week == {
        "week_start": "2026-07-06", "charters_booked": 1, "charters_completed": 1, "extra_charters": 0,
        "project_days_due": 2, "project_full": 1, "project_half": 1,
    }


def test_maintenance_days_over_the_monthly_allowance_are_flagged(client, admin_headers, device_headers, a_week):
    push(client, device_headers, work_days=[day("2026-07-20", "maintenance")])

    report = get(client, admin_headers, "/admin/reports/days", start="2026-07-01", end="2026-07-31")

    assert report["months"] == [{"month": "2026-07", "maintenance": 2, "maintenance_allowed": 1}]


def test_charters_beyond_a_busy_week_are_counted(client, admin_headers, device_headers, rules):
    trips = [charter(scheduled_start=at(f"2026-07-{d:02d}", "07:00")) for d in range(6, 11)]
    push(client, device_headers, charters=trips)

    [week] = get(client, admin_headers, "/admin/reports/days", **WEEK)["weeks"]

    assert (week["charters_completed"], week["extra_charters"]) == (5, 3)


def test_days_still_ahead_are_upcoming_not_unlogged(client, admin_headers):
    report = get(client, admin_headers, "/admin/reports/days", start="2099-01-05", end="2099-01-06")

    assert [d["kind"] for d in report["days"]] == ["upcoming", "upcoming"]


def test_a_project_day_not_yet_ended_is_open(client, admin_headers, device_headers, rules):
    push(client, device_headers, work_days=[day("2026-07-07", "project", started_at=at("2026-07-07", "09:00"))])

    report = get(client, admin_headers, "/admin/reports/days", start="2026-07-07", end="2026-07-07")

    assert report["days"][0]["project"] == "open"


def test_the_weekly_report_lists_trips_cash_and_spending_and_what_needs_attention(client, admin_headers, device_headers, a_week):
    unbooked = charter(scheduled_start=at("2026-07-11", "07:00"))
    cash = payment(unbooked["id"], "balance", 40000, at=at("2026-07-11", "15:00"))
    card = payment(unbooked["id"], "deposit", 10000, at=at("2026-07-06", "15:00"), method="card")
    fuel = expense(9000, at=at("2026-07-11", "16:00"))
    engine = expense(80000, "engine", at=at("2026-07-09", "10:00"), paid_by="shared", needs_approval=True)
    own = expense(1500, "cleaning", at=at("2026-07-09", "11:00"), paid_by="captain")
    push(client, device_headers, charters=[unbooked], payments=[cash, card], expenses=[fuel, engine, own])

    report = get(client, admin_headers, "/admin/reports/weekly", week="2026-07-09")

    assert report["week_start"] == "2026-07-06"
    assert [(c["booking_ref"], c["status"]) for c in report["charters"]] == [("W-1001", "completed"), ("", "completed")]
    assert [(p["amount_cents"], p["deposited"]) for p in report["cash"]] == [(40000, False)]
    assert report["cash_total_cents"] == 40000
    assert {e["category"]: e["receipt"] for e in report["expenses"]} == {"fuel": False, "engine": False, "cleaning": False}
    assert report["business_expense_cents"] == 89000
    assert report["days"]["totals"]["unlogged"] == 1
    assert report["attention"] == {
        "charters_without_booking": [unbooked["id"]],
        "expenses_without_receipt": [fuel["id"]],
        "repairs_awaiting_approval": [engine["id"]],
        # The week's sample days were logged without notes, as older phones did.
        "days_without_notes": ["2026-07-07", "2026-07-08", "2026-07-09"],
    }


def test_work_and_maintenance_days_carry_what_was_done_and_the_hours(client, admin_headers, device_headers, rules):
    push(
        client,
        device_headers,
        work_days=[
            day("2026-07-07", "project", started_at=at("2026-07-07", "09:00"), ended_at=at("2026-07-07", "15:30"), notes="Painted the dock"),
            day("2026-07-09", "maintenance", hours=2.5, notes="Changed the engine oil"),
            day("2026-07-10", "off"),
        ],
    )

    report = get(client, admin_headers, "/admin/reports/days", start="2026-07-07", end="2026-07-10")

    by_date = {d["date"]: d for d in report["days"]}
    # A project day's hours come from its start and end; a maintenance day's are typed by the captain.
    assert (by_date["2026-07-07"]["hours"], by_date["2026-07-07"]["notes"], by_date["2026-07-07"]["missing_notes"]) == (6.5, "Painted the dock", False)
    assert (by_date["2026-07-09"]["hours"], by_date["2026-07-09"]["notes"], by_date["2026-07-09"]["missing_notes"]) == (2.5, "Changed the engine oil", False)
    # A day off needs no notes.
    assert (by_date["2026-07-10"]["hours"], by_date["2026-07-10"]["missing_notes"]) == (None, False)


def test_a_work_day_without_notes_is_flagged_even_on_a_charter_day(client, admin_headers, device_headers, rules):
    push(
        client,
        device_headers,
        charters=[charter(scheduled_start=at("2026-07-07", "07:00"))],
        work_days=[day("2026-07-07", "maintenance", hours=1)],
    )

    report = get(client, admin_headers, "/admin/reports/weekly", week="2026-07-07")

    assert report["attention"]["days_without_notes"] == ["2026-07-07"]


def test_a_project_day_still_running_is_not_missing_notes_yet(client, admin_headers, device_headers, rules):
    push(client, device_headers, work_days=[day("2026-07-07", "project", started_at=at("2026-07-07", "09:00"))])

    [row] = get(client, admin_headers, "/admin/reports/days", start="2026-07-07", end="2026-07-07")["days"]

    assert (row["hours"], row["missing_notes"]) == (None, False)


@pytest.mark.parametrize("hours", [-1, 25])
def test_hours_must_fit_in_a_day(client, device_headers, hours):
    bad = day("2026-07-09", "maintenance", hours=hours)
    result = client.post("/sync/push", json={"changes": {"work_days": [bad]}}, headers=device_headers).json()

    assert [r["id"] for r in result["rejected"]] == [bad["id"]]


def test_the_owner_approves_a_repair_and_the_phone_hears_about_it(client, admin_headers, device_headers):
    engine = expense(80000, "engine", paid_by="shared", needs_approval=True)
    push(client, device_headers, expenses=[engine])
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]

    response = client.post(f"/admin/expenses/{engine['id']}/approval", json={"decision": "approved"}, headers=admin_headers)

    assert response.status_code == 200
    pulled = client.get("/sync/pull", params={"cursor": cursor}, headers=device_headers).json()["changes"]["expenses"][0]
    assert pulled["approval"] == "approved"
    # The phone later re-sends the expense (say, a receipt added). The decision stays.
    push(client, device_headers, expenses=[engine | {"updated_at": "2099-01-01T00:00:00+00:00", "photo_id": engine["id"]}])
    detail = get(client, admin_headers, "/admin/reports/expenses")
    assert detail["expenses"][0]["approval"] == "approved"


def test_an_approval_decision_must_be_approve_or_decline(client, admin_headers, device_headers):
    engine = expense(80000, "engine", paid_by="shared", needs_approval=True)
    push(client, device_headers, expenses=[engine])

    assert client.post(f"/admin/expenses/{engine['id']}/approval", json={"decision": "maybe"}, headers=admin_headers).status_code == 422
    assert client.post(f"/admin/expenses/{engine['id']}/approval", json={"decision": "declined"}, headers=admin_headers).status_code == 200


def test_the_owner_marks_dock_cash_as_deposited_and_a_later_phone_edit_keeps_it(client, admin_headers, device_headers):
    trip = charter()
    cash = payment(trip["id"], "balance", 40000)
    push(client, device_headers, charters=[trip], payments=[cash])

    assert client.post(f"/admin/payments/{cash['id']}/deposited", json={"deposited": True}, headers=admin_headers).status_code == 200
    push(client, device_headers, payments=[cash | {"updated_at": "2099-01-01T00:00:00+00:00", "amount_cents": 41000}])

    report = get(client, admin_headers, "/admin/reports/weekly", week="2026-07-10")
    assert [(p["amount_cents"], p["deposited"]) for p in report["cash"]] == [(41000, True)]


def test_the_money_checks(client, admin_headers, device_headers, rules):
    trips = [charter(scheduled_start=at(f"2026-07-{d:02d}", "07:00")) for d in (6, 7, 8)] + [charter(status="cancelled")]
    old_repair = expense(150000, "engine", at=at("2025-12-01", "10:00"), paid_by="shared")
    repairs = [expense(60000, "engine", at=at("2026-06-01", "10:00"), paid_by="shared"), expense(80000, "hull", at=at("2026-07-01", "10:00"), paid_by="shared")]
    late_cash = payment(trips[0]["id"], "balance", 30000, at=at("2026-07-06", "15:00"))
    fresh_cash = payment(trips[2]["id"], "balance", 20000, at=at("2026-07-09", "15:00"))
    push(client, device_headers, charters=trips, expenses=[old_repair, *repairs], payments=[late_cash, fresh_cash])

    # Friday July 10: Monday's cash is more than 2 business days old, Thursday's is not.
    checks = get(client, admin_headers, "/admin/reports/checks", today="2026-07-10")

    assert checks["shared_repairs"] == {
        "since": "2026-01-10", "total_cents": 140000, "company_share_cents": 70000, "cap_cents": 100000, "over_cap": False,
    }
    assert checks["set_aside"] == {"year": 2026, "charters": 3, "per_charter_cents": 5000, "total_cents": 15000}
    assert [(c["amount_cents"], c["overdue"]) for c in checks["cash_not_deposited"]] == [(30000, True), (20000, False)]


def test_with_no_rules_the_checks_say_so_instead_of_inventing_numbers(client, admin_headers):
    checks = get(client, admin_headers, "/admin/reports/checks", today="2026-07-10")

    assert checks["shared_repairs"]["company_share_cents"] is None
    assert checks["shared_repairs"]["cap_cents"] is None
    assert checks["set_aside"]["total_cents"] is None


def test_a_charter_keeps_its_booking_number(client, admin_headers, device_headers):
    trip = charter(booking_ref="W-2002")
    push(client, device_headers, charters=[trip])

    assert get(client, admin_headers, f"/admin/charters/{trip['id']}")["charter"]["booking_ref"] == "W-2002"
    assert get(client, admin_headers, "/admin/charters")["charters"][0]["booking_ref"] == "W-2002"


def test_reports_need_the_owner(client, device_headers):
    for path in ("/admin/reports/days", "/admin/reports/weekly", "/admin/reports/checks"):
        assert client.get(path, headers=device_headers).status_code == 401
