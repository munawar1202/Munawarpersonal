# CLAUDE.md

Guidance for Claude Code in this repository.

## What this is

A personal site at the top level (`index.html`, `images/`) plus the Capt Cody charter app
(`apps/`, `services/`, `infra/`, `docs/`). See `README.md` for the layout, status and commands.

## This repo is public

- Never commit secrets, `.env` files, or real customer data (names, phones, signatures, receipts, exports).
- Never commit real hosting details: cloud account IDs, internal addresses, hostnames, cluster manifests.
  Those go in the owner's private infrastructure repo. Only generic templates with placeholders belong here.

## How the owner works

The owner is not a developer but understands technology at a product level.

- Explain decisions in plain English. Ask before any major or hard-to-reverse choice.
- Work in milestones. Show a short plan and wait for an OK before writing code for the next one.
- End every milestone with a "how to test it" checklist that works on an iPhone via TestFlight.
- Keep `README.md` and `docs/DECISIONS.md` current (one line per decision, with the reason).
- Small, reviewable PRs.
- Build Phase 1 only; later phases (booking-site imports, receipts by email) are designed for, not built.
- Never write legal text (the waiver wording comes from the owner).

## Technical notes

- Mobile: read `apps/mobile/AGENTS.md` first. Run `npx tsc --noEmit` and `npx expo-doctor` before calling work done.
  `npx expo export --platform ios` proves the app bundles; `--platform web` gives a quick browser preview.
- The dev laptop defaults to Node 14. Use Node 20+ for anything under `apps/` (an nvm-managed Node 24 is installed);
  do not switch the machine-wide default, other projects depend on it.
- TestFlight: signing uses an App Store Connect team key kept outside the repo (see README, "Build for TestFlight").
  `eas submit --non-interactive` only reads the key from `eas.json` (`ascApiKeyPath`, `ascApiKeyId`, `ascApiKeyIssuerId`):
  add them for the upload, remove them straight after, and check `git diff` before any commit.
  `npx eas-cli@latest` can take 10+ minutes to start on the dev laptop; running the cached copy with `node <npx cache>/eas-cli/bin/run` is instant.
- Phone logic lives in `apps/mobile/src/core` and must stay free of Expo/React Native imports so it runs under
  `npm --prefix apps/mobile test` (vitest + Node's SQLite). Expo-specific code goes in `src/platform` and `src/state`.
  Fixed values go in `src/core/constants.ts`, user-facing status/error text in `src/core/messages.ts`.
  When a synced table changes on the server, update `SYNCED_TABLES` in `src/core/schema.ts` and add a migration there.
- Phone screens can be clicked through in a browser: `npx expo start --web --port 8063` from `apps/mobile` (see README).
  The `*.web.ts` files in `src/platform` and `metro.config.js` exist only for that preview: it pretends to be signed in,
  cannot sync and has no camera. Camera, Face ID and finger drawing still need a real iPhone.
- To run the phone's sync code against the real local server: add a throwaway login under Phone app, then
  `E2E_API_URL=http://localhost:8060 E2E_USERNAME=... E2E_PASSWORD=... npx vitest run tests/real-server` in `apps/mobile`.
  Turn that login off afterwards (that also signs the "Automated check phone" out).
- Rules about work days and who pays for expenses come from the owner's private agreement with the captain.
  Keep every number and list as a back office setting (`AppSettings`), with defaults that mean "no rule".
  Never put the agreement's terms, names or amounts in code, tests, docs or commit messages.
- API tests run inside the container: `docker compose -f infra/docker-compose.yml exec api python -m pytest -q`.
- Tasks are stored in the tables `posts`, `post_files` and `post_updates`, with done saved as `posted`: the app on Cody's
  phone syncs by those names, so never rename them.
- Offline-first is the core requirement: client-generated UUIDs, outbox queue, idempotent upserts, soft deletes.
- Sync contract lives in `services/api/app/sync.py` (rules) and `services/api/tests/test_sync.py` (behavior).
  The phone must stamp a completion sign-off, its tip and the charter's `locked_at` with one shared timestamp.
- New database changes: edit `app/models.py`, then generate a migration inside the container
  (`alembic revision --autogenerate -m "..."`) and review it by hand. Tests build their database from the migrations.
