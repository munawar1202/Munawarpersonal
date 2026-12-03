"""Cancelling with a reason, rescheduling with a reason, and recording refunds."""

from datetime import datetime, timezone

import pytest

from app import models, wix_sync
from tests.conftest import synced
from tests.test_owner_charters import NEW, add
from tests.test_reports import charter, get, payment, push
from tests.test_wix_sync import FakeWix, wix_booking

REASON = {"reason": "Weather", "note": "Small craft advisory"}


def pull(client, headers, cursor=0):
    return client.get("/sync/pull", params={"cursor": cursor}, headers=headers).json()["changes"]


# --- from the phone --------------------------------------------------------------------------


def test_the_phone_cancels_with_a_reason_and_the_change_is_logged(client, admin_headers, device_headers):
    trip = charter(status="scheduled")
    push(client, device_headers, charters=[trip])
    # Later than anything the server stamps, so this phone edit is always the newest.
    stamp = "2099-01-01T12:00:00+00:00"
    cancelled = trip | {"status": "cancelled", "cancel_reason": "Weather", "cancel_note": "Storms", "cancelled_at": stamp, "updated_at": stamp}
    event = synced(charter_id=trip["id"], kind="cancelled", reason="Weather", note="Storms", at=stamp, by="phone")

    push(client, device_headers, charters=[cancelled], charter_events=[event])

    detail = get(client, admin_headers, f"/admin/charters/{trip['id']}")
    assert detail["charter"] | {"status": "cancelled", "cancel_reason": "Weather", "cancel_note": "Storms"} == detail["charter"]
    assert [(e["kind"], e["reason"], e["by"]) for e in detail["events"]] == [("cancelled", "Weather", "phone")]


def test_a_reschedule_from_the_phone_keeps_where_it_moved_from(client, admin_headers, device_headers):
    trip = charter(status="scheduled")
    push(client, device_headers, charters=[trip])
    event = synced(
        charter_id=trip["id"], kind="rescheduled", reason="Customer asked", note="", at="2026-07-09T12:00:00+00:00", by="phone",
        from_start=trip["scheduled_start"], to_start="2026-07-12T13:00:00+00:00",
    )

    push(client, device_headers, charters=[trip | {"scheduled_start": "2026-07-12T13:00:00+00:00", "updated_at": "2099-01-01T12:00:00+00:00"}], charter_events=[event])

    [logged] = get(client, admin_headers, f"/admin/charters/{trip['id']}")["events"]
    assert (logged["from_start"][:16], logged["to_start"][:16]) == ("2026-07-10T13:00", "2026-07-12T13:00")


@pytest.mark.parametrize("bad", [{"kind": "deleted"}, {"by": "someone"}])
def test_a_change_record_that_makes_no_sense_is_refused(client, device_headers, bad):
    event = synced(charter_id=synced()["id"], kind="cancelled", reason="Weather", at="2026-07-09T12:00:00+00:00", by="phone") | bad

    result = client.post("/sync/push", json={"changes": {"charter_events": [event]}}, headers=device_headers).json()

    assert len(result["rejected"]) == 1


def test_a_refund_from_the_phone_lowers_revenue_but_not_below_what_was_kept(client, admin_headers, device_headers):
    trip = charter()
    deposit = payment(trip["id"], "deposit", 20000)
    refund = payment(trip["id"], "refund", 15000, method="Zelle", note="Weather, partial refund", photo_id=synced()["id"])

    push(client, device_headers, charters=[trip], payments=[deposit, refund])

    detail = get(client, admin_headers, f"/admin/charters/{trip['id']}")
    assert detail["summary"]["revenue_cents"] == 5000
    assert [p["kind"] for p in detail["payments"]] == ["deposit", "refund"]
    year = get(client, admin_headers, "/admin/reports/pnl", year=2026)
    assert year["totals"]["revenue_cents"] == 5000


def test_a_refund_can_be_recorded_after_the_customer_signed_off(client, device_headers):
    trip = charter(locked_at="2026-07-10T17:00:00+00:00")
    push(client, device_headers, charters=[trip])

    result = client.post(
        "/sync/push", json={"changes": {"payments": [payment(trip["id"], "refund", 10000, note="No fish, no fee")]}}, headers=device_headers
    ).json()

    assert result["rejected"] == []


# --- from the back office --------------------------------------------------------------------


