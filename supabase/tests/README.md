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
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215214247_builder_games.sql -f supabase/migrations/20261215223533_builder_reviews.sql -f supabase/tests/builder_games.sql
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
  prior_decision_id, created_transaction_id)`: outcomes are `approve`, `requestChanges`, `reject`.
  Actor, predecessor and transaction marker are private and never part of a client DTO.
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
The P2 fixture creates a real approval decision and latest pointer before its
existing projection checks. Run builder_games.sql after this migration as well.
A fresh full-schema PostgreSQL 15.15 run after main `789f905` applied all six
migrations in filename order and passed all six SQL fixtures (builder auth,
auth limits, games, approved assets, artifacts and reviews). A separate real
COMMIT accepted the three-decision history; mismatched-state and standalone
new-decision COMMITs failed and left the approved head and three records intact.
The owned socket-only cluster was stopped after verification.

## Private artifact reservation foundation (#151)

`20261215222905_builder_artifacts.sql` was generated by Supabase CLI 3.6.0.
Apply after builder auth and builder games in a fresh SSD disposable PostgreSQL
cluster using the setup above, with test root `.azcade-tests/151`, port 56151:

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215180000_builder_auth.sql -f supabase/migrations/20261215214247_builder_games.sql -f supabase/migrations/20261215222905_builder_artifacts.sql -f supabase/tests/builder_artifacts.sql
```

Tests roll back synthetic fixtures and activation evidence. They verify disabled
activation, owned current editable drafts, size/hash validation, conservative
4B and 6B retained-pair charges, exact owner/global equality and one-byte excess,
fourth-active refusal when bytes fit, retained expired uncertainty, unchanged old
live pointer, empty artifact/job allocation boundary, append-only records,
invoker/RLS flags and browser denial even with temporary SELECT grants.
Historical copy-charge fixtures are privileged test provisioning, not evidence
that a provider conversion, deletion or validator has run. Both failed-correction
and live-replacement 4B scenarios have the same retained-pair arithmetic here;
actual failure/publication transitions remain separate implementation work.

`reserve_artifact(actor, game, revision, byte_length, sha256)` is an internal
transaction primitive, not an HTTP/RPC API. It locks global policy, owner and
current draft, then reserves B staging plus B copy headroom. Every historical row
counts against 300 MiB owner and 512 MiB global. Three active grants are allowed.
The two-hour reservation deadline is not evidence of a provider-issued token or
its actual expiry. Unresolved copy status keeps every new reservation active and
fully charged indefinitely, including issuance uncertainty. No release exists.

A later adapter must authenticate the subject, resolve the P2 operation receipt
before ETags, then atomically commit the reservation, sanitized append-only audit
and original receipt. This foundation intentionally has no separate idempotency
ledger. No tokens or signed URLs enter receipts/audit. Nullable ciphertext, nonce
and key-version slots are reserved for later reviewed encryption of an original
grant; never store keys, plaintext capabilities or renew expiry on retry.

Reservation creates no artifact or validation job and leaves revision artifact
references and live pointers unchanged. Finalization must later allocate those
records and bind a checked immutable copy atomically. Artifact/job rows are
append-only placeholders, with no worker claim, validator, lease operation,
completion or cleanup command. No storage bucket, URL, upload, provider boundary
proof, toolchain or deploy is introduced. Activation remains false. Privileged
provisioning must verify real B/B+1 provider acceptance, capacity boundaries and
review the effective cap before enabling; synthetic tests are not that evidence.

Service role bypasses RLS and has trusted INSERT privileges and policy UPDATE
(for the invoker row lock/provisioning). It is not an owner isolation boundary.
Only a reviewed adapter may handle browser requests. Future confirmed-copy
conversion must enforce actual bytes <= the reservation's cap, retain full
staging B and retain failed/quarantined copy bytes. Uncertainty retains all
headroom. Future release must prove expiry, retention, absence and no in-flight
copy before adjusting charges. Those lifecycle commands require a follow-up.

For a two-connection admission race, seed two reservations under synthetic
50 MiB activation in the disposable cluster, then concurrently invoke the same
primitive from separate service-role transactions for the owner/current draft.
Hold the first transaction open using `select pg_sleep(1)` after admission;
start the second after 0.2 seconds. Expected: first commits the third 2B pair,
second returns `PILOT_NOT_ACTIVE`; final count three, total 314572800 bytes.
Verified with PostgreSQL 15.15 using separate psql processes. Unlike the HTTP
adapter, this primitive deliberately does not deduplicate calls. Stop the owned
cluster with `pg_ctl -D "$AZCADE_TEST_ROOT/data" stop` after testing. Local SQL
acceptance does not establish hosted Supabase, provider or browser acceptance.

