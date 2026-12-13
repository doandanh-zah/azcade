# 0006: Allow mainnet reads only for Seeker Genesis Token verification

Status: proposed
Date: 2026-12-13

## Context

[Solana Mobile's verification guide](https://github.com/solana-mobile/solana-mobile-skills/blob/main/skills/seeker-genesis-token/SKILL.md) explains that Seeker Genesis Tokens (SGTs) exist only on mainnet. Devnet alone cannot prove that the wallet signing in on a real Seeker owns an SGT.

## Decision

- The API must first verify the Sign-In With Solana (SIWS) message, nonce and signature. Only then may the server read mainnet through Helius RPC to verify that same wallet owns a genuine SGT. Keep the RPC key server-side. Never accept a client assertion of ownership.
- Isolate these reads from the devnet transaction path. Keep `SOLANA_CLUSTER=devnet`. All program activity, deployments, airdrops and transactions remain on devnet. No other mainnet access is authorized.
- For development tests only, the server may explicitly allowlist individual SIWS-verified wallets in the `dev` environment. The allowlist defaults to off. Only the server selects this path, before any ownership lookup. Never accept a wildcard, skip SIWS or fall back to the allowlist on a failed or inconclusive lookup. Without positive verification or an explicit dev match, deny access.
- Production must disable the allowlist unconditionally, even if it is populated and enabled in configuration. A missing or unknown environment must also disable it. Client input cannot select the environment.

## Options considered

Devnet-only checks cannot validate real SGTs. A verifier that always succeeds would hide failures. General mainnet access would expose unrelated operations without helping sign-in.

## Consequences

Before implementing auth, align [environment guidance](../ENVIRONMENTS.md) with this exception and document server-only configuration. No change to player identity, program accounts or the API response shape is required.

Auth tests must prove that a listed wallet without an SGT cannot pass in production even with the allowlist enabled. Cover missing and unknown environments, an unlisted wallet, invalid SIWS, failed RPC reads and an explicit dev match.

Before declaring Gate 2, disable the allowlist and verify real SGT ownership through the dev API on Zah's physical Seeker. Record the outcome without keys, wallet addresses or personal data.
