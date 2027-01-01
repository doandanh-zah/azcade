# AZCADE Master TODO (Single Source of Truth)

> **Stack chot:** Web (Vercel) | BE (Hono on Supabase Edge Functions) | DB (Supabase Postgres) | APK Storage (Cloudflare R2) | Auth (Privy cho Web Builder, MWA + SIWS + SGT cho Mobile)
> **Luat cung:** Doc `docs/decisions/0011-r2-privy-web-azc-and-phase1-scope.md` truoc khi code. Moi orchestrator chi sua cac dong thuoc lane cua minh va luon pull `origin/main` truoc khi cap nhat file nay.

## Phase 1: Milestone 1 (Dev Deploy -> Admin Review -> Mobile Lobby Download)

| Task ID | Team | Priority | Status | Dependencies | Task | Notes / PR |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| M1-DOC-01 | All | P0 | DONE | None | Commit Decision 0011 va dong bang nhanh SSD Intake (Decision 0010) | Completed in `docs/decision-0011-and-todo` |
| M1-BE-01 | BE | P0 | DONE | M1-DOC-01 | Setup Cloudflare R2 bucket, CORS va API tao Presigned PUT URL (Hono Edge + `aws4fetch`) | Merged in PR #331; pending-upload recovery #401 allows exact pending descriptor retry only; #403 normalizes copied credential delimiters, SDK verification v2 normal authenticated R2 upload/confirm passed #545; pending-upload recovery and credential-delimiter edge-case live acceptance remain separate |
| M1-BE-02 | BE | P0 | DONE | M1-DOC-01 | Tich hop Privy JWT Auth middleware cho Web Builder Portal tren Edge Functions | Merged in PR #332; #399 completes Privy identity support in metadata/game/revision CRUD, preserving wallet session checks; #545 verified the original owner through genuine Privy Email OTP with exact game/revision/metadata-options HTTP 200; ownership unchanged, not a wallet-to-Privy link or retrospective proof of historical sessions |
| M1-BE-03 | BE | P0 | DONE | M1-DOC-01 | Mount Player Auth API (`/v1/auth/*`, `/v1/me`) dung lai `services/api/auth/core.ts` + Helius SGT | Merged in PR #334; canonical TokenGroupMember type23 hotfix #395, dev deployment and Seeker acceptance pending |
| M1-BE-04 | BE | P0 | DONE | M1-BE-01 | Mount Public Catalog API (`/v1/catalog/games`, `/:slug`, `/downloads` tra R2 URL + SHA-256) | Public Catalog #335 and accepted Lobby contract #509 merged. Release journal/provenance/snapshots #524 + HTTP #523 and exact-revision Details source #527 + HTTP #532 are live on dev API v45; release pagination/ETag/error and Details notProvided/null/HEAD/OPTIONS/error smokes passed, all 42 hosted files byte-matched merged cbc35fb. Discovery SQL #531 and HTTP #535 (issue #533) are live on API v45: GET notProvided/null collections/stories + exact vocabulary 200, ETag 304, HEAD 200, OPTIONS 204, unsupported query 400; independent SQL/HTTP tests passed. No approved production editorial/detail curation; all five baseline APK identities remain unverified. Search/reviews/activity/achievement implementations and real-device update acceptance remain separate pending scope. |
| M1-BE-05 | BE | P0 | DONE | M1-BE-02 | Mount Admin Review API (Approve, Reject kem ly do, Unpublish kill-switch) | Merged in PR #337; R2 submission/binding spec #406 approved in #407; #408 implements confirmed binding/projection and bound Admin/Catalog reads; existing submit runtime implemented in #410 with immutable binding and metadata/artwork gates; SDK verification v2 full approved metadata and frozen submit v4 passed #545; independent exact-artifact/revision review preceded genuine Admin approval/publication v5 at 2026-12-31T19:04:25.044Z. Other-title E2E, Reject/Unpublish and real-device/manual-round acceptance are not closed by this checkpoint |
| M1-FE-01 | FE | P0 | IN_REVIEW | M1-BE-04 | Web Public (Cloudflare Pages): Landing Page, QR Waitlist, Public Catalog read-only + OpenGraph root URL | Public Catalog API includes Chill Night and Seeker Store lists it; landing, QR/custom waitlist and remaining Season 0 catalog acceptance pending |
| M1-FE-02 | FE | P0 | IN_REVIEW | M1-BE-01, M1-BE-02 | Web Builder Portal (Cloudflare Pages): Privy Login, Metadata, Direct R2 APK Upload, Trang thai & Game Key | Real Privy login, draft save, R2 upload and Submit UI passed (presign 201 / confirm 200 v29, submit 200 v34); live revenue receipt acceptance pending checkout configuration and confirmed paid receipts |
| M1-FE-03 | FE | P1 | IN_REVIEW | M1-BE-05 | Web Admin Console toi gian 3 nut (Approve, Reject, Unpublish) | Real Admin Approve UI passed (HTTP 200 v34, v5); Reject with reason and Unpublish acceptance pending |
| M1-FE-04 | FE | P0 | DONE | M1-BE-03, M1-BE-04 | Mobile Lobby Lean v1: noi MWA + SIWS + SGT that, go 100% mock & `app/dev/*`, an Canvas/Purchase | Lobby visual refresh #440/#445 covers revised new, returning and offline frames. #443 updates Discover and Search to the revised frames; #447 adds the revised Library layouts and real local Open; update/progress fixtures are isolated until live data is available. #441 prepares revised Game Detail states with exact media control and medal assets; optional providers remain gated. #484 applies the three-color mobile theme, including control tints and splash background. Seeker visual acceptance pending. Seeker real MWA/SIWS session and SGT verified: challenge 200 v28, verify/me 200 v29; live Store browsing passed, real AZC balance 0; mock removal tests passed |
| M1-FE-05 | FE | P0 | DONE | M1-FE-04 | Tai APK tu R2, verify SHA-256, cai qua `PackageInstaller` callback & query `com.azcade.GAME` | #459 reconciles installer-owned removals and classified non-launchable records with race-safe local state; native compile and Seeker uninstall/reinstall acceptance pending. PR #421: Seeker R2 download 200 v34, installed SHA-256 matches R2, installer com.azcade.lobby, callback Install to Open; Lobby View game / Open cold-launched Chill Night UnityPlayerGameActivity and main menu. cd7b450 arm64 APK installed-r, matching V2 signer; scoped com.azcade.GAME query/plugin audit passed (24 focused tests) |