## Private verified APK identity (#159)

`20261215224036_artifact_identity.sql` was generated with Supabase CLI 3.6.0
`migration new artifact_identity`. It follows auth, builder games and artifact
reservation migrations. It adds nullable extracted identity and fixed sanitized
failure messages, requires complete identity for `passed`, and checks actual
verified bytes against the exact same-upload/game/revision reservation cap.
The upload remains append-only, so its cap cannot change beneath this check.
The immediate invoker constraint trigger also validates future inserts; migration
application checks any existing cap violations and fails on incomplete passed or
incompatible failure rows, rather than fabricating or silently repairing identity.

For a fresh disposable PostgreSQL cluster, use the setup above with SSD root
`.azcade-tests/159`, port 56159 and matching `PGPORT`, then run:

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215180000_builder_auth.sql -f supabase/migrations/20261215214247_builder_games.sql -f supabase/migrations/20261215222905_builder_artifacts.sql -f supabase/migrations/20261215224036_artifact_identity.sql -f supabase/tests/artifact_identity.sql
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -c 'select count(*) from azcade_builder.artifacts;'
"$AZCADE_PG_BIN/pg_ctl" -D "$AZCADE_TEST_ROOT/data" stop
```

Expected final count is zero. Synthetic fixtures roll back. Verified locally on
PostgreSQL 15.15: 25 MiB exact boundary and one byte over (below the global 50 MiB
maximum), all missing passed identity fields, invalid digests, blank names,
positive safe-integer version limits, incorrect upload/revision references,
pending null fields, failed extraction, fixed sanitized failure messages,
append-only guards, service UPDATE denial, browser denial, RLS/invoker settings.
No actual APK, provider, Android toolchain, remote migration or runtime acceptance
is established. Activation remains disabled; no credentials or grants are added.

Future adapter mappings to the merged `Artifact` contract are:

| Database field | Artifact field |
|---|---|
| `id` | `id` |
| `verified_bytes` | `byteLength`, only from actual server-observed bytes |
| `verified_sha256` | `sha256` |
| `package_name` | `packageName` |
| `version_name` | `versionName` |
| `version_code` | `versionCode`, positive JavaScript safe integer |
| `signing_certificate_sha256` | `signingCertificateSha256` |
| `status` | `validationStatus` (`pending`, `passed`, `failed`) |
| `failure_code`, `failure_message` | terminal `failure: {code,message}`, otherwise null |

Declared upload length/hash are client claims and cannot supply verified identity.
An internally pending row with null actual bytes cannot yet satisfy required
`Artifact.byteLength`; finalization must observe bytes before returning that DTO,
and verify exact final length/digest before passed. No HTTP projection is added.
`quarantined` is internal: only a trusted definitive validation result may project
it as `failed`, with the stored sanitized failure. Never expose quarantine as a
new wire status. Fixed failure messages are enforced by code in the constraint;
raw validator output cannot be stored in this projection.

Existing append-only artifact/job guards and table privileges remain unchanged.
There is no pending-to-terminal update/completion command. Future reviewed
completion must bind immutable bytes, atomically increment revision version and
preserve submitted snapshots and the previous live pointer. These constraints
prepare persistence, not that workflow. Keep nonnull artifact API reads closed
until finalization and trusted completion are implemented and integrated.

Feedback membership seals when its decision transaction commits. The database
BEFORE INSERT trigger always assigns `created_transaction_id` from
`pg_current_xact_id()` (a full top-level xid8), overwriting supplied values.
Feedback INSERT checks that marker against the current transaction. This permits
multiple feedback rows and savepoints within the decision transaction, but rejects
all later additions to both current and superseded decisions. Timestamps and
PostgreSQL row xmin are not used. The private marker is never a client DTO field.

For actual separate-commit membership tests, use a fresh disposable database
with all migrations applied and run the review fixture with this optional flag:

```bash
"$AZCADE_PG_BIN/psql" -v ON_ERROR_STOP=1 -v review_commit_checks=1 -f supabase/tests/builder_reviews.sql
```

This mode commits synthetic decision/feedback fixtures, rejects later inserts
against both latest and superseded decisions, and verifies every historical
feedback count remains two. Discard its dedicated database/cluster afterward;
normal fixture mode still rolls back everything. Both modes were verified with
PostgreSQL 15.15 after all six migrations and alongside all six SQL fixtures.

After sealing, the two-connection predecessor race also passed: the first writer
committed a new decision and the stale second writer was rejected after waiting
for its revision lock. Separate mismatched-state and standalone-decision COMMITs
were rejected; original feedback membership stayed unchanged. The owned cluster
was stopped after these checks.

## Validator profile and report admission (#256)

Apply all migrations in order and run `artifact_workers.sql` in the disposable
SSD cluster. This checks operator-only profile storage, pin and time bounds,
credential and profile revocation, terminal-report authorization, canonical
replay, legacy report recovery and pending Artifact state. Run the validator
bridge's native tests in a fresh disposable loopback database to exercise the
inactive HTTP path and check report admission across concurrent transactions.
All profiles and artifacts in these tests are synthetic.

## Shared artifact quota (#272)

Apply all migrations to a disposable PostgreSQL cluster on the SSD and run
`shared_artifact_quota.sql` together with the hosted grant and storage probe
fixtures. The new projection sums hosted and local slot charges, including
closed retained data, and all probe charges. It counts unresolved operations
separately from retained bytes. The existing policy row is the transaction
lock. All three paths require READ COMMITTED before taking the lock, so
their quota read can see other admissions that committed while they waited.
Hosted and probe admission use their current limits. The database-owner-only
SSD quota check evaluates the proposed single-slot policy and reserves no bytes.

The SSD accounting table starts empty. Browser roles have no access. The
service can read owner and charge columns for the private projection. Production
intake still needs a reviewed operator credential, durable command and atomic
allocation, defined writer fencing and release evidence, and physical
preflight. Until that work lands, an open local charge conservatively holds
both slots at their full bound. The fixture uses synthetic rows only.

For the separate-session contention fixture, use a second fresh disposable
database with all migrations and run `shared_artifact_quota.sql` with
`-v quota_race=1`. See the fixture for the synthetic contenders and expected
results. Run the same fixture with `-v quota_stale=1` to verify that an
otherwise eligible hosted or probe admission in a REPEATABLE READ transaction
is refused without allocating anything. Discard the dedicated database after
the race and stop the owned cluster.

## Inactive SSD intake intents (#278)

Apply all migrations and run `ssd_intake_intents.sql` in disposable PostgreSQL
on the SSD. The database-owner-only allocator atomically records an immutable
intent and an exact two-slot charge under the shared quota lock. Opaque
operator, source, consent, policy and volume references are recorded for later
integration. Database privilege is the only callable boundary in this slice.
The receipt is the original intent ID, reserved bytes and creation time.

The allocator checks current ownership and game/revision binding on replay.
Only a fresh intent requires the current editable draft and exact revision
version. An open intent retains both charges. This slice has no closure path,
so the unique revision constraint covers all intents until reviewed retirement
can enforce unresolved-only uniqueness.

For the concurrent replay test, run the fixture with `-v intake_race=1` in a
fresh disposable database. In two connections call
`select * from public.synthetic_ssd_intake();` and hold the first transaction
open briefly after allocation. Both must return identical receipts, with one
intent and one charge. The committed fixture is synthetic and must be isolated.

Live operator authentication, consent and volume/preflight checks need a
reviewed command integration. SSD Artifact and job schema must support local
identity independently of the hosted upload FK and 50 MiB constraints. A later
atomic transition must attach a pending Artifact/job and gate leasing on
trusted sealed observation. This ledger slice leaves revision, Artifact, jobs
and live pointers untouched.

## Private Artifact transport binding (#280)

Apply all migrations and run `artifact_identity.sql` in the disposable
SSD PostgreSQL cluster. Hosted Artifacts keep their exact upload/game/revision
binding and 50 MiB ceiling. A private SSD Artifact uses its matching intent
instead of an upload. Its job must use the same transport. No normal runtime
role can create the SSD branch. Hosted claim and report never consume SSD jobs.
The fixture inserts synthetic pending rows as the database owner to verify the
fence and checks that both the existing hosted service insert shape and hosted
claim/report still work.

This schema has no local allocator, Artifact attachment, observed byte length,
observer authority or lease path. Existing owner readback continues to use
the hosted transport. Activate no local path until the trusted observation,
readback and worker binding are implemented separately.
