from fastapi.testclient import TestClient

from app import main

client = TestClient(main.app)


def _boom():
    raise RuntimeError("connection refused")


def test_health_ok_when_database_and_storage_respond(monkeypatch):
    monkeypatch.setattr(main, "ping_database", lambda: None)
    monkeypatch.setattr(main, "ping_storage", lambda: None)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok", "storage": "ok"}


def test_health_reports_which_part_is_down(monkeypatch):
    monkeypatch.setattr(main, "ping_database", _boom)
    monkeypatch.setattr(main, "ping_storage", lambda: None)

    response = client.get("/health")

    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "database": "down", "storage": "ok"}


def test_health_does_not_leak_error_details(monkeypatch):
    monkeypatch.setattr(main, "ping_database", lambda: None)
    monkeypatch.setattr(main, "ping_storage", _boom)

    response = client.get("/health")

    assert "connection refused" not in response.text