def test_the_owner_cancels_with_a_reason_and_the_phone_gets_it(client, admin_headers, device_headers):
    created = add(client, admin_headers)
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]

    response = client.post(f"/admin/charters/{created['id']}/cancel", json=REASON, headers=admin_headers)

    assert response.status_code == 200
    changes = pull(client, device_headers, cursor)
    assert changes["charters"][0] | {"status": "cancelled", "cancel_reason": "Weather", "cancel_note": "Small craft advisory"} == changes["charters"][0]
    assert [(e["kind"], e["by"], e["reason"]) for e in changes["charter_events"]] == [("cancelled", "back_office", "Weather")]


def test_cancelling_needs_a_reason(client, admin_headers):
    created = add(client, admin_headers)

    assert client.post(f"/admin/charters/{created['id']}/cancel", json={"reason": ""}, headers=admin_headers).status_code == 422
    assert client.post(f"/admin/charters/{created['id']}/cancel", headers=admin_headers).status_code == 422


def test_the_owner_puts_a_cancelled_charter_back(client, admin_headers):
    created = add(client, admin_headers)
    client.post(f"/admin/charters/{created['id']}/cancel", json=REASON, headers=admin_headers)

    response = client.post(f"/admin/charters/{created['id']}/restore", headers=admin_headers)

    assert response.status_code == 200
    detail = get(client, admin_headers, f"/admin/charters/{created['id']}")
    assert (detail["charter"]["status"], detail["charter"]["cancel_reason"]) == ("scheduled", "")
    assert [e["kind"] for e in detail["events"]] == ["cancelled", "restored"]


def test_moving_a_charter_in_the_back_office_needs_a_reason_and_is_logged(client, admin_headers):
    created = add(client, admin_headers)
    moved = NEW | {"scheduled_start": "2026-07-16T11:00:00+00:00"}

    assert client.put(f"/admin/charters/{created['id']}", json=moved, headers=admin_headers).status_code == 422
    response = client.put(f"/admin/charters/{created['id']}", json=moved | {"change_reason": "Weather", "change_note": "Wind"}, headers=admin_headers)

    assert response.status_code == 200
    [event] = get(client, admin_headers, f"/admin/charters/{created['id']}")["events"]
    assert (event["kind"], event["reason"], event["by"], event["to_start"][:10]) == ("rescheduled", "Weather", "back_office", "2026-07-16")


def test_other_changes_need_no_reason(client, admin_headers):
    created = add(client, admin_headers)

    response = client.put(f"/admin/charters/{created['id']}", json=NEW | {"party_size": 6}, headers=admin_headers)

    assert response.status_code == 200
    assert get(client, admin_headers, f"/admin/charters/{created['id']}")["events"] == []


def test_the_owner_records_a_refund(client, admin_headers, device_headers):
    created = add(client, admin_headers)
    cursor = client.get("/sync/pull", headers=device_headers).json()["cursor"]

    response = client.post(
        f"/admin/charters/{created['id']}/refunds",
        json={"amount_cents": 15000, "method": "Zelle", "note": "Weather cancellation"},
        headers=admin_headers,
    )

    assert response.status_code == 201
    [refund] = pull(client, device_headers, cursor)["payments"]
    assert (refund["kind"], refund["amount_cents"], refund["method"], refund["note"]) == ("refund", 15000, "Zelle", "Weather cancellation")


def test_a_refund_needs_an_amount(client, admin_headers):
    created = add(client, admin_headers)

    assert client.post(f"/admin/charters/{created['id']}/refunds", json={"amount_cents": 0, "method": "cash"}, headers=admin_headers).status_code == 422


def test_a_wix_booking_is_cancelled_and_moved_in_wix_not_here(client, admin_headers, db):
    wix_sync.sync(db, FakeWix([wix_booking()]), datetime(2026, 12, 2, 15, tzinfo=timezone.utc))
    trip_id = db.query(models.Charter).one().id

    cancel = client.post(f"/admin/charters/{trip_id}/cancel", json=REASON, headers=admin_headers)
    move = client.put(
        f"/admin/charters/{trip_id}",
        json=NEW | {"scheduled_start": "2027-01-05T13:00:00+00:00", "change_reason": "Weather"},
        headers=admin_headers,
    )

    assert cancel.status_code == 409 and "Wix" in cancel.json()["detail"]
    assert move.status_code == 409 and "Wix" in move.json()["detail"]


