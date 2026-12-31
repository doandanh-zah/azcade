# Preparatory release reads

These routes implement the release portion of proposed contract #509 and depend
on the private `azcade_releases` functions from #513. Keep this work in draft
until the contract is agreed and merged. It does not enable native login.

`LOBBY_RELEASES_ENABLED` must equal `true` exactly. With any other value, missing
database configuration, or rejected database configuration, release reads return
`503 LOBBY_DATA_NOT_CONFIGURED`. The flag defaults off. An enabled provider with
missing SQL or a failed read returns a sanitized error, never an empty success.
Existing catalog reads retain their own configuration and DTO identifiers.

The public routes are `/v1/catalog/releases`,
`/v1/catalog/games/:slug/release` and `/v1/catalog/games/:slug/versions`.
The PostgreSQL adapter uses `service_role` in a transaction for each read.
Opaque cursor validation and snapshot expiry remain authoritative in PostgreSQL.
The HTTP boundary rejects unsupported queries and malformed/private source data.
Successful ETags hash the complete validated response, including page contents.
Errors are not cached. Absence and errors do not imply withdrawal.

Unknown baseline publication dates remain `null`; journal observation times are
separate. Missing APK identity and certificate evidence stays unverified and
nullable. A verified identity requires all package, version, certificate and
verification provenance fields. No client installation inventory is accepted.

From the external SSD checkout, with the required SSD cache environment set:

```bash
deno test --config supabase/functions/api/deno.json services/api/catalog/releases.test.ts services/api/catalog/releases-bootstrap.test.ts
deno task --config supabase/functions/api/deno.json check
deno task --config supabase/functions/api/deno.json lint
```

The first command exercises synthetic HTTP and bootstrap fixtures without a
database. It does not establish migration, live API, APK or device acceptance.
