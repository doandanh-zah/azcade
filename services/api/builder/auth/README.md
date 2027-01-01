# Builder SIWS core

Pure authentication for the builder contract in docs/API.md. This implements no
HTTP endpoint, browser wallet, database adapter or environment lookup. No SGT,
mainnet read, Paint state or transaction is used.

`createBuilderAuth` receives an explicit HTTPS domain and matching URI, a
cryptographically random builder-only signing secret of at least 32 UTF-8 bytes,
a `BuilderStore`, and an optional test clock in milliseconds. The deployment
must use a dedicated builder URI and secret, distinct from player and admin
contexts. The audience is fixed to `azcade-builder`; SIWS identity context is
`solana:devnet`. A dedicated environment contract and server wiring are required
before HTTP use.

The core issues exact five-minute SIWS messages. It verifies the issued context
and native Ed25519 signature before consuming the nonce. `consume` must compare
all seven challenge fields atomically and return an independent snapshot or
null. A failed signature does not consume the legitimate challenge. Concurrent
valid proofs can yield only one session.

The proven wallet resolves to a stable server-owned UUID builder identity. A
signed HS256 JWT lasts exactly one hour. Its session UUID, identity, issuer,
audience and exact timestamps are stored with SHA-256 of the complete token.
Never store the bearer token or signing secret in these database rows. Every
`session` call verifies cryptographic claims, the durable session record and
current identity. `logout` validates the signed token and idempotently revokes
its hash, even when already revoked. Expired or invalid tokens are unauthorized.
There is no refresh, role claim, admin bootstrap or default memory store.

The interfaces align with the private schema in PR #99: challenge domain/URI,
UUID identity and session IDs, `token_hash`, `issuer`, `audience`, one-hour
`issued_at`/`expires_at`, nullable `revoked_at`. The future adapter translates
milliseconds to database timestamps and uses server-only access. Production
storage failures must be mapped to the sanitized API error envelope, never
returned with upstream error details. A successful core test does not establish
Supabase, browser or real wallet acceptance.

Run from the SSD checkout with existing Deno, no new packages:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check services/api/builder/auth/core.ts services/api/builder/auth/core.test.ts
deno test --config supabase/functions/api/deno.json services/api/builder/auth/core.test.ts services/api/auth/core.test.ts services/api/catalog/model.test.ts services/api/app.test.ts
deno lint --config supabase/functions/api/deno.json services/api/builder/auth
deno fmt --config supabase/functions/api/deno.json --check services/api/builder/auth
```

Tests use fresh synthetic keys and an explicitly test-only in-memory store. They
cover nonce reuse/races, expiry, wrong context/secret, tampering, absent
persisted sessions, changed identity bindings, revocation and storage failures.

## PostgreSQL store

`createPostgresStore(connection, options)` implements the injected
`BuilderStore` using pinned Postgres.js 4.3.0. It uses parameterized statements
in transactions with `SET LOCAL ROLE service_role`. The private schema stays
outside the browser Data API. The connector credential must be authorized to
assume that backend role. Never give it to the client. HTTP and environment
bootstrap are not wired.

Production always verifies the TLS certificate. Supply a valid trusted database
certificate chain through deployment configuration. A single `sslmode=require`
or `sslmode=verify-full` query hint is accepted on nonloopback URLs and stripped
before driver parsing; the driver always receives mandatory verified TLS
(`rejectUnauthorized: true`). Other query options, duplicate hints, fragments
and weaker modes including `prefer` are rejected. `localTest: true` disables TLS
only for an explicit localhost/loopback connection. Use that option solely for a
disposable local test cluster. Connection and database errors become `INTERNAL`,
without returning SQL diagnostics or credentials.

Apply the builder-auth migration to a fresh disposable PostgreSQL cluster as in
`supabase/tests/README.md`. For this adapter test only, initialize with
`-U postgres --auth-host=trust`, listen on `127.0.0.1`, choose an unused port
and keep data, sockets and logs on the SSD. The trust setting is never
production configuration. Seed only the three emulated Supabase roles and apply
the migration. Then run from the repository root:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
export AZCADE_TEST_DATABASE_URL='postgres://postgres@127.0.0.1:56101/postgres'
deno test --allow-env --allow-net --config supabase/functions/api/deno.json services/api/builder/auth/postgres.test.ts
```

The example URL is a passwordless disposable loopback fixture. Never print a
real connection URL. Without the explicit test variable the real database test
is reported ignored. Stop the disposable cluster after testing. Verified locally
with PostgreSQL 15.15: competing consumes, stable identities, exact timestamps,
wrong context, expiry, session lookup/revocation and sanitized failure. This is
not evidence of Supabase deployment, Edge Runtime compatibility or browser E2E.

## HTTP route adapter

`createApp(environment, builderOptions)` registers POST routes under
`/api/v1/dev/auth/challenge`, `/verify` and `/logout`. Without explicitly
enabled options containing the builder auth core, durable limiter and exact
HTTPS portal origin, these routes return `503 PILOT_NOT_ACTIVE`. The Supabase
entrypoint does not configure these dependencies yet, so this does not activate
hosted sign-in.

