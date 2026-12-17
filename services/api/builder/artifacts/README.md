# Private artifact storage transport

Issue #155, following `docs/API.md` and reservation issue #151. This module is
inactive: it has no routes, environment reader, database writes, activation
switch, finalizer, validator, cleanup scheduler or public delivery integration.

## Configuration and activation boundary

Inject `StorageSettings` and a private provider root from trusted server runtime
configuration only. Origin must be one exact HTTPS origin, bucket a configured
identifier, and `capBytes` an explicit positive safe integer at most 52,428,800.
There is no default policy, cap, bucket or credential. The root is an explicit
server environment value: modern `SUPABASE_SECRET_KEYS.default` (`sb_secret_`),
or legacy `SUPABASE_SERVICE_ROLE_KEY` with service_role claims. Runtime wiring
must validate selection, never accept client configuration or silently fall back
from an invalid modern root. No environment reader or new env variable is added
here. A JWT shape/role check identifies configuration type, not cryptographic
proof of provider authorization; the provider verifies the credential.

`validateBucket` reads exact private flag, byte cap and singleton APK MIME
policy. It neither changes the bucket nor proves the parent project limit. Keep
uploads disabled until approved policy, actual project/bucket limits and B/B+1
byte boundary uploads are verified, plus owner/global reservation boundary
evidence. Mock responses below are not actual capacity evidence. Lower effective
caps need explicit review. Bucket creation happens only by explicitly invoking
the operator helper `createBucket({isolatedDev:true,approved:true})` against
isolated dev after operator policy approval. These flags are caller assertions,
not authorization. It creates private settings and validates them, never updates
an existing bucket. No bucket operation runs during construction or grant
replay.

## Caller obligations and capabilities

Authorize owner/revision and atomically reserve staging B plus copy B before
calling `uploadGrant`. UUIDs are server generated, never client-selected object
names. Only `staging/<upload UUID>` and `final/<same upload UUID>` in the
configured bucket are accepted. Provider requests use native fetch, private
apikey (plus Bearer for legacy JWT), redirect error, omitted credentials, a
five-second deadline including body reads and a 32 KiB response bound. No AZCADE
session is accepted or forwarded. Provider errors have only `invalid`,
`rejected` or `unknown` outcomes, with no provider text, URL or cause. Do not
log configuration, grants or capabilities.

`uploadGrant` uses native POST signing with `x-upsert: false`, validates the
provider's object binding/upsert and approximately two-hour expiry, and returns
only `{uploadUrl,expiresAt}` to the already authorized caller. JWT payload
parsing checks provider response consistency, not its signature. Trust depends
on the configured HTTPS provider; never pass a request-supplied fetch
implementation. The external API caller adds the existing uploadId field,
without new wire fields.

Upload raw APK bytes with native `PUT uploadUrl`,
`Content-Type:
application/vnd.android.package-archive`,
`Cache-Control: max-age=0`, `x-upsert: false`, `credentials: 'omit'`,
`redirect: 'error'`. Do not send Authorization, apikey or AZCADE bearer, JSON,
base64 or multipart. Browser sets Content-Length. Staging success proves neither
finalization nor APK validity.

`seal` uses native AES-GCM with a fresh random 96-bit nonce and HKDF-SHA-256
from the explicitly injected private environment root. Purpose/version, origin
and bucket separate derivation; purpose, origin, bucket, owner, upload and
original expiry form authenticated additional data. Store only the sealed
envelope in the private upload record, never the encryption key. Never put raw
URL/token in operation receipts, audit records, errors or logs. On idempotent
replay, reauthorize and `unseal` the original record. It performs no fetch and
never renews expiry. Persist that record before replying. Concurrent first
issuance must be serialized by the future durable store. Rotation, tampering,
changed context or expiry fails closed: retain reservations and reconcile, never
issue a replacement grant.

