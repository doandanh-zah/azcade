# Builder web mock portal

Static implementation of the approved `05 Web` designs, issue #65. No runtime or build dependencies.

## Local commands

Run from this folder using Node.js 22.13 or newer. All outputs stay in `apps/web/dist` on the external SSD.

- `node scripts/build.mjs` generates CSS from `docs/design/tokens.json`, copies bundled mobile fonts and artwork, and writes the standalone site to `dist`.
- `node scripts/serve.mjs` serves the built site at `http://127.0.0.1:8065`.
- `node scripts/check.mjs` checks syntax, source/token references, required local assets and meaningful mock navigation tests.
- `node --test state.test.mjs` runs the mock state tests directly.

The build output is hosted solely on Cloudflare Pages. Set Root directory to `apps/web`, Build command to `npm ci && node scripts/build.mjs`, Build output directory to `dist`, and environment variable `NODE_VERSION=22`. Clean `/URL` SPA routes rely on Cloudflare Pages automatic SPA fallback (no `404.html`).

## Scope

Landing, Quickstart, Dashboard and submission detail follow the revised Figma frames linked on #44. Font files and their SIL OFL licenses are copied from `apps/mobile/assets/fonts`. Artwork is the approved MOCK artwork from `apps/mobile/assets/store`. Complete UI screenshots are never used as page assets.

On non-activated origins, wallet sign-in, game records and submission transitions are explicitly MOCK, kept in local session memory only. On the exact stable portal origin, builder authentication is real as described below. No APK upload, payment or onchain transaction is activated. Commands, package names and API details remain `[TBD]`. Copy copies the displayed placeholder and reports clipboard failure honestly.

The Dashboard preview-state control makes loading, empty, error and signed-out states inspectable. Submitting or resubmitting changes that same mock game's status and the return list. Refresh resets the mock session. Real integrations wait for the backend contract.

Use existing design tokens for colors, font styles, spacing and radii. Web geometry is derived from token sizes and the approved 1440/1024 frame layout. No dependency, framework, root workspace or mobile code is changed.

## Builder transport preparation

`builder-client.mjs` is an explicit, dependency-free client for the merged builder
API proposal. It is composed by the hosted wallet controller and copied into the deployment.
Callers must supply a validated API base and fetch implementation. The stable portal uses the fixed public dev API and Phantom Wallet Standard provider. Tokens live only in
one client instance; reload requires sign-in again. No signature is requested by
this module. It supports challenge/verify/logout, owned reads and revision
mutations with caller-provided ETags and idempotency keys. Network uncertainty is
reported without automatic mutation retries. Upload bytes and public download URLs
must use a separate transport that never receives the builder bearer token.

Run `node --test builder-client.test.mjs` from this folder. These injected transport
tests do not establish a deployed backend, real wallet acceptance, APK validation,
publication or a working pilot MVP.

## Approved publication-state previews

After MOCK sign-in, Dashboard's Publication previews links open the five approved
#92 states. Deep links use `#/submission/pilot-approved`, `pilot-publishing`,
`pilot-failed`, `pilot-rejected` and `pilot-withdrawn` with that submission prefix.
A signed-out deep link keeps its destination after mock sign-in.
Review state, publication state and previous live pointer are separate MOCK
fixtures. No builder publish/retry control, real upload, wallet or API is enabled.
Artifact identity is explicitly TBD; rewards and external store approval remain
separate from publication. Existing four-state demos remain available.

## Hosted browser-wallet authentication

The exact `https://azcade.zahdoan.space` and temporary legacy
`https://azcade-builder.vercel.app` origins activate real builder authentication against
`https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api`. An explicit click connects
Phantom and signs the exact fresh SIWS challenge for the portal domain, root URI and
`solana:devnet` context. No SGT, funded wallet, transaction or frontend secret is used.
The token remains in controller memory; reload requires a fresh sign-in. Logout
revokes the server session; network uncertainty is disclosed. Account changes and
expiry clear the displayed identity. HTTP429 observes Retry-After without automatic retries.

Real mode exposes no mock games, New submission, upload or publication action.
Submissions remain unavailable until their backend endpoints exist. Other origins
retain labeled MOCK previews; real sign-in failure never falls back to mock success.
Run `node --test app-auth.test.mjs` for controlled UI-handler tests. These and controlled
provider tests do not establish actual Phantom acceptance. The owner-confirmed
result is recorded below; future wallet checks must use a non-admin test wallet
and must never disclose seed phrases or keys.

