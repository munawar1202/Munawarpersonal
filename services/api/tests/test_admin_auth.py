from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, totp_code


def _login(client, user, *, password=ADMIN_PASSWORD, totp=None):
    return client.post(
        "/admin/login",
        json={"email": ADMIN_EMAIL, "password": password, "totp": totp or totp_code(user.totp_secret)},
    )


def test_login_with_password_and_authenticator_code_gives_a_working_session(client, admin_user):
    response = _login(client, admin_user)

    assert response.status_code == 200
    me = client.get("/admin/me", headers={"Authorization": f"Bearer {response.json()['token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == ADMIN_EMAIL


def test_login_rejects_wrong_password(client, admin_user):
    assert _login(client, admin_user, password="not the password").status_code == 401


def test_login_rejects_wrong_authenticator_code(client, admin_user):
    assert _login(client, admin_user, totp="000000").status_code == 401


def test_login_refuses_a_missing_code_when_an_authenticator_is_set_up(client, admin_user):
    response = client.post("/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})

    assert response.status_code == 401


def test_login_without_an_authenticator_needs_only_email_and_password(client, db):
    from app.admin_users import create_admin

    create_admin(db, ADMIN_EMAIL, ADMIN_PASSWORD)

    response = client.post("/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    wrong = client.post("/admin/login", json={"email": ADMIN_EMAIL, "password": "not the password"})

    assert response.status_code == 200
    assert wrong.status_code == 401
    me = client.get("/admin/me", headers={"Authorization": f"Bearer {response.json()['token']}"})
    assert me.json()["email"] == ADMIN_EMAIL


def test_login_rejects_unknown_email_the_same_way(client, admin_user):
    response = client.post(
        "/admin/login", json={"email": "nobody@example.test", "password": ADMIN_PASSWORD, "totp": "123456"}
    )

    assert response.status_code == 401
    assert response.json() == _login(client, admin_user, password="not the password").json()


def test_an_authenticator_code_cannot_be_used_twice(client, admin_user):
    code = totp_code(admin_user.totp_secret)

    assert _login(client, admin_user, totp=code).status_code == 200
    assert _login(client, admin_user, totp=code).status_code == 401


def test_login_locks_after_five_wrong_attempts_even_for_the_right_password(client, admin_user):
    for _ in range(5):
        _login(client, admin_user, password="not the password")

    assert _login(client, admin_user, totp=totp_code(admin_user.totp_secret, steps_from_now=1)).status_code == 429


def test_admin_pages_need_a_session(client):
    assert client.get("/admin/me").status_code == 401
    assert client.get("/admin/me", headers={"Authorization": "Bearer made-up"}).status_code == 401


def test_logout_ends_the_session(client, admin_headers):
    assert client.post("/admin/logout", headers=admin_headers).status_code == 204

    assert client.get("/admin/me", headers=admin_headers).status_code == 401


def test_password_and_session_token_are_not_stored_in_readable_form(client, admin_user, admin_headers, db):
    from app import models

    token = admin_headers["Authorization"].removeprefix("Bearer ")
    session = db.query(models.AdminSession).one()

    assert ADMIN_PASSWORD not in admin_user.password_hash
    assert token not in session.token_hash
