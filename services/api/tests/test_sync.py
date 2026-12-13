import uuid

import pytest

from tests.conftest import now_iso, synced


def push(client, headers, **changes):
    response = client.post("/sync/push", json={"changes": changes}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def pull(client, headers, cursor=0, limit=None):
    params = {"cursor": cursor} | ({"limit": limit} if limit else {})
    response = client.get("/sync/pull", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def a_customer(**overrides):
    return synced(name="Pat Example", phone="555-0100", email="pat@example.test") | overrides


def a_charter(customer_id=None, **overrides):
    return (
        synced(
            customer_id=customer_id,
            scheduled_start=now_iso(3600),
            scheduled_end=now_iso(4 * 3600),
            trip_type="inshore",
            party_size=4,
            status="scheduled",
            source="manual",
        )
        | overrides
    )


def test_what_the_phone_pushes_comes_back_on_pull(client, device_headers):
    customer = a_customer()
    charter = a_charter(customer["id"])

    result = push(client, device_headers, customers=[customer], charters=[charter])
    pulled = pull(client, device_headers)["changes"]

    assert result["applied"] == {"customers": [customer["id"]], "charters": [charter["id"]]}
    assert result["rejected"] == []
    assert [c["name"] for c in pulled["customers"]] == ["Pat Example"]
    assert pulled["charters"][0]["customer_id"] == customer["id"]
    assert pulled["charters"][0]["party_size"] == 4


def test_pushing_the_same_batch_twice_changes_nothing(client, device_headers):
    customer = a_customer()
    push(client, device_headers, customers=[customer])
    cursor = pull(client, device_headers)["cursor"]

    second = push(client, device_headers, customers=[customer])

    assert second["applied"] == {}
    assert second["unchanged"] == {"customers": [customer["id"]]}
    assert pull(client, device_headers, cursor=cursor)["changes"] == {}


def test_a_newer_edit_replaces_the_stored_record(client, device_headers):
    customer = a_customer()
    push(client, device_headers, customers=[customer])

    push(client, device_headers, customers=[customer | {"name": "Pat Renamed", "updated_at": now_iso(60)}])

    assert pull(client, device_headers)["changes"]["customers"][0]["name"] == "Pat Renamed"


def test_an_older_edit_arriving_late_does_not_overwrite_a_newer_one(client, device_headers):
    customer = a_customer(updated_at=now_iso(60))
    push(client, device_headers, customers=[customer])

    result = push(client, device_headers, customers=[customer | {"name": "Stale", "updated_at": now_iso(-60)}])

    assert result["unchanged"] == {"customers": [customer["id"]]}
    assert pull(client, device_headers)["changes"]["customers"][0]["name"] == "Pat Example"


def test_a_delete_is_kept_as_a_marker_and_synced(client, device_headers):
    customer = a_customer()
    push(client, device_headers, customers=[customer])

    deleted_at = now_iso(60)
    push(client, device_headers, customers=[customer | {"deleted_at": deleted_at, "updated_at": deleted_at}])

    rows = pull(client, device_headers)["changes"]["customers"]
    assert len(rows) == 1
    assert rows[0]["deleted_at"] is not None


def test_pull_returns_only_what_changed_since_the_cursor(client, device_headers):
    push(client, device_headers, customers=[a_customer()])
    cursor = pull(client, device_headers)["cursor"]
    later = a_customer(name="Second Customer")
    push(client, device_headers, customers=[later])

    result = pull(client, device_headers, cursor=cursor)

    assert [c["id"] for c in result["changes"]["customers"]] == [later["id"]]
    assert result["cursor"] > cursor
    assert pull(client, device_headers, cursor=result["cursor"])["changes"] == {}


def test_pull_pages_through_large_change_sets_without_skipping(client, device_headers):
    customers = [a_customer(name=f"Customer {n}") for n in range(5)]
    charters = [a_charter() for _ in range(4)]
    push(client, device_headers, customers=customers, charters=charters)
    expected = {r["id"] for r in customers + charters}

    seen, cursor, pages = set(), 0, 0
    while True:
        page = pull(client, device_headers, cursor=cursor, limit=2)
        seen |= {r["id"] for name, rows in page["changes"].items() if name in ("customers", "charters") for r in rows}
        cursor, pages = page["cursor"], pages + 1
        if not page["has_more"]:
            break

    assert seen == expected
    assert pages >= 5


def test_a_bad_record_is_rejected_without_blocking_the_rest_of_the_batch(client, device_headers):
    good = a_customer()
    bad = a_charter(party_size=0)

    result = push(client, device_headers, customers=[good], charters=[bad])

    assert result["applied"] == {"customers": [good["id"]]}
    assert [(r["table"], r["id"]) for r in result["rejected"]] == [("charters", bad["id"])]
    assert "party_size" in result["rejected"][0]["reason"]


def test_an_unknown_table_is_rejected(client, device_headers):
    record = synced(anything="x")

    result = push(client, device_headers, pirates=[record])

    assert result["rejected"] == [{"table": "pirates", "id": record["id"], "reason": "unknown table"}]


def test_records_are_stamped_with_the_real_device_not_what_the_phone_claims(client, admin_headers, device_headers):
    real_device = client.get("/admin/devices", headers=admin_headers).json()[0]["id"]

    push(client, device_headers, customers=[a_customer(device_id=str(uuid.uuid4()))])

    assert pull(client, device_headers)["changes"]["customers"][0]["device_id"] == real_device


def test_settings_reach_the_phone_on_first_pull(client, device_headers):
    settings = pull(client, device_headers)["changes"]["settings"][0]["data"]

    assert settings["engines"] == 1
    assert "fuel" in settings["expense_categories"]
    assert settings["waiver_enabled"] is False
    assert settings["time_zone"] == "America/New_York"


@pytest.mark.parametrize(
    "table, record",
    [
        ("shifts", synced(clock_in_at=now_iso(-3600), clock_out_at=now_iso(), notes="", edited=False)),
        ("customers", a_customer()),
        ("charters", a_charter()),
        ("payments", synced(charter_id=str(uuid.uuid4()), kind="deposit", amount_cents=15000, method="cash", received_at=now_iso())),
        ("engine_readings", synced(charter_id=str(uuid.uuid4()), engine="single", phase="start", hours=1234.5, photo_id=None)),
        ("expenses", synced(charter_id=None, category="fuel", amount_cents=8250, vendor="Marina", payment_method="card", spent_at=now_iso(), notes="", photo_id=None)),
        ("signoffs", synced(charter_id=str(uuid.uuid4()), kind="waiver", signer_name="Pat Example", signature_photo_id=None, waiver_accepted=True, waiver_version=1, signed_at=now_iso())),
        ("media", synced(kind="receipt", content_type="image/jpeg", size_bytes=1234, sha256="a" * 64)),
    ],
)
def test_every_kind_of_record_round_trips(client, device_headers, table, record):
    result = push(client, device_headers, **{table: [record]})

    assert result["rejected"] == []
    stored = pull(client, device_headers)["changes"][table][0]
    for field, value in record.items():
        if field in ("created_at", "updated_at") or field.endswith("_at"):
            continue
        assert stored[field] == value, field


@pytest.mark.parametrize(
    "table, record, bad_field",
    [
        ("payments", synced(charter_id=str(uuid.uuid4()), kind="deposit", amount_cents=-1, method="cash", received_at=now_iso()), "amount_cents"),
        ("payments", synced(charter_id=str(uuid.uuid4()), kind="bribe", amount_cents=100, method="cash", received_at=now_iso()), "kind"),
        ("signoffs", synced(charter_id=str(uuid.uuid4()), kind="completion", signer_name="P", rating=6, signed_at=now_iso()), "rating"),
        ("engine_readings", synced(charter_id=str(uuid.uuid4()), engine="single", phase="start", hours=-5), "hours"),
        ("customers", {"id": "not-a-uuid", "created_at": now_iso(), "updated_at": now_iso(), "name": "x"}, "id"),
    ],
)
def test_impossible_values_are_rejected(client, device_headers, table, record, bad_field):
    result = push(client, device_headers, **{table: [record]})

    assert result["applied"] == {}
    assert bad_field in result["rejected"][0]["reason"]


# --- Customer sign-off lock -------------------------------------------------------------------


def a_completed_trip():
    charter = a_charter(status="completed", locked_at=now_iso())
    signoff = synced(
        charter_id=charter["id"], kind="completion", signer_name="Pat Example", rating=5,
        comment="Great day", signed_at=now_iso(),
    )
    tip = synced(charter_id=charter["id"], kind="tip", amount_cents=4000, method="cash", received_at=now_iso())
    return charter, signoff, tip


def test_the_sign_off_arrives_together_with_the_lock(client, device_headers):
    charter, signoff, tip = a_completed_trip()

    result = push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])

    assert result["rejected"] == []
    assert pull(client, device_headers)["changes"]["charters"][0]["locked_at"] is not None


