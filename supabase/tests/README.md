# Builder auth storage checks

The migration adds a private `azcade_builder` schema. It is intentionally not a
PostgREST RPC surface. Only backend `service_role` has schema, table and function
privileges. Browser `anon` and `authenticated` roles have neither privileges nor
RLS policies. Capabilities have no default grants. A later trusted API adapter
must verify wallet signatures before atomic challenge consumption, cryptographically
validate tokens before session lookup, and authorize current capabilities for
admin operations. This migration does not implement HTTP or authenticate users.

Sessions retain only a server-computed SHA-256 token hash. They expire after one
hour and can be revoked independently of signature validity. Session issuer and
audience are bound at lookup. Use different signing secrets and audiences for
builder and admin tokens. No player SGT identity or Paint state is involved.
Challenge consumption compares every stored proof context field, checks database
wall-clock expiry and atomically deletes once. Invalid expected fields preserve
the challenge. A failed downstream operation does not restore a consumed nonce.
Request a fresh challenge after such failure.

## Disposable PostgreSQL test

Use installed PostgreSQL server binaries, not the libpq-only `initdb` symlink.
The commands below were verified with PostgreSQL 15.15. No dependencies are added.
Use a new, empty test directory and an unused port. Never point these commands at
an existing cluster or a remote database. All data, sockets and logs stay on SSD.

```bash
export AZCADE_TEST_ROOT="$AZCADE_SSD_ROOT/.azcade-tests/97"
export AZCADE_PG_BIN=/opt/homebrew/opt/postgresql@15/bin
mkdir -p "$AZCADE_TEST_ROOT/socket"
"$AZCADE_PG_BIN/initdb" -D "$AZCADE_TEST_ROOT/data" --auth-local=trust --auth-host=reject > "$AZCADE_TEST_ROOT/init.log"
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" -l "$AZCADE_TEST_ROOT/postgres.log" -o "-k '$AZCADE_TEST_ROOT/socket' -p 55997 -c listen_addresses=''" start
export PGHOST="$AZCADE_TEST_ROOT/socket" PGPORT=55997 PGDATABASE=postgres
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -c 'create role anon; create role authenticated; create role service_role bypassrls;'
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215180000_builder_auth.sql -f supabase/tests/builder_auth.sql
```

The SQL assertions roll back their synthetic fixtures. They check uniqueness,
exact lifetimes, context mismatch, replay, expiry, issuer/audience binding,
revocation, RLS flags, security-invoker functions and denied browser reads/role
self-assignment. Test roles emulate Supabase privilege names only. The cluster
is socket-only with rejected TCP authentication. Local trust is suitable only
for this disposable developer cluster, never a production configuration.

## Two-connection consume race

While the disposable cluster is running, seed one synthetic challenge and run
this from the same shell. Expect first result `1` and second result `0`.

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -c "insert into azcade_builder.challenges values ('syntheticRace0001',repeat('1',32),'builder.example.invalid','https://builder.example.invalid','race',now(),now()+interval '5 minutes');"
AZCADE_RACE_SQL="set role service_role; select count(*) from azcade_builder.challenges c cross join lateral azcade_builder.consume_challenge(c.nonce,c.wallet,c.domain,c.uri,c.message,c.issued_at,c.expires_at) consumed where c.nonce='syntheticRace0001';"
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -Atq -c "begin; $AZCADE_RACE_SQL select pg_sleep(1); commit;" > "$AZCADE_TEST_ROOT/race-first.log" &
AZCADE_FIRST_PID=$!
sleep 0.2
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -Atq -c "$AZCADE_RACE_SQL" > "$AZCADE_TEST_ROOT/race-second.log"
wait "$AZCADE_FIRST_PID"
cat "$AZCADE_TEST_ROOT/race-first.log" "$AZCADE_TEST_ROOT/race-second.log"
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

The first transaction holds the deleted row until commit. The second reader can
see its earlier version but cannot successfully delete it after the first
commits. This was run against real local PostgreSQL. It does not establish a
Supabase deployment, PostgREST exposure, Helius verification or device acceptance.
The API store adapter and durable identity/session integration remain separate.

