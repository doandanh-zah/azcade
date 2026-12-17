# Private validator foundation

Issue #166 supplies database leases and the future internal protocol in
`docs/API.md`, not an HTTP controller, native APK validator or Storage adapter.
The worker is a trusted isolated process outside Edge Functions. Never install
or execute submitted apps. Android build-tools 37.0.0 and JDK 17 must be
registered and verified by the eventual operator; host availability alone proves
no validation.

Generate a 256-bit random avw_ credential through private operator provisioning.
Raw credentials live only in worker environment. Database rows contain SHA-256
hashes, worker UUID, scopes, creation/expiry (maximum 24 hours), and revocation.
There is no client registration and no builder/admin role escalation. Rotation
updates the credential hash; outstanding old leases can no longer report. Never
place credentials, URLs or raw tool output in logs. Private service access
remains in the provider adapter environment and must never be sent to a worker.

Lease and report functions intentionally use security definer with empty search
path, fully qualified relations and service-only EXECUTE. Direct ledger writes
are denied to service/browser roles. Operator provisioning and revocation are
privileged database operations, not user API routes. All SQL checks use database
wall time. One transaction lock serializes claims/results; expiry and retryable
reports permit a higher generation. A credential is checked even for replay.
Reports contain fixed failure codes or complete immutable byte identity, never
raw tool messages. A future handler maps codes to fixed sanitized messages.

Effective state: a definitive report means completed/failed; an unfinished
current unexpired lease means leased; otherwise pending. Original artifact_jobs
rows stay append-only. #156 must provide trusted completion and atomic revision
version updates while preserving previous live and superseded revision
semantics.

Native execution budget: one job, two cores, 1 GiB memory, 120 seconds, 512 MiB
scratch, <=50 MiB input. The future sandbox must enforce these limits, deny
network after downloading the bound final object, and delete scratch afterward.
No runtime enforcement is implemented here. Integrity/signature validation is
not a malware scan, gameplay verification or permission to distribute. Scanner
policy and provider capacity acceptance still block activation.

## Native PostgreSQL verification

Use the disposable PostgreSQL 15 procedure in `supabase/tests/README.md` with a
new SSD-only cluster/socket/log directory and unused port, apply all migrations
in filename order, then run
`psql -v ON_ERROR_STOP=1 -f
supabase/tests/artifact_workers.sql`. Fixtures roll
back. Stop only your owned cluster using pg_ctl afterward. No remote
database/provider is involved.

For the optional real two-connection race, use a dedicated fresh disposable DB
and run the same fixture with `-v worker_race=1`. This commits only synthetic
setup, so discard that DB afterward. In two separate service-role transactions,
call `lease_artifact` for worker `50000000-0000-0000-0000-000000000166` and the
synthetic `repeat('a',64)` digest. Hold the first transaction for one second
after claiming; begin the second after 0.2 seconds. Counts must be 1 and 0
despite a second pending job. Provision two additional synthetic validate
workers as operator, then race them for the sole remaining job: again 1 and 0.
Never use this optional committed mode on a shared or production database.

Locally verified on PostgreSQL 15.15: rollback boundary fixtures and separate
connection races above. The two foundation jobs stayed pending, proving no
unsafe guarded-row mutation. These checks establish SQL behavior only, not
provider acceptance, sandbox resource enforcement, Android native validation,
scanner approval or deployed HTTP behavior.

## Internal HTTP bridge (#174)

`createValidatorBridge` uses the verified PostgreSQL connection policy and
service-only lease/report functions. `bindValidatorBridge` is an opt-in binder,
not wired into the Edge entrypoint. Operator capabilities use `avw_` followed by
canonical unpadded base64url of 32 random bytes. Hashes alone enter SQL. Prepare
validates the credential and lease then returns 503 until immutable copy
preparation is implemented. Reports record foundation evidence only, not
artifact completion, publication or malware approval. No worker is provisioned.

Native test (fresh disposable PostgreSQL with all data on SSD, loopback only):

```bash
AZCADE_TEST_DATABASE_URL=postgres://USER@127.0.0.1:PORT/postgres deno test --config supabase/functions/api/deno.json --allow-env --allow-read --allow-net=127.0.0.1:PORT services/api/builder/artifacts/validator/bridge.test.ts
```

The test destroys only the azcade_builder schema of that dedicated local
database. It applies every migration and commits synthetic fixture jobs. Never
use a shared or remote database. Tests cover native Hono requests, credential
encoding, builder JWT rejection, strict request fields, lease busy/empty
response, report replay and conflict, generation advancement,
rotation/revocation/scope/expiry, bounded body, failed-closed prepare and
unchanged pending artifacts. Provider, deployed worker and actual copy/scanner
acceptance remain unverified.

## Private validation profile (#198, #256)

The API contract proposal selects the exact official ClamAV 1.5.5 ARM64 image
and full verified read-only database snapshot recorded in
[Linux sample evidence](linux-scan-evidence.md). That sample is not a complete
production worker, maximum-input test or hard-deadline/restart acceptance.

An operator with database ownership records one immutable profile per worker and
credential digest, using evidence of the exact worker runtime, tools and
signature-verified daily/main/bytecode databases. Record the signed publication
timestamps, versions and SHA-256 values and the observed successful official
verification/update check. Provisioning checks these times against the database
clock and caps profile lifetime at 24 hours and the bound worker expiry. Rotate
the worker credential to provision a different profile. An operator can revoke
the profile by setting its `revoked_at` to the current database time. Credential
rotation or revocation irreversibly revokes its old profiles.

The service can read profiles and invoke the existing report primitive. It has
no profile write privileges. Passed reports require the canonical
`validationProfileId`. Definitive `failed/security` resolves the single profile
for the reporting worker and digest, with the existing exact two-field result.
Both recheck the profile and credential under locks, including on replay.
Invalid profile authorization returns 401. Historical profile-less passes stay
in the ledger and allow the job to be reclaimed. Valid accepted terminal reports
keep their ledger effect if their authorization later expires.

No active profile is seeded. Operator authorization provides pins for a worker
to verify before work. Native execution must still verify the actual runtime,
tools and databases and scan the bound immutable bytes before reporting.
Terminal completion and the frontend-visible failure projection remain future
work. Frontend agreement for the existing failed Artifact with fixed copy "APK
security validation failed." is recorded in #200. Incomplete, encrypted,
unsupported, stale, overlimit or interrupted scans and heuristic warnings stay
pending with `retryable/toolchain`. The approved limits are 1 GiB RAM, no swap,
two CPUs, 120 seconds, 512 MiB scratch and 50 MiB input. Artifact completion
requires complete worker evidence and a separate atomic transition. Activation
and publication have separate approval gates.