- #492: Offline Lobby and Library restore installed names and approved public artwork through the image disk cache. Device evidence remains authoritative. Seeker recheck pending.

- #486: Lobby retries network failures on foreground and with a bounded active schedule. Offline cards and Library use device-only successful launch order, filtered by current installation evidence. Seeker retest pending.

- #500: Confirming Disconnect Wallet returns to the guest Lobby without reopening Sign in. Cancel stays on Profile. Seeker retest pending.

- #498: Bundled Lobby art uses in-process image caching to prevent stale Android drawable IDs after updates. Remote artwork retains disk caching. Adjusted Preferences and Sign in bottom spacing. Seeker upgrade retest pending.

- #496: Expo primaryColor now matches the Lobby accent for Android native controls. Integrated resource and Seeker checks pending.

- #448: redesigned Profile/settings, Achievements and Sign in frames; preserve live MWA/SIWS/guest behavior. Provider-backed profile activity and Seeker visual acceptance remain separate.

- #449: five revised onboarding states and working guest/MWA route. #455 adds startup, supported local preference IDs and resumable progress. #487 adds Game Preferences via shared Profile and Manage settings with local save and cancel, and aligns the Sign in subtitle. Live recommendation mapping and Seeker acceptance remain pending.

## Phase 2: Unity SDK v1, Season 0 `$AZC` (Postgres) & Checkout 90/10

