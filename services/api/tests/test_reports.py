import csv
import io

import pytest

from tests.conftest import synced

# Times are written in UTC. The business runs on US Eastern time (UTC-4 in July).
JULY_10_9AM_EASTERN = "2026-07-10T13:00:00+00:00"


def push(client, headers, **changes):
    response = client.post("/sync/push", json={"changes": changes}, headers=headers)
    assert response.json()["rejected"] == [], response.text


def get(client, headers, path, **params):
    response = client.get(path, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def charter(**overrides):
    return (
        synced(
            scheduled_start=JULY_10_9AM_EASTERN, scheduled_end="2026-07-10T17:00:00+00:00",
            trip_type="offshore", party_size=4, status="completed", source="manual",
        )
        | overrides
    )


def payment(charter_id, kind, cents, at=JULY_10_9AM_EASTERN, **overrides):
    return synced(charter_id=charter_id, kind=kind, amount_cents=cents, method="cash", received_at=at) | overrides


def expense(cents, category="fuel", charter_id=None, at=JULY_10_9AM_EASTERN, **overrides):
    return synced(charter_id=charter_id, category=category, amount_cents=cents, spent_at=at) | overrides


@pytest.fixture
def a_trip(client, device_headers):
    """One completed charter: $100 deposit + $300 balance, $40 tip, $90 fuel, 5 engine hours, 5 stars."""
    customer = synced(name="Pat Example", phone="555-0100", email="pat@example.test")
    trip = charter(customer_id=customer["id"])
    push(
        client,
        device_headers,
        customers=[customer],
        charters=[trip],
        payments=[payment(trip["id"], "deposit", 10000), payment(trip["id"], "balance", 30000), payment(trip["id"], "tip", 4000)],
        expenses=[expense(9000, charter_id=trip["id"], vendor="Marina Fuel Dock")],
        engine_readings=[
            synced(charter_id=trip["id"], engine="single", phase="start", hours=1500.0),
            synced(charter_id=trip["id"], engine="single", phase="end", hours=1505.0),
        ],
        signoffs=[synced(charter_id=trip["id"], kind="completion", signer_name="Pat Example", rating=5, comment="Great", signed_at=JULY_10_9AM_EASTERN)],
    )
    return trip


def test_charter_list_shows_money_per_trip(client, admin_headers, a_trip):
    result = get(client, admin_headers, "/admin/charters", start="2026-07-01", end="2026-07-31")

    row = result["charters"][0]
    assert row["customer_name"] == "Pat Example"
    assert (row["revenue_cents"], row["tip_cents"], row["expense_cents"], row["net_cents"]) == (40000, 4000, 9000, 35000)
    assert row["rating"] == 5
    assert result["totals"] == {"revenue_cents": 40000, "tip_cents": 4000, "expense_cents": 9000, "net_cents": 35000}


def test_deleted_records_do_not_count(client, admin_headers, device_headers, a_trip):
    gone = payment(a_trip["id"], "balance", 99900) | {"deleted_at": JULY_10_9AM_EASTERN}
    push(client, device_headers, payments=[gone], charters=[charter(deleted_at=JULY_10_9AM_EASTERN)])

    result = get(client, admin_headers, "/admin/charters", start="2026-07-01", end="2026-07-31")

    assert len(result["charters"]) == 1
    assert result["totals"]["revenue_cents"] == 40000


def test_dates_are_judged_in_eastern_time_not_utc(client, admin_headers, device_headers):
    # 02:00 UTC on July 1 is still 10 pm on June 30 in Florida.
    push(client, device_headers, charters=[charter(scheduled_start="2026-07-01T02:00:00+00:00")])

    june = get(client, admin_headers, "/admin/charters", start="2026-06-30", end="2026-06-30")
    july = get(client, admin_headers, "/admin/charters", start="2026-07-01", end="2026-07-31")

    assert len(june["charters"]) == 1
    assert july["charters"] == []


def test_charter_detail_has_everything_for_one_trip(client, admin_headers, a_trip):
    detail = get(client, admin_headers, f"/admin/charters/{a_trip['id']}")

    assert detail["customer"]["phone"] == "555-0100"
    assert sorted(p["kind"] for p in detail["payments"]) == ["balance", "deposit", "tip"]
    assert detail["expenses"][0]["vendor"] == "Marina Fuel Dock"
    assert detail["signoffs"][0]["rating"] == 5
    assert detail["summary"] == {
        "revenue_cents": 40000, "tip_cents": 4000, "expense_cents": 9000, "net_cents": 35000,
        "engine_hours": [{"engine": "single", "start": 1500.0, "end": 1505.0, "used": 5.0}],
    }


def test_engine_hours_used_is_unknown_until_the_end_reading_exists(client, admin_headers, device_headers):
    trip = charter(status="in_progress")
    push(client, device_headers, charters=[trip], engine_readings=[synced(charter_id=trip["id"], engine="port", phase="start", hours=200.5)])

    summary = get(client, admin_headers, f"/admin/charters/{trip['id']}")["summary"]

    assert summary["engine_hours"] == [{"engine": "port", "start": 200.5, "end": None, "used": None}]


def test_unknown_charter_is_not_found(client, admin_headers):
    assert client.get("/admin/charters/3f2b8a52-3d0c-4e0e-9a43-0f7f2f1f9f10", headers=admin_headers).status_code == 404


def test_hours_worked_by_week_and_month(client, admin_headers, device_headers):
    push(
        client,
        device_headers,
        shifts=[
            # Mon Jul 6: 8:00-12:30 Eastern = 4.5 h.   Fri Jul 10: 9:00-17:00 = 8 h.   Mon Jul 13: 2 h.
            synced(clock_in_at="2026-07-06T12:00:00+00:00", clock_out_at="2026-07-06T16:30:00+00:00"),
            synced(clock_in_at="2026-07-10T13:00:00+00:00", clock_out_at="2026-07-10T21:00:00+00:00", edited=True),
            synced(clock_in_at="2026-07-13T13:00:00+00:00", clock_out_at="2026-07-13T15:00:00+00:00"),
            # Still clocked in: listed, but not counted.
            synced(clock_in_at="2026-07-14T13:00:00+00:00", clock_out_at=None),
        ],
    )

    report = get(client, admin_headers, "/admin/reports/hours", start="2026-07-01", end="2026-07-31")

    assert report["by_week"] == [{"week_start": "2026-07-06", "hours": 12.5}, {"week_start": "2026-07-13", "hours": 2.0}]
    assert report["by_month"] == [{"month": "2026-07", "hours": 14.5}]
    assert report["total_hours"] == 14.5
    assert len(report["shifts"]) == 4
    assert [s["hours"] for s in report["shifts"]] == [4.5, 8.0, 2.0, None]
    assert report["shifts"][1]["edited"] is True


def test_expenses_by_category_include_general_business_expenses(client, admin_headers, device_headers, a_trip):
    push(client, device_headers, expenses=[expense(2500, "bait"), expense(1000, "fuel", vendor="Gas Station")])

    report = get(client, admin_headers, "/admin/reports/expenses", start="2026-07-01", end="2026-07-31")

    assert report["by_category"] == [
        {"category": "fuel", "total_cents": 10000, "count": 2},
        {"category": "bait", "total_cents": 2500, "count": 1},
    ]
    assert report["total_cents"] == 12500
    assert len(report["expenses"]) == 3


def test_profit_and_loss_by_month(client, admin_headers, device_headers, a_trip):
    push(client, device_headers, expenses=[expense(5000, "maintenance", at="2026-08-03T14:00:00+00:00")])

    report = get(client, admin_headers, "/admin/reports/pnl", year=2026)

    months = {m["month"]: m for m in report["months"]}
    assert len(months) == 12
    assert months["2026-07"] == {"month": "2026-07", "revenue_cents": 40000, "tip_cents": 4000, "expense_cents": 9000, "net_cents": 35000}
    assert months["2026-08"]["net_cents"] == -5000
    assert months["2026-01"]["net_cents"] == 0
    assert report["totals"] == {"revenue_cents": 40000, "tip_cents": 4000, "expense_cents": 14000, "net_cents": 30000}


def test_money_received_late_at_night_lands_in_the_right_eastern_month(client, admin_headers, device_headers):
    trip = charter()
    push(client, device_headers, charters=[trip], payments=[payment(trip["id"], "deposit", 5000, at="2026-08-01T02:00:00+00:00")])

    months = {m["month"]: m for m in get(client, admin_headers, "/admin/reports/pnl", year=2026)["months"]}

    assert months["2026-07"]["revenue_cents"] == 5000
    assert months["2026-08"]["revenue_cents"] == 0


def _csv(client, headers, name, **params):
    response = client.get(f"/admin/export/{name}.csv", params=params, headers=headers)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/csv")
    assert f'filename="{name}' in response.headers["content-disposition"]
    return list(csv.DictReader(io.StringIO(response.text)))


def test_csv_export_of_charters(client, admin_headers, a_trip):
    rows = _csv(client, admin_headers, "charters", start="2026-07-01", end="2026-07-31")

    assert len(rows) == 1
    assert rows[0]["customer"] == "Pat Example"
    assert rows[0]["date"] == "2026-07-10"
    assert (rows[0]["revenue"], rows[0]["tip"], rows[0]["expenses"], rows[0]["net"]) == ("400.00", "40.00", "90.00", "350.00")


def test_csv_export_of_payments_and_expenses(client, admin_headers, a_trip):
    payments = _csv(client, admin_headers, "payments", start="2026-07-01", end="2026-07-31")
    expenses = _csv(client, admin_headers, "expenses", start="2026-07-01", end="2026-07-31")

    assert sorted(p["amount"] for p in payments) == ["100.00", "300.00", "40.00"]
    assert expenses[0]["vendor"] == "Marina Fuel Dock"
    assert expenses[0]["amount"] == "90.00"


def test_csv_cells_cannot_smuggle_spreadsheet_formulas(client, admin_headers, device_headers):
    push(client, device_headers, expenses=[expense(100, vendor='=HYPERLINK("http://evil.test","click")')])

    rows = _csv(client, admin_headers, "expenses", start="2026-07-01", end="2026-07-31")

    assert rows[0]["vendor"].startswith("'=")


def test_unknown_export_is_not_found(client, admin_headers):
    assert client.get("/admin/export/passwords.csv", headers=admin_headers).status_code == 404


@pytest.mark.parametrize(
    "path",
    ["/admin/charters", "/admin/reports/hours", "/admin/reports/expenses", "/admin/reports/pnl?year=2026", "/admin/export/charters.csv"],
)
def test_reports_are_for_the_signed_in_admin_only(client, device_headers, path):
    assert client.get(path).status_code == 401
    assert client.get(path, headers=device_headers).status_code == 401


def test_the_captains_own_costs_are_listed_but_never_counted_as_business_spending(client, admin_headers, device_headers, a_trip):
    push(
        client,
        device_headers,
        expenses=[expense(2500, "cleaning", charter_id=a_trip["id"], paid_by="captain"), expense(60000, "engine", paid_by="shared")],
    )
    july = {"start": "2026-07-01", "end": "2026-07-31"}

    trips = get(client, admin_headers, "/admin/charters", **july)
    detail = get(client, admin_headers, f"/admin/charters/{a_trip['id']}")
    spending = get(client, admin_headers, "/admin/reports/expenses", **july)
    year = get(client, admin_headers, "/admin/reports/pnl", year=2026)

    assert trips["charters"][0]["expense_cents"] == 9000
    assert detail["summary"]["expense_cents"] == 9000
    assert sorted(e["paid_by"] for e in detail["expenses"]) == ["captain", "company"]
    assert spending["total_cents"] == 69000
    assert {c["category"] for c in spending["by_category"]} == {"fuel", "engine"}
    assert len(spending["expenses"]) == 3
    assert year["totals"]["expense_cents"] == 69000
