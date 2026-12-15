# Environments and endpoints

All program operations and transactions remain on devnet. The sole mainnet
exception is a server-side Helius read to verify SGT ownership for the wallet
whose SIWS proof was verified, as authorized in [decision 0006](decisions/0006-sgt-read-only.md)
and merged [PR #37](https://github.com/doandanh-zah/azcade/pull/37).

## Networks

| Purpose | Devnet URL | Mainnet boundary |
|---|---|---|
| Solana RPC (public, low limits) | `https://api.devnet.solana.com` | n/a |
| Helius RPC | `https://devnet.helius-rpc.com/?api-key=$HELIUS_API_KEY` | `https://mainnet.helius-rpc.com/?api-key=$HELIUS_API_KEY`, SGT reads only |
| MagicBlock Magic Router (send all program txs here) | `https://devnet-router.magicblock.app` | Not authorized |
| MagicBlock Ephemeral Rollup, Asia (closest to Vietnam) | `https://devnet-as.magicblock.app` | Not authorized |
| ER Asia validator identity (for delegation) | `MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57` | Not authorized |

Source: MagicBlock docs (Ephemeral Rollups RPC and Magic Router pages). Re-check these URLs against the docs before each hackathon submission, they can change.

Execution status follows [ONCHAIN.md](ONCHAIN.md) and proposed
[decision 0008](decisions/0008-paint-token-and-canvas-onchain.md). The endpoints
above retain the earlier ER configuration for reference. Their presence does
not enable delegation, Router sends or ER subscriptions. The base-layer proposal
is also blocked until its approval, coordination and devnet verification. Keep
transaction routing disabled until the approved execution path is implemented.

Use a separate Helius client for identity reads. Never route a transaction,
airdrop or unrelated query through the mainnet endpoint. Never log the endpoint
with its API key.

## Environment variables

All variables are listed in `.env.example`. Never commit real values.

| Variable | Used by | Secret | Description |
|---|---|---|---|
| `AZCADE_SSD_ROOT` | local machine | no | Code folder on the external SSD, e.g. `/Volumes/<SSD name>/Developer`. All repos live under it (AGENTS.md 1.4) |
| `SOLANA_CLUSTER` | all | no | `devnet` (only allowed value for now) |
| `HELIUS_API_KEY` | api | yes | Server-only Helius credential, also used by the isolated mainnet SGT reader |
| `MAGIC_ROUTER_URL` | api, app | no | Earlier ER-path endpoint, inactive pending execution approval |
| `ER_RPC_URL` | app | no | Earlier ER-path subscriptions, inactive pending execution approval |
| `ER_VALIDATOR` | program scripts | no | Earlier delegation identity, inactive pending execution approval |
| `AZCADE_PROGRAM_ID` | api, app, sdk | no | Deployed program id |
| `USDC_MINT` | api, program scripts | no | USDC mint for the cluster (devnet test mint) |
| `SGT_MINT_AUTHORITY` | api | no | Legacy placeholder, insufficient to establish genuine SGT ownership. No default authority is defined here. See the verification policy below |
| `PAINT_AUTHORITY_KEYPAIR` | api | yes | Devnet sponsor/signing key, operation scope follows the approved onchain contract. Requires devnet SOL for approved fees and rent |
| `AZCADE_ENV` | api | no | Required server-selected environment, exactly `dev` or `prod` |
| `SIWS_DOMAIN` | api | no | Required expected sign-in domain, including port if used, without scheme or path |
| `SIWS_URI` | api | no | Required absolute HTTPS sign-in URI whose authority matches `SIWS_DOMAIN`, also the session issuer |
| `SESSION_JWT_SECRET` | api | yes | Random server-only HS256 session signing secret, at least 32 UTF-8 bytes. No default or client exposure |
| `DEV_SGT_ALLOWLIST_ENABLED` | api | no | `false` by default. Only exact `true` in `AZCADE_ENV=dev` may enable the explicit development path |
| `DEV_SGT_ALLOWLIST_JSON` | api | yes | Defaults to `[]`. Server-only JSON array of explicit test wallet and isolated synthetic SGT mint bindings |
| `INTERNAL_API_KEY` | api, cron | yes | Protects `/internal/*` routes |
| `SUPABASE_URL` | api | no | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | api | yes | Server-side DB access. Never ship to the app. |
| `EXPO_PUBLIC_API_URL` | app | no | Base URL of the API |

## Authentication configuration

These variables define the intended production adapter configuration. They do
not imply that HTTP auth, the atomic challenge store or Helius verification has
been deployed. The auth core takes configuration through injection. A missing,
blank or invalid required value must prevent auth startup, without echoing it.
Never take domain, URI, environment, key or verification policy from a request.

Bind the entire issued SIWS message to the expected wallet, domain, URI, fresh
server nonce and issued/expiry times. The challenge lasts five minutes and is
consumed atomically once. Verify the signature over the issued bytes using the
public key derived from that wallet. The identity chain context is fixed to
`solana:mainnet`, following Solana Mobile's SGT guidance. It is not configurable
and never changes `SOLANA_CLUSTER=devnet` or authorizes a transaction.

Require HTTPS and matching domain/URI authority. Keep a distinct configuration
for each deployment. Sessions last 24 hours, use HS256 with the signing secret,
`SIWS_URI` as issuer and `SIWS_DOMAIN` as audience. Reject invalid signature,
issuer, audience or lifetime. Secret generation and rotation must be done
outside the repo. Store nonces and identity bindings durably server-side.

### Genuine SGT verification

After SIWS succeeds, query holdings of the same wallet through the isolated
Helius mainnet reader. The
[Solana Mobile verification guide](https://github.com/solana-mobile/solana-mobile-skills/blob/main/skills/seeker-genesis-token/SKILL.md)
uses Token-2022 token accounts and verifies both the mint's TokenGroupMember group
and MetadataPointer against the genuine SGT group. Zero balances do not prove
ownership. A frozen account can hold a legitimate SGT. A token name, DAS label,
client mint, arbitrary authority or `SGT_MINT_AUTHORITY` alone is insufficient.
The production adapter must use a reviewed, versioned verification policy from
the official source, with any new package separately approved. Do not invent a
group address or trust offchain metadata.

[Helius DAS getAssetsByOwner](https://www.helius.dev/docs/api-reference/das/getassetsbyowner)
is an asset query, not the complete SGT proof. [Standard Token-2022 ownership reads](https://www.helius.dev/docs/rpc/overview)
are available over Helius RPC. Retain the verified mint as player identity.
Selection policy for a wallet with multiple genuine SGTs needs coordination
before onboarding; never invent or silently switch the selected player.
A timeout, malformed response, missing verification policy or inconclusive check
fails closed with the API's `INTERNAL`, without issuing a session or pretending
the wallet has no SGT. Follow [API.md](API.md) for response codes.

### Development allowlist

Only select this path after valid SIWS and before an ownership lookup, when the
server environment is exactly `dev`, the enable flag is exactly `true` and the
wallet has an explicit binding. Each JSON entry has `wallet` and `sgtMint` fields.
Validate public-key encodings, reject wildcards, duplicate or conflicting
bindings and keep every synthetic mint isolated from verified identity records.
The empty example deliberately contains no wallet-to-person mapping. Test
identities must never be labeled genuine SGT owners or reused as real players.

Production disables this path regardless of flag or list contents. A missing or
unknown environment also disables it and rejects auth configuration. Never
fall back to the list after a failed, empty or inconclusive ownership lookup.
Require tests for production lockout, unknown environment, invalid SIWS, unlisted
wallets, conflicting bindings and RPC failure. Before Gate 2, disable the flag
and clear the list, then verify an actual SGT on Zah's physical Seeker through
the dev API. Record evidence without keys, wallet addresses or personal data.

Sources were checked on 15/12/2026. The
[SIWS specification](https://github.com/phantom/sign-in-with-solana) defines the
message and verification requirements. Real RPC and device acceptance remain
unverified by this documentation change.

## API base URL

```
https://<supabase-project-ref>.supabase.co/functions/v1/api
```

All routes in `docs/API.md` are relative to this base.
