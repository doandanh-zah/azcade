# Curated catalog source, preparation #525

Preparation under merged contract #509. No HTTP authoring/read route, deployment,
real editorial record, QA production seed or device acceptance is added. The
implemented slice is exact-revision Game Detail and publisher capabilities.
Discovery artwork, preferenceVocabulary and studioId contracts are now approved
in merged #509. Their implementation is a separate follow-up; this slice does not
provide a Discovery source or response. No editorial data or fallback is invented.

## Private interfaces

Database-owner-only authoring:

```sql
select azcade_curated.publish_details(
  '<stable game UUID>', '<exact current published revision UUID>',
  '<approved JSON object>'::jsonb,
  '<private owner approval reference>', '<private editor approval reference>',
  '<private media rights reference or SQL NULL>'
);
```

The result is an immutable publication UUID. Every deliberate curator publication
creates a new source version. No public request invokes this function. Service,
authenticated and anonymous roles have no authoring grants or table privileges;
only service_role can call `azcade_curated.read_details(text catalog_slug)`.
That read returns the contracted details envelope, or SQL NULL for unknown,
unpublished, pending or withdrawn titles. SQL errors propagate, never become an
empty success. UUID and slug are distinct identities.

Authoring data accepts only optional keys `descriptionLong`, `trailer`,
`supportUrl`, `relatedGameSlugs`, `awards`, `copyright`, `capabilities`.
Omission or JSON null means unknown. `{}` is an explicitly configured publication
with availability `available`, all optional values unknown. `awards:[]` and
`relatedGameSlugs:[]` are intentionally known empty; no source publication means
`notProvided` with optional values null. Capabilities always has the six contract
keys, with null for undeclared values, retaining reviewed false, zero and empty.
Only the five exact preference IDs and three documented playModes are accepted;
no category or text inference. deliveryFormat is always `androidApk`.

A capabilities object represents an owner-approved publisher declaration, including
when its individual values are unknown. Its provenance uses that exact revision
and source publication time. Missing/null capabilities has null provenance.
Before authoring, independently confirm the owner's approval for metadata,
capability declarations and copyright, editor approval for related selections and
awards, and rights for trailer/poster media. Approval references are private opaque
records identifying those approvals, never public owner IDs or claimed telemetry.
The database owner is the trust boundary; a reference string is not an automated
proof of ownership, measured capabilities or rights.

Trailer requires url, posterUrl and durationSeconds keys (nullable unknown poster
and duration); media rights reference is mandatory for a supplied trailer.
Awards require nonblank title/issuer, nullable actual UTC awardedAt and approved
HTTPS evidenceUrl. Never author a placeholder award. Text is plain and rejects
markup/control characters (line breaks/tabs remain allowed). Authoring deliberately
accepts static HTTPS URLs only: no credentials, query parameters, fragment, whitespace
or token-bearing URL. Operator approval must additionally ensure public URL paths
contain no secret. This is a conservative source admission policy, not a new HTTP
URL authoring contract. No signer, maker or studio is inferred.

## Snapshot and storage behavior

Each read uses one PostgreSQL STABLE statement MVCC snapshot, joining current live
confirmed R2 publications, exact-revision curated source and related games. The
current pointer alone cannot attach another revision's metadata. Approved related
slugs retain order; non-live, unknown and self entries are filtered without guessed
replacements. Replacement without a new source returns `notProvided`.

A private transactional clock changes atomically on pointer changes or curator
publication. `asOf` is its observation time, initially migration capture time;
`snapshotId` is a deterministic UUID from the projected public body and clock
version. Repeated unchanged GETs return the same envelope and write no rows.
These are one-response snapshot identities for downstream canonical ETag hashing,
not pagination handles or download grants. A concurrent publication is entirely
before or after a read's snapshot. No dependency on unmerged release journal #524.

Curation locks game then clock, the same order as publication. Readers take no row
locks and cannot reverse native registry order. Source publications are append only
with RLS; approval/media evidence is never included in public projection. There is
no GET-driven cache, snapshot table, cron or maintenance growth. Durable history
grows only with explicit operator publications; retain its evidence for audit.
Any future retention/pruning design needs separate reviewed migration, not deleting
immutable source records to hide provenance.

## Disposable PostgreSQL 15 checks

Use a new SSD cluster/database as in `supabase/tests/README.md`, apply every
migration in filename order, then run from repo root:

```bash
psql -v ON_ERROR_STOP=1 -f supabase/tests/curated_catalog.sql
python3 supabase/tests/curated_catalog_races.py
```

Supply PGHOST/PGPORT/PGDATABASE for that disposable database; the race harness uses
installed `/opt/homebrew/opt/postgresql@15/bin/psql` and Python standard library.
The SQL fixture rolls back unless `curated_race_setup=1`; the race harness commits
its synthetic fixtures and must only run once in a fresh database. It verifies
curation/publication serialization, replacement source privacy and one-statement
snapshot consistency across a concurrent withdrawal. Focused checks include
unknown versus configured empty, exact source binding, null/false/zero distinctions,
private source exclusion, malformed/unsafe metadata, invalid award dates, and
least-privilege/RLS. None establishes hosted migration, real publisher approvals,
Android installation, Seeker acceptance or discovery integration.
