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
| M1 | Repo layout, local dev stack, first app build | In progress: built and checked locally; TestFlight upload pending |
| M2 | API and database | Not started |
| M3 | Offline core: pairing, Face ID, clock in/out, sync queue | Not started |
| M4 | Calendar, charter flow, expenses, Customer Mode | Not started |
| M5 | Back office reports | Not started |
| M6 | Polished build for Cody | Not started |
| M7 | Hosting | Not started |

Decisions and their reasons: [docs/DECISIONS.md](docs/DECISIONS.md).

### Layout

```
apps/mobile     iPhone app (Expo, React Native, TypeScript)
apps/admin      back office (arrives in M5)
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

- API pages for developers: http://localhost:8060/docs
- Run the server tests: `docker compose -f infra/docker-compose.yml exec api python -m pytest -q`
- Stop everything: `docker compose -f infra/docker-compose.yml down`

### Run the app

Needs Node 20 or newer.

```
cd apps/mobile
npm install
npx expo start
```

Scan the QR code with the Expo Go app on an iPhone on the same Wi-Fi.

### Build for TestFlight

Builds run in Expo's cloud (no Mac needed):

```
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build -p ios --profile production --submit
```

### Rules for this repo

This repo is public.

- Never commit secrets, `.env` files or real customer data.
- Never commit real hosting details. Those belong in the private infrastructure repo.