## Draft and revision transport readiness

The client also exposes `createGame({name}, idempotencyKey)`,
`createRevision(gameId, {baseRevisionId}, idempotencyKey)` and owned `artifact`
and `review` reads. Creation requires a caller-retained idempotency key, without
an invented If-Match requirement. An uncertain result is not retried automatically;
callers must reconcile or deliberately retry the same key and body. Revision edits
still require their strong ETag. These methods are not connected to the portal UI;
game CRUD and APK endpoints remain inactive, so client tests are not CRUD acceptance.

Zah confirmed real Phantom/CocCoc sign-in and logout on the stable origin, recorded
in [the browser acceptance report](https://github.com/doandanh-zah/azcade/issues/5#issuecomment-7750595067).
This owner-reported wallet result is separate from the 32 automated tests recorded
for that deployment and does not establish submission, APK delivery or a gate.

## Intake contract transport

`metadataOptions()` reads the authenticated owner-filtered registry unchanged.
Empty assets remain empty; asset role kinds are not converted to image kinds,
and no mock assets or artifact policy are supplied. Creation and mutation keys
must match `^[A-Za-z0-9._~-]{1,128}$` and remain caller-owned across explicit retries.

Response `retryAfter` and `BuilderClientError.retryAfter` expose the raw
`Retry-After` header string, or null when absent, including pending and error
responses. Callers must interpret delta seconds or HTTP dates for the agreed
bounded GET-only polling and honor the minimum delay. This client schedules no
polling and never retries mutations. ETags are opaque server values, replayed
unchanged; artifact reads do not supply a revision precondition.

Transport preserves the required nullable predecessor, `{review,decisions}`
history envelope and unverified nullable APK identity. Future form/poller code
must distinguish pending202 from terminal200 (including failed validation),
refetch the revision ETag after asynchronous changes and keep incomplete draft
selections null. These methods do not activate CRUD, upload, approved assets or
provider capacity; backend deployment and the editor integration remain separate.

## Approved game workspace renderer (#203)

`game-workspace.mjs` renders the approved #140 rev2 game workspace and name-only
create form. Callers provide owned game/revision/metadata-options data and handle
`data-workspace-action` navigation and `data-workspace-form` submission.
`draftMetadata` returns all eight replacement metadata keys while preserving art;
it never changes the artifact. Submitted snapshots are readonly.
The module is copied into the build but is not mounted by the stable portal yet.
Hosted CRUD controller wiring is a separate task. Upload and submit stay disabled;
there is no simulated mutation, artwork approval or public publication.
Run `node --test game-workspace.test.mjs` or the standard build/check commands.
Browser composition and hosted CRUD acceptance are not established by these tests.

This foundation intentionally leaves Builds row View, successor creation and the
artwork chooser interaction for the hosted controller task (#205). Those controls
must be completed and composition-tested before claiming the full approved UI is
ready. Artifact failures currently use generic fixed copy; proposed security-code
mapping waits for its owning contract PR to merge.

Theme selectors currently preserve raw server theme keys. The integration task
(#205) must map them to the existing approved friendly labels without changing
the submitted key.

## Hosted draft CRUD (#205)

The stable-origin dashboard now composes the existing in-memory builder session
with owned game/options/revision/review reads, name-only creation and full
eight-field draft PATCH. ETags remain opaque; successful writes refetch the
revision. Uncertain mutations retain their original key/body/ETag for explicit
Retry. Conflict keeps the input until explicit Reload. Owner data is cleared
on logout/session invalidation, and no write retries automatically.

The editor includes curated asset role selection, server-guarded successor
creation and owned revision links. Artifact and review history are read-only;
revision identifiers are never inferred from concurrency versions. Upload, submit,
publication and Turnkey remain inactive. Controlled
controller tests are not real browser-wallet or hosted form acceptance.

## Custom builder domain (#213)

The canonical portal is `https://azcade.zahdoan.space`. The exact previous
`https://azcade-builder.vercel.app` origin remains recognized during migration.
Both use the existing dev API and memory-only session flow; each verifies the
challenge against its own exact domain and root URI. HTTP, preview, suffix and
path variants are not real-auth contexts. The custom host never falls back to
MOCK records or successful login when backend auth or CORS fails.

Frontend recognition does not establish backend readiness. Backend must configure
the approved Origin/SIWS domain/URI context before custom-domain login can work;
DNS, HTTPS and non-admin browser acceptance remain separate checks. No redirect,
Turnkey provider, upload or publication is enabled by this host mapping.

## Clean Studio v2 game workspace (#226)

`game-workspace.mjs`, `game-workspace-views.mjs`, `draft-workspace.mjs` and
scoped `workspace.css` implement the Clean Studio v2 game workspace from Figma
page `2750:2` across Overview, Store listing, Approved artwork picker, Pricing,
Builds (APK) with target upload/security reference views, SDK & Events,
Revisions & review (including pre-flight and locked in-review views),
Publication status, and Settings & IDs.

Draft saves still send the exact eight-field metadata replacement payload with
opaque `If-Match` ETags and caller-owned idempotency keys. Pricing stays
presentational (Free active in pilot, Paid disabled at 90/10 with currency
`[TBD]`) and never persists a ninth field. Visible `Unsaved`, `Saving...` and
`Saved` states, conflict (409/412) preservation with `Discard edits and reload`,
and uncertain-write locking with `Retry same save` are enforced without
automatic mutation retries or raw ETag/idempotency jargon in primary copy.
Artifact status strictly follows `docs/API.md` (HTTP 202 pending, HTTP 200
terminal passed/failed) with no invented 422/quarantined wire state. APK
upload, review submission, publication, paid checkout and SDK/Paint remain
honestly disabled while backend endpoints are inactive.

## Clean Studio public website (#224)

Public routes `/`, `#/catalog`, `#/guide`, `#/tools` and `#/reference` now use the
approved Clean Studio page 2750:2. `#/quickstart` remains a guide alias. Reference
and catalog filters select local illustrative content, not API requests. All sample
games are labeled MOCK; no game download or publication is implied. Unreleased SDK
examples are non-executable pseudocode without a working Copy action.

Static assets in assets/clean-studio were downloaded from the exact Figma contexts
2753:2, 2753:161 and 2753:293. Contexts 2750:80 and 2773:2 supply the guide and
three-column reference. Geometry, colors and font families are scoped web tokens,
leaving the mobile Figma mirror unchanged. Admin navigation requires the separate
#227 module before release; builder Login and existing private CRUD are unchanged.

The build emits font-family variables and bundles public module/CSS/assets.
Run the standard build/check plus `node --test` from this folder. Native browser
visual verification at 1440/1024/390 is recorded separately from Node tests.

## Clean Studio Builder Studio (#225)

The approved page 2750:2 supplies Login, Studio overview, My games, Create,
Account, Assets/team, Analytics, System states and Loading layouts. Hash routes
are `#/login`, `#/studio`, `#/dashboard`, `#/new`, `#/account`, `#/assets`,
`#/analytics`, `#/states` and `#/loading`. Canonical-origin Login and owner CRUD
use the existing transport, in-memory session and explicit mutation recovery.
The wallet chip opens Account; only its explicit Sign out action revokes a session.
Other origins display a MOCK preview and do not call the builder API.

Owned list presentation resolves revision metadata through bounded owner reads.
Loading/errors remain per row, retries are explicit and obey Retry-After. Current
review and live publication are separate. Unknown storage/consent/analytics stay
TBD. Team invitations, social Login, APK intake, payments and admin remain inactive.
`studio.test.mjs` and `owned-games.test.mjs` supplement existing auth/controller
regressions. Browser and real-wallet acceptance must be reported separately.

## Admin Console (M1-FE-03, #227 & #341)

`admin-client.mjs`, `admin-console.mjs` and `admin.css` implement the Admin Console
under `#/admin` and `#/admin/*` (`login`, `denied`, `control`, `queue`, `catalog`,
`inspect`, `inspect/tide`, `inspect/<gameId>/<revisionId>`, `changes`, `publications`,
`withdraw`, `audit`, `builders`, `assets`, `gates`, and `sdk`). All styles are scoped
under `.ac-*` using `--web-*` and shared design tokens so Public and Builder Studio
shells remain unaffected.

On canonical admin origins (`https://azcade.zahdoan.space` and
`https://azcade-builder.vercel.app`), `#/admin/login` accepts an explicit in-memory
admin bearer token (never auto-filled, never persisted in `localStorage` or
`sessionStorage`, and strictly isolated from `builder-client.mjs`). Once signed in,
`#/admin/queue` and `#/admin/inspect/<gameId>/<revisionId>` wire directly to the
merged M1-BE-05 Admin Review API:

- `GET /v1/admin/reviews` (queue loading, empty, error, `401`, `403` states)
- `POST /v1/admin/games/:gameId/revisions/:revisionId/approve` (Approve & publish;
  requires a confirmed uploaded R2 artifact and surfaces clear server errors if missing)
- `POST /v1/admin/games/:gameId/revisions/:revisionId/reject` (Reject with required
  non-empty reason up to 1000 characters, validated client-side before sending)
- `POST /v1/admin/games/:gameId/unpublish` (Unpublish kill-switch with optional reason
  up to 1000 characters)

Mutations never auto-retry, error envelopes `{ error: { code, message } }` are
preserved, and `401` or explicit Sign out immediately clears the in-memory admin token
and all loaded queue state. On non-canonical origins (local preview / other hosts),
all admin routes preserve read-only MOCK design previews with privileged controls
disabled and zero network calls. Run `node --test admin-client.test.mjs admin-console.test.mjs app-auth.test.mjs`.

## Bundled web artwork delivery

Public and admin builds use checked-in `assets/optimized/*.webp` derivatives of
approved PNG artwork. The twelve images retain their original pixel dimensions.
Their combined size decreases from 25,752,743 to 4,000,070 bytes (84.47%). These
are file sizes, not measured browser latency.

Derivatives were generated with installed cwebp 1.6.0 using `-q 92 -m 6`.
From this folder, an example regeneration command is
`cwebp -q 92 -m 6 assets/clean-studio/c43b0ca823c51c68.png -o assets/optimized/c43b0ca823c51c68.webp`.
Normal builds use Node only and copy committed derivatives. The build rewrites
known bundled filename literals in public/admin preview modules. Owner artwork
supplied by the API retains its original URL.

After building, `node --test asset-delivery.test.mjs` verifies identical rendered
markup and action context, smaller valid WebP references, and actual local HTTP
image bytes and MIME type.

## Private APK transport preparation (#251)

`apk-upload.mjs` is an injectable, memory-only controller for later #206 composition.
It is not imported by the app or copied into the deployment. Activation defaults
false. A future caller must provide the reviewed policy, exact trusted storage
origins, builder client, separate raw fetch, and call `clear(ownerId)` whenever the
session/owner changes (including logout). Preparation computes SHA-256 from bounded
bytes with the existing 50 MiB ceiling. It never treats a file's metadata as verified
APK identity.

Reserve/finalize retries are explicit and retain their original body/key/validator.
An uncertain or partial PUT cannot be retried by this controller; it needs provider
reconciliation or an explicitly authorized new attempt. `reconcile()` is one GET-only
artifact/revision refresh, not automatic polling. It requires an acknowledged
`artifactId` from `finalize()` (uncertain finalize requires explicit replay rather
than adopting an unacknowledged revision artifact) and verifies exact `artifactId`,
`sha256`, `byteLength`, lowercase hex certificate digest, positive `versionCode`,
non-empty package/version strings and null `failure` before reporting `passed`. The
later view composition owns bounded polling, Retry-After scheduling and manual resume.
Snapshot state excludes signed URLs, file bytes and operation keys. Everything is lost
on reload, so durable recovery across reload remains a separate integration
prerequisite. Current backend upload/validator readiness and real
browser/private-provider acceptance are still required before #206 may activate this
transport. Run `node --test apk-upload.test.mjs`.

## Cloudflare R2 Presigned PUT and Privy JWT Bearer transport (#338)

Per Decision 0011 (`docs/decisions/0011-r2-privy-web-azc-and-phase1-scope.md`),
`builder-client.mjs` and `apk-upload.mjs` now support the merged M1-BE-01 R2 upload
routes and M1-BE-02 Privy JWT Bearer authentication on the Web Builder Portal:

- `builder-client.mjs` exposes `setSessionToken(token, { expiresAt })` and
  `clearSession()` to inject a Privy access token directly as
  `Authorization: Bearer <token>` without a separate token exchange, preserving
  `401 UNAUTHORIZED` (clears session), `403 FORBIDDEN` and `503 AUTH_UNAVAILABLE`
  error envelopes. Existing Phantom SIWS methods remain unchanged.
- `builder-client.mjs` adds `presignR2ApkUpload({ gameId, revisionId, byteLength, sha256 })`
  (`POST /v1/builder/r2/uploads/presign`) and `confirmR2ApkUpload(artifactId)`
  (`POST /v1/builder/r2/uploads/:id/confirm`), enforcing UUID, 64-hex lowercase
  SHA-256 and 512 MiB (`536,870,912` bytes) bounds before sending requests.
- `apk-upload.mjs` raises `MAX_APK_BYTES` from 50 MiB to 512 MiB and exports
  `createR2ApkUpload` (default `enabled: false`) for the `prepare` -> `presign` ->
  raw `PUT` -> `confirm` lifecycle. Client-side SHA-256 is computed before presign;
  raw `PUT` runs with `credentials: 'omit'`, `redirect: 'error'` and strictly
  allowlisted provider headers (`Content-Type`, `Content-Length`,
  `x-amz-checksum-sha256`), never sending AZCADE auth headers or auto-retrying
  mutations. In-memory state clears on `clear(ownerId)` or `401`.
- Privy login UI composition remains pending the Privy App ID and stays inactive.
  Run `node --test builder-client.test.mjs apk-upload.test.mjs`.

## Public Landing QR Waitlist, OpenGraph & Live Read-Only Catalog (#344)

- Root `index.html` now includes OpenGraph (`og:type`, `og:site_name`, `og:title`, `og:description`, `og:url`, `og:image`), Twitter Card (`twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`), and canonical link metadata pointing to `https://azcade.zahdoan.space/` and `assets/brand/favicon-192.png`.
- `qr.mjs` generates a dependency-free ISO/IEC 18004 inline SVG QR code (Byte mode, Versions 1-5, Reed-Solomon error correction, finder/timing/alignment patterns, and 4-module quiet zone) used by the Landing Page (`/` and `#waitlist`) QR Waitlist section for `PUBLIC_WAITLIST_URL` (`https://azcade.zahdoan.space/#waitlist`).
- On canonical origins (`https://azcade.zahdoan.space`, `https://azcade-builder.vercel.app`), `#/catalog` fetches read-only `GET /v1/catalog/games?category=&text=` from the dev API with `credentials: 'omit'`, XSS-safe HTML escaping, HTTPS/localhost image URL validation, and honest Loading, Empty, and Error + Retry states without falling back to MOCK titles. Non-canonical origins remain on the labeled MOCK preview with zero network calls.
- `scripts/build.mjs` copies legacy `dist/assets/store/*` mock assets from `assets/clean-studio/` now that `apps/mobile/assets/store/` has been removed.
- Run `node scripts/build.mjs`, `node scripts/check.mjs`, and `node --test` from `apps/web`.

## Direct R2 APK Upload UI & Privy Bearer Token Sign-In (#346)

- **Builds tab (`draft-workspace.mjs`, `game-workspace.mjs`, `game-workspace-views.mjs`, `workspace.css`):** Composes `createR2ApkUpload` from `apk-upload.mjs` on canonical signed-in builder origins for editable draft revisions. Provides an accessible `.apk` file picker (`accept=".apk,application/vnd.android.package-archive"`), explicit Upload button, and real-time lifecycle states (`Idle` / `Selected (<size>)` -> `Hashing SHA-256...` -> `Requesting upload URL...` -> `Uploading to R2...` -> `Confirming upload...` -> `Uploaded` with `artifactId`, `byteLength`, `sha256`, `confirmedAt`, or `Error` with exact sanitized server/validation feedback and manual retry without auto-retrying uncertain PUTs). Clears upload state on logout, `401`, or game switch.
- **Settings & IDs (`game-workspace-views.mjs`, `app.mjs`):** Adds working clipboard Copy actions for `Game ID (opaque)` and `Public Game Key (X-Game-Key)` with honest clipboard success/failure feedback.
- **Privy Access Token Sign-In (`studio.mjs`, `builder-wallet.mjs`, `app.mjs`, `studio.css`):** Adds a secondary collapsible "Sign in with Privy token" form on canonical `#/login` alongside Phantom SIWS. The token stays strictly in memory via `builder-client.mjs` `setSessionToken(token)` (never persisted to `localStorage`/`sessionStorage`) and clears on Sign out or `401`. Non-canonical origins remain read-only MOCK previews with zero network calls.
- **Build & Check (`scripts/build.mjs`, `scripts/check.mjs`):** Bundles `apk-upload.mjs` into `apps/web/dist/` and includes `apk-upload.mjs` and `apk-upload.test.mjs` in `scripts/check.mjs`.

## Clean History `/URL` Routing, Session Persistence, Performance Overhaul & Privy-First Login (#350)

- **Clean History `/URL` Routing (`app.mjs`, `public-pages.mjs`, `studio.mjs`, `admin-console.mjs`, `draft-workspace.mjs`, `state.mjs`, `_headers`, `scripts/serve.mjs`):** Replaces `/#/URL` hash navigation with clean History API pathnames (`/`, `/catalog`, `/guide`, `/tools`, `/reference`, `/login`, `/studio`, `/dashboard`, `/new`, `/account`, `/assets`, `/analytics`, `/states`, `/loading`, `/game/...`, `/admin/...`). Internal same-origin `<a>` clicks use `history.pushState` (respecting modifier keys, `target="_blank"`, and `#waitlist` in-page anchors) with `popstate` support. Legacy `/#/...` URLs automatically normalize via `history.replaceState` while keeping `/#waitlist` intact. All stylesheet, script, font, and artwork URLs are root-absolute (`/bundle.css`, `/app.mjs`, `/assets/...`). Cloudflare Pages automatic SPA fallback (no `dist/404.html`) and `scripts/serve.mjs` serve `/index.html` on extensionless SPA routes while returning 404 for missing static files with extensions.
- **Tab Session Persistence (`builder-wallet.mjs`, `builder-client.mjs`, `app.mjs`):** On canonical builder origins, active Privy or Phantom sessions persist in `sessionStorage` (`azcade.builder.session.v1`) across page reloads, auto-restore on boot if unexpired, and wipe immediately on Sign out, HTTP `401`, wallet account change, or expiry. Admin Console sessions use an isolated `sessionStorage` key (`azcade.admin.session.v1`) cleared on Sign out or `401` and never shared with Builder Studio.
- **Performance Overhaul (`scripts/build.mjs`, `index.html`, `app.mjs`, `_headers`):** Concatenates all CSS (`tokens.css`, `styles.css`, `public.css`, `studio.css`, `workspace.css`, `admin.css`) into a single `/bundle.css` request, sets long-lived `immutable` caching for `/assets/*` and short `stale-while-revalidate` caching for `.mjs`/`bundle.css` via `apps/web/_headers` (`dist/_headers`), lazy-loads heavy studio/workspace/admin modules via cached dynamic `import()` only when visiting those routes, adds `loading="lazy" decoding="async"` to below-the-fold artwork (`decoding="async"` on eager header logos), and coalesces/deduplicates DOM renders.
- **Privy-First Login Layout (`studio.mjs`, `studio.css`, `builder-wallet.mjs`):** Places Privy (`PRIVY_APP_ID = cmxu4163r002u0hjo296jixkf`) as the primary login card at the top of `/login` (with Email, Google, and GitHub buttons noting pending SDK dependency approval plus direct Privy access token sign-in on canonical origins), and moves Phantom Wallet (SIWS) into a secondary section below `"Or continue with Solana wallet"`.

## Interactive Privy SDK Email OTP & OAuth Primary Login (#352)

- **Dependencies (`apps/web/package.json`, `apps/web/package-lock.json`):** Adds maintainer-approved `@privy-io/js-sdk-core` (dependency) and `esbuild` (devDependency) to `apps/web`. Install with `npm ci` (or `npm install`) inside `apps/web` on the external SSD, then build with `node scripts/build.mjs`.
- **Lazy-Loaded Browser Bundle (`privy-browser-entry.mjs` -> `dist/privy-auth.mjs`):** `scripts/build.mjs` bundles `privy-browser-entry.mjs` via `esbuild` (`format: "esm"`, `platform: "browser"`, `minify: true`) into a single lazy-loaded module `dist/privy-auth.mjs`. `app.mjs` dynamically imports `/privy-auth.mjs` only on canonical portal origins when interacting with `/login` (Email OTP, OAuth, or Privy sign-out) and never loads it on `/` or `/catalog`.
- **Interactive Primary Login (`studio.mjs`, `studio.css`, `builder-wallet.mjs`, `app.mjs`):** On canonical origins (`https://azcade.zahdoan.space`, `https://azcade-builder.vercel.app`), `/login` enables interactive Privy Email OTP (`auth.email.sendCode` -> 6-digit `auth.email.loginWithCode` -> `getAccessToken` -> `setSessionToken` -> `sessionStorage` + `/studio`) and OAuth (`Google`, `GitHub`, `X` via `auth.oauth.generateURL` + `/login?privy_oauth_code=...&privy_oauth_state=...` callback completion with `history.replaceState` cleanup). A collapsible `"Sign in with Privy token"` fallback remains available for manual testing, and Phantom Wallet (SIWS) remains the secondary option below `"Or continue with Solana wallet"`. Explicit Sign out and HTTP `401` clear `sessionStorage`, `builder-client`, and call Privy `auth.logout()` best-effort. Non-canonical origins remain read-only MOCK previews with zero Privy SDK initialization or network calls.
- **Verification:** Run `npm ci` (once), `node scripts/build.mjs`, `node scripts/check.mjs`, and `node --test` from `apps/web`.

## Cloudflare Pages deployment (#356)

Cloudflare Pages is the sole Web host for `apps/web` (`vercel.json` has been removed). Configure the Cloudflare Pages project with these settings:

- Root directory: `apps/web`
- Build command: `npm ci && node scripts/build.mjs`
- Build output directory: `dist`
- Environment variable: `NODE_VERSION=22`
- Custom domain: `azcade.zahdoan.space` -> `azcade-web.pages.dev`
- SPA fallback: automatic in Cloudflare Pages (do not emit `404.html`). `apps/web/_headers` is copied to `dist/_headers` during the build to apply static `Cache-Control` rules for `/assets/*`, `/*.mjs`, and `/bundle.css`.

## Official Embedded Privy React Modal (#361)

- **Dependencies (`apps/web/package.json`, `apps/web/package-lock.json`):** Replaces `@privy-io/js-sdk-core` with the maintainer-approved `@privy-io/react-auth`, `react`, and `react-dom` (keeping `esbuild` in `devDependencies`).
- **Lazy-Loaded React Island (`privy-browser-entry.jsx` -> `dist/privy-auth.mjs`):** `scripts/build.mjs` bundles `privy-browser-entry.jsx` with `esbuild` (`format: "esm"`, `platform: "browser"`, `jsx: "automatic"`, `minify: true`, `process.env.NODE_ENV: "production"`, `global: "globalThis"`) into `dist/privy-auth.mjs`. `createPrivyBrowserClient({ appId })` mounts `<PrivyProvider>` into `#azcade-privy-root` using the runtime CSS design token `--web-color-accent` (no hardcoded hex color), `logo: "/assets/brand/favicon-192.png"`, and `loginMethods: ["email", "google", "github", "twitter"]`, exposing `openLogin()`, `restoreSession()`, and `logout()`.
- **Clean Privy-First `/login` (`studio.mjs`, `studio.css`, `builder-wallet.mjs`, `app.mjs`):** Removes the custom raw Email/OTP inputs and custom OAuth buttons. On canonical origins (`https://azcade.zahdoan.space`, `https://azcade-builder.vercel.app`), clicking `"Continue with Privy"` dynamically imports `/privy-auth.mjs` and opens the official Privy embedded modal (`openLogin()`), storing the resulting ES256 access token in `builder-client.mjs` and `sessionStorage` before navigating to `/studio`. Returning from a Privy OAuth redirect (`?privy_oauth_code=...`) restores the session via `restoreSession()` and cleans query params. Explicit Sign out and HTTP `401` clear `sessionStorage`, `builder-client`, and call Privy `logout()` best-effort. Public routes (`/` and `/catalog`) and non-canonical origins never load `/privy-auth.mjs` or initialize Privy.
- **Verification:** Run `npm ci` (once), `node scripts/build.mjs`, `node --check dist/privy-auth.mjs`, `node scripts/check.mjs`, and `node --test` from `apps/web`.

## Web Builder Portal UX Polish (#369)

- **Pricing & Distribution Tiers (`game-workspace-views.mjs`, `game-workspace.mjs`, `draft-workspace.mjs`, `public-pages.mjs`, `studio.mjs`, `app.mjs`):** Updates Pricing copy to the locked Demo Day terms: `$0 upfront listing fee`, selectable `15% Standard` (`85% Dev / 15% AZCADE`) and `30% Full-Service Publishing` (`70% Dev / 30% AZCADE`) tiers, and the `0% platform fee for Season 0 Founding Developers` promo badge. Adds an optional Base58 Solana payout wallet input (`^[1-9A-HJ-NP-Za-km-z]{32,44}$`) with inline validation. Tier and wallet preferences persist locally in `sessionStorage` keyed by `gameId` (`azcade.builder.pricing.v1:<gameId>`) awaiting the Phase 2 payout endpoint, keeping the 8-field store listing revision PATCH payload unchanged.
- **Live R2 Upload Progress & 3-Step Pipeline (`apk-upload.mjs`, `draft-workspace.mjs`, `game-workspace-views.mjs`, `game-workspace.mjs`, `workspace.css`):** Adds optional `onProgress({ loaded, total, percent })` and browser `XMLHttpRequest` progress support to `createR2ApkUpload` while keeping `fetch` default in Node tests and preserving the strict 3-header allowlist, `credentials: 'omit'`, `redirect: 'error'`, zero AZCADE auth headers, and zero auto-retry on uncertain PUTs. Renders a live progress bar (`0%..100%`, bytes uploaded / total) during `Uploading to R2...` and a 3-step `Pending Scan` -> `In Review` -> `Live` status bar in Builds and Overview (never claiming `Live` unless verified live publication matches).
- **SDK Quickstart Panel (`game-workspace-views.mjs`, `game-workspace.mjs`, `workspace.css`, `app.mjs`):** Adds an SDK Quickstart card to `SDK & Events` with a copyable `GameID`, an honest disabled `AZCADE Unity SDK v1 (.unitypackage) - Coming with SDK v1` download slot (no invented URL), and a concise 3-line C# quickstart snippet (`AzcadeClient`, `StartRoundAsync`, `SubmitRoundAsync`) with a working `Copy snippet` button.

## Domain migration to azcade.fun (#515)

The target canonical web origin is `https://azcade.fun`. Public canonical,
OpenGraph/Twitter image and waitlist QR URLs use this origin. Builder and admin
clients recognize the exact new HTTPS origin, retaining the existing
`https://azcade.zahdoan.space` and legacy Vercel origins during migration.
`www.azcade.fun` must redirect to the apex before entering the app. HTTP,
lookalikes, explicit ports and arbitrary preview origins remain rejected.

Activation checklist (not established by source changes or tests):

- Add the apex zone to the same Cloudflare account as `azcade-web`, preserve
  unrelated DNS records, change Hostinger delegation to the assigned nameservers,
  and attach the custom domain to Pages. Configure HTTPS and the www redirect.
- Add the exact apex origin and callback URLs to the existing Privy application.
- Backend owner (#516) must align approved builder/admin CORS, SIWS domain/URI/issuer
  configuration and contract documentation before new-origin acceptance.
  Keep the existing mobile/player identity context unchanged.
- Add the exact new origin to APK R2 bucket upload CORS.
- Verify live public routes, real Privy login, API responses and APK upload.
  Frontend tests use controlled responses and do not establish hosted acceptance.

The earlier domain sections describe the prior deployment. Keep the existing
site available until these checks pass; do not redirect it ahead of activation.

Deployment evidence on 2026-12-31: the AZCADE Cloudflare account has zone
`azcade.fun` on Free. Hostinger confirmed delegation to
`asa.ns.cloudflare.com` and `jonah.ns.cloudflare.com`; public resolvers confirm
the new nameservers. The apex CNAME targets `azcade-web.pages.dev`; MX/SPF/DMARC
records are preserved. Pages reports the apex Active with SSL enabled. HTTPS
root, catalog and login return 200 through curl; Coccoc renders the landing page.
The enabled www rule returns 301 to the HTTPS apex, retaining path and query.

Privy allowed origins now include the exact new apex and both frontend legacy
origins. Social OAuth providers remain disabled as before. The R2 APK bucket
CORS now includes the new apex beside the old portal, retaining existing
methods, headers, exposed ETag and max age. A saved policy is not real upload
acceptance.

Zah approved the coordinated merge and deployment. API v38 uses the approved
#516 source; the four Builder/Admin web settings now use the new canonical
context. Builder CRUD/auth/upload and Admin review preflights accept the exact
new origin with 204. Old and lookalike origins fail closed with 403. Protected
Builder CRUD/upload requests without a session still return 401.

The current frontend production artifact still has old canonical URLs and
treats the new origin as MOCK until this frontend PR is deployed. Real Privy
login and APK upload acceptance remain incomplete. Keep the old domain
available until frontend production activation, then enable the prepared
GET/HEAD redirect while preserving path and query.
