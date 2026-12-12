# Onchain contract (`programs/azcade`)

Status: **draft v0**. Source of truth for accounts, seeds and instructions. Change it in the same PR as the program code.

Framework: Anchor 1.0 + MagicBlock `ephemeral-rollups-sdk` (Anchor feature). Cluster: devnet.

## Design rules

- Paint is a `u64` field on `Player`. It is **not** an SPL token and has no transfer instruction.
- All math uses checked operations. No `unwrap()` in program code.
- PDA seeds below are final once deployed. Changing them needs a decision record and a migration plan.
- Accounts written at high frequency (`Player`, `CanvasChunk`, `Faction`) are delegated to the Ephemeral Rollup during an active season.

## Accounts

| Account | Seeds | Fields | Delegated in season |
|---|---|---|---|
| `Config` | `["config"]` | `admin`, `paint_authority`, `usdc_mint`, `treasury`, `platform_pass_bps` (4000), `daily_paint_cap`, `bump` | no |
| `Season` | `["season", season_id: u32 LE]` | `season_id`, `starts_at`, `ends_at`, `status` (Draft, Active, Ended, Settled), `width`, `height`, `chunk_size`, `paint_per_pixel`, `pass_price` (USDC base units), `total_paint_generated`, `bump` | no |
| `Faction` | `["faction", season_id, faction_id: u8]` | `faction_id`, `name` (max 32 bytes), `color` (u32 RGB), `pixels`, `players`, `bump` | yes |
| `Player` | `["player", sgt_mint]` | `sgt_mint`, `wallet`, `season_id`, `faction_id` (255 = none), `paint_balance`, `paint_earned_today`, `day_index` (unix day of last grant), `bump` | yes |
| `CanvasChunk` | `["chunk", season_id, cx: u16 LE, cy: u16 LE]` | `cx`, `cy`, `pixels: [u8; 64*64]` (faction id per pixel, 255 = empty), `bump` | yes |
| `Game` | `["game", game_key]` | `game_key`, `payout_wallet`, `status` (Pending, Live, Paused), `bump` | no |
| `GameSeasonStats` | `["gstats", season_id, game_key]` | `paint_generated`, `claimed`, `bump` | yes (committed at season end) |
| `PassReceipt` | `["pass", season_id, sgt_mint]` | `sgt_mint`, `season_id`, `paid_at`, `bump`. Cosmetic Season Pass ownership | no |
| Season vault | ATA of `Season` PDA for `usdc_mint` | USDC from Season Pass sales | no |

`Player` is keyed by the Seeker Genesis Token mint, so one device is one player even if the user changes wallets. `wallet` can be rotated by `rotate_wallet` (signed by both old wallet and `paint_authority` after a fresh SGT check).

## Instructions

### Admin (`Config.admin`)

| Instruction | Does |
|---|---|
| `initialize(paint_authority, usdc_mint, treasury, platform_pass_bps, daily_paint_cap)` | Creates `Config` |
| `update_config(...)` | Updates config fields. Changing splits or caps also needs a doc update. |
| `create_season(season_id, starts_at, ends_at, width, height, chunk_size, paint_per_pixel, pass_price)` | Creates `Season` and its vault |
| `create_faction(season_id, faction_id, name, color)` | Creates `Faction` |
| `init_chunks(season_id, cx_start, cx_end, cy)` | Creates `CanvasChunk` accounts in batches |
| `register_game(game_key, payout_wallet)` | Creates `Game` |
| `set_game_status(game_key, status)` | Pause or go live |
| `start_season(season_id)` | Sets Active and delegates `Faction` and `CanvasChunk` accounts to the ER validator |
| `end_season(season_id)` | Commits and undelegates all season accounts, sets Ended |
| `moderate_pixels(season_id, pixels: Vec<(u16, u16)>)` | Clears pixels to empty (255) and fixes `Faction.pixels`. For reported content only; every call is logged as an event. Runs on the ER. |
| `settle_season(season_id)` | Moves `platform_pass_bps` of the vault to `treasury`, rest stays as the dev pool. Sets Settled. |

### Player (signed by `Player.wallet`)

| Instruction | Does | Runs on |
|---|---|---|
| `init_player(sgt_mint)` | Creates `Player`. Must be co-signed by `paint_authority` (API verified SGT ownership). | Solana |
| `join_faction(season_id, faction_id)` | Sets `faction_id` once per season, increments `Faction.players`, then delegates `Player` to the ER | Solana |
| `spray_pixels(season_id, pixels: Vec<(u16, u16)>)` | For each pixel: checks bounds, deducts `paint_per_pixel`, writes `faction_id`, updates `Faction.pixels` for old and new owner. Max 32 pixels per tx. | ER |
| `buy_season_pass(season_id)` | Transfers `pass_price` USDC to the season vault and creates `PassReceipt`. Cosmetic only, never touches paint. | Solana (`PassReceipt` is never delegated) |
| `rotate_wallet(new_wallet)` | Moves the player to a new wallet. Co-signed by `paint_authority`. | Solana |

### Paint authority (`Config.paint_authority`, held by the API)

| Instruction | Does | Runs on |
|---|---|---|
| `grant_paint(amount, game_key)` | Resets `paint_earned_today` if the unix day changed, clamps `amount` to `daily_paint_cap - paint_earned_today`, adds to `paint_balance`, adds the granted amount to `GameSeasonStats.paint_generated` and `Season.total_paint_generated` | ER for `Player`, stats recorded on Solana at commit (see open question 1) |

### Devs

| Instruction | Does |
|---|---|
| `claim_dev_payout(season_id, game_key)` | After Settled: pays `dev_pool * paint_generated / total_paint_generated` USDC to `Game.payout_wallet`. Sets `claimed`. |

## Errors

`Unauthorized`, `SeasonNotActive`, `SeasonNotEnded`, `AlreadyInFaction`, `NoFaction`, `InsufficientPaint`, `PixelOutOfBounds`, `TooManyPixels`, `DailyCapReached`, `GameNotLive`, `AlreadyClaimed`, `MathOverflow`, `InvalidSplit`.

## Events

`PaintGranted { sgt_mint, game_key, amount }`, `PixelsModerated { season_id, count }`, `PixelsSprayed { sgt_mint, faction_id, count }`, `SeasonPassBought { sgt_mint, season_id }`, `SeasonSettled { season_id, dev_pool, platform }`, `DevPaid { game_key, amount }`.

## Resolved defaults (decision 0002)

1. `GameSeasonStats` and `Season.total_paint_generated` are delegated to the ER during the season and committed at season end, so grants stay inside the ER.
2. Season Pass ownership lives in a separate, never-delegated `PassReceipt` PDA, so payment stays on Solana while `Player` is delegated.
3. Season 0 canvas is 128 x 128 (4 chunks of 64 x 64). Confirm rent cost on devnet before creating larger canvases.