Copy always targets the same unique final key with upsert disabled. It does not
retry. `StorageFailure('unknown')` can mean a write remains in flight, even
after abort. Keep that outcome separate from rejected and retain copy headroom.
`head` false means only HTTP 404 at that instant (including possible bucket
absence). It is never proof an uncertain copy cannot still complete. Source
info, signed short-lived download and delete are private helpers, not
finalize/public delivery or cleanup authorization. Verify bytes/hash, retention,
references and pending operations before advancing state or releasing capacity.
A successful delete request alone does not settle an in-flight write.

## Provider references

Checked 2026-12-16 against current official documentation/source:

- [Signed upload lifetime](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)
- [Signing route and x-upsert](https://github.com/supabase/storage/blob/master/src/http/routes/object/getSignedUploadURL.ts)
- [Native signed PUT route](https://github.com/supabase/storage/blob/master/src/http/routes/object/uploadSignedObject.ts)
- [Token binding and immutable copy implementation](https://github.com/supabase/storage/blob/master/src/storage/object.ts)
- [Copy REST route](https://github.com/supabase/storage/blob/master/src/http/routes/object/copyObject.ts)
- [HEAD/info routes](https://github.com/supabase/storage/blob/master/src/http/routes/object/getObjectInfo.ts)
- [Private API keys](https://supabase.com/docs/guides/api/api-keys)

## Local checks

From the SSD repository root, with native Deno 2.9.8:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/builder/artifacts/storage.ts services/api/builder/artifacts/storage.test.ts
deno test --config supabase/functions/api/deno.json services/api/builder/artifacts/storage.test.ts
deno lint --config supabase/functions/api/deno.json services/api/builder/artifacts
deno fmt --check --config supabase/functions/api/deno.json services/api/builder/artifacts
```

Also run all four foundation tasks in `services/api/README.md`. Tests use mock
provider transport and native crypto only, with no network, env, filesystem or
credential permissions. Independent PR review and operational capacity
verification remain separate prerequisites. This work grants no merge,
deployment or activation.

## Durable grant store (#173)

`grants.ts` is an inactive command adapter, not an HTTP endpoint. Apply
`20261216073000_artifact_grants.sql` after existing migrations. A committed,
immutable private command claims issuance once, increments revision version and
reserves full staging/copy headroom atomically. Authorization locks the session,
policy, identity and game in that order, rechecking database time after waits.
Every fresh grant validates the actual private bucket against the immutable
reserved `cap_bytes` after commit. `validateBucket(expectedCapBytes)` rejects
unsafe, out-of-policy or adapter-mismatched B before provider IO; its default
preserves probe/copy callers. The provider must report the exact bucket ID,
private flag, B-byte limit and singleton APK MIME. Declared bytes never
substitute for B. Authorization is rechecked after validation and before
signing, and again before persisting or returning authority. Provider reads and
signing run outside SQL transactions. Validation failure retains the one-shot
command and both charges, returns PILOT_NOT_ACTIVE and cannot retry signing.
Successful replay performs no bucket validation, including after configuration
drift or original expiry.

Provider signing runs after commit. A concurrent replay without a sealed grant,
a provider rejection/timeout, lost response, crash or failed persistence is an
uncertain command: return PILOT_NOT_ACTIVE and retain all charges. It cannot
renew or retry issuance. Operator reconciliation remains future work.

A narrowly guarded one-time seal writes only encrypted original grant and actual
provider expiry. Copy remains unresolved, so placeholder expiry never frees
active count or bytes. Receipts store upload UUID only; replay reconstructs the
original response after current auth/ownership checks, before stale ETag
checking. Expired sealed grants replay unchanged, without provider I/O or
renewed authority. Fresh signing and sealing still require an unexpired grant.
No artifact is allocated.

Run the four foundation tasks plus Storage tests. Native grant tests require a
fresh disposable PostgreSQL database with loopback-only host trust, SSD data and
socket, and AZCADE_TEST_DATABASE_URL pointing to that database (tests reset its
private schema). Run
`deno test --allow-env --allow-read=supabase/migrations
--allow-net=127.0.0.1:<port> --config supabase/functions/api/deno.json
services/api/builder/artifacts/grants.test.ts`.
Native SQL boundary fixtures in `supabase/tests/builder_artifacts.sql` remain
the quota acceptance baseline. Mock provider tests prove no actual provider
capacity or upload acceptance. HTTP wiring, finalize, copy/recovery, worker
completion and activation remain separate. Do not enable upload policy from this
implementation.

## Pending finalize command store (#180)

`finalize.ts` allocates an artifact and one durable job in the authorized
transaction, with the original 202 receipt, revision pointer/version and audit.
It performs no provider I/O, projection or terminal completion. Unknown issuance
cannot finalize. Same-key replay rechecks live authorization before returning
the original result/ETag, even when a newer upload is current. A new key cannot
allocate a second artifact for the same upload. All byte/copy charges remain.
Completion must bind the exact artifact and current revision reference;
finishing a superseded job must never restore its old pointer. Submitted
snapshot guards and live publication pointers remain untouched.

Run the native test with the same disposable PostgreSQL procedure as grants:
`deno test --allow-env --allow-read=supabase/migrations
--allow-net=127.0.0.1:<port> --config supabase/functions/api/deno.json
services/api/builder/artifacts/finalize.test.ts`.
It resets the private schema. Evidence includes committed concurrent replay,
rollback after allocation, revoked session, owner isolation, unknown grants,
retained quota and an unchanged synthetic accepted predecessor pointer. This is
not hosted publication or copy evidence. No upload activation, byte
verification, HTTP wiring or malware scan is provided.

## Operator capacity ledger (#177)

`storage_probes` provisions fixed jobs only for azcade-dev and the private
`azcade-private-apk-dev` bucket. Operator inserts bind B and two distinct
staging object UUIDs. Browser roles have no access. The invoker claim checks a
registered probe-scope credential digest, database expiry/revocation, disabled
upload policy, no unfinished/unknown probe and the global budget under the
existing policy lock. The service role remains trusted, not an owner
authorization boundary. Future executor must recheck credentials before provider
operations; these invoker primitives do not lock worker credentials against
concurrent operator rotation.

A claim charges `2*(B+1)` conservatively, including a provider unexpectedly
accepting both requests. No release or deletion exists, even after verified
results. Artifact admission includes every retained probe charge and refuses
unfinished/unknown probes. Never enable policy automatically from ledger
evidence. Completed failed probes also consume bytes. Operator
cleanup/reconciliation needs a separate reviewed command before charges can be
released.

Evidence permits only fixed outcome and numeric/null observed cap, B request
status/bytes and B+1 request status/bytes. A verified result requires exact B
cap, 2xx B with B observed bytes, 413 B+1 and confirmed zero oversize bytes.
Other provider rejection formats remain unverified until explicitly supported.
The identity/configuration and request sizes derive from the immutable job,
timestamps from the database. No raw URL, capability, headers, provider body or
tool output is permitted. Same evidence replays only after current credential
authentication; different evidence conflicts. No provider executor, HTTP route,
native PUT, cleanup, real capacity measurement or activation is implemented by
this migration.

Run the committed `supabase/tests/storage_probes.sql` fixture on a fresh native
PostgreSQL 15 cluster as in `supabase/tests/README.md`; it rolls back. It covers
probe scope, claim uniqueness, other pending jobs, strict evidence, replay,
revocation/expiry, immutable charge/identity, browser permissions, global
equality and exactly one byte over including retained artifact bytes. The
optional `-v probe_race=1` commits synthetic setup only, for a dedicated
disposable DB. Use two psql connections to claim the two provisioned job IDs,
holding the first transaction one second before commit. Exactly one succeeds;
the other conflicts. Verified locally on PostgreSQL 15.15. No actual provider
call or credentials used. Official references:
[file limits](https://supabase.com/docs/guides/storage/uploads/file-limits) and
[signed upload](https://supabase.com/docs/reference/javascript/storage-from-uploadtosignedurl).

The policy lock precedes the worker lookup and `clock_timestamp()` sampling.
Also verified with two connections after the optional committed setup: hold the
policy row `FOR UPDATE`, start a waiting claim for the second job, then revoke
(or expire) the probe worker in the holder transaction before commit. Both
waiting claims reject with SQLSTATE 28000, allocating no claim. This establishes
post-lock credential freshness, not linearizable rotation after that lookup;
future provider execution still requires fresh authorization before IO.

## Inactive capacity executor (#183)

`createCapacityProbe` claims an operator-provisioned job before provider IO.
Only the pinned dev project and private bucket are supported. The one-shot claim
permits fixed private bucket creation, never configuration updates. Existing
buckets must match exactly. It never cleans objects, releases charges, approves
policy or exposes HTTP. Raw worker capability is hashed before SQL and rechecked
before provider operations and evidence write. Revocation after a check can
still race an in-flight provider request; retained charges cover that
uncertainty. Existing claims cannot issue new capabilities.

Two sequential native raw PUT streams contain exactly B and B+1 zero bytes, with
64 KiB chunks and 30-second upload deadline. Unknown outcomes remain charged. A
verified result requires configured B, actual B-byte object, HTTP413 with
EntityTooLarge for B+1, and confirmed absence of the rejected object. Other
provider status conventions remain blocked, never silently converted to413.
Actual object size comes from the top-level InfoRenderer size field, never
user-controlled metadata. Sources checked:
[InfoRenderer](https://github.com/supabase/storage/blob/master/src/storage/renderer/info.ts),
[error codes](https://supabase.com/docs/guides/storage/debugging/error-codes).

Run probe.test.ts against a fresh disposable loopback PostgreSQL15 database with
all migrations applied and AZCADE_TEST_DATABASE_URL configured, using the native
procedure above. Tests use a mock provider, not real capacity acceptance. HTTP
wiring, actual provider evidence and activation remain separate tasks.

## Provider error envelopes (#191)

Actual transport status is preserved. Bounded error parsing recognizes only
EntityTooLarge/413 or NoSuchKey/404 pairs, including documented legacy error
labels with numeric statusCode. Message text alone is never evidence. HEAD400
uses an authorized info GET before confirming absence. New probe receipts add
nullable effectiveStatusOver/errorCodeOver; legacy six-field records remain
immutable. Unknown outcomes retain all charges and cannot retry the same job.
Sources:
[codes](https://github.com/supabase/storage/blob/master/src/internal/errors/codes.ts)
and
[error handler](https://github.com/supabase/storage/blob/master/src/http/error-handler.ts).
These changes provide no actual capacity measurement or activation.

## Retained incomplete probe closure (#192)

The privileged operator may call
`azcade_builder.close_incomplete_storage_probe(job_uuid,
'incomplete_provider_evidence')`
only after a claimed probe stored its final unknown report and upload policy
remains disabled. Browser and service roles cannot execute this invoker command
or write its immutable closure ledger. The policy row serializes closure with
admissions. Revocation of the original worker is a separate operator action.

Closure records abandonment of incomplete evidence, never verified capacity,
physical object absence, token revocation or cleanup. Original evidence, object
IDs and the entire `2*(B+1)` charge remain unchanged. The old job cannot run
again. Only a new operator-provisioned job may claim, under the same global
budget including every retained charge. Unreported/in-flight and other unclosed
unknown probes still block admissions. No provider operation or policy
activation occurs here.

Run `supabase/tests/storage_probe_closures.sql` in the disposable PostgreSQL
procedure above. It rolls back synthetic fixtures and checks operator-only
privileges, eligibility, idempotence, immutable history and charges, global
budget equality/one byte over, and rejection of the original job after closure.
These are SQL checks, not hosted recovery or provider acceptance.

## Immutable copy prepare (#197)

Inactive `copy.ts` commits one copy intent before provider COPY. Unknown results
never repeat COPY, even while the final key is absent. Current leases can later
observe the server-only final object and receive a lease-bounded download URL.
Actual top-level size is recorded once; attached draft version advances once.
Expected digest remains an upload claim until independently hashed by the
worker. All staging/copy charges stay held. Completion, headroom conversion,
HTTP wiring, scanner integration and activation are separate prerequisites.

Native test uses a fresh disposable SSD PostgreSQL with all migrations applied:
`deno test -A --config supabase/functions/api/deno.json services/api/builder/artifacts/copy.test.ts`.
The fixture commits synthetic records; never run on shared/hosted databases.

Official COPY route source reads `x-upsert === 'true'`; the existing adapter
sends `x-upsert: false` (no overwrite):
https://github.com/supabase/storage/blob/master/src/http/routes/object/copyObject.ts

## Optional upload HTTP adapter (#247)

`createApp` accepts a fourth, optional `ArtifactHttpOptions` injection
containing existing cryptographic builder auth and durable grant/finalize
repositories. Routes are installed before revision wildcard middleware so
missing revision runtime cannot accidentally disable these commands or
authenticate them twice. Omitted or disabled artifact options return 503,
including when draft CRUD is configured. No bootstrap, environment defaults or
upload activation is added.

The adapter exposes only the documented reserve and pending finalize POSTs,
strict UUID/JSON validation, a streamed 65,536 byte request budget, exact origin
CORS, ETag and idempotency handling. Repository transactions remain responsible
for live session/ownership checks and replay before stale preconditions.
Finalize only creates pending validation work, never validates bytes or
completes a job.

Run `routes.test.ts` using the disposable SSD PostgreSQL procedure above. It
applies all migrations and uses real SIWS plus two owners through native Hono
HTTP, with mocked provider issuance and native encrypted grant persistence.
Coverage includes disabled/default composition, preflight, owner isolation,
revoked sessions, preconditions, strict bodies, uncertain issuance/persistence,
replay after version advances, pending polling, single job allocation and an
unchanged synthetic predecessor pointer. This is no actual provider, hosted
upload, scan, publication or capacity evidence. The 50 MiB cap is unchanged.

## Inactive SSD byte verification (#268)

`ssd-snapshot.ts` checks a caller-owned reader at offset zero against the
command's declared length and lowercase SHA-256. It requires EOF at the exact
length, reads up to B+1 with at most 64 KiB of buffer, and returns a sanitized
result. The reader owner is responsible for leases, closing the handle, and
stopping or timing out native IO. An abort is observed between reads and after a
pending read settles. A match is an observation of bytes only.

The verifier has no path or destination parameters and performs no filesystem
operations. The [SSD intake contract](./ssd-intake-contract.md) requires a
reviewed native bridge for pinned, contained no-follow acquisition and slot
inspection, volume and file identity, exclusive no-replacement writes, sealing,
and file, metadata and directory durability. Deno's path-based
[`open` and `rename`](https://docs.deno.com/api/deno/file-system/) do not
provide that combination. Apple documents
[exclusive rename support](https://developer.apple.com/documentation/foundation/urlresourcekey/volumesupportsexclusiverenamingkey)
as a volume capability. Verify the actual APFS host and backing SSD, ownership,
ACLs and cross-UID denial, durability and remount behavior before wiring the
bridge. The authoritative command and quota ledger, writer exclusion throughout
IO, and reconciliation of prior write attempts remain prerequisites for any
write or recovery. A matching readback never enables readiness by itself.

Run the synthetic suite from the SSD checkout alongside the four foundation
tasks. It uses no disk fixture, APK, credentials or hosted services.

```bash
DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno" TMPDIR="$AZCADE_SSD_ROOT/.azcade-cache/tmp" \
  deno test --config supabase/functions/api/deno.json services/api/builder/artifacts/ssd-snapshot.test.ts
```
