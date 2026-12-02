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

## Open

- Infrastructure owner's confirmation of the hosting plan.
