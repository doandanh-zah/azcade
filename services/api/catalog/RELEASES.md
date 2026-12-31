# Preparatory release reads

These routes implement the release portion of merged contract #509 and depend on
the private `azcade_releases` functions merged in #524. Keep this work in draft
until independent final integration review completes. It does not enable native
login.

`LOBBY_RELEASES_ENABLED` must equal `true` exactly. With any other value,
missing database configuration, or rejected database configuration, release
reads return `503 LOBBY_DATA_NOT_CONFIGURED`. The flag defaults off. An enabled
provider with missing SQL or a failed read returns a sanitized error, never an
empty success. Existing catalog reads retain their own configuration and DTO
identifiers.

The public routes are `/v1/catalog/releases`, `/v1/catalog/games/:slug/release`
and `/v1/catalog/games/:slug/versions`. The PostgreSQL adapter uses
`service_role` in a transaction for each read. Opaque cursor validation and
snapshot expiry remain authoritative in PostgreSQL. The HTTP boundary rejects
unsupported queries and malformed/private source data. Successful ETags hash the
complete validated response, including page contents. Errors are not cached.
Absence and errors do not imply withdrawal.

Unknown baseline publication dates remain `null`; journal observation times are
separate. Missing APK identity and certificate evidence stays unverified and
nullable. A verified identity requires all package, version, certificate and
verification provenance fields and independently measured positive byte length.
Unverified release byte length is `null`: R2 HEAD verification is wired during
confirmation, but the stored descriptor is not durable full-byte identity proof.
The release projection requires independently measured exact-byte operator proof
before exposing positive length. No client installation inventory is accepted.

From the external SSD checkout, with the required SSD cache environment set:

```bash
deno test --config supabase/functions/api/deno.json services/api/catalog/releases.test.ts services/api/catalog/releases-bootstrap.test.ts
deno task --config supabase/functions/api/deno.json check
deno task --config supabase/functions/api/deno.json lint
```

The first command exercises synthetic HTTP and bootstrap fixtures without a
database. It does not establish migration, live API, APK or device acceptance.

For the real adapter and HTTP test, apply all migrations including #513 to a
disposable PostgreSQL database listening on loopback, then set
`AZCADE_RELEASE_TEST_DATABASE_URL` to its local URL:

```bash
deno test --allow-env --allow-net=127.0.0.1 --config supabase/functions/api/deno.json services/api/catalog/releases-postgres.test.ts
```

The connection validator rejects non-loopback local-test URLs. This test creates
unique `http514-*` synthetic publications and leaves their immutable journal and
proof records in the disposable database. It never clears shared schemas or
claims that synthetic evidence verifies a real APK.
