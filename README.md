# Munawarpersonal

Two things live here:

1. **Personal site**: `index.html` and `images/` at the top level.
2. **Capt Cody charter app**: everything under `apps/`, `services/`, `infra/` and `docs/`.

## Capt Cody charter app

An iPhone app for one user, Capt Cody, who runs a fishing charter business: clock in/out, calendar,
charters with payments and engine-hour photos, expenses with receipts, and a customer sign-off screen.
A small private back office shows the owner reports.

It works without signal. Everything saves on the phone first and syncs when back online.

### Status

| Milestone | What | State |
|---|---|---|
| M1 | Repo layout, local dev stack, first app build | Done; first build uploaded to TestFlight on 2026-11-30 |
| M2 | Server and database: pairing, sync, photo upload, back office login | Built |
| M5 | Back office: charters, hours, expenses, P&L, CSV export, phone pairing, settings | Built; 103 automated server tests pass, screens checked in a browser |
| M3 | Phone offline core: pairing, Face ID lock, clock in/out saved on the phone, sync | Done; pairing, clock in/out and sync confirmed on a real iPhone on 2026-12-01 |
| M4 | Phone: calendar, charters, payments, engine-hour photos, expenses with receipts, Customer Mode sign-off | Built; logic tested (68 tests + a whole trip against a real server, photos included); every screen clicked through in a browser preview. Uploaded to TestFlight as 1.0.0 (6) on 2026-12-01. Camera, finger signature and the Face ID exit from Customer Mode are not yet confirmed on a real iPhone |
| M6 | Polished build for Cody | Not started |
| M7 | Hosting | Not started |

Decisions and their reasons: [docs/DECISIONS.md](docs/DECISIONS.md).

### Layout

```
apps/mobile     iPhone app (Expo, React Native, TypeScript)
apps/admin      back office (React, Vite)
services/api    server (Python, FastAPI, PostgreSQL)
infra/          local dev stack and settings templates
docs/           decisions
```

### Run the server on your laptop

Needs Docker Desktop running.

```
copy infra\.env.example infra\.env
docker compose -f infra/docker-compose.yml up --build -d
```

Then open http://localhost:8060/health. You should see:

```
{"status":"ok","database":"ok","storage":"ok"}
```

- Every server function, with a try-it-out button: http://localhost:8060/docs
- Run the server tests: `docker compose -f infra/docker-compose.yml exec api python -m pytest -q`
- Stop everything: `docker compose -f infra/docker-compose.yml down`

Database changes are applied automatically each time the local server starts.

### Create your back office login

There is no sign-up page. The owner's login is created once, from the laptop:

```
docker compose -f infra/docker-compose.yml exec api python -m app.cli create-admin you@example.com
```

It asks for a password (12+ characters). Signing in needs email + password.

To also require a 6-digit code from an authenticator app, add `--authenticator` to the command.
It then shows a QR code to scan once.

### Run the back office

Needs Node 20 or newer, and the server above running.

```
npm --prefix apps/admin install
npm --prefix apps/admin run dev
```

Open http://localhost:8062 and sign in with the login you created.

To see it with made-up data (customers are named "Sample Customer ..."), and to remove that data again:

```
docker compose -f infra/docker-compose.yml exec api python -m app.cli load-sample-data
docker compose -f infra/docker-compose.yml exec api python -m app.cli clear-sample-data
```

Removing sample data never touches real data.

### How the server works, in short

- **Pairing:** the back office creates a one-time code (valid 15 minutes). The phone trades it for a
  permanent device token. A device can be revoked from the back office.
- **Sync:** the phone sends whole records; the newest edit wins. Sending the same batch twice is harmless,
  so a dropped connection never duplicates or loses data. The phone then asks for everything that changed
  since it last asked.
- **Photos:** stored privately. The phone gets a 15-minute upload link; the server re-reads the stored file
  and checks its fingerprint before marking it uploaded. The back office views photos through 5-minute links.
- **Sign-off lock:** once the customer taps Done, the server refuses any change to their rating, comment,
  signature or tip. Expenses and balance payments can still be added.

### Run the app

Needs Node 20 or newer.

```
cd apps/mobile
npm install
npx expo start
```

Scan the QR code with the Expo Go app on an iPhone on the same Wi-Fi.

Run the phone's logic tests (no phone needed): `npm --prefix apps/mobile test`

### Look at the phone screens in a browser

```
cd apps/mobile
npx expo start --web --port 8063
```

Open http://localhost:8063 and set the browser to a phone-sized window. This is for checking screens
and flows only: it pretends to be paired, saves to the browser instead of a phone, cannot sync
(the server only answers the back office's address) and has no camera.

### Pair a phone with the server on your laptop

Until the server is hosted, the phone can only sync on the same Wi-Fi as the laptop.

1. Find the laptop's Wi-Fi address (`ipconfig`, the IPv4 line), for example `192.168.1.20`.
2. In the back office, open **Phones** and create a pairing code.
3. In the app, enter the code and the server address `192.168.1.20:8060`.
4. The first time, iOS asks to allow local network access. Allow it, then tap Pair again.

Photos need one more setting, because the phone uploads them straight to file storage. In `infra/.env` set
`STORAGE_BIND=0.0.0.0` and `STORAGE_PUBLIC_URL=http://<laptop address>:9060`, then run the
`docker compose ... up -d` command again. If the laptop's address changes (another Wi-Fi), update it there too.

### Build for TestFlight

Builds run in Expo's cloud (no Mac needed) and are signed with an App Store Connect team key
(App Store Connect > Users and Access > Integrations > Team Keys, Admin access).
Keep the downloaded `.p8` file outside this repo and point the build tool at it:

```
$env:EXPO_ASC_API_KEY_PATH = "<path to AuthKey_XXXXXXXXXX.p8>"
$env:EXPO_ASC_KEY_ID = "<key id>"
$env:EXPO_ASC_ISSUER_ID = "<issuer id>"
$env:EXPO_APPLE_TEAM_ID = "<team id>"
$env:EXPO_APPLE_TEAM_TYPE = "COMPANY_OR_ORGANIZATION"

cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest build -p ios --profile production
npx eas-cli@latest submit -p ios --latest --profile production --non-interactive
```

The very first build must run without `--non-interactive`: it asks to create the signing
certificate and provisioning profile (answer yes to both). Later builds can run hands-off.

The upload step reads the key only from `apps/mobile/eas.json`, not from the environment.
For each upload, add these three lines next to `ascAppId`, run the upload, then remove them again.
They must never be committed:

```
"ascApiKeyPath": "<path to AuthKey_XXXXXXXXXX.p8>",
"ascApiKeyId": "<key id>",
"ascApiKeyIssuerId": "<issuer id>"
```

### Rules for this repo

This repo is public.

- Never commit secrets, `.env` files or real customer data.
- Never commit real hosting details. Those belong in the private infrastructure repo.
