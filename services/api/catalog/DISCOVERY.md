# Discovery HTTP reads (#533)

Public `GET`, `HEAD` and `OPTIONS /v1/catalog/discovery` use only the private
`azcade_curated.read_discovery()` source from #531. No search, authoring,
curated seed, inventory/preference upload or authentication mapping is added.

Bootstrap opt-in is exactly `LOBBY_DISCOVERY_ENABLED=true` plus a valid existing
`BUILDER_DATABASE_URL`. Default, other flag values, absent or invalid database
configuration return `503 LOBBY_DATA_NOT_CONFIGURED`. Discovery has its own
repository/pool and cleanup, independent of legacy Catalog, Releases and Details
configuration. Its route is installed before legacy catalog guards. Test-only
loopback database configuration remains explicitly isolated by `localTest`.

The read adapter sets the local service_role in a transaction and executes only
the private read function. Runtime roles cannot author Discovery. The source's
single MVCC snapshot supplies current-live filtering and stable snapshot
identity; this HTTP layer never creates source or snapshot rows. Studio UUIDs
are public editor-managed identifiers, never Builder/Privy/wallet/SGT identities
or permission.

The complete response is validated before serving:

- Exact envelope/collection/story keys, canonical lowercase UUIDs, bounded
  unique IDs/slugs, real UTC calendar dates, plain text and nonblank
  titles/story body.
- Artwork only `{kind:"url",url:string}|null`, with approved static HTTPS shape,
  no credentials/query/fragment. Only operator approval establishes media
  rights.
- Vocabulary exactly
  `{version:1,ids:["quick-runs","slow-cozy","puzzles","racing",
  "tactics"]}`,
  preserving that order. No inferred genre or preference match.
- `notProvided` requires null collections/stories; `available` requires arrays,
  including authoritative empty arrays. Unknown data never becomes false/zero,
  invented media, story or selection. Private approval/rights/operator keys
  reject the source instead of being exposed or silently stripped.

Unsupported query parameters and advertised/body input return `400 BAD_REQUEST`.
Malformed source, SQL/permission failure or adapter uncertainty returns
sanitized `500 INTERNAL`, not empty success. Error responses use
`Cache-Control:no-store`. GET/HEAD have public CORS and expose ETag; OPTIONS
supports If-None-Match.

A canonical serialization of the entire validated envelope determines its
SHA-256 ETag. Every conditional request first re-reads and validates the
authoritative source; matching strong/weak tags or wildcard can return 304 only
after success. Withdrawal, changed curation or source clock/body changes produce
a different tag. Successful responses use `public, max-age=0, must-revalidate`;
errors never use a cached success to hide provider failure. HEAD preserves
headers without a body.

## Verification

Use the package's Deno 2.9.8 commands and SSD DENO_DIR from
services/api/README.md. Focused tests are discovery.test.ts,
discovery-bootstrap.test.ts and `discovery-postgres.test.ts`. The latter is
skipped unless an explicitly disposable local
`AZCADE_DISCOVERY_TEST_DATABASE_URL` is set; apply all migrations to a fresh SSD
PostgreSQL15 database first. It uses a loopback HTTP server and the real
bootstrap/adapter, commits synthetic source evidence, and must never target a
hosted/shared database or an existing curated source.

Checks cover unknown/configured-empty/curated source, exact ImageRef/vocabulary,
studio privacy, malformed sources, conditional re-read/failure, no GET source
writes, withdrawal revalidation and independent optional-provider flags. The
local permission-failure probe revokes/restores only that disposable database's
service read grant. SQL/source, HTTP and regression evidence does not establish
hosted deployment, real editorial rights or Seeker acceptance. Parent deployment
and live smoke verification remain separate.
