# Decisions

One line per decision, with the reason. Newest at the bottom.

| Date | Decision | Why |
|---|---|---|
| 2026-11-23 | Code lives in this existing public repo, next to the personal site. | Owner's call: one user, back office is reports only. |
| 2026-11-23 | Because the repo is public, it holds no real hosting details (account numbers, server addresses, cluster files). Those live in the private infrastructure repo. This repo gets generic templates only. | Code can be public; where and how it is hosted should not be. |
| 2026-11-23 | Customer data never goes in the repo: no real names, phones, signatures, receipts, exports or `.env` files. | It belongs in the database and private file storage only. |
| 2026-11-23 | Back office = reports (charters, hours, expenses, P&L, CSV) plus the device pairing code. | Owner only needs reports; the phone cannot be paired without the code. |
| 2026-11-23 | Hosting: isolated namespace, own database, own file bucket, own secrets on the owner's existing company infrastructure. Pending the infrastructure owner's confirmation. | Reuses what exists without touching it; can be moved elsewhere later. |
| 2026-11-23 | Cody joins TestFlight as an external tester. | No need to add him to the Apple developer team; costs one Apple review (about a day). |
| 2026-11-23 | Clock in/out is Cody's own log of hours worked, not payroll. | Keeps it simple; edits are allowed and marked as edited. |
| 2026-11-23 | Payments are record-only. The app never charges a card. | Avoids card-handling rules; money is collected the way it is today. |
| 2026-11-23 | Leaving Customer Mode needs Face ID or the phone passcode. | A customer holding the phone cannot browse other customers' data. |
| 2026-11-23 | Back office login: email + password + authenticator-app code. | Customer data sits behind it. |
| 2026-11-23 | Defaults: 1 engine (setting allows 2). Waiver screen built but off until the owner supplies the wording. | Unknowns should not block the build; no legal text is written by the developer. |
| 2026-11-23 | Business time zone: US Eastern (`America/New_York`). | Where Cody operates. Times are stored in UTC and shown in Eastern. |
| 2026-11-23 | First TestFlight build happens in Milestone 1, not Milestone 6. | Apple signing problems show up on day one; every later phase is testable on a real iPhone. |
| 2026-11-23 | Local file storage uses Versity Gateway, not MinIO. | MinIO no longer publishes public images, so a fresh machine could not download it. Both speak the S3 protocol, so app code is the same. |
| 2026-11-23 | The API signs upload links with S3 "version 4" signatures. | The older default is rejected by S3-compatible stores; version 4 works everywhere, including AWS. |
| 2026-11-23 | App is locked to light mode with a fixed high-contrast palette. | Used in direct sun with wet hands; dark mode and system colors reduce contrast there. |
| 2026-11-23 | Mobile app is on Expo SDK 58. Web packages stay installed. | The navigation library requires them; they also give a quick browser preview of screens. |
| 2026-11-23 | Local ports: API 8060, database 5460, storage 9060 (changeable in `infra/.env`). | The usual ports are taken by other projects on the dev laptop. |
| 2026-11-23 | The app is published from the owner's company Apple Developer account. | It already exists and is paid for. |
| 2026-11-23 | App ID (bundle ID) is `com.captcody.charters`, named after the business, not the company. Proposed; becomes permanent at the first upload. | A neutral ID keeps the app movable to another Apple account later without renaming. |
| 2026-11-23 | Build order changed: back office comes right after the server, before the phone features. | It can be tested in a browser today, while the TestFlight upload waits on an Apple key. |
| 2026-11-23 | Sync rule: the newest edit wins, judged by the phone's own timestamp. Re-sending is always safe. | One phone, often offline. Simple, and nothing is duplicated or lost on a dropped connection. |
| 2026-11-23 | The server numbers every stored change with one shared counter; the phone asks for "everything after number N". | Does not depend on any clock being right. |
| 2026-11-23 | No database-enforced links between synced tables (a payment's charter, a reading's photo). | After days offline, records can arrive in any order; a strict link would reject data the phone can never resend. |
| 2026-11-23 | The sign-off lock is enforced by the server. Rating, comment, signature and tip are frozen once locked; expenses and balance payments stay open. | The phone alone cannot be trusted to enforce it. Fuel receipts often come after the trip. |
| 2026-11-23 | The phone stamps the sign-off, the tip and the lock with one shared timestamp. | Lets the server accept them even if poor signal splits them across uploads, while still refusing later edits. |
| 2026-11-23 | Money is stored as whole cents, times in UTC, engine hours to one decimal. | Avoids rounding and time zone errors in reports. |
| 2026-11-23 | A photo counts as uploaded only after the server re-reads it from storage and its fingerprint matches the phone's. | "Never lose data": the phone keeps its copy until the server proves it has an intact one. |
| 2026-11-23 | Photo links are short-lived (15 minutes to upload, 5 to view) and the storage bucket has no public access. | Signatures and receipts are private. |
| 2026-11-23 | Device tokens, session tokens and pairing codes are stored only as fingerprints; passwords with Argon2. | A leaked database does not hand out working logins. |
| 2026-11-23 | Back office login locks for 15 minutes after 5 wrong tries; an authenticator code works once; sessions last 12 hours. | Customer data sits behind this login. |
| 2026-11-23 | The owner's login is created by a command on the laptop/server. There is no sign-up or password-reset page. | One user. Fewer pages means fewer ways in. |
| 2026-11-23 | Pairing codes: 8 characters, one use, valid 15 minutes. | Easy to type on a phone; useless if seen later. |
| 2026-11-23 | The back office keeps you signed in for the current browser tab only. Closing the tab signs you out. | Nothing lingers on a shared or borrowed computer. |
| 2026-11-23 | The server answers browser calls only from the back office's own address. | Another website open in the same browser cannot read the data. |
| 2026-11-23 | Net = revenue + tips - expenses. Money counts in the month it was received or spent, in Eastern time. General business expenses are included in P&L but not in any single trip. | Matches how the owner described a trip summary; keeps monthly totals simple to check against a bank statement. |
| 2026-11-23 | Exported spreadsheets neutralize any cell that starts like a formula. | Customer-typed text (a vendor name, a note) must not run as a formula when the file is opened. |
| 2026-11-23 | Sample data is made up, labeled, and removable with one command. No default login is ever shipped. | Lets the screens be reviewed without real customers, and leaves no back door. |
| 2026-11-23 | Reports are calculated in server code rather than in the database. | One captain's data is small; plain code is easier to test and change. Revisit if it ever gets slow. |
| 2026-11-30 | App ID `com.captcody.charters` is now registered with Apple and permanent. | First build was made on 2026-11-30. |
| 2026-11-30 | The app is called "Capt Cody Manage" in App Store Connect and TestFlight; the name under the icon on the phone stays "Capt Cody". | Owner's choice of store name. |
| 2026-11-30 | Builds are signed and uploaded with an App Store Connect team key file, not an Apple password. The key file lives outside this repo and is passed to the build tool through environment variables. | Apple rejected password sign-in from the build tool; a key also means no password is ever typed into a terminal. A public repo must never contain the key or its IDs. |
| 2026-11-30 | The phone saves every change in its own database first, and adds it to a send-queue in the same step. | A change and its place in the queue can never come apart, even if the app is killed mid-tap. |
| 2026-11-30 | A record the server refuses is set aside and shown as "could not be sent", not resent forever. Editing it tries again. | One bad record must not block everything behind it or drain the battery retrying. |
| 2026-11-30 | An incoming copy from the server never overwrites a record that still has unsent changes on the phone. | What Cody just typed wins until the server has it. |
| 2026-11-30 | The app locks with Face ID or the phone passcode on opening and after a minute in the background. Turning the lock off itself needs Face ID or the passcode. | Customer data is on the phone; a borrowed or found phone should not open it, and nobody else can switch the lock off. |
| 2026-11-30 | A phone the owner locks out keeps working offline and keeps its data. Entering a new pairing code resumes syncing. | Locking a phone out must never destroy unsent work. |
| 2026-11-30 | The device token lives in the iOS Keychain, marked this-device-only. | It is not copied to another phone through a backup. |
| 2026-11-30 | The server address is typed once at pairing. Plain (unencrypted) connections are allowed only to addresses on the local network. | There is no hosted server yet; testing happens over the laptop's Wi-Fi. The hosted server will use an encrypted address. |
| 2026-11-30 | The phone's logic is tested by running its real database statements on a desktop SQLite, plus one test against a real running server. | Proves the sync rules without needing a phone for every change. |
| 2026-11-30 | Back office sign-in is email + password. The authenticator-app code is now optional and off by default (replaces the 2026-11-23 choice). | Owner's call: two people use it, keep it simple. It can be switched on per login when the login is created. |

## Known limits (accepted for now)

- The change counter assumes writes are not heavily concurrent. Fine for one phone; revisit before adding many devices.
- The pairing endpoint has no limit on wrong guesses yet. A code is 8 random characters and expires in 15 minutes; add a limit when hosting is set up.
- The server's function-list page (`/docs`) is open. Decide whether to hide it when hosting is set up.

## Open

- Infrastructure owner's confirmation of the hosting plan.
- Before the back office is reachable from the internet: set a strong password and decide whether to switch the authenticator code on.
