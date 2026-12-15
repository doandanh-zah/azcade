# Catalog read model

Pure functions for the merged `docs/API.md` catalog contract. HTTP, database and
session wiring belongs to #70. The caller supplies a complete projection of
published records and the approved `themeKey` values from design configuration.
Records contain the `GameDto` fields except `owned`, which this model derives.
The projection excludes drafts, installation data and device inventory.

Invalid records reject the whole input. Category counts therefore never hide
malformed data. `categories()` returns all twelve categories in FE order.
`list()` intersects category with trimmed case-insensitive name search, and
`detail()` resolves an exact slug or returns null. Reads return independent
copies.

Only free published records are currently supported. They return `owned: true`
for availability, which does not add them to Library. Any paid record raises
`CatalogError` with `kind: paidBlocked`, without selecting SOL or USDC or
turning unresolved prices into free games. `library()` also raises
`paidBlocked`. Library selection from confirmed, player-bound paid entitlements
awaits the approved currency, entitlement and authentication policies. It must
never accept client ownership flags. Discovery and chart ordering await their
approved source.

`invalidSource` indicates a malformed authoritative projection. `invalidQuery`
indicates unsupported filters. These are internal model errors, not additional
HTTP error codes. Route wiring must map them to the API contract.

From the SSD repo root, using the existing Deno executable:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/catalog/model.ts services/api/catalog/model.test.ts
deno test --config supabase/functions/api/deno.json services/api/catalog/model.test.ts
deno lint --config supabase/functions/api/deno.json services/api/catalog
deno fmt --config supabase/functions/api/deno.json --check services/api/catalog
```

These commands require no package downloads or network permissions. Tests use
synthetic records and exercise invalid source data, exact filtering, category
counts, blocked paid output and mutation isolation. No running API or database
is established by these checks.

The scaffold task currently names only its health tests. Run the explicit
catalog check and test commands above until route integration expands those
tasks.
