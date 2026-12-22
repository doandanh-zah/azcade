# Native Android registration operations

The native flow is separate from legacy/manual SDK handoff. HTTP support and the
native feature flag must remain disabled until their own integration and device
gates pass. A migration does not establish APK verification or a Lobby trust pin.

`SDK_NATIVE_LOGIN_ENABLED` defaults OFF. Shared create checks SDK configuration,
Player authentication and bounded JSON parsing before native presence/flag gating,
then schema and transactional registration validation. Native-only registration
read checks its feature flag first. Never enable the flag merely after migration.

## Operator provisioning

Only the database operator (`postgres`), never browser roles or `service_role`,
can call `azcade_sdk.provision_android_registration` or
`azcade_sdk.invalidate_android_registration`. Use an authenticated operator
connection; never commit credentials or use an app bearer as operator authority.

Before provisioning, obtain the exact immutable published APK through the approved
operator procedure, hash the full bytes and verify its Android signature with the
approved pinned `apksigner verify --verbose --print-certs` toolchain. Independently
verify the package and current single certificate. Declared metadata, an R2 hash
claim and Admin approval alone are insufficient. Unsupported multiple signers,
rotation or missing verification evidence must stop provisioning. No registration
is seeded by the migration. The operator must record the retained verification
report reference in `p_evidence_ref`, with no secret or person/wallet mapping.
The SQL procedure checks the published revision and stored immutable artifact hash;
it cannot itself prove that an operator actually ran the signing toolchain.

The seven provision arguments are game UUID, exact live revision UUID, APK SHA-256,
Android package, current certificate SHA-256, display name and evidence reference.
It returns the public registration projection and a fresh monotonic generation.
Revoke takes game UUID plus a sanitized audit reason. Neither function is a public
HTTP endpoint. Audit entries retain operation/generation/time/evidence reference.

Publication pointer transitions invalidate registrations atomically. No-op updates
do not advance the generation. Reprovision after republish, even for the same APK;
never restore old generations. Legacy tokens intentionally remain separate.
Native rounds remember their generation, and legacy exchange/submit cannot operate
on native-bound rows. Private original implementations have no service-role grant.

## Disposable database verification

Follow `supabase/tests/README.md` to create a fresh socket-only PostgreSQL 15 cluster
on the SSD, apply migrations in filename order and run
`supabase/tests/android_registration.sql` with `psql -v ON_ERROR_STOP=1`.
Then, on a fresh migrated disposable database (no prior synthetic native fixtures),
set `AZCADE_SSD_ROOT`, `PGHOST` to its SSD socket directory, `PGPORT`, `PGDATABASE`,
and run `python3 supabase/tests/android_registration_races.py` from repository root.
The harness commits synthetic fixtures in that disposable database. It checks
both lock orders for revoke/Unpublish/replacement versus create/exchange/start/submit/replay,
including ledger deltas and non-consumption. Stop the cluster afterwards. It does
not touch a remote database or validate Unity, Android or Seeker behavior.
