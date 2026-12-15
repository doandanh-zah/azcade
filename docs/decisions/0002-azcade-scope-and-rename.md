# 0002: Rename to AZCADE and lock the hackathon scope

Status: accepted (onchain default 1 replaced by 0003)
Date: 2026-12-12

Note (2026-12-14): partly replaced by 0007. Factions, faction colors and the 128 x 128 canvas (default 3) no longer apply.

## Context

A competitor and feasibility draft proposed a sponsor-first model, a web or HTML5 prototype, and a hybrid canvas (offchain ledger with hashes anchored onchain). Those conflict with earlier founder decisions. The founder also picked a new brand.

## Decision

- Brand: AZCADE, app Azcade Lobby, slogan "Many games. One world." Repo: `doandanh-zah/azcade`. Program: `azcade`.
- Revenue for the hackathon: Season Pass (cosmetic) + in-game purchases. Sponsors only after the hackathon.
- Canvas: fully onchain on MagicBlock Ephemeral Rollups. No hybrid ledger.
- Games: native Android apps. Demo uses 2 games made by the founder. Third-party games later, one APK each, only after written confirmation from Solana Mobile.
- Dev pool split: by paint generated per game (capped per Seeker per day, only from verified rounds). The 50/30/20 multi-metric formula waits for real data.
- Season 0: 7 days, canvas 128 x 128, faction colors only.
- Onchain open questions from `docs/ONCHAIN.md` v0, resolved as defaults:
  1. `GameSeasonStats` and `Season.total_paint_generated` are delegated to the ER during the season and committed at season end. (Replaced by 0003: `Season` is never delegated, `total_paint_generated` moves to the delegated `SeasonState` account.)
  2. Season Pass payment uses a separate non-delegated `PassReceipt` PDA, so payment stays on Solana while `Player` is delegated.
  3. Season 0 canvas is 128 x 128 (4 chunks of 64 x 64).
- Admin can clear pixels for moderation (`moderate_pixels`), because onchain pixels cannot be deleted by players.

## Options considered

- Sponsor-first revenue: rejected for now. Break-even needs about $2,833/month of sponsor money at a $1,000 cost base, too hard before traction.
- Hybrid canvas: rejected. It weakens the "why Solana" answer, and ER writes are free.
- HTML5 games in one APK: rejected. Publisher Policy limits WebView loading untrusted content, and one app takedown would remove all games.

## Consequences

- The demo does not depend on outside devs or on a policy answer.
- The program must handle moderation and season archive itself.
- Sponsor tooling is not built before the hackathon.
