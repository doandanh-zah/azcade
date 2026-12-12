# Product

**AZCADE: Many games. One world.** A community-powered mobile game publisher for Solana Mobile (Seeker). The player app is **Azcade Lobby**.

Full strategy, competitor research and reasoning: see `docs/STRATEGY.md`.

## One-line pitch

Indie and vibe-coded mobile games get published on the Solana dApp Store through AZCADE. Every verified round in any of those games earns paint. Players spray that paint on one live onchain canvas for their faction, so the canvas also sends players to new games.

The narrow difference from existing products: paint comes from verified rounds of indie games, which turns the canvas into a distribution channel. Do not claim "first onchain canvas" or "first faction war": those exist.

## Who it is for

| User | What they get |
|---|---|
| Player (Seeker owner) | One account across many games, paint earned by playing, a faction to fight for, a badge at season end |
| Game dev | AZCADE reviews, integrates the SDK and publishes their Android game (APK) on the Solana dApp Store. They keep ownership, get full credit and are paid in USDC |
| Faction | A community (first factions: Superteam chapters) that holds territory on the canvas during a season |

## Core loop

1. Discover a game in Azcade Lobby.
2. Play a round. The server verifies the result.
3. Earn paint, up to a daily cap.
4. Spray paint on the canvas in the faction's color.
5. Share a canvas moment, pull teammates in to hold the zone.
6. Come back, try another game to earn more paint.

If the canvas becomes a side tab, AZCADE is just a game aggregator. Every feature must push players from games to the canvas and from the canvas to new games.

## Hackathon scope (decided)

- **First games:** 2 native Unity games made by the founder. No third-party game is required for the demo.
- **Publishing route for third-party games (later):** one APK per game, published by AZCADE with the dev's written consent, linked to the Lobby through the SDK and deep links. No HTML5 bundles and no WebView loading remote URLs (Publisher Policy risk). Only after Solana Mobile confirms the model in writing.
- **Canvas:** fully onchain on MagicBlock Ephemeral Rollups, committed to Solana.
- **Season 0 "Canvas War":** 7 days, canvas 128 x 128, 2 to 3 factions, from about 28/12/2026.

## Economy rules (do not change without a decision record)

| Rule | Value |
|---|---|
| Paint | `u64` counter on the player account. Not a token. Not transferable. Never redeemable for USDC. |
| Earning paint | Only from game rounds verified by the server. Never for just opening the app. |
| Daily paint cap | Onchain config `daily_paint_cap`, enforced by the program |
| Spending paint | 1 paint = 1 pixel (default, set per season) |
| Pixel color | The player's faction color (Seasons 0 and 1) |
| Identity | One Seeker = one player via the Seeker Genesis Token (SGT) |
| Project token | None |
| Season Pass | Cosmetic only (frames, effects, badge styles). Never more paint. Planning price: about 3 USDC |
| Season Pass split | 60% dev pool, split by paint each game generated in the season; 40% platform |
| In-game purchases | 90% dev, 10% platform, split at purchase time onchain |
| Cash prizes | None funded by player money. No wagering, no paid chance. |
| Season end | Canvas frozen and archived, factions ranked, contributors get a non-transferable badge with no financial value |
| Sponsors | Not before the hackathon. Post-hackathon hypothesis: protected canvas zones and branded challenges, never selling a faction's win |

## Honest wording for pitch and UI

- Say "One Seeker is one player, which makes bot farming far more expensive". Do not say "bots can't take over": SGT does not prove one device is one person, or that a round result is real.
- Say "onchain canvas" only because every pixel really is written onchain. Never call a hybrid or hashed canvas "onchain".
- Never promise dApp Store approval to a dev before it happens.

## Validation before scaling

Before and during Season 0:

- Interview 5 devs with a playable mobile game and 10 Seeker owners (ask about behavior and past spend, not "do you like the idea")
- Commit 3 faction leaders (Superteam chapters)
- Ask Solana Mobile in writing about third-party publishing, updates and user-generated canvas content
- Test SGT verification on a real Seeker

North Star: weekly verified Seeker players with at least one qualifying round AND one canvas action.

| Metric | Internal threshold |
|---|---|
| Install to first round | ≥ 40% |
| First round to first spray | ≥ 50% |
| D1 retention | ≥ 35% |
| D7 retention | ≥ 15% |
| Players playing ≥ 2 games per week | ≥ 25% |
| p95 visible canvas update | < 1 s |
| Known double-spend or replay bugs | 0 |

These are self-set thresholds, not industry benchmarks. Only real numbers from these tests may go into the pitch.

| Result | Action |
|---|---|
| GO | Retention and cross-game play hit or trend toward thresholds, factions recruit on their own, at least 1 outside dev wants in |
| PIVOT 1 | Canvas is fun but does not send players to other games: standalone community game or event |
| PIVOT 2 | Devs want publishing but the canvas is weak: mobile publisher service |
| NO-GO | No publishing route, fraud not controllable, or low retention after 2 to 3 rounds |

## Out of scope for the hackathon build

- Sponsors on the canvas
- Buying paint with money, tradable paint or any token
- Third-party games before written confirmation from Solana Mobile
- Non-Seeker Android devices, web games
- Marketplace, own chain, desktop launcher, DAO
