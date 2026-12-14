# 0007: Store first, no factions, world map canvas, Paint token, achievements

Status: proposed (needs "Approved by Zah")
Date: 2026-12-14

## Context

On 13 and 14/12/2026 the maintainer reviewed the Figma work for Gate 1 (issues #45, #46 and #47) and changed the product direction. The decisions were posted on the frontend epic (#6, comments 7677299834, 7680356202, 7687154801, 7687193828) and on #45, #46 and #47. Figma v4.1 already follows them.

The repo docs still describe the old product: factions that hold territory, a 128 x 128 canvas colored by faction, the canvas as the center of the app, and "Paint is not a token" as a hard rule in `AGENTS.md` 1.3. Several of these are economy rules, so they can only change through a decision record approved by the maintainer.

## Decision

### 1. No factions

- There is one shared canvas per season. Any player sprays any of the 32 palette colors on any pixel. A later spray overwrites an earlier one.
- There are no factions: no Pick your faction screen, no `Faction` accounts, no `join_faction`, no territory view, no team score.
- Players are ranked by pixels sprayed in the season (a counter per player). "Pixels held right now" is not in Season 0, because it would need an owner stored per pixel.
- Pixel info shows position and color. "Last sprayed by" comes from spray events indexed offchain (`[TBD: API]`), not from storage per pixel.
- Season end is unchanged apart from factions: the canvas is frozen and archived, players are ranked, and contributors get a non-transferable badge with no financial value.
- Communities (for example Superteam chapters) can still rally their members, but there is no onchain team. Community events can be added later without onchain teams.

This replaces the faction parts of decisions 0002 and 0003, and item 5 of decision 0005 (faction accounts in `remaining_accounts`).

### 2. The canvas is a world map

- The canvas is a pixel grid laid over a geographic grid, drawn on top of our own vector map style.
- Map provider: `[TBD]`. Proposed: MapLibre with self-hosted Protomaps vector tiles, fallback MapTiler. Adding any of them is a new dependency and needs approval (`AGENTS.md` 2.5). Whatever provider is chosen, its required credit is shown.
- Grid size, chunk size and zoom levels: `[TBD: contract lane]`.
- A canvas chunk is opened the first time someone sprays in that area. At build time the contract lane tests rent cost per chunk, who pays the rent (player or sponsor), latency of the first spray in a new chunk, and limits on chunk spam. Numbers: `[TBD]`.

This replaces the Season 0 canvas size of 128 x 128 (decision 0002, default 3).

### 3. Store first

- The mobile app (Azcade Lobby) is a game store that follows Apple Games patterns (structure and flow only, never Apple artwork, icons, fonts or exact visuals, `AGENTS.md` 1.5). The canvas is a secondary tab.
- Launch flow: Connect wallet, Sign in, Verify Seeker, Home. No faction step.
- Main areas: Home, Library, Canvas and Search, plus a Profile sheet. Game detail is in Gate 1 scope, because a store needs it. Screens and components are defined in Figma and `docs/DESIGN.md` (frontend lane).
- A desktop **builder web portal** shows the agent skill, the MCP server and the Unity SDK, so builders can ship games to AZCADE. Shipping means submit and review, not instant deploy, because third-party publishing stays review based (`docs/PRODUCT.md`). Every command, package name and URL is `[TBD]` until the backend lane owns them.

### 4. Paint is a non-transferable token

- Paint is a Token-2022 mint with the NonTransferable extension. It shows in the player's wallet. It cannot be sold, transferred or bridged.
- Earning paint mints it. Spraying burns it.
- The daily paint cap stays enforced onchain, at mint.
- Paint is never redeemable for USDC or anything else. Any future transferability or value (a transferable token or a conversion) needs its own decision record.

`AGENTS.md` 1.3 changes:

- "Paint is not a token" becomes "Paint is a non-transferable token", with the rules above.
- "No project token" is clarified: still no tradable project token and no other fungible token, no points-to-token conversion, no airdrop of a tradable token. Paint is the only project token, and it is non-transferable.

### 5. Achievements reward paint

- Achievements come from games that use the AZCADE SDK.
- The paint per achievement is set in AZCADE config, not by the game developer, so a game cannot inflate paint. Amounts: `[TBD]`.
- Achievement paint counts toward the same onchain daily cap as round paint. Once the cap is reached, the achievement still unlocks but gives no paint that day.
- Achievement paint does **not** count toward a game's share of the Season Pass dev pool. Only paint from verified rounds counts there, as before. This stops a game from growing its pool share through achievements.

### 6. Device games

- The app can list games installed on the phone. This is opt in, off by default, with a matching toggle in Settings.
- The list stays on the device and is never uploaded. The app reads only which apps are installed, never data inside them.
- Device games never earn paint.

### 7. Paid games

- Some games cost money. The price is shown together with the wallet balance (SOL, USDC and Paint). Paint is shown as a balance only, with no buy or sell action.
- Currency: `[TBD: USDC or SOL]`.
- A paid game purchase uses the existing in-game purchase split: 90% dev, 10% platform, from config. These numbers do not change.

### 8. Unchanged

- One Seeker = one player (keyed by the Seeker Genesis Token mint).
- Season Pass is cosmetic only.
- No cash prizes funded by player money. No wagering, no pots, no paid chance.
- Revenue splits: Season Pass 60% dev pool, 40% platform; in-game purchases 90% dev, 10% platform.

### 9. Gate 1 has no hard date

Gate 1 keeps its full scope (the store flow on a real Seeker with mock data, Settings, and a read-only map canvas). 19/12/2026 is no longer a hard target. A new date is set after app code starts.

Design pointers (owned by the frontend lane in `docs/DESIGN.md`, not by this record): the UI uses one dark theme, and small buttons sit on the right.

## Options considered

- **Keep factions:** rejected by the maintainer. The goal is one canvas that every player fights over by drawing on it, not team territory. It also removes the faction `dup` problem from decision 0005.
- **Rank by pixels held now:** needs an owner per pixel (about 2 to 3 times the chunk storage). Not in Season 0.
- **Keep the canvas as the hero of the app:** rejected. The maintainer wants a game store first, with paint and the canvas as the reason to come back.
- **Keep Paint as a `u64` counter:** simpler onchain, but players cannot see it in their wallet. The maintainer chose a wallet token that still cannot move.
- **Let game developers set achievement paint:** rejected. A game could inflate paint.
- **A separate daily cap for achievements:** rejected. One cap limits farming and is simpler to explain.
- **OpenStreetMap raster tiles as the map look:** rejected for the design. Our own vector style keeps player pixels as the only loud color.

## Consequences

- **Contract (#4) updates `docs/ONCHAIN.md`:** remove `Faction`, `create_faction`, `join_faction` and the faction fields; pixels store a palette index; `spray_pixels` takes a color per pixel and burns Paint; `Player` gains pixels sprayed this season; a Paint mint (Token-2022, NonTransferable) with `grant_paint` minting under the daily cap; an achievement paint grant under the same cap that is kept out of `GameSeasonStats.paint_generated` (or its equivalent), so it never counts for the dev pool; world map grid and chunk opening on first spray. Open questions for the contract lane, all `[TBD]` until tested on devnet:
  - How Token-2022 mint and burn work with accounts delegated to the Ephemeral Rollup, and where spray burns run.
  - Who owns the Paint token account, given that `Player` is keyed by the SGT mint and `rotate_wallet` can change the wallet, while a non-transferable token cannot follow it.
  - Chunk rent, payer, first spray latency and spam limits.
- **Backend (#5) updates `docs/API.md`:** remove faction routes; player leaderboard by pixels sprayed; pixel info with "last sprayed by" from indexed events; Paint balance read from the token; achievement routes in the SDK flow with paint from config; game store data (game detail, library, search, categories, paid game price); builder routes for the MCP server, the agent skill and submissions.
- **Frontend (#6):** `docs/DESIGN.md` and `docs/design/tokens.json` follow Figma v4.1 (#49). The builder web portal (`apps/web`) is a new frontend surface; its Figma is #44.
- Device game listing needs Android package visibility access. The exact permission and whether the Solana dApp Store accepts it: `[TBD]`, checked before it is built.
- Map tiles, the map library and a Token-2022 client library are new dependencies that need approval.
- Gate 2, Integration and Season 0 dates are re-planned once the Gate 1 date is set.
- Seeds and account layouts change before the first devnet deploy with real players, so no migration is needed.