| Task ID | Team | Priority | Status | Dependencies | Task | Notes / PR |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| M2-SDK-01 | SDK | P0 | TODO | M1-FE-05 | Chot spec `com.azcade.sdk`, Newtonsoft JSON + `link.xml`, Deep Link Handoff & intent `com.azcade.GAME` | Giai quyet Android 11+ Package Visibility |
| M2-SDK-02 | SDK | P0 | TODO | M2-SDK-01 | Build Module Core & Gameplay (`StartRound`, `SubmitRound`, Evidence <=4KB, `LifecycleGuard`) | Tra ve `Task`, khong chua secret |
| M2-SDK-03 | SDK | P1 | TODO | M2-SDK-02 | Build Unity Editor Tools: Seeker Pre-flight Checker, Mock Simulator & `llms-sdk.txt` | Check IL2CPP ARM64 + intent `com.azcade.GAME` |
| M2-BE-01 | BE | P0 | DONE | M1-BE-03 | Build SDK Backend API (`/v1/handoff/*`, `/v1/sdk/rounds/*`) + So `$AZC` Postgres + Anti-cheat | SDK API/ledger/anti-cheat #372 and live player AZC summary #383; runtime contract #398 and native contract #423 accepted. Native registry #425 and HTTP/token integration #426 merged, native login flag remains off and LoginAsync gated. #528/#511 established the real game/revision identity; #545 then completed original-owner Privy access, exact SDK APK v2 R2 upload/confirm, full metadata, frozen submit v4 and independently reviewed genuine Admin publication v5, without owner transfer or native registration. Deployed defaults verified: 5000 ms minimum, 10 requested AZC, 500 UTC daily cap, 30 rounds/hour; actual award may be zero. Full advertised public APK size/hash readback passed; public Release identity remains unverified with null identity fields/byteLength, separate from download descriptor/byte evidence. Manual genuine-SGT round, ledger/me before-after and identical retry/no-double-credit, native lifecycle and outstanding Unity/Seeker acceptance remain pending; no live SDK round was asserted. Activity/achievement contract #509 accepted; providers/ingestion/rarity policy not activated. |
| M2-BE-02 | BE | P1 | DONE | M1-BE-03 | Build Checkout API: dynamic tiers (0/15/30%) + atomic tx + Memo + idempotent ATA | Merged in PR #376; #390/#398 define game-only Phase 2 boundary, SKU purchase/ownership deferred pending separate approved contract |
| M2-FE-01 | FE | P1 | IN_REVIEW | M2-BE-01, M2-BE-02 | Bat tab Events / Game Drops, hien thi so du `$AZC` (Postgres) & UI Checkout 90/10 tren Mobile | Rewards/Drops #378 and api v18 alignment #386 merged; real SGT/session and AZC balance 0 verified on Seeker. SDK rounds/rewards and paid transaction/receipt acceptance pending; quote-only links and SDK handoff intent delivery remain gated |

## Phase 3: On-chain `$AZC`, Anchor Canvas & SDK v2/v3

| Task ID | Team | Priority | Status | Dependencies | Task | Notes / PR |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| M3-SC-01 | SC | P1 | TODO | M2-BE-01 | Mint SPL Token-2022 NonTransferable (`$AZC`) khi anti-cheat on + Anchor Program cho Canvas burn | Tach vong doi thuong khoi Canvas; audit Gate 2/3 |
| M3-SDK-01 | SDK | P2 | TODO | M2-BE-02 | Mo rong SDK v2 (Payments 90/10 qua Lobby Handoff) & v3 (Livestream via Supabase Realtime) | Tranh timeout Edge Function |
| M3-FE-01 | FE | P2 | TODO | M3-SC-01 | Mo lai Canvas (Skia map) nhu Event tam trong tab Events (noi on-chain that) | Lam cuoi cung |

## Frontend validation notes

- #548: Host the three owner-approved SDK verification v2 PNGs from #511 (media source `1c6f1fb`) byte-for-byte at content-addressed public asset paths. Icon/key art are original geometric artwork; key art is promotional and the screenshot shows the unauthenticated initial Seeker screen. Build verifies every approved SHA-256 before writing serving bytes. This is hosting preparation for #545, not asset-registry approval, owner draft access, APK upload/confirmation, review/publication or gameplay acceptance. Live URL/hash readback follows deployment. LoginAsync remains unavailable and native login flag stays OFF.

