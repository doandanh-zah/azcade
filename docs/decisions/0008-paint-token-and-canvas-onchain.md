# 0008: Paint custody and world canvas execution

Status: proposed
Date: 2026-12-15

## Context

[0007](0007-store-first-no-factions-paint-token.md) requires wallet-visible Paint, atomic mint accounting and a shared map. The [0005](0005-er-findings-and-program-versions.md) ER path writes AZCADE accounts. Paint adds two writes owned by a different program, the mint supply and the player's token account. A successful burn followed by a failed pixel write would charge for a failed spray.

## Decision

Propose the [v3 layouts and instructions](../ONCHAIN.md) for isolated adapter tests. Keep real grants, sprays and deployment blocked. No approved route yet meets all three requirements: atomic ER updates, Token-2022 ownership and a confirmed wallet balance. Require frontend agreement and maintainer approval for this proposal. No deployed accounts to migrate.

- Use one NonTransferable mint with a program PDA mint authority and the verified wallet's Token-2022 associated token account (ATA). The wallet authorizes spray burns. Keep the SGT mint as player key. Bind one wallet to one SGT with a reverse PDA to prevent different players spending a shared ATA. Require approval of that restriction before onboarding. Preserve allowance usage across seasons. The ATA alone determines balance.
- Target one ER transaction per grant or same-chunk spray, including Token-2022 CPI. This is a capability requirement, **not an available implementation**. Never authorize a write against a cloned token account. Confirmed ER token reads, wallet RPC visibility and return of both token accounts with correct supply are required.
- Replace team accounts with per-player spray counts, indexed attribution and sparse sponsored zero-copy chunks. Keep daily single-transaction commits only within a verified admission bound. No implicit capacity increase.

## Evidence and options considered

- [Solana account ownership](https://solana.com/docs/core/accounts) and the [0.18.2 delegation helper](https://docs.rs/crate/ephemeral-rollups-sdk/0.18.2/source/src/cpi.rs) distinguish program ownership from signing authority. The helper clears and reassigns owner PDAs. AZCADE cannot reassign a Token-2022 mint or ATA this way, even if its PDA can mint. [Ephemeral SPL](https://docs.magicblock.gg/pages/ephemeral-spl-token/overview) moves tokens into a global vault. [NonTransferable](https://solana.com/docs/tokens/extensions/non-transferrable-tokens) forbids that transfer. Neither documents a native delegation and mint/burn path for this pair on devnet Asia. No inference from classic SPL support.
- A PDA-controlled account removes direct wallet custody. A [PermanentDelegate](https://solana.com/docs/tokens/extensions/permanent-delegate) could burn from any holder without holder consent. Compromise or a faulty instruction could destroy every balance. Burn and remint on rotation also risks bypassing cap accounting. Reject both for Season 0. No rotation or recovery by reassignment. The owner can independently burn tokens, which grants no pixels, rank or allowance.
- Reject a delegated counter with delayed reconciliation. A direct wallet burn could leave insufficient funds at settlement, and a pending debit would make displayed and spendable balances diverge.
- If native delegation fails, seek a separate decision for atomic base-layer execution of **all** coupled state including player, stats, mint, ATA, season gate and canvas. Each grant and each chunk spray then needs a sponsored Solana transaction and confirmation. This adds fees and confirmation latency and changes live subscriptions, logs, lifecycle and the ER product commitment. Never burn first and relay pixels later. No automatic fallback.

## Consequences

A shared writable mint serializes supply changes. Test contention, supported account ownership lifecycle, exact fees, wallet behavior and cold versus warm latency after Gate 2. [ER fee schedule](https://docs.magicblock.gg/pages/ephemeral-rollups-ers/introduction/fees-and-commit-economics) charges delegation and commits separately from rent. A failed first spray may leave an empty sponsored account. Until the tests in v3 pass, use explicit dev stubs only. No library, payments change or new economy value is approved here.
