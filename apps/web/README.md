# Builder web mock portal

Static implementation of the approved `05 Web` designs, issue #65. No runtime or build dependencies.

## Local commands

Run from this folder using Node.js 22.13 or newer. All outputs stay in `apps/web/dist` on the external SSD.

- `node scripts/build.mjs` generates CSS from `docs/design/tokens.json`, copies bundled mobile fonts and artwork, and writes the standalone site to `dist`.
- `node scripts/serve.mjs` serves the built site at `http://127.0.0.1:8065`.
- `node scripts/check.mjs` checks syntax, source/token references, required local assets and meaningful mock navigation tests.
- `node --test state.test.mjs` runs the mock state tests directly.

The build output is ready for a static host. Set the host root to `apps/web`, build command to `node scripts/build.mjs` and output directory to `dist`. Hash routes preserve deep links on static hosts without rewrites.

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

Only `https://azcade-builder.vercel.app` activates real builder authentication against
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
provider tests do not establish actual Phantom acceptance. A non-admin test-wallet
owner must confirm connect/sign/logout on the deployed stable origin; never disclose
seed phrases or keys.
