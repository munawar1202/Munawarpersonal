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
| M5 | Back office: calendar, weekly report, days, charters, expenses, P&L, CSV export, phone app logins, settings | Built; 146 automated server tests pass, screens checked in a browser |
| M3 | Phone offline core: pairing, Face ID lock, clock in/out saved on the phone, sync | Done; pairing, clock in/out and sync confirmed on a real iPhone on 2026-12-01 |
| M4 | Phone: calendar, charters, payments, engine-hour photos, expenses with receipts, Customer Mode sign-off | Built; logic tested (68 tests + a whole trip against a real server, photos included); every screen clicked through in a browser preview. Uploaded to TestFlight as 1.0.0 (6) on 2026-12-01. Camera, finger signature and the Face ID exit from Customer Mode are not yet confirmed on a real iPhone |
| M4b | Phone: kinds of day (project, boat maintenance, day off), the week at a glance, expenses sorted by who pays | Built; logic tested (91 tests + a round trip against a real server); screens clicked through in a browser preview. Built as 1.0.0 (7) on 2026-12-01. Location capture is not yet confirmed on a real iPhone. The back office does not show these days yet |
| M4c | Phone sign-in with a user ID and password, replacing pairing codes | Built; logic tested (91 phone tests, 123 server tests, a real-server check signed in with a login); screens checked in a browser. Built as 1.0.0 (8) on 2026-12-01. Not yet tried on a real iPhone |
| M4d | Shared calendar (charters, work days, days off on phone and back office); the owner adds and changes charters in the back office; weekly report, day counts, repair approvals, dock cash deposits, money checks | Built; 94 phone tests, 146 server tests, real-server checks including a charter added in the back office reaching the phone; back office pages checked in a browser. Built as 1.0.0 (9) on 2026-12-01. Not yet tried on a real iPhone |
| M8 | Wix bookings copied in as charters every 2 hours, with a Check now button | Built; 16 tests with Wix-shaped replies. First real check on the laptop on 2026-12-03 brought in 12 bookings and 7 online payments; refunds not yet seen in a real booking |
| M9 | Cancel and reschedule with a reason (phone and back office), refunds recorded, change history; Wix cancellations, moves and refunds come in too | Built; 106 phone tests, 181 server tests, 5 checks against a live server; screens checked in a browser. Not yet tried on a real iPhone |
| M10 | What Cody did on project and maintenance days: notes required on the phone, hours typed for maintenance and taken from the clock for project days; shown on the back office Days page and Weekly report, with older days flagged "No notes" | Built; 115 phone tests, 186 server tests, phone screens and back office pages clicked through in a browser. Goes out in TestFlight build 11 |
| M11 | Trip photos and videos for social media: Cody adds them to a charter (camera or Photos app), videos up to a minute wait for Wi-Fi unless he allows mobile data; the owner's optional photo question is answered at trip start; back office "Photos & videos" page to view and download by trip | Built; 122 phone tests, 195 server tests; phone screens and back office page clicked through in a browser. Camera, video recording and picking from Photos need a real iPhone (TestFlight build 12) |
| M12 | Back office people and permissions: the owner adds logins for others (marketing agency, captain) and ticks what each may see (calendar, charters, customer details, money, expenses, photos & videos); members change nothing; the server enforces it, blanking customer names and money they may not see | Built; 220 server tests; owner and a marketing-agency login clicked through in a browser. Back office only, no new phone build |
| M13 | Posts for Cody: the agency (or owner) sends a post job with edited files and/or trip photos, a caption, where to post and an optional date; Cody's phone saves the files to Photos, copies the caption and opens Instagram, Facebook or TikTok; he marks it posted (with a link) or says why he can't, and the back office shows it | Built; 129 phone tests, 232 server tests; back office and phone screens clicked through in a browser against the local server. Saving to Photos and opening the apps need a real iPhone (TestFlight build 13) |
| M14 | Tasks instead of posts: the owner, or a login with the Tasks area, gives Cody a task with a title, type, text, due date and files (photos, videos, PDF, Word, Excel); a social media post is one type; anyone who makes tasks can add a type, the owner renames or hides them. Cody makes his own tasks on the phone too, opens files, saves photos, and marks tasks done or says why he can't | Built; 134 phone tests, 238 server tests, 5 checks against a live server; back office and phone screens clicked through in a browser. Opening and adding documents, the camera and saving to Photos need a real iPhone (TestFlight build 14) |
| M6 | Polished build for Cody | Not started |
| M7 | Hosting | Done by the infrastructure owner; TestFlight build 11 points at the hosted server (details in the private infrastructure repo) |

Decisions and their reasons: [docs/DECISIONS.md](docs/DECISIONS.md).
Setting up the servers: [docs/HOSTING.md](docs/HOSTING.md).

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

### Copy bookings in from Wix

The server can read the bookings made on the Wix website and add each one as a charter, with its
Wix order number, customer, trip type, party size, price and online payment. It only reads; nothing
is written back to Wix. It checks every 2 hours, and Settings in the back office has a
**Check Wix now** button and shows how the last check went.

1. In Wix, open your account's **Settings > API Keys**, create a key for this site with permission
   to read Bookings (including participants) and eCommerce orders. Keep it secret.
2. Put it in `infra/.env` as `WIX_API_KEY=...`, and the site ID (the long code after `/dashboard/`
   in the Wix dashboard address) as `WIX_SITE_ID=...`.
3. Restart the server: `docker compose -f infra/docker-compose.yml up -d api`.

Who wins when both sides change a booking: Wix owns the booking details and is copied again only
when the booking changes in Wix; a charter that has started, finished or been signed off is never
touched. A booking typed in by hand with the same order number is linked, not duplicated.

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

### Let the back office upload task files

Files for **Tasks** go from the browser straight to file storage, which refuses that until it is told
the back office's address. Run this once per storage bucket (it uses `CORS_ORIGINS`):

```
docker compose -f infra/docker-compose.yml exec api python -m app.cli allow-browser-uploads
```

Hosted, the same rule must be on the hosted bucket (or set by whoever runs the hosting): allow `PUT` and
`GET` from the back office's address, any headers.

### How the server works, in short

- **Sign-in:** the owner adds a user ID and password under **Phone app** in the back office. The phone
  signs in once and keeps a device token; the password is not stored on the phone. A new password, or
  turning the login off, signs every phone using it out. Five wrong tries lock that login for 15 minutes.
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
and flows only: it pretends to be signed in, saves to the browser instead of a phone, cannot sync
(the server only answers the back office's address) and has no camera.

### Sign a phone in to the server on your laptop

Until the server is hosted, the phone can only sync on the same Wi-Fi as the laptop, and some Wi-Fi
networks (offices, hotels) block phones from reaching a laptop at all.

1. Find the laptop's Wi-Fi address (`ipconfig`, the IPv4 line), for example `192.168.1.20`.
2. In the back office, open **Phone app** and add a login (or use an existing one).
3. In the app, enter the user ID, the password and the server address `192.168.1.20:8060`.
4. The first time, iOS asks to allow local network access. Allow it, then tap Sign in again.

Once the server is hosted, its address is built into the app and step 3 is just user ID and password.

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
