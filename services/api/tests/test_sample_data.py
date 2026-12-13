import httpx
from sqlalchemy import func, select

from app import models, sample_data
from app.sync import SYNCED


def _row_counts(db) -> dict[str, int]:
    return {name: db.scalar(select(func.count()).select_from(model)) for name, (model, _) in SYNCED.items()}


def test_sample_data_fills_every_report(client, admin_headers, db):
    sample_data.load(db)

    charters = client.get("/admin/charters", headers=admin_headers).json()
    hours = client.get("/admin/reports/hours", headers=admin_headers).json()
    expenses = client.get("/admin/reports/expenses", headers=admin_headers).json()

    assert len(charters["charters"]) >= 10
    assert charters["totals"]["revenue_cents"] > 0
    assert hours["total_hours"] > 0
    assert len(expenses["by_category"]) >= 3
    assert all("sample" in c["customer_name"].lower() for c in charters["charters"] if c["customer_name"])


def test_sample_photos_can_actually_be_viewed(client, admin_headers, db):
    sample_data.load(db)
    photo_id = db.scalar(select(models.Media.id).limit(1))

    link = client.get(f"/admin/media/{photo_id}/url", headers=admin_headers).json()["url"]

    assert httpx.get(link).content.startswith(b"\x89PNG")


def test_loading_twice_does_not_duplicate(db):
    sample_data.load(db)
    before = _row_counts(db)

    sample_data.load(db)

    assert _row_counts(db) == before


def test_clearing_removes_sample_data_and_nothing_else(client, device_headers, db):
    real = {"id": "7d0c3a6e-5a59-4d5b-9d55-4a8f3f0f6a11", "created_at": "2026-07-01T12:00:00+00:00",
            "updated_at": "2026-07-01T12:00:00+00:00", "name": "A Real Customer"}
    client.post("/sync/push", json={"changes": {"customers": [real]}}, headers=device_headers)
    sample_data.load(db)

    sample_data.clear(db)

    counts = _row_counts(db)
    assert counts.pop("customers") == 1
    assert counts.pop("task_types") == 5  # the starting types, from the migration
    assert set(counts.values()) == {0}
    assert db.scalar(select(func.count()).select_from(models.Device)) == 1