def test_resending_a_locked_trip_after_a_dropped_connection_is_harmless(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])

    again = push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])

    assert again["rejected"] == []
    assert again["applied"] == {}


def test_a_sign_off_and_tip_that_arrive_in_a_later_push_than_the_lock_are_still_saved(client, device_headers):
    # Poor signal can split one moment on the phone across several pushes. Nothing may be lost.
    charter, signoff, tip = a_completed_trip()
    charter["locked_at"] = now_iso(1)
    push(client, device_headers, charters=[charter])

    result = push(client, device_headers, signoffs=[signoff], payments=[tip])

    assert result["rejected"] == []
    assert result["applied"] == {"payments": [tip["id"]], "signoffs": [signoff["id"]]}


def test_after_the_customer_signs_off_the_rating_cannot_be_changed(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])

    result = push(client, device_headers, signoffs=[signoff | {"rating": 1, "updated_at": now_iso(60)}])

    assert result["rejected"] == [{"table": "signoffs", "id": signoff["id"], "reason": "charter is locked"}]
    assert pull(client, device_headers)["changes"]["signoffs"][0]["rating"] == 5


def test_after_sign_off_the_tip_cannot_be_changed_or_deleted(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])

    changed = push(client, device_headers, payments=[tip | {"amount_cents": 1, "updated_at": now_iso(60)}])
    deleted = push(client, device_headers, payments=[tip | {"deleted_at": now_iso(90), "updated_at": now_iso(90)}])

    assert changed["rejected"][0]["reason"] == "charter is locked"
    assert deleted["rejected"][0]["reason"] == "charter is locked"
    stored = pull(client, device_headers)["changes"]["payments"][0]
    assert (stored["amount_cents"], stored["deleted_at"]) == (4000, None)


