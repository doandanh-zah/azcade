# Revision model

Pure private intake DTOs and helpers for issue #146, following `docs/API.md`. No
HTTP, persistence, artifact extraction, registry mutation or publication is
implemented here. Nullable artifact identity remains unverified until the
separate validator supplies evidence. These DTOs cannot be cast to catalog
games.

`initialMetadata` validates the exact creation body. `patchMetadata` validates
an exact replacement body; `validateMetadata` allows incomplete choices, while
`validateSubmission` requires the complete submit fields. Inject only the
maintainer-approved metadata options already filtered for the current owner. The
helper checks the fixed category/theme allowlists plus availability in that
registry and exact URL/role equality. It performs no fetch and trusts no client
registry. Empty asset availability permits incomplete drafts only.

Hash parsed JSON with `canonicalBodyHash` before text normalization. The caller
must enforce the documented raw UTF-8 body limit, scope the idempotency key to
the authenticated subject/method/canonical route, persist and replay operations
atomically, and authorize retries before resolving stale preconditions. Native
JSON parsing provides no duplicate-key rejection guarantee. Canonicalization
uses UTF-16 key order and ECMAScript JSON primitive serialization, rejects
malformed Unicode, nonfinite numbers and unsafe integers per the intake rules.
`resourceETag` formats server resource versions; `requireETag` rejects anything
other than the current exact strong tag. Atomic version advancement and state
transitions belong to the future store, not these helpers. `ModelError.code` is
the deterministic future API mapping (`BAD_REQUEST` or `CONFLICT`).

Exports: `DraftMetadata`, `UrlImage`, `GameRecord`, `Revision`, `Artifact`,
`Feedback`, `Review`, `ReviewDecision`, `ReviewHistory`, `Publication`,
`MetadataOptions`, `CATEGORY_IDS`, `THEME_KEYS`, `ModelError`,
`initialMetadata(body)`, `patchMetadata(body, options)`,
`validateMetadata(value, options)`, `validateSubmission(value, options)`,
`idempotencyKey(value)`, `canonicalJSON(value)`, `canonicalBodyHash(value)`,
`resourceETag(type, id, version)` and `requireETag(value, type, id, version)`.
Review history types describe the wire contract only; no persisted immutable
history is manufactured here.

Run from the repository root, with caches on the SSD:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/builder/revisions/model.ts services/api/builder/revisions/model.test.ts
deno test --config supabase/functions/api/deno.json services/api/builder/revisions/model.test.ts
deno lint --config supabase/functions/api/deno.json services/api/builder/revisions
deno fmt --check --config supabase/functions/api/deno.json services/api/builder/revisions
```

Also run the foundation checks in `services/api/README.md`. Tests use native
Deno only and need no network, environment, filesystem or wallet permission.

## PostgreSQL draft repository (#147)

`createRevisionRepository` owns a bounded pool and must be closed. Pass only the
`Session` returned by the cryptographic HTTP verifier and the SHA-256 hash of
that exact bearer token as `RevisionActor`. This adapter is not a token
verifier. Every call locks and rechecks the persisted session and identity in a
service-role transaction, including retries. Game locks serialize mutations;
receipts store only the original permitted DTO, status and resource ETag. A
replay authorizes first and resolves before stale preconditions. Canonical
bodies are hashed before metadata normalization. The HTTP layer must enforce raw
body limits.

The adapter provides owned list/detail/revision/history/review reads, approved
metadata options, game creation, full metadata replacement and successor drafts.
Review reads require the #158 persisted decision/feedback migration. They expose
only actual persisted decisions and their feedback. New drafts have no
decisions. Category display names come from the existing catalog; assets come
only from active global/owner approval rows, locked during metadata replacement.
No registry records, art, approval or publication are manufactured.

Owned revision detail/history and artifact polling project only the attached
artifact and server-observed nullable APK identity, bounded by its reserved cap.
Missing references or inconsistent passed identity fail closed. Polling returns
202 pending, 200 passed/failed (including quarantine), and 404 before
allocation. It performs no writes and supplies no revision ETag. Refresh the
individual revision for its strong version ETag after asynchronous represented
changes. Terminal completion/version advancement remains a separate
implementation. Failure messages use a fixed allowlist including the accepted
security policy; the existing schema cannot yet persist the security code,
pending its owning migration. No storage keys, declared identity or capabilities
are projected. Draft-only CRUD before upload activation is supported. The
integration fixture seeds submitted snapshots and actual decision records to
test storage behavior; it does not establish APK validation or review-workflow
acceptance. No HTTP routes are activated by this repository.

Run the opt-in integration test only against an expendable loopback database: it
drops the private builder schema, applies real migrations and uses synthetic
identities. Keep the cluster data, sockets, logs, Deno cache and temporary files
on the SSD, and stop the cluster after testing.

```bash
AZCADE_TEST_DATABASE_URL='postgres://localhost:5432/disposable' \
  deno test --config supabase/functions/api/deno.json \
  --allow-env --allow-net=127.0.0.1,localhost --allow-read=supabase/migrations \
  services/api/builder/revisions/postgres.test.ts