The serving runtime must pass a server-derived, opaque 64-character lowercase
hex client key as the Hono binding `trustedBuilderClientKey` on each request.
The request's forwarding headers are never used as authority. The injected
limiter's `take(key)` must atomically share the ten-per-minute budget across
challenge, verify and logout, returning `{allowed,retryAfter}`. Successful SQL
decisions return zero wait. Denied decisions require a one-to-sixty second retry
interval. Missing trusted identity returns 503; limiter failure returns a
generic 500. There is no runtime memory-store or unlimited fallback.

CORS allows only the configured HTTPS portal origin, POST and the Authorization
and Content-Type headers. Preflights perform no auth operation or budget debit.
Responses use `Cache-Control: no-store` and `Vary: Origin`. Auth JSON bodies are
bounded to 8 KiB and reject extra fields. Logout accepts an empty request or
`{}`, uses the bearer token and preserves the core's idempotent revocation
semantics.

From the SSD repo root, explicitly run the route suite:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/builder/auth/routes.test.ts
deno test --config supabase/functions/api/deno.json services/api/builder/auth/routes.test.ts
```

Tests include the current FE builder client over real Hono request handling,
native synthetic Ed25519 proofs, concurrent replay, CORS, strict bodies and
fail-closed limiter behavior. Stores and limiter in this HTTP suite are
test-only injections. PostgreSQL integration is verified separately by the
adapter tests. No production IP-source, durable limiter, environment bootstrap,
browser-wallet or hosted Edge Runtime acceptance is implied by the route tests.

## Runtime bootstrap

The Deno entrypoint now composes the PostgreSQL store, SQL limiter and builder
HTTP routes through `createBuilderRuntime`. The feature remains off unless
`BUILDER_AUTH_ENABLED=true`, `AZCADE_ENV` is dev/prod and all five remaining
builder settings in ENVIRONMENTS.md validate. Portal origin is exact HTTPS,
matching the HTTP route contract. Invalid configuration or unavailable store
startup leaves builder auth at 503 while health remains available with valid
devnet configuration. Disabled startup opens no database connection.

Every auth request uses a domain-separated HMAC of the native TCP connection
peer. Raw IPs and secrets are not persisted. Forwarded headers never select a
rate key. Missing native peer context returns 503. The limiter uses the private
SQL function and database clock; it accepts zero retry delay only for an allowed
request. Pools close on server completion and test cleanup. Disposable loopback
TLS bypass is an injected test option, unavailable through environment and
rejected in prod.

Before enabling Supabase Edge auth, verify that its runtime supplies the
expected connection metadata and whether an upstream proxy collapses client
identities. No forwarded-header trust or deployment acceptance is inferred from
local tests. A missing peer keeps auth unavailable, and a shared proxy peer
shares the limit.

Apply both committed builder migrations to an isolated SSD PostgreSQL cluster as
documented in supabase/tests/README.md. With the explicit disposable
AZCADE_TEST_DATABASE_URL, run:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/builder/auth/bootstrap.test.ts supabase/functions/api/index.ts
deno test --allow-env --allow-net --config supabase/functions/api/deno.json services/api/builder/auth/bootstrap.test.ts
```

Verified PostgreSQL 15.15 plus an actual local Deno HTTP listener and the
current FE builder client: native synthetic Ed25519 sign-in, invalid proof
recovery, durable session lookup and logout revocation, and ten combined auth
requests followed by 429. Synthetic secrets stay in process memory. The test
server and database cluster must be stopped after the run. This does not verify
remote Supabase, a real wallet/browser, artifacts, SGT, Paint or payments.

### Isolated hosted dev acceptance profile

