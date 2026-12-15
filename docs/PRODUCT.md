# Product

**AZCADE: Many games. One world.** A community-powered mobile game publisher for Solana Mobile (Seeker). The player app is **Azcade Lobby**.

Full strategy, competitor research and reasoning: see `docs/STRATEGY.md`.

## One-line pitch

Azcade Lobby is a game store for Seeker. Indie and vibe-coded mobile games get published on the Solana dApp Store through AZCADE. Every verified round and every achievement in those games earns paint. Players spray that paint on one live onchain world map canvas that everyone shares, so the canvas also sends players back to the store.

The narrow difference from existing products: paint comes from verified play in indie games, which turns the canvas into a distribution channel. Do not claim "first onchain canvas" or "first pixel war": those exist.

## Who it is for

| User | What they get |
|---|---|
| Player (Seeker owner) | A game store, one account across many games, paint earned by playing, a place on the shared world map, a rank and a badge at season end |
| Game dev (builder) | A builder web portal with the agent skill, the MCP server and the Unity SDK. They submit a game, AZCADE reviews it and publishes their Android game (APK) on the Solana dApp Store. They keep ownership, get full credit and are paid in USDC |
| Community | A group (for example a Superteam chapter) that rallies its members to draw together. No onchain team and no team score |

## Core loop

1. Discover a game in the Azcade Lobby store.
2. Play a round. The server verifies the result. Unlock achievements.
3. Earn paint (a non-transferable token in the wallet), up to a daily cap.
4. Spray paint on the world map canvas in any of the 32 palette colors. Later sprays overwrite.
5. Share a canvas moment, pull friends in to draw together and climb the ranks.
6. Come back, try another game to earn more paint.

The store is the front door and the canvas is a secondary tab (decision 0007). Paint is what makes AZCADE more than a game list, so every feature should still lead from games to the canvas and from the canvas back to new games.

## APK catalog pilot before Season integration