```

## Draft HTTP adapter (#149)

`installRevisionRoutes` mounts authenticated metadata options, owned games,
revision list/detail, draft creation/replacement and persisted review history.
`createApp` accepts the explicit `RevisionHttpOptions` as its third argument.
The existing builder bootstrap composes this repository only with enabled,
validated builder authentication and the existing strict database configuration.
A service-role readiness probe checks draft, approved-asset, receipt, audit and
review tables. Missing dependencies leave draft routes at 503 while existing
SIWS authentication remains available. Both pools close with the runtime.

Every operation first cryptographically verifies the bearer using
`auth.session`, then supplies its SHA-256 hash to the repository's
transaction-level session and ownership recheck. Draft requests do not consume
the challenge/verify/logout rate budget. Mutations retain repository receipts
and replay authorization order. CORS permits only the configured HTTPS portal,
GET/POST/PATCH and the documented four request headers; responses are no-store
with Vary Origin and expose ETag and Retry-After. Streamed JSON is bounded at
65,536 raw UTF-8 bytes.

Upload, submit, review writes and publication remain disabled. Initial drafts
have null artifacts; attached artifacts use the same owner-authorized projection
as revision detail/history. This change does not establish hosted deployment or
APK acceptance.

Run the native HTTP acceptance test against a fresh expendable loopback database
using the same SSD PostgreSQL setup above. It drops the private builder schema,
applies real migrations and uses the current frontend client with two ephemeral
Ed25519 wallets. It verifies ownership, durable receipts, stale tags,
concurrency, review reads, successor drafts, runtime persistence, missing-schema
fallback, CORS, body limits and logout. Its seeded submitted review is storage
evidence only, not proof of APK validation or an enabled review-write workflow.

```bash
AZCADE_TEST_DATABASE_URL='postgres://localhost:5432/disposable' \
  deno test --config supabase/functions/api/deno.json \
  --allow-env --allow-net=127.0.0.1,localhost --allow-read=supabase/migrations \
  services/api/builder/revisions/routes.test.ts
```

## Hosted draft acceptance tool (#165)

`hosted-smoke.ts` uses the actual current FE `createBuilderClient`, two native
nonextractable Ed25519 wallets in RAM, the pinned azcade-dev API and exact
`https://azcade.zahdoan.space` Origin. It creates a clearly synthetic private
test game, retains its audit history and never uploads, submits, reviews,
publishes, deletes or enables transactions. Empty approved art is asserted for
this initial hosted profile. A later approved registry rollout requires
reviewing that assertion. No provider credentials, admin access or SGT are
needed.

