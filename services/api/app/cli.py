"""Owner-only commands. Run inside the API container:

    python -m app.cli create-admin you@example.com
"""

import argparse
import getpass
import sys

import pyotp
import qrcode

from .admin_users import AdminUserError, create_admin
from .db import SessionLocal


def _create_admin(email: str) -> int:
    password = getpass.getpass("Choose a password (12+ characters, nothing shows as you type): ")
    if getpass.getpass("Type it again: ") != password:
        print("The two passwords did not match. Nothing was created.")
        return 1
    try:
        with SessionLocal() as db:
            secret = create_admin(db, email, password)
    except AdminUserError as error:
        print(f"{error} Nothing was created.")
        return 1

    uri = pyotp.TOTP(secret).provisioning_uri(name=email.strip().lower(), issuer_name="Capt Cody back office")
    code = qrcode.QRCode(border=2)
    code.add_data(uri)
    print("\nAdmin created. Scan this with an authenticator app (Google Authenticator, 1Password, ...):\n")
    code.print_ascii(invert=True)
    print(f"Cannot scan? Enter this key by hand instead: {secret}")
    print("This is shown only once. Without it you cannot sign in.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("create-admin", help="Create a back office login").add_argument("email")
    args = parser.parse_args()
    return _create_admin(args.email)


if __name__ == "__main__":
    sys.exit(main())
