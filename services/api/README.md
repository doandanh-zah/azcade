# services/api

Hono API (TypeScript), deployed as the `api` Supabase Edge Function. Contract:
`docs/API.md`.

The foundation implements public `GET /v1/health` only. Other routes return the
API error envelope with `404 NOT_FOUND`. Health reports `programId: null` until
configured and does not prove chain readiness. The nullable field follows the
decision 0007 API contract merged in PR #36.

## Local checks

Use Deno 2.9.8. Hono is pinned to 5.0.3 in `supabase/functions/api/deno.json`
and its lockfile. From the repo root on the SSD:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno task --config supabase/functions/api/deno.json check
deno task --config supabase/functions/api/deno.json test
deno task --config supabase/functions/api/deno.json lint
deno task --config supabase/functions/api/deno.json format:check
```

These use Deno's native checker, test runner, linter and formatter. Tests need
no RPC, credentials or network permissions after dependencies are cached.

## Serving

The Supabase entrypoint is `supabase/functions/api/index.ts`. It validates
`SOLANA_CLUSTER=devnet` at startup. `AZCADE_PROGRAM_ID` is optional, but a
configured value must decode to a 32-byte public key. Use environment variables
from `docs/ENVIRONMENTS.md`, without committing their values.

```bash
export SOLANA_CLUSTER=devnet
deno run --config supabase/functions/api/deno.json --allow-env=SOLANA_CLUSTER,AZCADE_PROGRAM_ID --allow-net=0.0.0.0:8000 supabase/functions/api/index.ts
```

The direct Deno URL is `http://localhost:8000/api/v1/health`. See
`supabase/README.md` for the Edge Runtime URL. No authenticated, money or chain
operation is enabled in this foundation.

## Local rules

- `docs/API.md` first, code second. Same PR.
- Validate every request body. Return errors in the format from `docs/API.md`.
- The API holds `paint_authority` and never holds user keys.
- Paint comes from the authoritative Token-2022 account under decision 0007. Its
  chain integration awaits the owning contract update. Never use the DB as an
  authoritative paint balance.
- Secrets only from env (`docs/ENVIRONMENTS.md`). Never log them.
