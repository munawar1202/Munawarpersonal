import pytest

from app.admin_users import AdminUserError, create_admin
from tests.conftest import totp_code

PASSWORD = "a long enough passphrase"


def test_a_created_admin_can_sign_in_with_the_returned_authenticator_secret(client, db):
    secret = create_admin(db, "Owner@Example.test", PASSWORD)

    response = client.post(
        "/admin/login", json={"email": "owner@example.test", "password": PASSWORD, "totp": totp_code(secret)}
    )

    assert response.status_code == 200


def test_a_short_password_is_refused(db):
    with pytest.raises(AdminUserError, match="at least 12"):
        create_admin(db, "owner@example.test", "short")


def test_the_same_email_cannot_be_created_twice(db):
    create_admin(db, "owner@example.test", PASSWORD)

    with pytest.raises(AdminUserError, match="already exists"):
        create_admin(db, "OWNER@example.test", PASSWORD)
