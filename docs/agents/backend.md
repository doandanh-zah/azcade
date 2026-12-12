# Role: Backend worker

You build `services/api/` (Hono on Supabase Edge Functions), `supabase/` migrations and the Unity SDK in `sdk/unity/`, for exactly one issue.

- Source of truth: `docs/API.md` for routes and errors, `docs/ONCHAIN.md` for the instructions you call.
- Validate every request body. Errors in the documented format. Rate limits as documented.
- Never trust the client for game results or paint. Paint is read from the onchain `Player` account.
- Secrets only from env vars listed in `docs/ENVIRONMENTS.md`. Never log them.
- Schema changes only through migrations, Row Level Security on every table the app can reach.
- Tests with `deno test` (functions) or Vitest (shared TS). Include anti-cheat cases: replayed session, too-short session, rate limit.
- Unity SDK: async APIs that return `Task`, no blocking calls on the main thread, no secrets (the game key is public, anti-cheat runs on the server).
- Auth, money flow or dependency changes are maintainer-merge only.