- #482: host original, clearly labelled QA placeholder artwork for four temporary APK fixtures. Asset registration, review, public catalog and Seeker acceptance remain separate.

- #393: repair legacy/Lean token source classification; device and R2 acceptance statuses remain unchanged.

- #412: publish three owner-approved Chill Night artwork files byte-for-byte for R2 integration acceptance; registration and device/publication acceptance remain separate.

- #416: unversioned web modules and bundle CSS require revalidation after deploy; built-header check rejects stale module policies. Immutable asset caching is unchanged.
- #418: compare Builder metadata by JSON object values, preserving screenshot array order, so unchanged JSONB field ordering cannot block review submission.

- #488: Game Detail opens the Android share sheet with a public catalog search link. APK checks and installer attribution use the actual delivery path and local install records. Seeker retest pending.

- #485/#504: Lobby omits missing bylines and links Install to Game Detail. Discover and Search share one public catalog query and offer only categories with published games. Unsupported instant-play formats and semantic quick searches are hidden. Maker search, category clearing, retry and Back recovery remain available. Editorial/semantic metadata and instant runtime remain blocked on backend/SDK. Seeker acceptance passed on 6abbd33 (production-equivalent to 6f55037): populated categories, Search and Clear.

- #456: present the existing wallet sign-in screen before guest Install in Game Detail and Search. Preserve the selected game in memory and require a new explicit Install after sign-in; guest browsing and native Open remain available. Seeker acceptance pending.

- #537: Release/versions client foundation validates nullable provenance, exact-URL ETag reuse, coherent complete snapshots and verified native Update gates. Details and live route integration pending follow-up.
- #539: Game Detail consumes explicit release and optional Details providers, keeps missing source distinct from load error and preserves native install/Open and Share. Only a newer explicit tombstone relative to the highest known publication version (unknown baseline zero) labels withdrawal, older replies cannot override it. No unverified Update, fabricated awards or inactive History links. Versions remain typed/nonvisual. Source and Seeker checks pending.


- #505: Active Library now lists installed AZCADE games with direct guest Manage access. Removed empty device list, consent sheet and toggle from active flows. SIWS returns directly to Profile/game or the onboarding result. Empty Library links to Discover. Device discovery outside supported installer/SDK evidence remains unavailable. Source tests complete. Seeker acceptance passed on 6abbd33 (production-equivalent to 6f55037): guest Manage/preferences, SIWS direct verified Profile without consent or extra confirmation, QA4 launch and Back. No-SGT and empty Library remain source-tested only.

- #510: Shared avatar initial uses cached player identity when displayName is absent: S for verified Seeker, P for other authenticated players. No cached player retains guest fallback. Source regression complete; Seeker recheck pending.

- #515: FE prepares `azcade.fun` canonical metadata, waitlist QR and exact builder/admin origin support, retaining old origins during migration. Build and all 176 frontend checks pass. DNS, Pages Active/SSL and www 301 path/query redirect verified; Privy origins and R2 CORS saved. Zah approved merge/deployment. API v38 and all four web runtime settings are active: Builder/Admin new-origin preflights return 204, old/lookalike origins return 403. Frontend production deployment and real login/upload acceptance remain pending.

## Backend validation notes

- #311: inactive Admin SIWS core and PostgreSQL adapter implement the existing canonical devnet contract after #555, with dedicated JWT audience/key, exact five-minute proof, atomic challenge/session storage and current role/revocation checks. Eight focused cases plus the native adapter case pass on isolated SSD PostgreSQL 15 against the merged canonical migration, covering context/signature denial, concurrent replay, expiry, role removal, repeat logout and rollback on session-write failure; existing Admin JWT verifier compatibility is tested. No HTTP auth mount/bootstrap, durable limiter activation, remote database/deployment, role/key/config or economy change.

- #555: prepares the dormant Admin store for the accepted `azcade.fun` SIWS/issuer context required by #311. Forward migration retains legacy challenge/session, identity, role and audit rows byte-for-byte; canonical issue/consume/active functions reject legacy context and recheck stored issuer/audience. Local PostgreSQL 15 upgrade/current-schema Admin fixtures and two-connection replay, role-revoke and identity-deactivation races pass. Existing Admin identity fixtures now assert canonical success without NULL-sensitive false passes. No HTTP auth mount/activation, remote migration/deployment, role/key/config, ownership or economy change.

