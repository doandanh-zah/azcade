# Privy Builder Auth Middleware

Web Builder Portal authentication middleware (`M1-BE-02`, Decision 0011).

## Scope Boundary

- **Web Builder Portal ONLY (`apps/web`).**
- Never used for mobile players (`apps/mobile` keeps MWA + SIWS + Helius SGT).
- Never accepts player or admin tokens.
- Maps verified `did:privy:...` subjects to stable `azcade_builder.identities`
  UUIDs via `azcade_builder.resolve_privy_identity(text)`.

## Environment Variables

Configure via runtime secrets (never commit real values):

- `PRIVY_APP_ID` (required): Privy application ID (`^[a-zA-Z0-9_-]{8,128}$`).
  Used as the expected JWT `aud` claim and to build the fixed HTTPS JWKS URL
  `https://auth.privy.io/api/v1/apps/<PRIVY_APP_ID>/jwks.json`.
- `PRIVY_VERIFICATION_KEY` (optional): Pinned static ECDSA P-256 public key in
  SPKI PEM or JWK JSON format. When omitted, keys are fetched and cached from
  Privy's JWKS endpoint with rotation refresh on unknown `kid`.
- `BUILDER_PORTAL_ORIGIN` (required): Exact HTTPS origin of the Web Builder
  Portal (e.g. `https://studio.azcade.io`). Requests with any other `Origin`
  header are rejected with `403 FORBIDDEN`.

## Verification Rules

- Standard Web Crypto API (`crypto.subtle`) only; zero additional npm
  dependencies.
- Enforces `alg === "ES256"` (`ECDSA` P-256 + `SHA-256`), `iss === "privy.io"`,
  `aud === PRIVY_APP_ID`, `sub` matching `^did:privy:[a-zA-Z0-9_-]{8,128}$`,
  `exp > now`, `iat <= now + clockSkewSec`, and optional
  `nbf <= now + clockSkewSec`.
- Fails closed (`503`) on disabled/malformed configuration or JWKS retrieval
  failures.

## Local Checks

From the repo root on the external SSD:

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno fmt --check --config supabase/functions/api/deno.json services/api/builder/privy
deno lint --config supabase/functions/api/deno.json services/api/builder/privy
deno check --config supabase/functions/api/deno.json services/api/builder/privy/verify.ts services/api/builder/privy/middleware.ts services/api/builder/privy/postgres.ts services/api/builder/privy/middleware.test.ts
deno test --config supabase/functions/api/deno.json services/api/builder/privy/middleware.test.ts
```
