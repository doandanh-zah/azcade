# Decision 0011: Phase 1 Lean Scope, Cloudflare R2, Privy (Web Only), $AZC Ledger & No-Anchor Checkout

- **Status:** Accepted
- **Date:** 2026-12-19
- **Owner:** Zah (Doan Do Thanh Danh)
- **Supersedes / Updates:** Decision 0010 (SSD Intake), parts of Decision 0007 & 0008 (Paint/Canvas coupling)

## Context
The repo currently invests heavy effort into private local SSD Intake (Decision 0010) while `apps/mobile` remains blocked from removing mock data due to missing Public Catalog and Player Auth routes. Meanwhile, our priority is shipping Milestone 1 (Dev uploads game -> Admin reviews -> Mobile Lobby displays and installs published games) as fast as possible, while keeping Canvas as a late-stage event.

## Decisions

1. **Backend stays on Hono + Supabase Edge Functions (No Vercel API rewrite):**
   - `services/api` remains on Supabase Edge Functions (`supabase/functions/api`). Vercel is used strictly for `apps/web`.
2. **Replace Local SSD Intake with Cloudflare R2 (Stop Decision 0010 immediately):**
   - Freeze all remaining SSD Intake / SSD Lease work.
   - Use Cloudflare R2 (10GB free, $0 egress) with direct browser uploads via Presigned PUT URLs generated on Supabase Edge Functions (using `aws4fetch`), storing `object_key`, `byte_length`, and `sha256` in Supabase Postgres.
3. **Privy for Web Builder Portal Only; Mobile keeps MWA + SIWS + SGT:**
   - Enable Privy Auth exclusively on `apps/web` (Builder Portal) so Web2 indie devs can sign in via Email/Google/GitHub.
   - `apps/mobile` keeps native MWA + SIWS + Helius Mainnet Read-only SGT verification (fail-closed), reusing `services/api/auth/core.ts`.
4. **Android 11+ Package Visibility (No `QUERY_ALL_PACKAGES`):**
   - Track games installed directly by Azcade Lobby via `PackageInstaller` callbacks.
   - Games integrating the AZCADE Unity SDK declare a shared intent-filter (`com.azcade.GAME`), which Lobby queries via `<queries>` in `AndroidManifest.xml`.
   - Detecting games installed from external sources without the SDK is explicitly out of scope.
5. **Rename `Paint` to `$AZC` and Decouple Rewards from Canvas:**
   - Canvas is moved to Phase 3 as a temporary event inside the `Events` tab.
   - In Season 0 (Phase 2), `$AZC` balances and daily caps are recorded off-chain in Postgres first to allow anti-cheat tuning and fraud recovery. Minting SPL Token-2022 `NonTransferable` `$AZC` on-chain happens after anti-cheat is validated.
6. **Checkout 90/10 without Anchor Program (Phase 2):**
   - Revenue split (90% Dev / 10% AZCADE) is executed via a server-built atomic Solana transaction containing two token transfer instructions (plus `createAssociatedTokenAccountIdempotent` and a Memo instruction with `quoteId`), signed by the player via MWA/Seed Vault.
   - `programs/azcade/` remains frozen in Phase 1 and Phase 2; Anchor Rust is only written in Phase 3 for atomic on-chain event/Canvas burns.
7. **Single Source of Truth for Agents:**
   - `docs/TODO.md` in this repo is the authoritative task board for coding agents and developers. The Google Sheet is a mirror for leadership and marketing sync.