def test_after_sign_off_the_tip_cannot_be_moved_to_another_trip(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    other = a_charter()
    push(client, device_headers, charters=[charter, other], signoffs=[signoff], payments=[tip])

    result = push(client, device_headers, payments=[tip | {"charter_id": other["id"], "updated_at": now_iso(60)}])

    assert result["rejected"][0]["reason"] == "charter is locked"


def test_after_sign_off_a_second_sign_off_cannot_be_added(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])
    forged = synced(charter_id=charter["id"], kind="completion", signer_name="Someone", rating=1, signed_at=now_iso())

    result = push(client, device_headers, signoffs=[forged])

    assert result["rejected"][0]["reason"] == "charter is locked"


def test_a_lock_cannot_be_removed(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])

    push(client, device_headers, charters=[charter | {"locked_at": None, "status": "in_progress", "notes": "edited", "updated_at": now_iso(60)}])

    stored = pull(client, device_headers)["changes"]["charters"][0]
    assert stored["locked_at"] is not None
    assert stored["status"] == "completed"
    assert stored["notes"] == "edited"


def test_expenses_and_balance_payments_can_still_be_added_after_sign_off(client, device_headers):
    charter, signoff, tip = a_completed_trip()
    push(client, device_headers, charters=[charter], signoffs=[signoff], payments=[tip])
    fuel = synced(charter_id=charter["id"], category="fuel", amount_cents=9000, spent_at=now_iso())
    balance = synced(charter_id=charter["id"], kind="balance", amount_cents=30000, method="card", received_at=now_iso())

    result = push(client, device_headers, expenses=[fuel], payments=[balance])

    assert result["rejected"] == []


