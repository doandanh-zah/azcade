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
certificate chain through deployment configuration. URL query options are
rejected to prevent weaker SSL options. `localTest: true` disables TLS only for
an explicit localhost/loopback connection. Use that option solely for a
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
