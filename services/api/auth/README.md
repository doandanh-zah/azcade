# Authentication core

This implements the merged API sign-in proof and session rules without HTTP,
database, RPC or player setup. Inject a server-controlled HTTPS `domain`,
matching `uri`, `sessionSecret` from `SESSION_JWT_SECRET`, a `ChallengeStore`,
an ownership verifier and optionally the server clock in epoch milliseconds. The
secret must have at least 32 UTF-8 bytes and must be generated with sufficient
randomness. Never take configuration, verification results or a mint from client
input.

`challenge(wallet)` persists a random nonce and the exact five-minute SIWS text.
`verify({wallet,message,signature})` first reads an independent challenge
snapshot, checks its exact context and expiry, and verifies the Ed25519
signature using the public key decoded from that same wallet. Invalid proofs
leave the rightful challenge available. Only a valid proof proceeds to atomic
compare-and-consume, followed by expiry revalidation before SGT lookup. Storage
must reject nonce collisions and compare every expected field while deleting and
returning the record in one atomic operation across all function instances. A
read followed by an unconditional delete is unsafe. No runtime memory store is
supplied.

The [SIWS specification](https://github.com/phantom/sign-in-with-solana) defines
the message format. The
[Solana Mobile verification guide](https://github.com/solana-mobile/solana-mobile-skills/blob/main/skills/seeker-genesis-token/SKILL.md)
pins `solana:mainnet` for the identity proof because real SGTs exist there. This
core makes no RPC call or transaction. All program transactions remain devnet.
The future server adapter must positively verify genuine SGT ownership for the
proven wallet and return its mint. A null result means `NO_SGT`, failed or
invalid results mean `INTERNAL`. There is no default verifier or allowlist
bypass.

On positive ownership, the core signs a 24-hour HS256 token, binding wallet, SGT
mint, URI issuer and domain audience. `session(token)` verifies the fixed
algorithm, signature, claim keys and expiry before returning that identity.
Tokens and proof material must not be logged. Production must use the real
server clock. This core does not implement revocation, rate limits or refresh.
Changing secret invalidates existing sessions.

HTTP auth, durable atomic storage, Helius verification, existing wallet binding
checks, dev allowlist policy and verified onchain player setup remain in #69.
The core result is an identity, never a fabricated `Player` or account
transaction. Do not expose gameplay until the route checks its required player
setup and roles. Real SGT verification on Zah's Seeker with the allowlist off
remains untested.

Run from the SSD repo root with the existing Deno executable and no new
packages. The scaffold test task still names only its health tests.

```bash
export DENO_DIR="$AZCADE_SSD_ROOT/.azcade-cache/deno"
deno check --config supabase/functions/api/deno.json services/api/auth/core.ts services/api/auth/core.test.ts
deno test --config supabase/functions/api/deno.json services/api/auth/core.test.ts
deno lint --config supabase/functions/api/deno.json services/api/auth
deno fmt --config supabase/functions/api/deno.json --check services/api/auth
```

Tests generate synthetic Ed25519 keys in memory and exercise replay, context,
signature, timing, upstream failure and token checks. They make no network calls
and establish no live identity, wallet, database or device acceptance result.
