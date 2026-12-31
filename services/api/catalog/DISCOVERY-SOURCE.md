# Operator-curated Discovery source (#529)

Implements the private Discovery database source under merged contract #509, after
the Details/Capabilities source #527. This adds no HTTP route, search, production
seed, deployment, real curation or device acceptance. Future HTTP integration must
validate its configuration, map DB failures to errors, and hash the full envelope
for ETag revalidation. No missing-data fallback may invent editorial content.

## Owner-only authoring and approval

`azcade_curated.approve_studio(approval_reference text)` creates a fresh public,
editor-managed UUID backed by an immutable private approval reference. It stores
no Builder/Privy/wallet/SGT mapping. That UUID never grants ownership or permission.
Do not reuse an authentication identity as a studio ID. Approval records and source
publications cannot be updated, deleted or truncated.

`azcade_curated.publish_discovery(collections jsonb, stories jsonb,
editor_approval text, rights_reference text default null)` returns an immutable
publication UUID. Both arrays are required; explicitly publishing `[]`, `[]`
configures authoritative empty Discovery. Approval references are private opaque
records of actual editor/source approval, not public author metadata. Operator
review must verify text, studio provenance, selections and media rights before
publishing; a string reference does not independently prove those rights.
A nonblank rights reference is mandatory if any artwork is supplied.

Records have exactly the keys specified in docs/API.md. Artwork is only
`{kind:"url",url:string}` or null. Stories require a canonical approved studio UUID;
PostgreSQL's alternative UUID spellings are rejected. Titles and story bodies must
be nonblank plain text; nullable summaries and dates preserve unknown data. Dates
must be real ISO UTC timestamps when supplied, and known start must not exceed end.
Dates are source metadata, not an automatic scheduling/expiry mechanism. Editors
publish the selection intentionally; no time-based selection is inferred.

Authoring admission bounds each array to 100 records and 256 KiB, each record to
100 distinct game slugs, each opaque record ID to 100 ASCII letters/digits/_/-
(starting alphanumeric), and enforces unique IDs within each array. Editor and
slug order is retained. Existing plain-text/static-HTTPS validation is reused:
no executable markup, URL credentials, query parameters, fragments or raw control
characters. Operator approval must additionally ensure URL paths carry no token.
Whitespace line breaks/tabs are permitted in plain text. These are conservative
operator-source policies, not a new public HTTP authoring contract.

## Service read adapter

Only `service_role` can execute `azcade_curated.read_discovery()`; browser roles
cannot access it, and runtime roles cannot read private tables/helpers or author.
It returns exactly `{snapshotId,asOf,availability,collections,stories,
preferenceVocabulary}`. Before any publication availability is `notProvided`,
collections/stories are null. Explicit configured-empty arrays return `available`.
Vocabulary is always exactly version 1 with IDs in order: quick-runs, slow-cozy,
puzzles, racing, tactics. It asserts no match when game tags are unknown; no taste,
category, popularity, studio or owner inference occurs.

The STABLE SQL read uses one statement MVCC snapshot for its immutable latest
curation, shared curated clock, and current live approved confirmed-R2 catalog.
Game slugs are filtered against that snapshot without replacing withdrawn/unknown
entries. Empty groups remain approved groups with empty gameSlugs, not random
replacement picks. Approval/rights references and internal source IDs are omitted.

The clock is reused from #527: authoring locks it but never locks game, revision,
artifact or native-registration rows afterward. Publications already hold game
before clock. Readers acquire no row locks. Thus curation cannot reverse existing
native/release publication lock order. snapshotId hashes the public body plus clock
version; asOf is the clock observation time, not an invented editorial date.
Unchanged GETs return stable envelopes and write zero rows. There is no public-read
snapshot cache to prune. Durable history grows only with explicit owner authoring;
retain its source evidence for audit. Future retention changes require review.

## Verification

On a fresh disposable SSD PostgreSQL15 database, apply every migration in filename
order, then run `psql -v ON_ERROR_STOP=1 -f supabase/tests/discovery_catalog.sql`.
Also run the existing curated_catalog.sql, releases.sql and
android_registration.sql fixtures; they roll back. Export local PGHOST/PGPORT/
PGDATABASE and run `python3 supabase/tests/discovery_catalog_races.py` once in that
fresh database. It commits only synthetic fixtures and requires installed psql and
Python's standard library. Never run fixtures against a hosted/shared database.

Checks cover unknown/configured-empty, exact ImageRef/vocabulary, date validation,
duplicate IDs/slugs, canonical approved studios, source immutability/privacy,
privilege/RLS boundaries and rejection preserving the previous public snapshot.
Separate processes verify clock/publication lock ordering and one-statement MVCC
consistency during curation plus withdrawal. Local checks do not establish a live
Discovery endpoint, real editorial approvals, or Seeker acceptance.
