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
