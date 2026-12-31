# Release authority preparation (#513)

This migration prepares the proposed #509 release contract. It does not deploy
HTTP routes, approve the contract or enable native LoginAsync. Apply only after
contract agreement and independent review. Never run the fixtures on a shared or
remote database.

The private `azcade_releases` schema exposes three service-role-only read functions:

| Function | Result |
|---|---|
| `get_release_page(text cursor = null, integer limit = 20)` | `{snapshotId,asOf,items,nextCursor,complete}` |
| `get_game_release(text slug)` | Release item, or SQL NULL for unknown/never public |
| `get_release_versions(text slug, text cursor = null, integer limit = 20)` | `{snapshotId,asOf,items,nextCursor}`, or SQL NULL |

Limits are 1 through 50. A cursor is an opaque lowercase UUID bound to resource,
slug, limit and immutable snapshot. Malformed or mismatched cursors raise SQLSTATE
`22023`, message `BAD_REQUEST`. Expired, missing or already-pruned cursors raise
`P0001`, message `SNAPSHOT_EXPIRED`. HTTP maps these to 400 and 409 respectively.
Only a terminal page has `complete:true`; consumers must accumulate preceding
pages from that same snapshot. UTC timestamps are emitted by the SQL projection.

A transactional singleton head serializes publication commits; a sequence is not
used. Publishers hold their existing game/native-registration locks before the
head. Snapshot capture takes the head SHARE lock and reads immutable journal rows,
never locks games, revisions, artifacts or registrations. This prevents late
commits falling behind an already-read cursor and avoids reversing native lock
order. The migration fences game writers while capturing baseline and installing
its trigger. Snapshot creation and publication require READ COMMITTED.

Snapshot pages reuse a cache entry for the same head, resource, slug, limit and
ten-minute bucket. Expiry is ten minutes after creation. Each first-page read
prunes at most 100 expired snapshots, cascading only their copied rows/cursors.
Idle entries can also be removed by the database owner in bounded batches:

```sql
delete from azcade_releases.snapshots where id in (
  select id from azcade_releases.snapshots
  where expires_at <= clock_timestamp()
  order by expires_at limit 100 for update skip locked
);
```

No cron or remote maintenance is installed. Never prune `journal` or
`identity_proofs`: both are append only. Browser roles have no schema, table or
function access; service_role can only call the three public read adapters.

## Provenance and owner proof

Stable game UUID is distinct from catalog slug. Baseline current live pointers
prove current publication; historical release visibility/time requires exact
`operator_audit.action = 'approveAndPublish:' || revision UUID`, written by the
atomic publisher. Review state, a generic approval, R2 confirmation and
`games.updated_at` never prove historical publication. Baseline withdrawal also
needs a non-null-revision unpublish decision; ambiguous public history fails the
migration for explicit reconciliation. Never-public games remain absent.

`changedAt` is journal observation/projection time, including baseline capture;
it is not an invented original release date. Unknown historical `publishedAt` is
null. Version history sorts `publishedAt DESC NULLS LAST, revision UUID DESC`;
`isCurrent` is independent of list position. A same-pointer retry creates no new
journal event. Withdrawal and republish each advance per-game publicationVersion;
republish does not reactivate old native registration/code/token generations.
There is no trusted policy-block classification source in this slice, so ordinary
withdrawal emits `publisherWithdrawn`, never derives `policyBlocked` from notes.

R2 confirmation stores descriptors, not independently measured bytes. Unverified
release `byteLength`, package/version/certificate and verification metadata are
null. `apkSha256` remains the immutable declared hash until independent proof.
The database owner may record evidence using:

```sql
select azcade_releases.record_identity_proof(
  '<game UUID>', '<current revision UUID>', '<measured lowercase SHA-256>',
  <measured positive byte length>, '<parsed package>', '<parsed version name>',
  <positive safe version code>, '<verified single signer certificate SHA-256>',
  '<verification profile reference>', '<private immutable evidence reference>'
);
```

Before invoking, independently hash and measure the full exact APK, inspect its
manifest and verify its single signer with the approved tool/profile. Reject
unsupported/multiple signers. Do not treat builder fields, Admin approval or a
native registration for another APK as evidence. The function binds the current
revision/artifact and requires observed hash/size to match the immutable R2
descriptor; it records observed size separately, then appends a verified public
projection in the same transaction. Mismatch rejects without advancing version.
Any second proof for a revision is rejected (unique violation), including an
identical retry. Read existing evidence as database owner to resolve an uncertain
operator result; never overwrite a certificate or silently repair provenance.
Evidence references remain private; only profile reference and verifiedAt are
public. Provisioning identity does not enable Android login or native registry.

## Disposable PostgreSQL 15 verification

Use the SSD-only cluster procedure in `supabase/tests/README.md` and apply all
migrations in filename order to a fresh database. Run `releases.sql` and existing
`android_registration.sql`; both roll back synthetic fixtures. The former checks
cache reuse, frozen pagination, expiry, resource/limit binding, explicit tombstones,
republish versions, nullable unverified fields, exact proof admission, conflicting
proof rejection, RLS and privilege boundaries.

For baseline, use another fresh database: apply all older migrations, run
`releases_baseline.sql`, apply this migration, then run
`releases_baseline_assert.sql`. This verifies known historical withdrawal, unknown
actual publish date/observed bytes, NULLS LAST/current ordering, and absence of
approved-only/in-review/never-public-unpublish titles.

For races, use a third fresh database with all migrations applied, export its
local `PGHOST`, `PGPORT`, `PGDATABASE`, and run
`python3 supabase/tests/releases_races.py` from repo root. It commits only synthetic
fixtures in that disposable database and exercises two different game publishers
against snapshot capture, withdrawal against native exchange and APK replacement
against native round submit, including no
old-code consumption/reactivation on republish. Tests use installed psql and Python
standard library. Local SQL evidence does not establish hosted migration, Edge
runtime, real APK identity, Android upgrade or Seeker acceptance.
