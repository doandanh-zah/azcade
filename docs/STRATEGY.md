# Strategy

The full working paper (Vietnamese, with competitor research, risks and sources) lives in the founder's doc: "AZCADE: Phương án chốt và Feasibility". This file is the short version agents need. It does not override `docs/PRODUCT.md`; if they disagree, PRODUCT wins and this file gets fixed.

## Positioning

AZCADE is a community-powered mobile game publisher that helps indie developers reach Seeker players. Every verified game round can add to a shared faction canvas. Seasons celebrate contributors, and real player revenue, not speculative tokens, pays creators.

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

Our narrow difference: paint comes from verified rounds of indie games, so the canvas is a distribution channel for games.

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
4. Empty canvas or one dominant faction. Small canvas (128 x 128), 2 to 3 factions, scheduled war hours, no fake players.
5. Solo founder. Strict scope, agents follow this repo.

## Timeline

| Phase | Dates | Goal |
|---|---|---|
| Phase 0: foundation | 12/12/2026 to 27/12/2026 | Gate 1 UI basic (19/12), Gate 2 backend basic and Gate 3 contract on devnet (24/12), integration on a real Seeker (27/12). Contract runs in parallel from the start. Plus interviews and the written question to Solana Mobile (`docs/WORKFLOW.md`, decision 0004) |
| Season 0: Canvas War | 28/12/2026 to 10/01/2027 (7-day season inside) | 2 own games with the minimal Unity SDK and the `sdk/*` API, 2 to 3 Superteam chapters, canvas 128 x 128. Decision gate after |
| Hub MVP | 11/01/2027 to 07/02/2027 | Full Unity SDK, hardened anti-cheat, dev portal, first third-party game if approved |
| Season 1 + Season Pass | 08/02/2027 to 07/03/2027 | First player revenue, first USDC payout to devs |
| Season 2 + sponsor test | 08/03/2027 to 04/04/2027 | One test sponsor, hackathon submission ready |
| Colosseum hackathon 2027 | Not announced | Re-plan when dates are public |

## Season 0 build scope

Decision 0003 cuts the Season 0 build to what verified rounds and the canvas need. In short:

- App builds 6 screens: sign-in, pick faction, home hub, canvas, paint earned, faction leaderboard (plus their states). Game detail, profile and the Season Pass sheet are designed in Figma but built in Season 1.
- Program ships `buy_season_pass` with tests but no in-app purchase in Season 0. `settle_season`, `claim_dev_payout`, `rotate_wallet`, `update_config` and `set_game_status` move to Season 1.
- API skips `pass/checkout` and the dev portal routes in Season 0.

Full table: `docs/decisions/0003-season0-scope-and-er-delegation.md`.
