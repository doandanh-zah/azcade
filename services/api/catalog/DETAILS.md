# Optional public details

`GET /v1/catalog/games/:slug/details` reads the current live revision through
private `azcade_curated.read_details(text)` using a transaction-local
`service_role`. `LOBBY_DETAILS_ENABLED` must equal `true` exactly and database
configuration must validate. Otherwise the route returns
`503 LOBBY_DATA_NOT_CONFIGURED`. The flag defaults off and has no effect on
existing catalog or release providers. Native login remains independently gated.

The public DTO follows `docs/API.md`. Unknown curation returns `notProvided`
with null optional fields and unknown capabilities. Reviewed empty arrays remain
available empty arrays. SQL/read/schema errors return sanitized `500 INTERNAL`;
unknown, draft or withdrawn resources return `404 NOT_FOUND`. Neither response
establishes a removal tombstone. The route rejects queries and request bodies.

The HTTP boundary whitelists every public field, checks source identity,
capability provenance, plain text, UTC dates and static HTTPS resources. URL
syntax does not prove media rights; SQL admission requires separate operator
approval/evidence. No authoring or approval data is exposed. A declared
capability is not measured telemetry or independently verified behavior.

GET and HEAD load and validate authoritative data before ETag comparison. The
ETag hashes the complete deterministic public response. Successful reads require
revalidation; errors use no-store. OPTIONS exposes public CORS revalidation.

With the standard SSD cache/temp environment, run:

```bash
deno test --config supabase/functions/api/deno.json services/api/catalog/details.test.ts
deno task --config supabase/functions/api/deno.json check
deno task --config supabase/functions/api/deno.json lint
```

For the actual PostgreSQL/HTTP integration, apply all migrations to a disposable
loopback PostgreSQL database and set `AZCADE_DETAILS_TEST_DATABASE_URL`:

```bash
deno test --allow-env --allow-net=127.0.0.1 --config supabase/functions/api/deno.json services/api/catalog/details-postgres.test.ts
```

The test creates unique synthetic `http530-*` publications and curation. It
leaves immutable evidence in the disposable database rather than deleting shared
source records. Passing these tests establishes local behavior only, not live
metadata, real media rights, a deployed endpoint or device acceptance.
