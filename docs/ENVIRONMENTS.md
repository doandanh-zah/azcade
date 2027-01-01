# Environments and endpoints

All program operations and transactions remain on devnet. The sole mainnet
exception is a server-side Helius read to verify SGT ownership for the wallet
whose SIWS proof was verified, as authorized in [decision 0006](decisions/0006-sgt-read-only.md)
and merged [PR #37](https://github.com/doandanh-zah/azcade/pull/37).

## Networks

| Purpose | Devnet URL | Mainnet boundary |
|---|---|---|
| Solana RPC (public, low limits) | `https://api.devnet.solana.com` | n/a |
| Helius RPC | `https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY` | `https://mainnet.helius-rpc.com/?api-key=$HELIUS_API_KEY`, SGT reads only |
| Magic Router, legacy/inactive | No runtime default | Not authorized |
| Ephemeral Rollup, legacy/inactive | No runtime default | Not authorized |
| Delegation validator, legacy/inactive | No validator configured | Not authorized |

Execution status follows [ONCHAIN.md](ONCHAIN.md) and proposed
[decision 0008](decisions/0008-paint-token-and-canvas-onchain.md). The Season 0
handoff specifies sponsored Solana base-layer transactions and Solana account
reads and event indexing. It has no ER, Router, delegation or daily commit cron.
The legacy variables are inactive and are not required auth configuration.

Decision 0008 is still marked proposed. Publishing that design and its handoff
does not establish approval or devnet verification. Keep real chain execution
blocked until those gates and cross-area coordination are complete. Do not
reactivate the earlier ER path as a fallback.

Use a separate Helius client for identity reads. Never route a transaction,
airdrop or unrelated query through the mainnet endpoint. Never log the endpoint
with its API key.

## Environment variables

Application variables are listed in `.env.example`. Hosted Supabase also provides
the server-only variables described below. Never commit real values.

| Variable | Used by | Secret | Description |
|---|---|---|---|
| `AZCADE_SSD_ROOT` | local machine | no | Code folder on the external SSD, e.g. `/Volumes/<SSD name>/Developer`. All repos live under it (AGENTS.md 1.4) |
| `SOLANA_CLUSTER` | all | no | `devnet` (only allowed value for now) |
| `HELIUS_API_KEY` | api | yes | Server-only Helius credential, also used by the isolated mainnet SGT reader |
| `MAGIC_ROUTER_URL` | api, app | no | Earlier ER-path endpoint, inactive, no runtime default |
| `ER_RPC_URL` | app | no | Earlier ER-path subscriptions, inactive, no runtime default |
| `ER_VALIDATOR` | program scripts | no | Earlier delegation identity, inactive, no runtime default |
| `AZCADE_PROGRAM_ID` | api, app, sdk | no | Deployed program id |
| `USDC_MINT` | api, program scripts | no | USDC mint for the cluster (devnet test mint) |
| `SGT_MINT_AUTHORITY` | api | no | Legacy placeholder, insufficient to establish genuine SGT ownership. No default authority is defined here. See the verification policy below |
| `PAINT_AUTHORITY_KEYPAIR` | api | yes | Devnet sponsor/signing key, operation scope follows the approved onchain contract. Requires devnet SOL for approved fees and rent |
| `AZCADE_ENV` | api | no | Required server-selected environment, exactly `dev` or `prod` |
| `SIWS_DOMAIN` | api | no | Required expected sign-in domain, including port if used, without scheme or path |
| `SIWS_URI` | api | no | Required absolute HTTPS sign-in URI whose authority matches `SIWS_DOMAIN`, also the session issuer |
| `SESSION_JWT_SECRET` | api | yes | Random server-only HS256 session signing secret, at least 32 UTF-8 bytes. No default or client exposure |
| `DEV_SGT_ALLOWLIST_ENABLED` | api | no | `false` by default. Only exact `true` in `AZCADE_ENV=dev` may enable the explicit development path |
| `DEV_SGT_ALLOWLIST_JSON` | api | yes | Defaults to `[]`. Server-only JSON array of explicit test wallet and isolated synthetic SGT mint bindings |
| `INTERNAL_API_KEY` | api | yes | Protects authorized `/internal/*` routes, not a daily ER commit cron |
| `SUPABASE_URL` | api | no | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | api | yes | Server-side DB access. Never ship to the app. |
| `EXPO_PUBLIC_API_URL` | app | no | Base URL of the API |
| `BUILDER_AUTH_ENABLED` | api | no | Defaults to `false` outside the isolated hosted dev profile below; an explicit value always wins |
| `BUILDER_SIWS_DOMAIN` | api | no | Dedicated builder HTTPS authority, including port when used, without scheme/path |
| `BUILDER_SIWS_URI` | api | no | Dedicated absolute HTTPS builder URI with authority matching `BUILDER_SIWS_DOMAIN`; builder session issuer |
| `BUILDER_SESSION_SECRET` | api | yes | Builder-only cryptographically random HS256 secret of at least 32 UTF-8 bytes; distinct from player/admin secrets |
| `BUILDER_DATABASE_URL` | api | yes | Server-only PostgreSQL connection for the private builder schema; verify TLS certificates for nonlocal connections |
| `BUILDER_PORTAL_ORIGIN` | api | no | One exact approved browser origin for builder CORS; no wildcard or credentials in the URL |

## Authentication configuration

These variables define the intended production adapter configuration. They do
not imply that HTTP auth, the atomic challenge store or Helius verification has
been deployed. The auth core takes configuration through injection. A missing,
blank or invalid required value must prevent auth startup, without echoing it.
Never take domain, URI, environment, key or verification policy from a request.

Bind the entire issued SIWS message to the expected wallet, domain, URI, fresh
server nonce and issued/expiry times. The challenge lasts five minutes and is
consumed atomically once. Verify the signature over the issued bytes using the
public key derived from that wallet. The identity chain context is fixed to
`solana:mainnet`, following Solana Mobile's SGT guidance. It is not configurable
and never changes `SOLANA_CLUSTER=devnet` or authorizes a transaction.

Require HTTPS and matching domain/URI authority. Keep a distinct configuration
for each deployment. Sessions last 24 hours, use HS256 with the signing secret,
`SIWS_URI` as issuer and `SIWS_DOMAIN` as audience. Reject invalid signature,
issuer, audience or lifetime. Secret generation and rotation must be done
outside the repo. Store nonces and identity bindings durably server-side.

### Genuine SGT verification

After SIWS succeeds, query holdings of the same wallet through the isolated
Helius mainnet reader. The
[Solana Mobile verification guide](https://github.com/solana-mobile/solana-mobile-skills/blob/main/skills/seeker-genesis-token/SKILL.md)
uses Token-2022 token accounts and verifies both the mint's TokenGroupMember group
and MetadataPointer against the genuine SGT group. Zero balances do not prove
ownership. A frozen account can hold a legitimate SGT. A token name, DAS label,
client mint, arbitrary authority or `SGT_MINT_AUTHORITY` alone is insufficient.
The production adapter must use a reviewed, versioned verification policy from
the official source, with any new package separately approved. Do not invent a
group address or trust offchain metadata.

[Helius DAS getAssetsByOwner](https://www.helius.dev/docs/api-reference/das/getassetsbyowner)
is an asset query, not the complete SGT proof. [Standard Token-2022 ownership reads](https://www.helius.dev/docs/rpc/overview)
are available over Helius RPC. Retain the verified mint as player identity.
Selection policy for a wallet with multiple genuine SGTs needs coordination
before onboarding; never invent or silently switch the selected player.
A timeout, malformed response, missing verification policy or inconclusive check
fails closed with the API's `INTERNAL`, without issuing a session or pretending
the wallet has no SGT. Follow [API.md](API.md) for response codes.

### Development allowlist

Only select this path after valid SIWS and before an ownership lookup, when the
server environment is exactly `dev`, the enable flag is exactly `true` and the
wallet has an explicit binding. Each JSON entry has `wallet` and `sgtMint` fields.
Validate public-key encodings, reject wildcards, duplicate or conflicting
bindings and keep every synthetic mint isolated from verified identity records.
The empty example deliberately contains no wallet-to-person mapping. Test
identities must never be labeled genuine SGT owners or reused as real players.

Production disables this path regardless of flag or list contents. A missing or
unknown environment also disables it and rejects auth configuration. Never
fall back to the list after a failed, empty or inconclusive ownership lookup.
Require tests for production lockout, unknown environment, invalid SIWS, unlisted
wallets, conflicting bindings and RPC failure. Before Gate 2, disable the flag
and clear the list, then verify an actual SGT on Zah's physical Seeker through
the dev API. Record evidence without keys, wallet addresses or personal data.

Sources were checked on 15/12/2026. The
[SIWS specification](https://github.com/phantom/sign-in-with-solana) defines the
message and verification requirements. Real RPC and device acceptance remain
unverified by this documentation change.

## Builder authentication configuration

This section defines configuration for the independent builder auth path in
[API.md](API.md). It does not deploy or enable an HTTP endpoint. The builder
core receives injected options; its PostgreSQL adapter and HTTP wiring must
validate and enforce this configuration before activation.

Outside the isolated hosted dev profile below, `BUILDER_AUTH_ENABLED` defaults to
`false`. An enabled deployment requires a
known server-selected `AZCADE_ENV` (`dev` or `prod`), all five remaining
`BUILDER_*` values above, a durable challenge/session store and a working
rate limiter. Missing, blank or invalid required configuration must reject
activation with the sanitized API error envelope. Never fall back to a memory
store or relax checks because an upstream database is unavailable. Keeping the
feature disabled does not require real secrets or a database connection.

Use a dedicated HTTPS domain/URI and signing secret, separate from player and
admin contexts. The URI authority must exactly match `BUILDER_SIWS_DOMAIN`.
Builder SIWS uses the fixed `solana:devnet` identity context and an independent
nonce namespace. It requires wallet control, not an SGT, mainnet lookup, Paint
balance or funded wallet. Verify the exact five-minute challenge and signature
before an atomic compare-and-consume. Invalid proof preserves the legitimate
challenge.

Builder sessions use HS256, `BUILDER_SIWS_URI` as issuer and the fixed audience
`azcade-builder`, with a one-hour lifetime and a server-generated session UUID.
Require a cryptographically random secret of at least 32 UTF-8 bytes. Keep
secret creation and storage outside the repo. Store only SHA-256 of the complete
token with the durable session and current builder identity. Every authorized
request checks signature, issuer, audience, lifetime, revocation and current
identity. Logout revokes that session idempotently; there is no refresh token.
Admin capabilities come from current server-side records, never builder token
roles or an automatic admin-wallet default.

`BUILDER_DATABASE_URL` is a server credential, not a public API URL. Use the
private schema and service-only grants from the builder migration. Nonlocal
connections require verified TLS, including certificate and hostname checks;
there is no insecure production TLS switch. Disposable tests may explicitly
select a loopback-only test connection with trust authentication. That setting
belongs only to the local test harness and must never become an environment
fallback. Redact connection URLs and underlying driver errors from responses,
logs, issues and evidence.

Restrict CORS to the exact `BUILDER_PORTAL_ORIGIN` approved for the portal. Do
not reflect an arbitrary request origin or forward builder tokens to upload or
download destinations. The browser holds the bearer token only in the client
instance's memory. Send FE only the public API base URL and any agreed public
origin/context values; never send the signing secret, database connection or
service-role credential. The existing `EXPO_PUBLIC_API_URL` remains a public
mobile setting, not a place for builder server configuration.

Apply the API auth limit of ten requests per minute per trusted client IP before
challenge/verify work. The durable rate limiter and trusted client identity
source must be configured before HTTP auth activates. Request-supplied
`X-Forwarded-For` alone is not a trusted identity source. Define the trusted proxy
boundary for the actual deployment and reject missing limiter/identity support
rather than accepting an unbounded route.

### Isolated hosted dev profile

[PR #116](https://github.com/doandanh-zah/azcade/pull/116) defines a server-side
profile only for provider `SUPABASE_URL` equal to
`https://tcqqicjicarycfwxbpks.supabase.co` (`azcade-dev`, Singapore). It uses no
wildcard match and accepts no request-supplied configuration. The profile is
inactive when an explicit `AZCADE_ENV` is anything except `dev`, or an explicit
`SOLANA_CLUSTER` is anything except `devnet`. Other projects and production keep
the explicit configuration requirements above.

For that exact project, the canonical portal context follows the domain
migration in [#515](https://github.com/doandanh-zah/azcade/issues/515),
frontend [PR #517](https://github.com/doandanh-zah/azcade/pull/517) and
backend alignment in [#516](https://github.com/doandanh-zah/azcade/issues/516).
The reader supplies only missing values:

| Setting | Hosted dev profile value |
|---|---|
| `SOLANA_CLUSTER` | `devnet` |
| `AZCADE_ENV` | `dev` |
| `BUILDER_AUTH_ENABLED` | `true` |
| `BUILDER_SIWS_DOMAIN` | `azcade.fun` |
| `BUILDER_SIWS_URI` | `https://azcade.fun/` |
| `BUILDER_PORTAL_ORIGIN` | `https://azcade.fun` |

Explicit environment values always take precedence, including `false`, blank or
invalid values. The profile never repairs an explicitly invalid setting to
enable auth. Other projects and production receive none of these defaults.

Builder CORS permits only the exact approved origin
`https://azcade.fun`, with no trailing slash. There is one canonical
backend context, not parallel accepted portal contexts. Reject the former
`https://azcade.zahdoan.space` and legacy `https://azcade-builder.vercel.app`
Origins, the former API-host Origin, arbitrary preview origins and wildcard
origins; never reflect an unapproved Origin. The SIWS URI includes its trailing
slash exactly as shown.
The builder chain context remains `solana:devnet` and the session audience
remains `azcade-builder`.

The API base remains
`https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api`; the portal context
changes neither endpoints nor credentials. Switching `BUILDER_SIWS_URI` changes
the expected session issuer, so sessions issued for the former zahdoan.space,
legacy Vercel or former API-host context become invalid even when the signing
key is unchanged. Builders must sign in again against the new issuer-bound
context. Builder identity and game ownership remain bound to the same wallet; the domain change does not
create a new owner or transfer ownership. Earlier legacy-context browser-wallet
evidence does not establish acceptance of this domain. Recording approved values
here does not establish runtime rollout or new-domain acceptance under #516.
Privy subjects and audience remain unchanged, preserving the verified user
identity mapping. Mobile/player context and signing secrets remain unchanged.
At cutover, align all four explicit web context settings together. Explicit old
values otherwise override the new builder defaults:

| Explicit setting | Cutover value |
|---|---|
| `BUILDER_PORTAL_ORIGIN` | `https://azcade.fun` |
| `BUILDER_SIWS_DOMAIN` | `azcade.fun` |
| `BUILDER_SIWS_URI` | `https://azcade.fun/` |
| `ADMIN_CONSOLE_ORIGIN` | `https://azcade.fun` |

Deploy the approved frontend before the backend cutover, then redirect the old
browser host to the apex with path and query preserved. The APK bucket CORS must
allow the exact new browser origin; no wildcard. Real login/API/upload acceptance
is separate from source or DNS verification.

When enabled, an absent `BUILDER_DATABASE_URL` may use provider
`SUPABASE_DB_URL`. This remains a server environment credential. Certificate and
hostname verification are unchanged. No connection URL is returned to a client
or recorded in an issue, log or example.

An explicit `BUILDER_SESSION_SECRET` remains preferred. Only in the isolated
profile, when that value is absent, the reader derives a distinct 256-bit
builder session key with WebCrypto HKDF-SHA-256. The source is provider
`SUPABASE_SECRET_KEYS.default`, accepted only as a private `sb_secret_` key.
Only if `SUPABASE_SECRET_KEYS` itself is absent may the reader use legacy
`SUPABASE_SERVICE_ROLE_KEY`, whose JWT payload must identify `service_role`.
Public, publishable, anon, authenticated, malformed and missing roots cannot
activate auth. A malformed new configuration never selects the legacy fallback.

Derivation uses the fixed salt `AZCADE hosted-dev HKDF salt v1` and information
`https://tcqqicjicarycfwxbpks.supabase.co:builder:session:HS256:v1`. These public
labels separate the project and builder purpose. The root and derived key stay
in server memory and never enter source files or responses. Repeated isolates
derive the same key from the same root. Rotating the provider root invalidates
existing derived-key builder tokens. This dev-only derivation does not supply
player or admin signing keys and is not a production configuration default.

Provider environment behavior is documented in
[Supabase environment variables](https://supabase.com/docs/guides/functions/secrets).
Auth still requires verified database access, the committed schema, durable
limiter and trusted runtime peer metadata. A matching project profile alone
does not prove those conditions or permit a fallback memory store.

The initial free-project quota was resolved after Zah requested pausing
`thezah`; `azcade-dev` was then provisioned. Provisioning and local tests do not
prove successful hosted auth, browser wallet or physical-device acceptance.
Record endpoint acceptance evidence separately. APK distribution consent,
artifact policy and Stage 2 execution remain separate activation prerequisites.

### Operator-only hosted capacity acceptance

The #184 capacity wrapper is available only when `AZCADE_ENV=dev`,
`SOLANA_CLUSTER=devnet` and `SUPABASE_URL` exactly matches azcade-dev above.
Production and other projects cannot activate it with a flag. It reuses the
verified `BUILDER_DATABASE_URL` supplied by the hosted reader. Its private
provider root is `SUPABASE_SECRET_KEYS.default`, or legacy
`SUPABASE_SERVICE_ROLE_KEY` only when the modern setting is absent. Public keys
and malformed modern settings never select a legacy fallback.

The operator helper holds a fresh credential in process environment
`AZCADE_PRIVATE_PROBE_CREDENTIAL` only until completion/cancellation, prints
only its hash and synthetic job/worker provisioning metadata, and waits for
`ready` after privileged hash-only database provisioning. It acquires no
database or provider service credential. Revoke the provisioned worker after
acceptance. Numeric receipts contain no bearer or provider capability. No actual
capacity measurement, approval, upload activation or public distribution is
established by this configuration. See the
[API tools README](../services/api/tools/README.md) for the operator procedure.

## Stage 1 admin authentication configuration

The [admin authentication contract](API.md#independent-admin-authentication-and-capabilities)
defines a dormant, dev-only server configuration. Set `ADMIN_AUTH_ENABLED` to
`false` by default, including when unset. Future activation requires the exact
value `true`, explicit server-selected `AZCADE_ENV=dev` and
`SOLANA_CLUSTER=devnet`, and the prerequisites below. A hosted project match
supplies no admin defaults and grants no permission to enable the routes.

| Server-selected setting | Required value or source |
|---|---|
| Browser origin (`ADMIN_CONSOLE_ORIGIN`) | `https://azcade.fun` (exact origin, no trailing slash) |
| SIWS domain | `azcade.fun` |
| SIWS URI and JWT issuer | `https://azcade.fun/admin` (no trailing slash) |
| JWT audience | `azcade-admin` |
| SIWS chain context | `solana:devnet` |
| `ADMIN_SESSION_SECRET` | Dedicated server-only HS256 signing key with at least 32 cryptographically random bytes |

Old-domain admin JWTs fail the new issuer check and require fresh
authentication; existing identity/role records and signing secret are unchanged.
Use the exact browser origin for admin CORS. The server fixes the identity
context and never selects it from a request, redirect, preview origin or builder
settings. Admin sign-in verifies wallet control without an SGT lookup or Solana
transaction. Keep the key out of client configuration, source and logs. Supply
it explicitly and independently of builder and player keys. Do not derive it
from provider credentials or use the isolated hosted builder profile as a
fallback. Builder and player sessions are invalid on admin routes.

Before enabling admin auth, wire a private, service-only durable store for
admin identities, current roles, challenges and sessions. Use separate admin
challenge and session tables and a dedicated nonce namespace. The store must
support atomic challenge consumption after proof and current role checks,
session token hashes, and durable revocation. Wire a durable limiter that can
enforce the contract's separate challenge and verify budgets, each scoped to
both a trusted client IP and the wallet. Establish the trusted proxy boundary
for the deployment before accepting IP metadata. Connect both durable
dependencies explicitly. Do not inherit builder credentials or implicitly
select provider defaults, an in-memory store or a local limiter.

Provision and revoke `Reviewer` and `Publisher` roles only through audited
privileged operator records. A client request, a token claim or a configured
wallet default cannot grant a role. Current server records determine
capabilities, and role removals take effect on subsequent checks, including
mutation commits and idempotent replays.

Fail closed for unknown deployments or identity contexts, malformed settings,
a missing key, or missing or unavailable store, limiter or trusted client
identity. Refuse activation when prerequisites are absent. Return the
contract's sanitized `500 INTERNAL` for database or auth uncertainty after
activation. The disabled configuration needs no live secret or dependency.

## API base URL

```
https://<supabase-project-ref>.supabase.co/functions/v1/api
```

All routes in `docs/API.md` are relative to this base.