## Builder auth request limits

Apply `20261216010000_builder_auth_limits.sql` after the auth foundation in a
fresh disposable cluster. `azcade_builder.consume_auth_limit(expected_key text)`
returns one row `{allowed boolean, retry_after integer}`. The key must be a
lowercase 64-character server-generated HMAC of trusted client identity. It is
shared across challenge, verify and logout, so their combined allowance is ten
requests per database-clock minute. Never use an arbitrary forwarded header or
accept this key from the browser. This SQL does not implement the HTTP binding.

The private table retains one row per key and saturates rejected counts at 11.
The function acquires the key's row lock before sampling time. An expired window
resets on its next request. A clock regression blocks until the retained window
ends. Allowed responses return `retry_after = 0`; denied responses give a positive
number of seconds for the HTTP `Retry-After` header. Database errors must fail
closed at the caller. RLS and grants allow only the backend service role.

For a separate run, repeat the disposable-cluster setup above with
`AZCADE_TEST_ROOT="$AZCADE_SSD_ROOT/.azcade-tests/110"`, port `56110` and the
matching `PGPORT`, then run both migrations and the limit assertions:

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261216010000_builder_auth_limits.sql -f supabase/tests/builder_auth_limits.sql
```

After the existing auth migration, this checks ten admissions, saturation,
independent clients, expired and future windows, malformed keys, RLS, denied
browser access and invoker privileges. Fixtures roll back. To test two requests
racing for the final allowance, run these commands before stopping this cluster.
The brief boundary guard keeps the one-second race in the same minute.

```bash
"$AZCADE_PG_BIN/psql" -Atq -v ON_ERROR_STOP=1 -c "select pg_sleep(case when extract(second from clock_timestamp()) > 57 then 4 else 0 end); insert into azcade_builder.auth_limits values(repeat('c',64),date_trunc('minute',clock_timestamp()),9);"
"$AZCADE_PG_BIN/psql" -Atq -v ON_ERROR_STOP=1 -c "begin; set role service_role; select * from azcade_builder.consume_auth_limit(repeat('c',64)); select pg_sleep(1); commit;" > "$AZCADE_TEST_ROOT/limit-first.log" &
AZCADE_FIRST_PID=$!
sleep 0.2
"$AZCADE_PG_BIN/psql" -Atq -v ON_ERROR_STOP=1 -c "set role service_role; select * from azcade_builder.consume_auth_limit(repeat('c',64));" > "$AZCADE_TEST_ROOT/limit-second.log"
wait "$AZCADE_FIRST_PID"
cat "$AZCADE_TEST_ROOT/limit-first.log" "$AZCADE_TEST_ROOT/limit-second.log"
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

Expect `t|0` from the first connection and `f|N` from the second, with `N` between
1 and 60. This was verified on PostgreSQL 15.15, not remote Supabase or Edge
Runtime. Do not delete an active or future window, which would reopen allowance.
Service maintenance may delete rows whose `window_start` is older than 24 hours
using `clock_timestamp()`, in bounded batches during its separately configured
cleanup cycle. Until maintenance is configured, old keys remain persisted. No
cron, automatic cleanup or raw IP storage is installed by this migration.

## P2 private builder games (#143)

Apply `20261215214247_builder_games.sql` after `20261215180000_builder_auth.sql`.
The filename was generated by the installed Supabase CLI. It is independent of
`builder_auth_limits`. Reuse the disposable PostgreSQL 15 setup above with a new
SSD test root, socket and unused port, then run:

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215214247_builder_games.sql -f supabase/tests/builder_games.sql
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

