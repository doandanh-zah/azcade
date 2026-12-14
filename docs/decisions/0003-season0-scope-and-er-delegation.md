# 0003: Season 0 build scope and Ephemeral Rollup delegation fixes

Status: accepted
Date: 2026-12-12

Note (2026-12-14): partly replaced by 0007. Faction instructions, routes and screens (`create_faction`, `join_faction`, factions, faction join, Pick your faction, faction leaderboard) no longer apply, and the app build scope follows the store flow.

## Context

Season 0 starts around 28/12/2026, 16 days after this record. To produce verified rounds, Season 0 needs the program, the API (`sdk/*` routes), the Unity SDK and the app with a live canvas. `docs/STRATEGY.md` had placed the Unity SDK and the anti-cheat API in the Hub MVP phase, after Season 0. A solo founder cannot build every screen and instruction in the docs in that time.

Reading the MagicBlock docs (Ephemeral Rollup, Anchor how-to, quickstart, fees pages, read on 2026-12-12) also showed problems in `docs/ONCHAIN.md` v0:

- While an account is delegated, its base-layer owner is the Delegation Program (`DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`), not our program. Anchor's `Account<T>` owner check therefore cannot load it on Solana. Decision 0002 (item 1) delegated `Season.total_paint_generated`, which would break `buy_season_pass` (runs on Solana and reads `Season.pass_price`) for the whole season.
- `join_faction` ran on Solana and incremented `Faction.players`, but `Faction` is delegated during the season, so that write cannot happen on Solana.
- `grant_paint` needs `Game` and `GameSeasonStats`, so `register_game` is required for Season 0.
- The pages read do not say whether an ER transaction can read accounts that are not delegated. We must not depend on it until it is tested.
- Validators do not commit delegated accounts on a timer: the program schedules commits. Commits and delegation sessions have fees (see Consequences).

## Decision

### Build scope for Season 0

| Area | In Season 0 | Moved to Season 1 |
|---|---|---|
| Program | `initialize`, `create_season`, `create_faction`, `init_chunks`, `register_game`, `create_game_stats`, `delegate_season_accounts`, `start_season`, `commit_season_accounts`, `init_player`, `delegate_player`, `join_faction`, `grant_paint`, `spray_pixels`, `moderate_pixels`, `close_season`, `end_season`, `buy_season_pass` (with tests, no app UI) | `update_config`, `set_game_status`, `settle_season`, `claim_dev_payout`, `rotate_wallet` |
| API | health, seasons, factions, games list, canvas snapshot, leaderboard, auth (SIWS + SGT), `/v1/me`, faction join, `sdk/sessions` + result, internal commit and end | `pass/checkout`, `dev/*`, internal settle |
| Unity SDK | open session, report result, show paint earned | deep links for purchases |
| App screens built | 1 Onboarding and sign-in, 2 Pick your faction, 3 Home hub, 5 Canvas, 6 Paint earned, 7 Faction leaderboard, plus their empty, loading, error and offline states | 4 Game detail, 8 Profile, 9 Season Pass sheet |

Figma still designs all 10 screen groups in `docs/DESIGN.md`. Only the build is cut.

### Onchain fixes

1. `Season` is never delegated. A new `SeasonState` PDA (`["season_state", season_id: u32 LE]`) is delegated during the season and holds everything ER instructions need: the season parameters copied from `Season` and `Config`, and `total_paint_generated`. ER instructions then only touch delegated accounts.
2. `Player` is delegated right after it is created (`delegate_player`, sent in the same transaction as `init_player`) and stays delegated until `end_season`. `join_faction` runs on the ER, where both `Player` and `Faction` are delegated. Players can earn paint before they pick a faction.
3. `GameSeasonStats` is created per season by `create_game_stats` and delegated with the other season accounts.
4. Season accounts are delegated in batches by `delegate_season_accounts`, because one transaction cannot hold every delegation. `start_season` runs on the ER and only sets Active once everything is delegated.
5. Ending is split in two: `close_season` on the ER (status Ended, then commit and undelegate in batches), then `end_season` on Solana once every account is back. `commit_season_accounts` schedules commits during the season, because validators do not commit on a timer.

This replaces item 1 of the resolved defaults in decision 0002. Items 2 and 3 of 0002 stay.

## Options considered

- Keep `Season` delegated and read it with an unchecked account on Solana: rejected. The base-layer copy is stale and skips Anchor's owner check, which is easy to get wrong.
- Allow `join_faction` only before `start_season`: rejected. Players who arrive mid-season could not join, which hurts a 7-day season.
- Count faction players offchain only: rejected. `Faction.players` is shown as a live number and should stay onchain like `Faction.pixels`.
- Keep the full scope and move Season 0 later: possible, but the date is tied to Superteam chapter commitments. Revisit if Phase 0 slips.

## Consequences

- New account and seeds (`SeasonState`) and new instructions (`register_game`, `create_game_stats`, `delegate_season_accounts`, `commit_season_accounts`, `delegate_player`, `close_season`). Seeds become final at the first devnet deploy with real players.
- MagicBlock fees from the fees page (values the page says were checked on 2026-11-19): ER transactions 0; each delegation session 3,000,000 lamports; each commit after the first 1,000,000 lamports. Without a delegated fee payer, only commits 1 to 10 are accepted. Each delegated `Player` is a delegation session, so this cost grows with players. Devnet SOL is free, but the cost per player must be measured in Step 3 before any mainnet plan: `[TBD: real number]`.
- Commit cadence (how often the canvas is committed to Solana during the season) and the fee payer setup are decided in Step 3, after testing on devnet.
- Step 3 must test on devnet whether an ER transaction can read a non-delegated account. If it can, copying `Config` fields into `SeasonState` can be simplified in a later record.
- Season 0 has no in-app Season Pass purchase. Player revenue starts in Season 1, as `docs/STRATEGY.md` already planned.
- SDK input for Step 2 (from the MagicBlock quickstart and Anchor how-to): `ephemeral-rollups-sdk` 0.18 with the `anchor` feature targets the public ERs (including devnet Asia); 0.20.x needs `anchor-lang` 1.2.2+ and only runs on devnet US. The Anchor how-to lists Anchor 1.0.2. Versions are pinned and recorded in `docs/TECH_STACK.md` in Step 2.