# --- the weekly report -----------------------------------------------------------------------


def test_the_weekly_report_lists_cancellations_reschedules_and_refunds(client, admin_headers, device_headers):
    trip = charter(status="cancelled", cancel_reason="Weather")
    event = synced(charter_id=trip["id"], kind="cancelled", reason="Weather", at="2026-07-09T12:00:00+00:00", by="phone")
    refund = payment(trip["id"], "refund", 20000, method="Zelle", at="2026-07-09T15:00:00+00:00")
    push(client, device_headers, charters=[trip], charter_events=[event], payments=[refund])

    report = get(client, admin_headers, "/admin/reports/weekly", week="2026-07-08")

    assert [(c["kind"], c["reason"], c["by"]) for c in report["changes"]] == [("cancelled", "Weather", "phone")]
    assert [(r["amount_cents"], r["method"]) for r in report["refunds"]] == [(20000, "Zelle")]


# --- Wix -------------------------------------------------------------------------------------

NOW = datetime(2026, 12, 2, 15, tzinfo=timezone.utc)


def test_a_cancellation_or_move_in_wix_is_logged_as_coming_from_wix(db):
    wix_sync.sync(db, FakeWix([wix_booking()]), NOW)
    moved = wix_booking(booking={"startDate": "2026-12-30T13:00:00.000Z", "updatedDate": "2026-12-01T09:00:00.000Z"})
    wix_sync.sync(db, FakeWix([moved]), NOW)
    cancelled = wix_booking(booking={"startDate": "2026-12-30T13:00:00.000Z", "status": "CANCELED", "updatedDate": "2026-12-01T10:00:00.000Z"})
    wix_sync.sync(db, FakeWix([cancelled]), NOW)

    events = db.query(models.CharterEvent).order_by(models.CharterEvent.at).all()
    assert [(e.kind, e.by, e.reason) for e in events] == [("rescheduled", "wix", "Moved in Wix"), ("cancelled", "wix", "Cancelled in Wix")]
    trip = db.query(models.Charter).one()
    assert (trip.status, trip.cancel_reason) == ("cancelled", "Cancelled in Wix")


def test_a_refund_made_in_wix_comes_in_as_a_refund(db):
    refunded = wix_booking(
        booking={"status": "CANCELED", "paymentStatus": "REFUNDED"},
        order={"number": 10042, "totalPrice": {"amount": "599.00"}, "balance": {"amount": "449.00"}},
    )
    wix_sync.sync(db, FakeWix([wix_booking()]), NOW)
    refunded["booking"]["updatedDate"] = "2026-12-01T09:00:00.000Z"
    refunded["transactions"] = {"refundSumAmounts": "150.00"}
    # After a full refund of the $150 deposit, nothing is kept: paid back to the same 0 net.
    refunded["order"]["balance"] = {"amount": "599.00"}

    fake = FakeWix([refunded])
    wix_sync.sync(db, fake, NOW)

    assert fake.requests[0]["withEcomTransactions"] is True
    kinds = {p.kind: p.amount_cents for p in db.query(models.Payment).filter(models.Payment.deleted_at.is_(None))}
    assert kinds == {"deposit": 15000, "refund": 15000}


def test_the_reasons_list_is_an_owner_setting(client, admin_headers):
    settings = client.get("/admin/settings", headers=admin_headers).json()

    assert "Weather" in settings["change_reasons"]
    updated = client.put("/admin/settings", json=settings | {"change_reasons": ["Weather", "Customer asked"]}, headers=admin_headers)
    assert updated.json()["change_reasons"] == ["Weather", "Customer asked"]


def test_empty_cancellation_and_note_fields_from_a_phone_are_accepted_as_blank(client, admin_headers, device_headers):
    trip = charter(status="scheduled", cancel_reason=None, cancel_note=None)
    tip = payment(trip["id"], "tip", 2000, note=None)

    result = client.post("/sync/push", json={"changes": {"charters": [trip], "payments": [tip]}}, headers=device_headers).json()

    assert result["rejected"] == []
    detail = get(client, admin_headers, f"/admin/charters/{trip['id']}")
    assert (detail["charter"]["cancel_reason"], detail["payments"][0]["note"]) == ("", "")