`games` owns the stable UUID owner/slug and nullable same-game revision pointers.
`revisions` holds incomplete draft metadata (an object with a string `name`), an
optional opaque immutable artifact UUID reference, predecessor, safe-integer
concurrency version and review/publication projections. No category, theme, art,
price or registry defaults are fabricated. Artifact allocation/validation and
publication schemas are separate later work; a non-null artifact reference is
not proof of valid bytes. Publication JSON is only an object foundation, not a
validated public catalog record. A draft has no submission time; other review
states require one. One unsubmitted draft is allowed per game. Submitted metadata,
artifact reference and submission time cannot change. Revision identity and
predecessor never change. History cannot be deleted by the service role.

All four tables enable RLS without browser policies or grants. Functions are
security invoker with an empty search path. `service_role` bypasses RLS: this
schema does **not** isolate owners using RLS. Composite foreign keys reject
foreign-game pointers/predecessors (including games belonging to another owner),
while triggers reject owner/slug rewrites. A valid same-game reference alone does
not authorize an actor. Audit actors may be reviewers rather than game owners.

P3 must authenticate the current builder subject and check game ownership inside
the same locked transaction as every read/mutation, including retries. Recheck
capabilities for admin actions. Resolve an existing operation by builder, canonical
route and idempotency key before evaluating ETags; compare its server-computed
canonical body SHA-256, returning conflict on mismatched reuse. Insert the resource
mutation, immutable audit entry and operation receipt in **one transaction**.
Unique receipt scope prevents duplicate commits; a losing concurrent insert rolls
back its entire transaction and then reads the winner. Receipts retain original
HTTP status, JSON result and nullable resource ETag without updates/deletion.
Only store sanitized results/audit data, never bearer tokens, wallet proofs,
credentials, storage capabilities or signed URLs. This migration cannot inspect
arbitrary JSON for secrets; sanitization is a required adapter responsibility.

P3 must also enforce transitions, submitted artifact validity, allowed pointer
states, monotonic version increments/If-Match, publication approval and atomic
live-pointer switching. Keep the previous live pointer during replacement review
or failed publication. No SQL command API, upload, review workflow, retention job
or public delivery is implemented here. #142 metadata policy remains independent
and must be pinned before merge; private incomplete drafts remain allowed.

The SQL test uses real PostgreSQL assertions for browser read/write denial,
RLS/invoker flags, same-game foreign keys, stable identity, draft uniqueness,
metadata/state/version constraints, immutable submitted snapshots, allowed mutable
projections, append-only audit/receipts, idempotency uniqueness and transaction
rollback. Fixtures are synthetic and rolled back. This is local DB evidence,
not hosted Supabase, PostgREST, provider or browser acceptance. A separate reviewer
must review the exact PR head before the parent applies the migration to dev.

## Private approved serving-art registry (#148)

`20261215220141_approved_assets.sql` was created with Supabase CLI 3.6.0
`migration new approved_assets`. Apply it after the P1 auth migration only.
It creates an **empty** private registry. Existing mock artwork establishes no
approval. No HTTP/options/PATCH contract, provisioning endpoint, public bucket,
URL fetching or actual rights/approval record is introduced.

Repeat the disposable PostgreSQL setup above with a fresh SSD directory
`AZCADE_TEST_ROOT="$AZCADE_SSD_ROOT/.azcade-tests/148"` and port `56148`
(including the matching `PGPORT`). Create the three test roles, then run:

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215180000_builder_auth.sql -f supabase/migrations/20261215220141_approved_assets.sql -f supabase/tests/approved_assets.sql
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -c 'select count(*) from azcade_builder.approved_assets;'
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

The final count must be zero. Tests use synthetic `.invalid` URLs and identities,
roll back fixtures and temporary grants, and verify role/URL/provenance/time
constraints, owner foreign keys, global and owner-specific uniqueness, separate
role approvals, revocation/future exclusion, browser privilege denial and RLS
with temporarily granted access. Verified locally on PostgreSQL 15.15, not hosted
Supabase, PostgREST, browser, provider or deployment acceptance.

