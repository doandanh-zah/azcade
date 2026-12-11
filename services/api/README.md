# services/api

Hono API (TypeScript), deployed as the `api` Supabase Edge Function. Contract: `docs/API.md`.

Status: not scaffolded yet.

## Local rules

- `docs/API.md` first, code second. Same PR.
- Validate every request body. Return errors in the format from `docs/API.md`.
- The API holds `paint_authority` and never holds user keys.
- Paint comes from the onchain `Player` account. The DB stores sessions and signals only.
- Secrets only from env (`docs/ENVIRONMENTS.md`). Never log them.
