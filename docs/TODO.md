# TODO

The working task list for the current milestone. This file is the source of truth. The Google Sheet "AZCADE Working Board" is a copy for the team and is updated from this file, not the other way around.

Scope: [decision 0011](decisions/0011-milestone-1-publish-review-install.md). Stack: decisions [0012](decisions/0012-apk-storage-cloudflare-r2.md), [0013](decisions/0013-builder-login-privy-players-siws.md), [0014](decisions/0014-backend-on-supabase-edge-web-on-vercel.md). Open economy questions: [0015](decisions/0015-azc-reward-unit-and-checkout-split.md).

Target dates are proposals until Zah confirms them. Status values: `TODO`, `IN_PROGRESS`, `REVIEW`, `BLOCKED`, `DONE`.

## Milestone 1: publish, review, install

| Id | Area | Task | Owner | Target | Status | Blocked by | Issue / PR | Notes |
|---|---|---|---|---|---|---|---|---|
| M1-DOC-01 | docs | Decision records 0011 to 0015, this file, TECH_STACK and BACKLOG pointers | Zah | 2026-12-18 | REVIEW | none | | Approve to unlock the rest |
| M1-OPS-01 | ops | Pause new work on SSD intake, lease and snapshot. Relabel or close the related issues | Zah | 2026-12-19 | TODO | M1-DOC-01 | | Merged code stays (0012) |
| M1-OPS-02 | ops | Create the R2 bucket, CORS for the portal origin, billing notifications, server env vars. Record current R2 prices with a date | Zah | 2026-12-20 | TODO | M1-DOC-01 | | No keys in the repo |
| M1-BE-01 | backend | Update `docs/API.md`: presigned upload, confirm (size and SHA-256), publish copy to immutable key, withdraw. Mark SSD intake sections superseded | Backend | 2026-12-20 | TODO | M1-DOC-01 | | Needs `Approved by Zah` |
| M1-BE-02 | backend | Approve and pin the S3 signing and Privy dependencies | Zah | 2026-12-20 | TODO | M1-BE-01 | | AGENTS.md 2.5 |
| M1-BE-03 | backend | Upload routes: presigned PUT bound to one key, confirm route that checks size and hash | Backend | 2026-12-23 | TODO | M1-BE-02, M1-OPS-02, M1-BE-07 | | |
| M1-BE-04 | backend | Admin HTTP API: queue, approve, reject with reason, publish, withdraw, audit log | Backend | 2026-12-24 | TODO | M1-BE-01 | | Admin identity tables already exist |
| M1-BE-05 | backend | Mount public catalog routes for the Lobby (published revisions only, with URL, size, SHA-256) | Backend | 2026-12-23 | TODO | M1-BE-01 | | Model in `services/api/catalog` |
| M1-BE-06 | backend | Mount player sign-in: SIWS plus SGT check (0006) | Backend | 2026-12-24 | TODO | none | | Core in `services/api/auth` |
| M1-FE-01 | frontend | Builder portal: real APK upload to R2 and review status | Frontend | 2026-12-26 | TODO | M1-BE-03, M1-FE-07 | | |
| M1-FE-02 | frontend | Admin pages on the real API (queue, approve, reject, publish, withdraw) | Frontend | 2026-12-27 | TODO | M1-BE-04 | | A script is acceptable first |
| M1-FE-03 | frontend | Lobby: remove mock data, read the catalog API, hide canvas, Paint and purchase screens | Frontend | 2026-12-27 | TODO | M1-BE-05 | | |
| M1-FE-04 | frontend | Lobby: consent, download, size and SHA-256 check, `PackageInstaller`, open | Frontend | 2026-12-29 | TODO | M1-FE-03, M1-FE-05 | | No `QUERY_ALL_PACKAGES` |
| M1-FE-05 | frontend | Spike on a physical Seeker: which installed games can the Lobby see and launch | Frontend | 2026-12-22 | TODO | none | | Record the result here |
| M1-FE-06 | frontend | Landing page: Open Graph tags at the root URL, waitlist links | Frontend | 2026-12-21 | TODO | none | | Needed for marketing posts |
| M1-BE-07 | backend | Verify Privy access tokens in the API, map builders to the Privy user ID, migration plan for existing builder records | Backend | 2026-12-23 | TODO | M1-BE-01, M1-BE-02 | | Decision 0013 |
| M1-FE-07 | frontend | Privy sign-in on the builder portal (email, Google, external wallet; embedded wallets off) | Frontend | 2026-12-24 | TODO | M1-BE-07 | | Phantom may stay as fallback |
| M1-REL-01 | frontend | Signed release APK of the Lobby for the sideload pilot | Zah | 2026-12-30 | TODO | M1-FE-04 | | Keystore stays off the repo |
| M1-QA-01 | all | End-to-end run with the pilot APK on a physical Seeker, with the 0009 acceptance evidence | Zah | 2026-12-31 | TODO | M1-FE-01, M1-FE-02, M1-FE-04 | | No wallet addresses or personal data in the record |

## After Milestone 1

| Id | Area | Task | Owner | Status | Blocked by | Notes |
|---|---|---|---|---|---|---|
| M1.5-STORE-01 | docs | Review the dApp Store Developer Agreement, get written confirmation from Solana Mobile, prepare store assets from real screenshots | Zah | TODO | M1-QA-01 | Decision 0011 |
| M2-DEC-01 | docs | Decide 0015 (name, where balances live, checkout split) | Zah | TODO | none | |
| M2-SDK-01 | backend | Unity SDK v1 spec: deep link handoff, verified rounds, server-side caps | Unassigned | TODO | M2-DEC-01 | |
| M2-MKT-01 | marketing | Season 0 pilot with Game Drops, measure claim to play, D1, D7, cross-game play | Phương Anh | TODO | M2-SDK-01 | |
| M3-PAY-01 | backend | Paid game checkout per 0015 question 3 | Unassigned | TODO | M2-DEC-01 | |
| M3-CANVAS-01 | frontend, contract | Canvas as a seasonal event | Unassigned | TODO | M2-SDK-01 | Built last (0011) |

Marketing traction tasks for the Winter Challenge are tracked in the team's marketing sheet. They do not depend on Milestone 1.

## How to update this file

Every worker session that finishes or gets blocked on a task here:

1. Changes the row's Status, and adds the issue or PR link.
2. Writes one line in Notes: what changed, how it was tested, or what blocks it.
3. Never marks `DONE` without the definition of done in AGENTS.md section 2.4.
4. Puts the change in the same PR as the work, or in a `docs/` PR if the work has no PR.

Add a new row instead of rewording an old one when scope changes.
