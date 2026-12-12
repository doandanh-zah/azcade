# Environments and endpoints

Devnet only until the maintainer approves mainnet in writing.

## Networks

| Purpose | Devnet URL | Mainnet URL (not used yet) |
|---|---|---|
| Solana RPC (public, low limits) | `https://api.devnet.solana.com` | n/a |
| Solana RPC (main, DAS for SGT checks) | `https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY` | `https://mainnet.helius-rpc.com/?api-key=$HELIUS_API_KEY` |
| MagicBlock Magic Router (send all program txs here) | `https://devnet-router.magicblock.app` | `https://router.magicblock.app` |
| MagicBlock Ephemeral Rollup, Asia (closest to Vietnam) | `https://devnet-as.magicblock.app` | `https://as.magicblock.app` |
| ER Asia validator identity (for delegation) | `MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57` | check MagicBlock docs before mainnet |

Source: MagicBlock docs (Ephemeral Rollups RPC and Magic Router pages). Re-check these URLs against the docs before each hackathon submission, they can change.

Rules:

- Clients send program transactions through the **Magic Router**. It routes to the ER or to Solana based on delegation.
- Clients subscribe to canvas chunk accounts on the **ER endpoint** directly for live updates.
- SGT checks always go through **Helius** (needs DAS).

## Environment variables

All variables are listed in `.env.example`. Never commit real values.

| Variable | Used by | Secret | Description |
|---|---|---|---|
| `AZCADE_SSD_ROOT` | local machine | no | Code folder on the external SSD, e.g. `/Volumes/<SSD name>/Developer`. All repos live under it (AGENTS.md 1.4) |
| `SOLANA_CLUSTER` | all | no | `devnet` (only allowed value for now) |
| `HELIUS_API_KEY` | api | yes | Helius key for RPC and DAS |
| `MAGIC_ROUTER_URL` | api, app | no | Magic Router endpoint |
| `ER_RPC_URL` | app | no | Ephemeral Rollup endpoint for subscriptions |
| `ER_VALIDATOR` | program scripts | no | ER validator identity for delegation |
| `AZCADE_PROGRAM_ID` | api, app, sdk | no | Deployed program id |
| `USDC_MINT` | api, program scripts | no | USDC mint for the cluster (devnet test mint) |
| `SGT_MINT_AUTHORITY` | api | no | Seeker Genesis Token mint authority or group used to verify SGT ownership. Take it from Solana Mobile docs, do not guess. |
| `PAINT_AUTHORITY_KEYPAIR` | api | yes | Base58 keypair that signs `grant_paint` and co-signs `init_player` |
| `SESSION_JWT_SECRET` | api | yes | Signs API session tokens |
| `INTERNAL_API_KEY` | api, cron | yes | Protects `/internal/*` routes |
| `SUPABASE_URL` | api | no | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | api | yes | Server-side DB access. Never ship to the app. |
| `EXPO_PUBLIC_API_URL` | app | no | Base URL of the API |

## API base URL

```
https://<supabase-project-ref>.supabase.co/functions/v1/api
```

All routes in `docs/API.md` are relative to this base.
