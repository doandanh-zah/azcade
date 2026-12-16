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

Artifact projection remains a separate P4 dependency: a non-null artifact
reference fails closed until the artifact store persists the complete nullable
APK identity and supplies its projection. Draft-only CRUD before upload
activation is supported. The integration fixture seeds submitted snapshots and
actual decision records to test storage behavior; it does not establish APK
validation or review-workflow acceptance. No HTTP routes are activated by this
repository.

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
