def test_the_function_list_is_off_unless_switched_on(monkeypatch):
    import importlib

    from app import config, main

    monkeypatch.delenv("API_DOCS", raising=False)
    monkeypatch.setattr(config, "settings", config.Settings())
    hosted = importlib.reload(main).app
    assert hosted.docs_url is None and hosted.openapi_url is None

    monkeypatch.setenv("API_DOCS", "true")
    monkeypatch.setattr(config, "settings", config.Settings())
    local = importlib.reload(main).app
    assert local.docs_url == "/docs"