Runtime acceptance is **not yet done**. Only the parent operator runs the
command after independent review and deployment of the reviewed HTTP
implementation (#164). A green static check or CI is not hosted acceptance.
Positive successor creation from an immutable approved/rejected predecessor
remains covered by the native #149 fixture until actual submit/review APIs
exist; the hosted draft successor case correctly expects 409. Never seed fake
hosted review records.

Every successful operation requires its exact contract status (reads/PATCH and
logout 200, creation/replay 201); logout also requires actual `revoked:true`.
Every approved-origin builder response, including auth cooldown 429 and CRUD
401/409 errors, must expose ETag and Retry-After, permit only the exact portal
Origin without credentials or wildcard, vary by Origin and disable caching.
Public health is exempt; deliberate rejected origins must have no allow-origin.
Synthetic helper tests exercise wrong 2xx statuses, logout and CORS failures
without network calls. They do not establish hosted acceptance.

Run static checks without executing HTTP:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/builder/revisions/hosted-smoke.ts
deno test --cached-only --config supabase/functions/api/deno.json services/api/builder/revisions/hosted-smoke.ts
deno lint --config supabase/functions/api/deno.json services/api/builder/revisions/hosted-smoke.ts
deno fmt --check --config supabase/functions/api/deno.json services/api/builder/revisions/hosted-smoke.ts
```

Authorized operator only, after deployment:

```bash
export AZCADE_SSD_ROOT='/Volumes/Extreme SSD/Project Code'
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno run --cached-only --config supabase/functions/api/deno.json \
  --allow-net=tcqqicjicarycfwxbpks.supabase.co:443 \
  --allow-env=AZCADE_SSD_ROOT \
  --allow-write="$AZCADE_SSD_ROOT/.azcade-private" \
  services/api/builder/revisions/hosted-smoke.ts
```

The receipt is `.azcade-private/165-hosted-smoke.json` under the SSD root, file
mode 600 and directory mode 700. It holds synthetic builder/game/revision UUIDs,
ETags and fixed step/status results only. Keys, wallet proofs, bearer tokens,
request bodies and raw headers are never logged or persisted. Each run creates
new ephemeral owners and a retained private test game; there is no delete or
audit bypass cleanup. Record the receipt before another run overwrites it.
Console errors contain fixed step/status values only, including uncertain
transport failures. Mutation uncertainty stops the run without an automatic new
key or retry. Auth alone may use one bounded Retry-After cooldown (at most 60
seconds) following server-Date minute alignment, sharing the ten-request native
peer budget. CRUD is not charged to that auth budget. Avoid concurrent hosted
auth smokes on the same peer.

The operator must additionally verify synthetic ownership, receipt replay,
revision versions and audit rows in SQL using the private UUID receipt. Hosted
HTTP checks alone do not prove those persistence properties. No runtime pass is
claimed by committing this tool.

## Hosted ETag preservation (#171)

The controlled API v8 diagnostic observed `weakMatching` for the initial
revision after create 201 and stopped at the strict ETag assertion. This is a
failed acceptance run. The database strong tag and received weak validator
identify a transport mismatch; they do not identify the specific transforming
hop. Draft responses now request `Cache-Control: no-store, no-transform`.
[Cloudflare ETag documentation](https://developers.cloudflare.com/cache/reference/etag-headers/)
describes strong-to-weak conversion during compression and
[cache-control documentation](https://developers.cloudflare.com/cache/concepts/cache-control/)
documents the no-transform directive. Actual hosted preservation still requires
parent deployment of the independently reviewed artifact and a full rerun.

The receipt records `etagObservations` before every tag assertion, containing
only revision ID, version, fixed kind (`missing`, `weakMatching`,
`strongMatching`, `other`) and the exact-strong-match boolean. Unknown header
contents are never retained. Weak, absent or unexpected tags still fail closed;
no client or If-Match rule is relaxed. One controlled worker diagnostic was
explicitly authorized for this issue. Further hosted runs remain parent-only.

## Canonical portal migration (#215)

The sole canonical portal is `https://azcade.zahdoan.space`, SIWS domain
`azcade.zahdoan.space`, URI/issuer `https://azcade.zahdoan.space/`. The former
`https://azcade-builder.vercel.app` origin is rejected. Old-context sessions
require fresh wallet login. Existing builder IDs, games, revisions, receipts and
ownership remain unchanged; this migration rotates no signing secret or provider
root and grants no admin capability. Explicit settings still take precedence.

## R2 manual-review submission (#410)

The existing `POST /v1/dev/games/:id/submit` accepts exactly `{revisionId}` with
Builder auth, current strong revision If-Match and Idempotency-Key. The owned
game, revision, approved artwork and bound confirmed storage are checked inside
one transaction; metadata stays subject to `validateSubmission`. A scoped SQL
helper locks the artifact after game/revision without widening R2 table grants.
Submission freezes the snapshot, clears only the editable draft pointer, sets
inReview, versions once and writes one receipt/audit. It does not change the
previous live pointer, claim a scan pass or grant Admin approval. Identical
authorized retries replay before stale-tag rejection. Apply migration
`20261221050000` after the #408 foundation and before runtime deployment.