Only trusted service provisioning may insert actual maintainer-approved art.
A null owner means **explicit global approval**, never unknown ownership. The
opaque ID is not authorization. Nonsecret approval references point to private
rights records; never store credentials, personal data or capability URLs here.
URLs deliberately accept only lowercase DNS hosts, default-port HTTPS and literal
unreserved path characters (plus `/`). Credentials, query strings, fragments,
percent escapes and dot-segments are rejected. This narrower syntax is intentional;
syntax alone cannot establish permanence, host trust, safe contents or rights.
Trusted provisioning must establish these before approval without arbitrary URL
fetching. Revoked rows retain provenance and the same URL/role/owner uniqueness.

`service_role` bypasses RLS and can read every owner. This database role does
**not** isolate builders. Every future API lookup must authenticate the subject
and explicitly filter `(owner_id IS NULL OR owner_id = current_builder_id) AND
approved_at <= clock_timestamp() AND revoked_at IS NULL`, plus the requested
asset ID and role. Recheck approval on PATCH/submit; never trust client URLs or
prior options results. Keep source/rights records private. New metadata/options
wire work remains blocked on frontend agreement under #144.

## Immutable revision review history (#158)

`20261215223533_builder_reviews.sql` was generated by Supabase CLI 3.6.0.
Apply after builder auth and P2 builder games. Reuse the disposable PostgreSQL
setup with a fresh SSD directory, socket and unused port (tested with 56158):

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215180000_builder_auth.sql -f supabase/migrations/20261215214247_builder_games.sql -f supabase/migrations/20261215223533_builder_reviews.sql -f supabase/tests/builder_reviews.sql
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

This is private persisted storage, with no HTTP review endpoint, capability
provisioning, submit, publish or deployment. Existing draft/inReview revisions
have null `latest_decision_id` and no manufactured history. The migration expects
the empty-draft P2 baseline: existing terminal states must not be backfilled with
invented decisions. Service role bypasses RLS; future API transactions must check
current owner or admin capability under the same game/revision lock. These
constraints do not authorize actors or implement the full review transition API.

Exact storage and projection for #147:

- `review_decisions(id, revision_id, outcome, created_at, actor_builder_id,
  prior_decision_id)`: outcomes are `approve`, `requestChanges`, `reject`.
  The last two fields are private and never part of a client DTO.
- `feedback(id, revision_id, decision_id, message, created_at)`: same-revision
  composite FK binds each feedback row to its actual decision. Client Feedback
  includes only `id`, `revisionId`, `message`, `createdAt`.
- `revisions.latest_decision_id` references `(revision_id,id)` on decisions.
  History queries filter the authorized revision and order by `created_at,id`
  ascending. Fetch feedback by `(revision_id,decision_id)`, ordered the same way.
  Return all decisions as exact API ReviewDecision objects with their actual
  feedback. Latest Review uses the pointer's decision ID and feedback, with
  `[]` and null only before any decision. Never hide missing referenced data.

A future trusted writer must lock the game/revision, insert a decision with
`prior_decision_id` equal to the current head, insert feedback, then update the
revision head/state/version and immutable audit within one transaction. State
mapping is approve to approved, requestChanges to changesRequested, reject to
rejected. The head FK is immediate: insert the decision before setting the head.
Deferred checks on both decision inserts and revision changes re-read final rows
at commit. They reject mismatched state, missing head, or a head that is not the
last actual decision. The predecessor FK and unique predecessor (including null)
prevent forks. Insertions lock the revision and enforce increasing createdAt/id
order. Multiple decisions in one transaction must advance the head between them.
Draft/submission transitions do not fabricate a decision. New revisions preserve
predecessor history and begin with their own null pointer.

Local SQL assertions cover draft/inReview null heads, all outcomes, actual latest
feedback, ordered multi-decision history, retained predecessor history,
revision-scoped FKs, deferred mismatch and standalone-decision rejection,
append-only privileges/triggers, invoker/RLS flags, denied browser access and RLS
with temporary grants. Synthetic fixtures and grants roll back. PostgreSQL 15.15
checks do not establish hosted Supabase, PostgREST, provider or device acceptance.
The earlier standalone P2 test targets the pre-review schema; its direct approved
projection without a decision is intentionally invalid once this migration lands.