- #545 publication checkpoint (2026-12-31): genuine original-owner Privy Email OTP produced exact game/revision/metadata-options HTTP 200. Normal Builder UI uploaded/confirmed the reviewed SDK v2, saved full approved metadata and froze submit v4; [independent prepublication review](https://github.com/doandanh-zah/azcade/issues/545#issuecomment-8263007148) preceded one genuine Admin Approve, publishing v5 at 2026-12-31T19:04:25.044Z. Game `ec87f9d6-18af-4d77-acca-3750620eb903`, revision `cde8dd7d-0a30-4461-ac50-ffb8d5b0b970`, artifact `50f9b30a-8191-47b3-8617-eb15dafb88b3`; original owner unchanged. [Owner/submit evidence](https://github.com/doandanh-zah/azcade/issues/545#issuecomment-8262987224) and [postpublication report](https://github.com/doandanh-zah/azcade/issues/545#issuecomment-8263061957) record Catalog/Release/download checks plus full advertised public APK curl readback: 25880830 bytes, SHA-256 `0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7`. Public Release identityVerification stays unverified, byteLength/package/version/certificate fields null; verified downloaded bytes and the separate SDK artifact audit do not provision that proof. Native registrations, game SDK rounds and ledger rows were zero at this checkpoint; no economy/config change or device/manual-round acceptance was claimed. Real SGT handoff/play/score/evidence, ledger and /me before-after, identical retry/no-double-credit and native/Seeker gates remain NOT RUN or pending. #545 stays open for those boundaries; [FE handoff](https://github.com/doandanh-zah/azcade/issues/6#issuecomment-8263073413). Local sanitized evidence: `.azcade-tests/545-postpublication/public-postpublication-result.json` and `database-postpublication-result.json` on the SSD, not tracked in this repo.

- #550/#551: the maintainer-approved one-time pristine SDK draft owner migration exception and former-owner createGame replay guard are merged, but the operator exception was NOT executed. #545 completed normal upload/submit/publication through the original owner's genuine Privy session; original ownership stayed unchanged. The now-published v5 object fails the pristine-draft precondition: do not execute historical migration inputs/SQL or weaken the guards. No rollback/deletion is requested. [Operational checkpoint](https://github.com/doandanh-zah/azcade/issues/550#issuecomment-8273467581). LoginAsync remains unavailable and native flag OFF.

- #516: prepares the single canonical `https://azcade.fun` web context for Builder CORS/SIWS and Admin issuer, preserving keys, ownership, Privy subjects and mobile/player settings. Old browser origins and issuer-bound wallet sessions are rejected after cutover. Deployment, explicit runtime settings and real new-domain login/upload acceptance remain pending maintainer approval.

## Documentation migration notes

- #518: DOC prepares the `azcade.fun` Builder/Admin environment guide and coordinated four-setting cutover, alongside backend #516 and frontend #517. Mobile/player identity and keys remain unchanged. Maintainer approval, runtime cutover and real login/API/upload acceptance remain pending.

- #542: Installed Library consumes one coherent global release feed and uses shared monotonic publication observations with explicit tombstones. Unknown/absent/error responses do not remove games, stable UUID and catalog slug remain distinct, native Open is preserved and Update remains gated. Source tests complete, device acceptance pending.

- #538: Live Discovery provider wired into Lobby/Discover. `notProvided` retains null sources and hides curated sections without a load error. Only approved collections/stories joined to currently live catalog slugs appear; no fabricated editorial fallback. Source tests complete, Seeker and real approved curation acceptance pending.

- #553: Separate one-game published SDK-v2 custody operator preserves live game/revision/artifact identity, public journal and native baseline while atomically moving game/artifact owner fields, adding target-scoped image approvals and an audited idempotent receipt. Both guards stay enabled and are restored before commit. Isolated tests and hosted exact-input execution/readback are separate gates. #550 remains pristine-only. LoginAsync unavailable, native flag OFF.
