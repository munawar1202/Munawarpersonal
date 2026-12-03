# Hosting handoff

For whoever sets up the servers. Everything below is generic: real addresses, account numbers,
cluster files and secrets belong in the owner's private infrastructure repo, never in this public one.

## What this is

A phone app for one charter captain, plus a small web back office for the owner. Two users, a few
hundred records a month, a handful of photos a day. Small, but it holds customer names, phone numbers,
signatures and receipts, so it is treated as private data.

## Ground rules (from the owner)

- Its own space: its own namespace (for example `capt-cody`), its own database (not a shared tenant
  database), its own storage bucket, its own secrets.
- Do not change, deploy to or reuse anything that already exists without the owner's written OK.
- Infrastructure changes go in as pull requests to the private infrastructure repo.
- Keep it portable: plain containers, plain PostgreSQL, plain S3. Nothing tied to one provider's extras.

## What has to run

```
 iPhone app ──HTTPS──► API server ──► PostgreSQL 16
     │                    │
     │                    └─────────► private S3 bucket
     └──HTTPS (signed upload links)──►┘
 Back office (static web page) ──HTTPS──► API server
```

| Piece | What it is | Where it comes from |
|---|---|---|
| API server | One container, Python (FastAPI), listens on port 8000 | `services/api/Dockerfile`, target `prod` |
| Database | PostgreSQL 16, one database, one user | Managed service or a container with a volume |
| File storage | One private S3 bucket (photos, receipts, signatures) | AWS S3 or any S3-compatible store |
| Back office | Static files (HTML, JS, CSS) | `apps/admin`, built with `npm run build` |
| iPhone app | Built and shipped through Expo and TestFlight | Needs only the API's address; the developer handles it |

The phone uploads photos straight to the bucket through short-lived signed links, so the bucket's own
endpoint must be reachable from the internet. The bucket itself stays private: no public read, no listing.

## Settings the API server reads

Environment variables. Values marked secret go in the secrets manager.

| Variable | Example | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://<user>:<password>@<host>:5432/<db>` | Secret. Note the `+psycopg` part. |
| `S3_BUCKET` | `<bucket name>` | |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | | Secret. Or leave both unset and give the pod a role (IRSA / workload identity). |
| `AWS_DEFAULT_REGION` | `us-east-1` | The bucket's region. |
| `CORS_ORIGINS` | `https://<back office address>` | The back office's exact address. Only it may call the API from a browser. |
| `S3_ENDPOINT_URL` | | Only for a non-AWS store. Leave unset on AWS. |
| `S3_PUBLIC_ENDPOINT_URL` | | Only if phones reach storage at a different address than the server does. Leave unset on AWS. |
| `API_DOCS` | unset | Leave unset when hosted. `true` shows the function list at `/docs`. |
| `WIX_API_KEY` | | Secret. Lets the server read bookings from the business's Wix site. Leave unset to switch the import off. |
| `WIX_SITE_ID` | | The Wix site the key belongs to. |
| `WIX_SYNC_MINUTES` | `120` | How often the server checks Wix. `0` = only when the owner presses "Check Wix now". |

Upload and view links are signed with S3 "version 4" signatures. The credentials need, on that bucket only:
`s3:PutObject`, `s3:GetObject` and `s3:ListBucket` (the health check calls `HeadBucket`).

## Deploying

1. Build the image: `docker build --target prod -t capt-cody-api:<version> services/api`
2. Before each rollout, run the database upgrade once, as its own job with the same settings:
   `alembic upgrade head` (in the same image; it is safe to run when nothing changed).
3. Start the server. The image's default command does that: `uvicorn app.main:app --host 0.0.0.0 --port 8000`.
   It runs as a non-root user (uid 10001) and logs to standard output.
4. Health: `GET /health` returns 200 with `{"status":"ok","database":"ok","storage":"ok"}`, or 503 if the
   database or bucket cannot be reached. Use it for readiness and for an outage alert.

Checked on a laptop on 2026-12-01: the `prod` image builds, runs the upgrade, answers `/health` with 200
against PostgreSQL and S3-compatible storage, and hides `/docs`.

The Wix check runs inside the API server on a timer; a database lock keeps two copies from checking at once. It needs outbound HTTPS to `www.wixapis.com`.

**One copy is enough.** Two are fine for a rolling update. Do not run many: the change counter the phones
sync from assumes few writers at once. Starting size: 256 MB memory, a quarter of a CPU. The smallest
managed database tier is plenty.

## The back office

```
cd apps/admin
npm ci
VITE_API_URL=https://<API address> npm run build
```

Serve the `dist` folder as a static site over HTTPS. Every path that is not a file must return
`index.html` (it is a single-page app: `/calendar`, `/weekly` and so on are handled in the browser).
Its exact address goes into the API's `CORS_ORIGINS`.

## Security checklist

- [ ] HTTPS only, for the API, the back office and the bucket links.
- [ ] Rate-limit the two sign-in paths per client address at the edge: `POST /admin/login` and
      `POST /devices/login` (for example 10 a minute). The app itself locks a login after 5 wrong
      passwords, but does not limit by address.
- [ ] `API_DOCS` unset.
- [ ] Bucket: public access blocked, encryption on, versioning on (protects against accidental overwrite).
- [ ] Database: daily backups, point-in-time restore for at least 7 days, one test restore.
- [ ] Database user can reach only this database.
- [ ] Secrets only in the secrets manager; nothing in images or the repo.
- [ ] Never run `load-sample-data` against the hosted database.

## First-time setup (with the owner)

1. Create the owner's back office login, from inside a running API container:
   `python -m app.cli create-admin <owner email>`
   It asks for the password twice (nothing shows while typing). Add `--authenticator` to also require an
   authenticator-app code.
   The owner should pick a strong password here; the laptop one is a common password.
2. The owner signs in to the back office, adds Cody's phone login under **Phone app** (again with a strong
   password), and checks **Settings**.
3. Nothing is copied from the developer's laptop: it holds test data only.

## What to send back

To the owner and the developer (privately, not in this repo):

- the API address,
- the back office address,
- confirmation that backups and the sign-in rate limit are on.

## What the developer does next

- Stores the API address in Expo's build settings (`EXPO_PUBLIC_API_URL`, production environment), not in
  this repo, so the next app build has it built in and the sign-in screen asks only for user ID and password.
- Ships that build to TestFlight and adds Cody as an external tester (Apple reviews it once, about a day).

## Questions for the infrastructure owner

- Which cluster and namespace, and is a managed PostgreSQL available or should it run in the cluster?
- AWS S3, or another S3-compatible store?
- Which domain names for the API and the back office?
- How are secrets delivered to pods (secrets manager, sealed secrets, ...)?
- Who gets the outage alert from the health check?