def test_a_charter_keeps_its_agreed_trip_price(client, device_headers):
    priced = a_charter(price_cents=65000)
    unpriced = a_charter()

    push(client, device_headers, charters=[priced, unpriced])
    pulled = {c["id"]: c["price_cents"] for c in pull(client, device_headers)["changes"]["charters"]}

    assert pulled == {priced["id"]: 65000, unpriced["id"]: None}


def test_a_negative_trip_price_is_refused(client, device_headers):
    result = push(client, device_headers, charters=[a_charter(price_cents=-1)])

    assert result["applied"] == {}
    assert len(result["rejected"]) == 1


def a_work_day(**overrides):
    return synced(day="2026-07-10", kind="project") | overrides


def test_a_project_day_with_its_times_and_places_comes_back_on_pull(client, device_headers):
    day = a_work_day(
        started_at=now_iso(-7 * 3600), ended_at=now_iso(-600), site="Office",
        start_lat=27.95, start_lng=-82.46, end_lat=27.95, end_lng=-82.46,
    )
    off = a_work_day(day="2026-07-11", kind="off")

    result = push(client, device_headers, work_days=[day, off])
    pulled = {d["id"]: d for d in pull(client, device_headers)["changes"]["work_days"]}

    assert result["rejected"] == []
    assert pulled[day["id"]]["site"] == "Office"
    assert pulled[day["id"]]["start_lat"] == 27.95
    assert pulled[day["id"]]["ended_at"] is not None
    assert pulled[off["id"]] | {"kind": "off", "day": "2026-07-11", "started_at": None} == pulled[off["id"]]


@pytest.mark.parametrize("bad", [{"kind": "holiday"}, {"day": "July 10"}, {"start_lat": 123.0}])
def test_a_work_day_that_makes_no_sense_is_refused(client, device_headers, bad):
    result = push(client, device_headers, work_days=[a_work_day(**bad)])

    assert result["applied"] == {}
    assert len(result["rejected"]) == 1


def test_an_expense_records_who_pays_and_whether_it_needs_approval(client, device_headers):
    day = a_work_day(kind="maintenance")
    estimate = str(uuid.uuid4())
    repair = synced(
        category="motor", amount_cents=80000, spent_at=now_iso(), paid_by="shared", needs_approval=True,
        estimate_photo_id=estimate, work_day_id=day["id"],
    )
    plain = synced(category="bait", amount_cents=2500, spent_at=now_iso())

    push(client, device_headers, work_days=[day], expenses=[repair, plain])
    pulled = {e["id"]: e for e in pull(client, device_headers)["changes"]["expenses"]}

    assert pulled[repair["id"]] | {
        "paid_by": "shared", "needs_approval": True, "estimate_photo_id": estimate, "work_day_id": day["id"],
    } == pulled[repair["id"]]
    # An older app that knows none of this still works: the business pays, nothing to approve.
    assert pulled[plain["id"]] | {"paid_by": "company", "needs_approval": False, "work_day_id": None} == pulled[plain["id"]]


def test_an_unknown_payer_is_refused(client, device_headers):
    result = push(client, device_headers, expenses=[synced(category="bait", amount_cents=1, spent_at=now_iso(), paid_by="nobody")])

    assert len(result["rejected"]) == 1
