# Strategy

The full working paper (Vietnamese, with competitor research, risks and sources) lives in the founder's doc: "AZCADE: Phương án chốt và Feasibility". This file is the short version agents need. It does not override `docs/PRODUCT.md`; if they disagree, PRODUCT wins and this file gets fixed.

## Positioning

AZCADE is a community-powered mobile game publisher that helps indie developers reach Seeker players. The player app is a game store first. Every verified round and achievement earns paint that players spray on one shared world map canvas. Builders ship games through a web portal with an agent skill, an MCP server and the Unity SDK. Seasons celebrate contributors, and real player revenue, not speculative tokens, pays creators.

Slogan: "Many games. One world." App name: Azcade Lobby.

## What competitors already do (so we never claim it as unique)

| Product | Already has | Our takeaway |
|---|---|---|
| Indie.fun | Dev SDK, analytics, Solana payments straight to the dev wallet, token fundraising | USDC payout is not a unique selling point. No generic SDK, no token launch |
| Play Solana (PlayGate) | Game submission portal for the PSG1 handheld, claims 10,000+ devices sold | Learn staged QA and release. Possible partner later, not a partner now |
| GAM3S.GG | Large game library, quests, XP, Battle Pass, studio campaigns | Do not compete on catalog size. Compete on real retention |
| Game7 | Past infra, distribution and reputation layers for web3 games | Do not build many layers at once: no own chain, launcher, marketplace |
| Pixel War, SI Place, PixelWar.xyz | Real-time canvases with factions, seasons, some anchored on Solana | Never say "first onchain canvas" or "first faction war" |
| Reddit r/place | Proof that a shared canvas pulls communities in | Event-based, does not prove year-round retention |

Our narrow difference: paint comes from verified play in indie games, so the canvas is a distribution channel for games. The store follows familiar Apple Games patterns, so the canvas is an extra reason to come back, not a barrier to entry.

## Market

Solana Mobile reported 121,000+ activated Seekers, 793 developers and 2,130 dApp launches, with games at 35.9% of launches (blog post, 20 Oct 2026: https://solanamobile.com/blog/the-clock-in-builds-are-in-what%E2%80%99s-next-on-seeker). Self-reported numbers: never treat devices as active gamers.

## Revenue

- Hackathon: Season Pass (cosmetic) + in-game purchases. Player-paid, no sales cycle.
- After hackathon: sponsor seasons as a hypothesis (test split: 60% dev pool, 10% moderation and events reserve, 30% AZCADE). Only sold with verified reach reporting.
- Never promise devs revenue that was not earned. Never use token emissions as fake revenue.

## Biggest risks

1. Players may not play games just to earn paint (r/place pixels are free). Season 0 tests this.
2. Solana Mobile may not allow publishing third-party games under our publisher account. The demo uses the founder's own games; ask in writing early.
3. Fake wins and farming. Server-verified results, nonces, onchain caps, adversarial tests before Season 0.
4. Empty canvas or a few players dominating it. A world map can look empty: open chunks only where players spray, focus events on a few places, schedule drawing hours, no fake players. Grid size `[TBD]`.
5. Solo founder. Strict scope, agents follow this repo.
6. Paint as a Token-2022 token with Ephemeral Rollups. How mint and burn work with delegated accounts is `[TBD]` until the contract lane tests it on devnet (decision 0007).
7. Device games need Android package visibility access. The permission and the Solana dApp Store policy for it are `[TBD]`, checked before build.

## Timeline

| Phase | Dates | Goal |
|---|---|---|
| Phase 0: foundation | 12/12/2026 to 27/12/2026 | Gate 1 UI basic (no hard date, set after app code starts, decision 0007), Gate 2 backend basic and Gate 3 contract on devnet (24/12), integration on a real Seeker (27/12). Dates after Gate 1 may move once its date is set. Contract runs in parallel from the start. Plus interviews and the written question to Solana Mobile (`docs/WORKFLOW.md`, decision 0004) |
| Season 0 | 28/12/2026 to 10/01/2027 (7-day season inside) | 2 own games with the minimal Unity SDK and the `sdk/*` API, the store flow, one shared world map canvas, Superteam chapters rallying players. Decision gate after |
| Hub MVP | 11/01/2027 to 07/02/2027 | Full Unity SDK, hardened anti-cheat, builder web portal code, first third-party game if approved |
| Season 1 + Season Pass | 08/02/2027 to 07/03/2027 | First player revenue, first USDC payout to devs |
| Season 2 + sponsor test | 08/03/2027 to 04/04/2027 | One test sponsor, hackathon submission ready |
| Colosseum hackathon 2027 | Not announced | Re-plan when dates are public |

## Season 0 build scope

Decision 0003 cut the Season 0 build to what verified rounds and the canvas need. Decision 0007 removes factions and makes the app store first. In short:

- App builds the store flow: connect wallet, sign in and verify Seeker, Home, game detail, a mock round, paint earned, Library, Search, Profile and Settings, plus the Canvas tab (read only in Gate 1). No faction screens. The Season Pass sheet is built in Season 1.
- Builder web portal: Figma by Gate 1, code after it.
- Program drops `create_faction` and `join_faction`. It ships `buy_season_pass` with tests but no in-app purchase in Season 0. `settle_season`, `claim_dev_payout`, `rotate_wallet`, `update_config` and `set_game_status` move to Season 1.
- API drops faction routes and skips `pass/checkout` in Season 0. Builder routes (MCP server, agent skill, submissions) come with the portal code.

Full tables: `docs/decisions/0003-season0-scope-and-er-delegation.md` and `docs/decisions/0007-store-first-no-factions-paint-token.md`.
