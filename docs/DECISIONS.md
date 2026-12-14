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
| 2026-11-23 | Pairing codes: 8 characters, one use, valid 15 minutes. (Replaced on 2026-12-01 by sign-in with a user ID and password.) | Easy to type on a phone; useless if seen later. |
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
| 2026-12-01 | Owner asked for all remaining app features to be built in one go, so M4 ships as one TestFlight build instead of three. | Owner's call. |
| 2026-12-01 | A charter can carry an agreed trip price. Revenue in reports is still only what was actually paid. | Lets the phone show "still owed" without changing what the reports mean. |
| 2026-12-01 | Typing a customer's name reuses their existing record when the name matches and the phone numbers do not disagree. | Repeat customers stay one person without Cody having to search. |
| 2026-12-01 | A trip can start without the hour-meter photo, and can be finished without the customer's sign-off. Both show a clear warning. | A dead camera or a customer in a hurry must never stop Cody working. A trip finished without sign-off stays unlocked so it can be collected later. |
| 2026-12-01 | An end reading lower than the start reading is refused. | Catches a mistyped hour meter before it reaches the reports. |
| 2026-12-01 | Date and time are picked with the app's own big buttons, not the small iPhone wheels. Times are offered every half hour, 4 am to 9 pm. | Wet hands, bright sun. |
| 2026-12-01 | Photos are shrunk to 1600 pixels wide before saving, and stay on the phone after upload. | Small enough to upload on weak signal; still viewable on the boat with no signal. |
| 2026-12-01 | The finger signature is stored as a small drawing file built only from the strokes. | Tiny, sharp at any size, and nothing typed by a person can end up inside it. |
| 2026-12-01 | If the signature picture cannot be saved, the rating, tip and lock are still saved. | A customer must never be stuck on the sign-off screen. |
| 2026-12-01 | The Google review prompt is a QR code for the customer's own phone, shown only after a 5-star rating and only once the owner has set the link. | The customer should not sign in to Google on Cody's phone. |
| 2026-12-01 | Customer Mode has no back button or swipe. Leaving it, before or after signing, needs Face ID or the passcode. | Decided on 2026-11-23; this is how it was built. |
| 2026-12-01 | The lock screen now covers the app instead of restarting it. | A half-filled form or a sign-off in progress is still there after unlocking. |
| 2026-12-01 | The back office has a Settings page for the phone's lists, the engine count, the Google review link and the waiver. | The owner can change them without a developer; phones pick changes up on their next sync. The waiver wording is typed by the owner, never by the developer. |
| 2026-12-01 | File storage on the dev laptop answers only the laptop itself unless switched on for the Wi-Fi in `infra/.env`. | Safe by default; phone photo uploads need it on while testing. |
| 2026-12-01 | The phone logs what kind of day it was (charter, project, boat maintenance, day off) instead of hours. Clock In / Clock Out is replaced by "Start / End project day". | The owner's arrangement with the captain counts days, not hours. Earlier clock records are kept. |
| 2026-12-01 | A project day's arrival and leaving times are the phone's own clock at the tap. They cannot be typed or edited. | They decide whether the day counts in full, so they have to be trustworthy. |
| 2026-12-01 | The phone notes where it is once at the start and once at the end of a project day, never in between. If it cannot, the day is still recorded. | Shows the captain was on site without tracking him, and a weak GPS signal must never stop him clocking in. |
| 2026-12-01 | Every rule about days and expenses (latest arrival, hours for a full day, project days due per week, allowed maintenance days and days off, who pays for which expense, the approval amount) is a back office setting. The shipped defaults mean "no rule". | The rules come from a private agreement that must not sit in a public repo, and the owner can change them without a new app build. |
| 2026-12-01 | Expenses are sorted by who pays: the business, a shared repair, or the captain himself. A business expense saved without a receipt is flagged until a photo is added. A shared repair over the approval amount needs a photo of the estimate. | Mirrors how costs are split; a missing receipt is visible instead of silently accepted, and never blocks saving. |
| 2026-12-01 | The phone shows counts only (days, charters). Money effects stay in the back office. | Owner's choice. |
| 2026-12-01 | The phone signs in with a user ID and password the owner creates in the back office, instead of a one-time pairing code. The pairing code routes are removed from the server. | Owner's call: simpler to explain and to recover. One way in is easier to guard than two. |
| 2026-12-01 | The phone keeps only a device token, never the password. A new password, or turning a login off, signs out every phone using it; their unsent work stays on the phone and syncs after the next sign-in. | A lost phone is dealt with by one action in the back office, and nothing typed offline is ever lost. |
| 2026-12-01 | Five wrong passwords lock that login for 15 minutes. One message for every kind of wrong sign-in. | Slows guessing; does not tell a stranger whether the user ID exists. |
| 2026-12-01 | Phone passwords need 8 or more characters. The owner chooses them. | Owner's call on simplicity. A common password is easy to guess once the server is on the internet: pick a stronger one at hosting time. |
| 2026-12-01 | Once the server is hosted, its address is built into the app; the sign-in screen then asks only for user ID and password. | Nothing for the captain to type or get wrong. |
| 2026-12-01 | The owner can add, change and cancel charters in the back office; the phone gets them on its next sync. A signed-off charter cannot be changed there. | Bookings from the website are typed in by the owner until an automatic import exists. |
| 2026-12-01 | Each charter can carry its booking number (for example from Wix). The back office flags charters without one. | Lets every trip be matched to a booking, and is the key an automatic import will use later. |
| 2026-12-01 | Both calendars show charters, project days, boat maintenance days and days off. The back office also marks past days with nothing logged. | One picture of the week for both people. |
| 2026-12-01 | The owner approves or declines a flagged repair, and ticks dock cash as deposited, in the back office. These are kept in fields the phone never sends, so a later edit on the phone cannot undo them. | The decision belongs to the owner and must stick. |
| 2026-12-01 | The weekly report and day counts are built from what the captain enters; nothing extra is typed for them. Pay is not calculated. | The agreement is still a draft; counts are useful now, pay maths can follow once it is signed. |
| 2026-12-01 | Running checks (shared repairs against a cap over rolling months, maintenance set-aside per completed charter, dock cash waiting past a number of business days) use owner settings and show plain totals when unset. | Same reason as the other rules: private terms stay out of the code. |
| 2026-12-01 | The server's function list (`/docs`) is off unless `API_DOCS=true`; the laptop setup switches it on. | It maps every route for anyone who finds it; not needed once hosted. |
| 2026-12-01 | The hosting handoff (`docs/HOSTING.md`) is generic. Real addresses and secrets go only to the private infrastructure repo and the secrets manager; the app's server address goes in Expo's build settings. | This repo is public. |
| 2026-12-02 | Bookings made on the Wix website are copied in as charters every 2 hours (owner's choice), plus a "Check Wix now" button. Read-only: nothing is written back to Wix. | The owner sees every booking without typing it in; a slow check is fine for trips booked days ahead. |
| 2026-12-02 | Each check reads every Wix booking from a month ago to a year ahead, matched by its Wix ID, rather than only the changes since last time. | A few hundred bookings at most; reading all of them can never miss a change and is safe to repeat. |
| 2026-12-02 | Wix owns a booking's details and online payment; they are copied again only when the booking changes in Wix. A charter that has started, finished or been signed off is never touched by the import. A hand-typed booking with the same order number is linked, not duplicated. | Cody's edits on the phone are not silently undone, and the day itself always belongs to the phone. |
| 2026-12-02 | The Wix access key lives only in the server's secrets (`infra/.env` on the laptop), never in the app, the repo or the owner settings that phones receive. | It can read customer details. |
| 2026-12-02 | Cody can cancel or move a charter directly on the phone (owner's call), always with a reason from a list the owner sets. Every cancel, move and put-back is logged with who, when and why, and shows in the back office and the Weekly report. | The owner sees every change without having to approve each one. |
| 2026-12-02 | Moving a charter is its own action ("Change date"), never a side effect of editing details. | So a move always carries a reason. |
| 2026-12-02 | Refunds are recorded, not sent: amount, how it was paid back, why, and an optional proof photo. Revenue in reports is money received minus refunds. | The app never moves money; the owner pays back through Wix, Zelle or cash as today. |
| 2026-12-02 | Wix bookings are cancelled, moved and refunded in Wix; the phone and back office point there. The import then logs the change as "in Wix" and brings in the refund. | Wix holds the customer's payment and sends the customer's emails, so it must stay the source of truth for its bookings. |
| 2026-12-02 | Text fields added in a later version are accepted from a phone as blank whether it sends them empty or not at all. | Older and newer phones keep syncing side by side. |
| 2026-12-03 | A maintenance day needs what Cody did and the hours (half-hour steps); a project day needs what he did to end it, and its hours come from its start and end. | The owner asked for both; taking project hours from the clock means one less thing to type and they cannot disagree. |
| 2026-12-03 | The notes rule is enforced on the phone, not by the server; days without notes are flagged in the back office. | Phones on older builds keep syncing, and days logged before the rule stay visible rather than rejected. |
| 2026-12-07 | Trip photos and videos live on the charter they belong to, stored privately like receipts, and the back office downloads them through short-lived links. | Same safe upload path as receipts; nothing is public until someone posts it. |
| 2026-12-07 | Trip photos keep up to 3000 pixels wide; videos are recorded up to one minute and kept as filmed, up to 500 MB. | Enough quality for Instagram, Facebook and TikTok without huge files. |
| 2026-12-07 | Videos upload only on Wi-Fi unless Cody switches on "Upload trip videos over mobile data"; photos always upload, and go before videos. | Saves his data plan; a receipt is never stuck behind a long video. |
| 2026-12-07 | The photo question is the owner's own wording, in Settings, empty by default (not asked). When set, the customer answers Yes or No at trip start; the answer and wording version are kept with the trip and shown on the Photos & videos page. | Posting customers needs their OK; the wording must come from the owner, not the app. |
| 2026-12-07 | Back office logins are either the owner (sees and changes everything) or a member who only sees the areas the owner ticked, and changes nothing. | Simple to reason about; the agency and captain need to look, not edit. |
| 2026-12-07 | Six areas: calendar and work days, charters, customer contact details, money and reports, expenses, photos and videos. Presets "Marketing agency" (photos only) and "Captain" (calendar, charters, expenses, photos). | Matches how the owner thinks about the business; presets save ticking. |
| 2026-12-07 | The server checks every request; without customer details names show blank, without money every amount and payment is hidden. Exports, Settings, Phone app, Wix and People are owner only. | Hiding a menu item is not security; a member must not get data by typing an address. |
| 2026-12-07 | Back office passwords need 12+ characters; switching someone off signs them out at once. Cody's phone login stays separate. | A shared business back office needs stronger passwords than a phone PIN; the phone login works offline. |
| 2026-12-08 | Post jobs: the back office writes the job and its files; the phone only receives them and sends back Cody's answer as a separate record (posted, can't post, back on the list), the latest one counting. | An agency edit and Cody's answer can never overwrite each other, even after days offline. |
| 2026-12-08 | A new "Posts for Cody" area lets a member create, change and remove post jobs; it is in the Marketing agency preset. Adding trip photos to a job also needs the Photos & videos area. | The agency needs to act, not just look, but only on posts. |
| 2026-12-08 | Trip photos from a trip where the customer said no cannot be added to a post. | Respects the customer's answer without relying on someone noticing the label. |
| 2026-12-08 | The phone saves a job's files to Photos and copies the caption, then opens the app by its web address; Cody picks the photos and pastes. Files download only when he taps "Get ready to post". | Instagram, Facebook and TikTok do not let another app post for him or fill in the caption; downloading on demand saves his space and data. |
| 2026-12-08 | The back office uploads post files straight to storage with a short-lived link; storage must allow the back office's address (one-time setup). | Large videos never pass through the server. |
| 2026-12-12 | Posts became Tasks: one list for everything Cody has to do, and a social media post is one type of task. The database keeps the old "posts" names. | Cody looks in one place; renaming the tables would have broken the app version already on his phone. |
| 2026-12-12 | Task types are a list in the database: whoever makes tasks can add one, only the owner renames or hides, and a hidden type stays on its old tasks. Only the built-in social media type has a caption and places to post. | New kinds of work need no app update; nobody can spoil the list for others. |
| 2026-12-12 | Cody can make his own tasks on his phone, and change or remove only those. Tasks from the back office he can only answer. | His to-dos work without a signal and show in the back office, and an instruction from the office cannot be altered. |
| 2026-12-12 | Task documents can be PDF, Word or Excel up to 25 MB; no zip files or programs. | Covers leases, forms and lists, and keeps unsafe files off the phone. |
| 2026-12-12 | The phone opens task files in the iPhone's own viewer, where Share saves them to Files, prints them or opens another app. Adding documents uses the iPhone's Files screen. | No extra software in the app, and it works the way Cody's other apps do. |

## Known limits (accepted for now)

- A captain's own cost is left out of every total; a shared repair still counts in full in profit and loss
  (the business share is shown separately on the Weekly report's running checks).
- Not calculated yet: days off carried from one week to the next, and anything about pay.

- The phone keeps every photo it has taken. Fine for a season; add a clean-up of old, uploaded photos later.
- Trip videos also stay on the phone after upload, and use more space. Add the same clean-up later.
- A video upload that drops part-way starts again from the beginning on the next try.
- The phone shows trip videos as a "Video" tile, not a preview picture.
- Not built yet: editing a past clock in/out, and editing an expense (remove and re-add instead).
- The Wix import does not yet pick up other booking sites (FishingBooker and similar); each needs its own connection.
- How Wix nets refunds against an order's balance is assumed from Wix's documentation; check it against the first real refunded Wix booking.
- Wix bookings that start more than a month in the past are not re-read. A change to a long-past booking does not come in.

- The change counter assumes writes are not heavily concurrent. Fine for one phone; revisit before adding many devices.
- Wrong sign-ins are limited per login, not per network address: someone could try many different user IDs. Add a per-address limit at hosting time.
- The old pairing-codes table is still in the database, unused. Drop it in a later clean-up.
- A login cannot be deleted, only turned off.
- Saved task files stay in Cody's Photos; he deletes them there if he wants.
- No alert pops up for a new task; Cody sees it when he opens the app.
- Cody's own tasks cannot be edited on the phone yet; remove and make it again, or edit it in the back office.
- A task's files cannot be reordered after sending; remove and add them again.
- "Cash" on the reports means payments whose method is named cash. Renaming that method in Settings stops them being tracked.
- The back office cannot yet edit a customer's phone number on its own, only through a charter.

## Open

- Infrastructure owner's confirmation of the hosting plan.
- Before the back office is reachable from the internet: set a strong password and decide whether to switch the authenticator code on.