Zah selected Android/Unity APKs and AZCADE catalog first, with work starting immediately and no fixed pilot deadline. [Decision 0009](decisions/0009-apk-catalog-pilot.md) records the proposed delivery and activation boundaries. This is the next MVP target, not a claim that a working MVP has shipped. The existing portal is a mock; real submission and catalog publication require the backend contract and implementation tracked in [#90](https://github.com/doandanh-zah/azcade/issues/90).

- **Stage 1:** builder ownership, private APK submission, immutable artifact revisions, feedback and resubmission, review, publication of the exact approved revision in the AZCADE catalog, and withdrawal with history retained. A new draft or review must preserve a previous live revision until a replacement is published or it is explicitly withdrawn.
- **Separate outcomes:** internal approval means approved awaiting publication. Publishing can remain pending or fail. Live on AZCADE means catalog publication only. Rejection and withdrawal have explicit reasons/status. None establishes Solana dApp Store approval, SDK verification or reward eligibility.
- **Permissions before activation:** APK/catalog-first scope does not authorize arbitrary execution, public APK downloads or third-party publishing through AZCADE's dApp Store account. Builder ownership and applicable written consent must be verified. The existing written Solana Mobile confirmation requirement below remains in force for third-party games; any different distribution route needs an explicit approved policy before enabling it. Private preparation and review can proceed while those conditions are unresolved.
- **Stage 1 contract prerequisites:** backend owns builder identity and authorization independent of player SGT, artifact storage/validation/retention, publication audit and exact player launch metadata. Provider, file limits and distribution/launch policy remain `[TBD: reviewed API contract]`. No invented commands, upload URLs or store approvals.
- **Stage 2:** verified gameplay, Unity SDK evidence, Paint and the shared canvas remain separate integration work, subject to program/backend contracts and devnet/Seeker acceptance. Keep real transactions disabled until validated. Reward-eligible games need their season stats created while the season is Pending; freeze that roster before activation. Catalog membership does not grant rewards.

The pilot adds no payment or Paint dependency. It does not change economics, declare a gate passed or reset the existing Season dates. The scope below describes the Season demo and later publishing route, rather than a requirement to finish onchain integration before preparing the catalog pilot.

## Season demo and publishing scope

- **First games:** 2 native Unity games made by the founder. No third-party game is required for the demo.
- **Publishing route for third-party games (later):** one APK per game, published by AZCADE with the dev's written consent, linked to the Lobby through the SDK and deep links. No HTML5 bundles and no WebView loading remote URLs (Publisher Policy risk). Only after Solana Mobile confirms the model in writing.
- **App:** a game store that follows Apple Games patterns (structure and flow only, `AGENTS.md` 1.5): Home, Library, Canvas, Search, game detail and a Profile sheet. Screens live in Figma and `docs/DESIGN.md`.
- **Builder web portal (desktop):** shows the agent skill, the MCP server and the Unity SDK. Shipping a game is submit and review, never instant deploy. Commands, package names and URLs are `[TBD]` until the backend owns them.
- **Canvas** uses one shared world map with a pixel grid on a geographic grid, over our own vector map style. The merged [ONCHAIN v3 proposal](ONCHAIN.md) targets sponsored Solana transactions for Season 0, with Paint burns and same-chunk pixel writes in one atomic transaction. A chunk opens inline on its first spray. Solana snapshots and subscriptions supply live reads. Map provider, production grid approval, chunk costs and measured confirmation latency remain `[TBD]`.
- **Season 0:** 7 days, one shared canvas, no factions. Start date: from about 28/12/2026, may move once the Gate 1 date is set (decision 0007).
- **Device games:** opt in only. The app can list games installed on the phone; the list stays on the device and is never uploaded. Device games never earn paint.

### Season 0 integration status

[Decision 0008](decisions/0008-paint-token-and-canvas-onchain.md) is merged but still marked proposed. It replaces the earlier ER execution direction for the proposed Season 0 path. It does not establish a deployed program, validated wallet behavior or permission to activate real transactions. Keep real execution disabled until the decision status is resolved, the owning lanes align their contracts and environment guidance, and the required devnet and Seeker checks pass. There is no automatic ER fallback or cross-ledger burn and later pixel write. See the [frontend integration checklist](frontend-integration.md).

The proposal keeps Paint in the verified wallet's Token-2022 associated token account, whose confirmed amount supplies the displayed balance. It binds one wallet per SGT and one SGT per wallet, with no Season 0 wallet rotation or recovery by reassignment. This restriction must be disclosed and approved before real onboarding. An external wallet burn grants no pixels or ranking credit and never restores daily allowance.

The API's `paint_authority` would sponsor player network fees, onboarding and ATA rent, and first-use chunk rent. Sponsorship is subject to available budget and validation, and never pays the game price. Each chunk confirms independently, so a multi-chunk spray can remain pending or finish with partial success. A failed transaction can still cost the sponsor a network fee. These operational costs are separate from the commercial sponsors described below.

## Economy rules (do not change without a decision record)

| Rule | Value |
|---|---|
| Paint | Token-2022 mint with the NonTransferable extension, shown in the player's wallet. Earning mints it, spraying burns it. Cannot be sold, transferred or bridged. Never redeemable for USDC or anything else. Any future transferability or value needs its own decision record |
| Earning paint | Only from game rounds verified by the server and from achievements in AZCADE SDK games. Never for just opening the app. Never from device games |
| Achievement paint | Set per achievement in AZCADE config, never by the game developer. Amounts `[TBD]`. Counts toward the daily cap, not toward the Season Pass dev pool |
| Daily paint cap | Onchain config `daily_paint_cap`, enforced by the program at mint. Covers round and achievement paint together. At the cap, an achievement still unlocks but gives no paint that day |
| Spending paint | 1 paint = 1 pixel (default, set per season) |
| Pixel color | Any of the 32 palette colors. A later spray overwrites |
| Ranking | Players ranked by pixels sprayed in the season |
| Identity | One Seeker = one player via the Seeker Genesis Token (SGT) |
| Project token | No tradable project token and no other fungible token. Paint is the only project token, and it is non-transferable |
| Season Pass | Cosmetic only (frames, effects, badge styles). Never more paint. Planning price: about 3 USDC |
| Season Pass split | 60% dev pool, split by paint each game generated from verified rounds in the season (achievement paint does not count); 40% platform |
| In-game purchases | 90% dev, 10% platform, split at purchase time onchain |
| Paid games | Price in `[TBD: USDC or SOL]`, shown with the wallet balance (SOL, USDC, Paint). Uses the in-game purchase split: 90% dev, 10% platform, from config. Paint is shown as a balance only, never bought or sold |
| Cash prizes | None funded by player money. No wagering, no paid chance. |
| Season end | Canvas frozen and archived, players ranked by pixels sprayed, contributors get a non-transferable badge with no financial value |
| Sponsors | Not before the hackathon. Post-hackathon hypothesis: protected canvas zones and branded challenges, never selling a win |

## Honest wording for pitch and UI

- Say "One Seeker is one player, which makes bot farming far more expensive". Do not say "bots can't take over": SGT does not prove one device is one person, or that a round result is real.
- Say "onchain canvas" only because every pixel really is written onchain. Never call a hybrid or hashed canvas "onchain".
- Never promise dApp Store approval to a dev before it happens.

## Validation before scaling

Before and during Season 0:

- Interview 5 devs with a playable mobile game and 10 Seeker owners (ask about behavior and past spend, not "do you like the idea")
- Line up 3 community partners (for example Superteam chapters) to rally players in Season 0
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
| GO | Retention and cross-game play hit or trend toward thresholds, communities rally players on their own, at least 1 outside dev wants in |
| PIVOT 1 | Canvas is fun but does not send players to other games: standalone community game or event |
| PIVOT 2 | Devs want publishing but the canvas is weak: mobile publisher service |
| NO-GO | No publishing route, fraud not controllable, or low retention after 2 to 3 rounds |

## Out of scope for the hackathon build

- Sponsors on the canvas
- Buying paint with money, tradable paint or any tradable token
- Third-party game activation before written confirmation from Solana Mobile (private pilot preparation and review are described above)
- Non-Seeker Android devices, web games
- Marketplace, own chain, desktop launcher, DAO
