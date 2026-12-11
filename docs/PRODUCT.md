# Product

**JetPaint: launch, play and spray the world.** The game hub for Solana Mobile (Seeker).

## One-line pitch

Indie and vibe-coded mobile games get published on the Solana dApp Store through JetPaint. Every win in any of those games earns paint. Players spray that paint on one live onchain canvas for their faction.

## Who it is for

| User | What they get |
|---|---|
| Game dev | We publish their Android game (APK) to the Solana dApp Store, integrate the SDK, and pay them in USDC. They keep ownership and full credit. |
| Player | One account across many games, paint earned by playing, a faction to fight for on a shared canvas. |
| Faction | A community (first factions are Superteam chapters) that holds territory on the canvas during a season. |

## Core loop

1. Player opens JetPaint on a Seeker and signs in with their wallet. The Seeker Genesis Token (SGT) proves one device = one player.
2. Player joins a faction for the season.
3. Player plays any game in the hub. A verified win or completed session earns paint, up to a daily cap.
4. Player sprays paint on the canvas. Each pixel costs paint and is colored for their faction. Updates are live for everyone.
5. Season ends: the canvas is frozen, factions get results, players get a badge, devs get paid from the Season Pass pool by how much paint their games generated.

## Publisher model

- JetPaint acts as **publisher**: devs send the APK, we review it, integrate the SDK, and publish under the JetPaint publisher account on the Solana dApp Store.
- **Devs are always credited**: listing text says "Made by <Dev> · Published by JetPaint", every game has a dev profile page, and payouts go to the dev wallet onchain.
- Contract basics: the dev keeps ownership of the game and can leave at any time.

## Economy rules (do not change without a decision record)

| Rule | Value |
|---|---|
| Paint | `u64` counter on the player account. Not a token. Not transferable. |
| Earning paint | Only from verified game sessions reported through the SDK and API |
| Daily paint cap | Set in onchain config (`daily_paint_cap`), enforced onchain |
| Spending paint | 1 paint = 1 pixel (default, set per season) |
| Project token | None |
| Season Pass | Cosmetic only (frames, colors, badge styles). Never more paint. |
| Season Pass price | Set per season in config. Planning assumption: 3 USDC |
| Season Pass split | 60% dev pool (split by paint generated per game), 40% platform |
| In-game purchases | 90% dev, 10% platform, split at purchase time |
| Cash prizes | None funded by player money |
| End-of-season reward | Non-transferable badge (compressed NFT under the hood, called "badge" in the UI) |

## Out of scope for the hackathon build

- Sponsors on the canvas (planned after the hackathon)
- Buying paint with money
- Tradable paint or any token
- Non-Seeker Android devices
- Web games (games are native Android apps)

## Validation plan before scaling

"Canvas War" weekend: 2 to 3 Superteam chapters as factions, 2 simple games. Measure:

- number of players who sprayed at least once
- day-2 return rate
- whether chapters recruit players on their own

Only real numbers from this test may go into the pitch deck.
