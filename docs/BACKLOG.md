# Backlog

> Milestone 1 (decision 0011: publish, review, install) comes before every gate below. Its tasks are tracked in `docs/TODO.md`. Canvas, Paint and SDK items wait until Milestone 1 is done.

Each area orchestrator turns its section into GitHub issues (Task template), linked to its epic (#4 contract, #5 backend, #6 frontend) and milestone. Once an item has an issue, write its number here and stop editing the item here. Scope follows decisions 0003, 0004 and 0007.

Decision 0007 removes factions and makes the app store first. Items below that named factions are rewritten or marked removed; each area orchestrator re-plans its own section and issues from 0007.

## Gate 1: UI basic (frontend, epic #6, no hard date, decision 0007)

| Id | Type | Task | Blocked by |
|---|---|---|---|
| T1 | design | Figma `00 Brief`: patterns from the 3 references, Seeker frame size and safe areas from Solana Mobile docs | none |
| T2 | design | 3 brand directions, one board each: palette, Vietnamese-ready fonts, sample Home hub (faction colors removed by 0007) | T1, Zah picks |
| T3 | design + docs | Foundations, export `docs/design/tokens.json`, Figma link in `docs/DESIGN.md` | T2 |
| T4 | design | Components: game card, rail, banner, paint chip, countdown, spray bar, pixel sheet, toast, leaderboard row (faction card dropped by 0007) | T3 |
| T5 | design | Store flow screens (decision 0007) with loading and error states, prototype of the Gate 1 flow | T4, Zah approves |
| T6 | code | Scaffold `apps/mobile` from the Solana Mobile Expo template, pin versions in `docs/TECH_STACK.md` | dependency approval |
| T7 | code | Mock layer with the exact shapes of `docs/API.md` and `docs/ONCHAIN.md`: mock MWA, SGT ok and `NO_SGT`, env switch | T6 |
| T8 | code | Theme from tokens and shared components | T3, T4, T6 |
| T9 | code | Connect wallet, sign in and verify Seeker (pick faction removed by 0007) | T5, T7, T8 |
| T10 | code | Home, game detail, mock round, paint earned | T5, T7, T8 |
| T11 | code | Canvas tab: world map, read only in Gate 1 (map library `[TBD]`, needs dependency approval) | T5, T7, T8 |
| T12 | code | Library, Search, Profile sheet, Settings; player leaderboard by pixels sprayed inside the Canvas tab | T5, T7, T8 |
| T13 | QA | Gate 1 run on a real Seeker: checklist and screen recording | T9 to T12 |
| T14 | design | Season Pass sheet and offline states (after Gate 1) | T5 |
| T15 | design | Builder web portal Figma (#44) | T4 |

## Gate 2: Backend basic (backend, epic #5, target 24/12/2026, may move with Gate 1)

Plan before Gate 1; workers start after it.

| Id | Task | Blocked by |
|---|---|---|
| B1 | Check `docs/API.md` against the mock layer, Figma flow and the Season 0 scope in decision 0003; fix gaps (maintainer approval) | none (planning) |
| B2 | Scaffold `services/api` (Hono on Supabase Edge Functions) + `supabase` migrations, health route, CI | Gate 1 |
| B3 | Chain interface that follows `docs/ONCHAIN.md` (`init_player` co-sign, `grant_paint`, reads of `Player`, Paint balance, `CanvasChunk`, `SeasonState`) with a stub | B2 |
| B4 | Auth: SIWS challenge and verify, SGT check via Helius, session token, `/v1/me` | B2 |
| B5 | Seasons, games store data (list, detail, search, categories), no faction routes (0007) | B3, B4 |
| B6 | `sdk/sessions` and results with anti-cheat (nonce, min duration, rate limit), calls `grant_paint`; achievements with paint from config | B3, B4 |
| B7 | Canvas snapshot, player leaderboard by pixels sprayed, pixel info with last sprayed by | B3 |
| B8 | Internal commit and end routes | B3 |
| B9 | Minimal Unity SDK: open session, report result, show paint earned | B6 |
| B10 | Integrate the SDK into Zah's 2 Unity games | B9 |

## Gate 3: Contract on devnet (contract, epic #4, target 24/12/2026, open now)

| Id | Task | Blocked by |
|---|---|---|
| C1 | Scaffold `programs/azcade`, pin Anchor and `ephemeral-rollups-sdk` versions (decision 0003 notes), CI for build and tests | dependency approval |
| C2 | Spike: can an ER transaction read a non-delegated account (devnet, written answer) | C1 |
| C3 | Spike: delegation and commit cost per player, commit cadence, fee payer setup (devnet, written answer) | C1 |
| C4 | `initialize`, `create_season`, chunk setup (world map, chunk opening `[TBD]`), `register_game`, `create_game_stats`. `create_faction` removed by 0007 | C1 |
| C5 | `delegate_season_accounts`, `start_season`, `commit_season_accounts` with `SeasonState` | C4, C2 |
| C6 | `init_player` + `delegate_player`. `join_faction` removed by 0007 | C5 |
| C7 | Paint mint (Token-2022, NonTransferable), `grant_paint` mints under the daily cap, achievement paint under the same cap, stats | C6 |
| C8 | `spray_pixels` (max 32 per tx, palette color per pixel, burns Paint) and `moderate_pixels` | C7 |
| C9 | `close_season`, `end_season`, `buy_season_pass` (tests only) | C8 |
| C10 | Devnet deploy, spray latency benchmark, publish program id and IDL | C9 |

## Integration (frontend leads, target 27/12/2026)

| Id | Area | Task | Blocked by |
|---|---|---|---|
| I1 | backend | Replace the chain stub with real program calls through the Magic Router | B3, C10 |
| I2 | frontend | Switch the app from mocks to the API | B5 to B7 |
| I3 | frontend | Read the canvas from the Ephemeral Rollup, spray through the Magic Router | C10 |
| I4 | frontend | Full loop on a real Seeker with the Unity games, Season 0 runbook and checklist | I1 to I3, B10 |

## Later

Season Pass purchase in the app, settlement and dev payouts, builder web portal code, device games (opt in), paid games, third-party games (after Solana Mobile confirms in writing), badges, spectator web page, sponsor test.