The entrypoint selects a versioned profile only when provider `SUPABASE_URL`
exactly identifies `https://tcqqicjicarycfwxbpks.supabase.co`, with missing or
explicit dev mode and devnet cluster. Explicit environment settings always win,
including disabling auth. Production, unknown projects and unknown modes receive
no profile defaults. The approved canonical public context (#515/#516) is:

- `BUILDER_PORTAL_ORIGIN=https://azcade.fun`
- `BUILDER_SIWS_DOMAIN=azcade.fun`
- `BUILDER_SIWS_URI=https://azcade.fun/`

The API base stays `https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api`.
Former API-host and preview origins are rejected. Changing the issuer
invalidates earlier acceptance-context tokens even with the same signing key.
The audience stays `azcade-builder` and chain context stays `solana:devnet`.
Real browser-wallet acceptance remains pending; these defaults do not authorize
APK delivery.

The profile reads the database credential from `SUPABASE_DB_URL` only when the
explicit builder variable is absent, preserving verified TLS. In that fallback
only, a PostgreSQL URI for the pinned project's direct database host with user
`postgres` and exactly the literal query `?sslmode=prefer` (no fragment) is
strengthened to `sslmode=verify-full`. Shared poolers and other host/user shapes
are not upgraded. Unexpected shapes remain subject to the strict adapter's
rejection; do not broaden this profile without reviewed provider evidence.
Explicit builder URLs are never repaired, and the generic adapter still rejects
`prefer`. This change addresses the sanitized `database_config_ssl_prefer`
failure only. Hosted certificate trust, native peer metadata and full auth smoke
remain unverified until separate hosted acceptance after review. Never record
provider hosts, connection URLs or credentials in diagnostics.

When no explicit builder secret is supplied, it derives a 256-bit builder-only
key using HKDF-SHA256 from the provider's server-only
`SUPABASE_SECRET_KEYS.default` (private secret-key format). A legacy
`SUPABASE_SERVICE_ROLE_KEY` with service_role identity is used only when the new
dictionary is absent. Malformed, missing or public roots leave auth unavailable.
The fixed salt and project/purpose-scoped info separate this key from
player/admin contexts. No raw root or derived key leaves the server. The
derivation is deterministic across isolates; rotating the provider root
invalidates sessions. Explicit independent builder secrets remain preferred for
production, where this profile and derivation are disabled.

## Hosted acceptance

`hosted-smoke.ts` targets only the named AZCADE dev API. It uses an ephemeral
native Ed25519 wallet and the current FE builder client. It never needs a funded
wallet, SGT, admin access or a service credential. The private key and bearer
remain in process memory. The script prints only step names, HTTP status and the
pass/fail result, and never prints response bodies or raw headers.

From the SSD repo root:

```bash
export AZCADE_SSD_ROOT='/Volumes/Extreme SSD/Project Code'
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/builder/auth/hosted-smoke.ts
deno run --allow-net=tcqqicjicarycfwxbpks.supabase.co:443 --allow-env=AZCADE_SSD_ROOT --allow-write="$AZCADE_SSD_ROOT/.azcade-private" --config supabase/functions/api/deno.json services/api/builder/auth/hosted-smoke.ts
```

Checks cover health, exact-origin preflight, former API-host and preview origins
rejected with 403 and no allow-origin header, exact challenge domain/URI/devnet
chain and signed token issuer/audience in memory without logging them, invalid
proof followed by a valid proof, replay, tampered token, FE memory logout,
idempotent logout and the combined ten-request auth limit. An existing exhausted
peer window permits one bounded cooldown using `Retry-After`, at most sixty
seconds. A server-Date minute alignment wait of at most 56 seconds avoids
counting the acceptance requests across two windows. The script does not infer
that the Edge peer uniquely identifies a real browser client. A shared proxy can
share the budget, and changing proxy peers can make the final rate assertion
fail. Report that result instead of bypassing it.

A metadata-only receipt is written to the SSD's `.azcade-private` directory. It
identifies the synthetic wallet and any created builder/session UUIDs for
separate server-side verification and restricted cleanup. It contains no bearer,
proof or keypair. A successful HTTP logout is not proof of a protected resource
rejecting a revoked token. Verify the durable session's `revoked_at` through an
authorized database query. Browser-wallet, artifact, SGT, Paint and payment
acceptance are outside this smoke test.

## Canonical portal migration (#516)

The sole canonical portal is `https://azcade.fun`, SIWS domain `azcade.fun`,
URI/issuer `https://azcade.fun/`. The former `https://azcade.zahdoan.space` and
`https://azcade-builder.vercel.app` origins are rejected. Old-context sessions
require fresh wallet login. Existing builder IDs, games, revisions, receipts and
ownership remain unchanged; this migration rotates no signing secret or provider
root and grants no admin capability. Explicit settings still take precedence.

Native canonical migration acceptance uses a fresh expendable loopback
PostgreSQL database and applies the real migrations. It checks legacy-token
rejection, wrong signed domain/URI, exact-origin rejection, stable builder
identity and existing game/revision/receipt access after fresh login, without
capability grants. Keep its database, logs and cache on SSD; stop the cluster
afterward.

```bash
AZCADE_TEST_DATABASE_URL='postgres://localhost:56215/postgres' \
  deno test --config supabase/functions/api/deno.json \
  --allow-env --allow-net=127.0.0.1,localhost --allow-read=supabase/migrations \
  services/api/builder/auth/hosted-context.postgres.test.ts
```

This opt-in test drops the private builder schema and must never target a shared
or hosted database. Native evidence does not establish hosted cutover
acceptance.

For #516, align explicit hosted `BUILDER_PORTAL_ORIGIN`, `BUILDER_SIWS_DOMAIN`
and `BUILDER_SIWS_URI` with the new values above, plus
`ADMIN_CONSOLE_ORIGIN=https://azcade.fun`. The Admin JWT issuer changes to
`https://azcade.fun/admin`; old-domain Admin JWTs are rejected without rotating
secrets or changing roles. Privy identity mapping and mobile/player context
remain unchanged. Deploy the approved frontend first, then switch the API
context and redirect the old browser host while retaining path and query. A
browser redirect is not an API CORS alias. Keep old-origin API rejection and
verify real Privy/API/upload separately. Hosted cutover is pending approval.
