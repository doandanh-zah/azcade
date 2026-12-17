# 0008: Paint custody and world canvas execution

Status: proposed
Date: 2026-12-15

## Context

[0007](0007-store-first-no-factions-paint-token.md) requires wallet-visible Paint, atomic mint accounting and a shared map. The [0005](0005-er-findings-and-program-versions.md) ER path writes AZCADE accounts. Paint adds two writes owned by a different program, the mint supply and the player's token account. A successful burn followed by a failed pixel write would charge for a failed spray.

## Decision

Propose the [v3 layouts and instructions](../ONCHAIN.md) for isolated adapter tests. On 2026-12-15 the maintainer proposed moving mint, burn and pixel writes together to Solana with sponsored fees. This changes the ER commitment in PRODUCT, TECH_STACK and ENVIRONMENTS. Keep real execution blocked until the change is approved, coordinated and verified on devnet. No deployed accounts to migrate.

### Approval scope (2026-12-18)

The [frontend agreement](https://github.com/doandanh-zah/azcade/issues/4#issuecomment-7735691693) covers the proposed user experience and retains its activation conditions. [#79 approval](https://github.com/doandanh-zah/azcade/pull/79#issuecomment-7735900964) covers planning and adapter work only. Custody, the reverse wallet binding, sponsorship, PDA seeds and account layouts remain proposed.

After [#290](https://github.com/doandanh-zah/azcade/issues/290) merges, [#12](https://github.com/doandanh-zah/azcade/issues/12) alone may scaffold Anchor and run local build and smoke tests on the external SSD before Gate 2. The [implementation gate](../ONCHAIN.md) still blocks other program work. This exception authorizes no runtime instructions, mint creation, deployments or transactions.

- Use one NonTransferable mint with a program PDA mint authority and the verified wallet's Token-2022 associated token account (ATA). The wallet authorizes spray burns. Keep the SGT mint as player key. Bind one wallet to one SGT with a reverse PDA to prevent different players spending a shared ATA. Require approval of that restriction before onboarding. Preserve allowance usage across seasons. The ATA alone determines balance.
- Use one sponsored Solana base-layer transaction per grant or same-chunk spray, including Token-2022 CPI. Keep season gating, stats, players, moderation and the entire canvas on the same ledger. Burn and write atomically. A failure can still cost the sponsor a network fee.
- Replace team accounts with per-player spray counts, indexed attribution and sparse sponsored zero-copy chunks. Supersede 0003 and 0005 delegation, daily commits and batched undelegation for this path. Keep the sponsor, zero-copy layout, timing gates and offchain replay policy. No ER SDK required for this design.

## Evidence and options considered

- [Solana account ownership](https://solana.com/docs/core/accounts) and the [0.18.2 delegation helper](https://docs.rs/crate/ephemeral-rollups-sdk/0.18.2/source/src/cpi.rs) distinguish program ownership from signing authority. The helper clears and reassigns owner PDAs. AZCADE cannot reassign a Token-2022 mint or ATA this way, even if its PDA can mint. [Ephemeral SPL](https://docs.magicblock.gg/pages/ephemeral-spl-token/overview) moves tokens into a global vault. [NonTransferable](https://solana.com/docs/tokens/extensions/non-transferrable-tokens) forbids that transfer. Neither documents a native delegation and mint/burn path for this pair on devnet Asia. No inference from classic SPL support.
- A PDA-controlled account removes direct wallet custody. A [PermanentDelegate](https://solana.com/docs/tokens/extensions/permanent-delegate) could burn from any holder without holder consent. Compromise or a faulty instruction could destroy every balance. Burn and remint on rotation also risks bypassing cap accounting. Reject both for Season 0. No rotation or recovery by reassignment. The owner can independently burn tokens, which grants no pixels, rank or allowance.
- Reject a delegated counter with delayed reconciliation. A direct wallet burn could leave insufficient funds at settlement, and a pending debit would make displayed and spendable balances diverge.
- Keeping ER execution would require proof of atomic native Token-2022 writes on SDK 0.18.2, devnet Asia, wallet visibility while delegated, supply reconciliation and safe return of all accounts. Even then, dynamic chunks would need a measured capacity bound for 0005's single daily commit, eight mid-season limit, final batches with SeasonState last, and a separate approval. [ER fees](https://docs.magicblock.gg/pages/ephemeral-rollups-ers/introduction/fees-and-commit-economics) would apply per delegation and eligible commit. No ER fallback or hybrid settlement.

## Consequences

Each grant and each touched chunk now incurs Solana confirmation latency and [transaction fees](https://solana.com/docs/core/fees). The sponsor also funds rent on new accounts. A shared writable mint and sponsor serialize competing transactions. Test contention, exact fees, wallet behavior and cold versus warm latency after Gate 2. Live reads and indexing must switch to Solana. Until the tests in v3 pass, use explicit dev stubs only. No library, payments change or new economy value is approved here.
