# supabase

Postgres migrations and Supabase config.

The `api` Edge Function wraps `services/api/app.ts`. Function-specific dependencies live in `functions/api/deno.json` and `deno.lock`. The foundation creates no tables. Later schema changes require task-specific migrations after contract approval.

## Local Edge Runtime

Use Supabase CLI 3.6.0 from an SSD tool directory. Keep Docker's disk image and downloaded layers on the external SSD before starting the local stack. Do not start it with an internal-disk default. From the repo root:

```bash
supabase start
supabase functions serve api
```

Supply `SOLANA_CLUSTER=devnet` to the function through local secret configuration as documented by the CLI. An optional untracked env file may be passed with `--env-file`; never commit or print it. The health URL is `http://127.0.0.1:54321/functions/v1/api/v1/health`.

`verify_jwt=false` applies to this function because its health and future SIWS challenge routes are public. Application middleware must enforce the API's own bearer authentication on every protected route when those routes are implemented. The foundation contains only health.

No local stack, database migration or remote deployment is required by the unit checks documented in `services/api/README.md`. Unit checks do not establish Edge Runtime compatibility. Verify the thin entrypoint in the local stack before deployment.

## Local rules

- Schema changes only through migrations. Never edit the remote DB by hand.
- Row Level Security on every table that the app can reach.
- No personal data beyond what the API contract needs (wallet, SGT mint, session data).
