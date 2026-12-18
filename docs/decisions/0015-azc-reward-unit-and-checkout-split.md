# 0015: AZC reward unit and checkout split

Status: proposed
Date: 2026-12-18

## Context

The pitch now calls the reward unit AZC: earned by verified play, used for Game Drops, non-transferable, no liquidity pool, never sold. The repo still calls it Paint (0007, 0008, AGENTS.md section 1.3), and AGENTS.md section 1.2 keeps every transaction on devnet. A plan written outside the repo proposed minting AZC as a Token-2022 NonTransferable mint on mainnet for Season 0, and a custom Anchor program for the 90/10 checkout. Neither is approved. This record lists the choices for Zah. It changes nothing until accepted.

## Questions to decide

### 1. Name

Rename Paint to AZC across docs and code, keeping every rule in AGENTS.md section 1.3 (non-transferable, never redeemable, daily cap, one Seeker one player). The pitch also mentions possible future events with real-world prizes funded by sponsors: that is a separate decision and not part of this rename.

### 2. Where balances live in Season 0

- Option A, server ledger first: balances and the daily cap live in Postgres during the pilot. Minting onchain comes after anti-cheat has real data. Cheated balances can be corrected. Not visible in a wallet.
- Option B, Token-2022 NonTransferable on devnet, then mainnet: visible onchain. A mainnet mint with no freeze authority or permanent delegate cannot be corrected after abuse, and mainnet needs an AGENTS.md section 1.2 change.
- Recommendation: Option A for the pilot, Option B on devnet in parallel, mainnet only after a further record.

### 3. Checkout split

- Option A: the server builds one transaction with two token transfers (90% to the builder, 10% to AZCADE), the player signs it, the server verifies it onchain before granting the purchase. No custom program.
- Option B: a custom Anchor program enforces the split and writes a receipt account. Needs audit and devnet gates.
- Recommendation: Option A first. It lets paid games ship before the program work.

## Consequences if accepted

Rename and economy changes touch AGENTS.md section 1.3, `docs/PRODUCT.md`, `docs/ONCHAIN.md` and `docs/API.md` through their owning lanes. Revenue projections that assume commission in year 1 depend on question 3.
