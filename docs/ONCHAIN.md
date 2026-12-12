# Onchain contract (`programs/azcade`)

Status: **draft v1** (decision 0003). Source of truth for accounts, seeds and instructions. Change it in the same PR as the program code.

Framework: Anchor 1.0 + MagicBlock `ephemeral-rollups-sdk` (Anchor feature). Cluster: devnet.

## Design rules

- Paint is a `u64` field on `Player`. It is **not** an SPL token and has no transfer instruction.
- All math uses checked operations. No `unwrap()` in program code.
- PDA seeds below are final once deployed. Changing them needs a decision record and a migration plan.
- Accounts written at high frequency (`SeasonState`, `Player`, `Faction`, `CanvasChunk`, `GameSeasonStats`) are delegated to the Ephemeral Rollup (ER) during a season.
- While an account is delegated, its owner on Solana is the MagicBlock Delegation Program, so our program cannot load it on Solana. Instructions that run on Solana must never need a delegated account, and instructions that run on the ER only write delegated accounts.
- ER instructions read their season parameters from `SeasonState`, not from `Config` or `Season`, so they do not depend on reading non-delegated accounts inside the ER (not documented by MagicBlock, to be tested in Step 3).
- `SeasonState` is the gate for every ER instruction: it must be delegated, `status` must be Active, and the clock must be before `ends_at`. On Solana the same instructions fail because `SeasonState` is owned by the Delegation Program (during the season) or is not Active (before and after).

## Accounts

| Account | Seeds | Fields | Delegated in season |
|---|---|---|---|
| `Config` | `["config"]` | `admin`, `paint_authority`, `usdc_mint`, `treasury`, `platform_pass_bps` (4000), `daily_paint_cap`, `bump` | no |
| `Season` | `["season", season_id: u32 LE]` | `season_id`, `starts_at`, `ends_at`, `status` (Draft, Ended, Settled), `width`, `height`, `chunk_size`, `paint_per_pixel`, `pass_price` (USDC base units), `total_paint_generated` (copied from `SeasonState` at `end_season`), `bump` | never |
| `SeasonState` | `["season_state", season_id: u32 LE]` | `season_id`, `status` (Pending, Active, Ended), `starts_at`, `ends_at`, `width`, `height`, `chunk_size`, `paint_per_pixel`, `daily_paint_cap`, `paint_authority`, `moderator` (= `Config.admin`), `total_paint_generated`, `bump`. Values copied from `Season` and `Config` by `create_season` | yes |
| `Faction` | `["faction", season_id, faction_id: u8]` | `faction_id`, `name` (max 32 bytes), `color` (u32 RGB), `pixels`, `players`, `bump` | yes |
| `Player` | `["player", sgt_mint]` | `sgt_mint`, `wallet`, `season_id`, `faction_id` (255 = none), `paint_balance`, `paint_earned_today`, `day_index` (unix day of last grant), `bump` | yes, from `delegate_player` until `end_season` |
| `CanvasChunk` | `["chunk", season_id, cx: u16 LE, cy: u16 LE]` | `cx`, `cy`, `pixels: [u8; 64*64]` (faction id per pixel, 255 = empty), `bump` | yes |
| `Game` | `["game", game_key]` | `game_key`, `payout_wallet`, `status` (Pending, Live, Paused), `bump` | never |
| `GameSeasonStats` | `["gstats", season_id, game_key]` | `paint_generated`, `claimed`, `bump` | yes |
| `PassReceipt` | `["pass", season_id, sgt_mint]` | `sgt_mint`, `season_id`, `paid_at`, `bump`. Cosmetic Season Pass ownership | never |
| Season vault | ATA of `Season` PDA for `usdc_mint` | USDC from Season Pass sales | never |

`Player` is keyed by the Seeker Genesis Token mint, so one device is one player even if the user changes wallets. `wallet` can be rotated by `rotate_wallet` (Season 1).

## Season lifecycle

1. Solana: `create_season` (creates `Season`, `SeasonState` with status Pending, and the vault), `create_faction`, `init_chunks`, `create_game_stats` for each live game.
2. Solana: `delegate_season_accounts` in batches until `SeasonState`, every `Faction`, `CanvasChunk` and `GameSeasonStats` of the season is delegated to the ER validator (`ER_VALIDATOR`).
3. ER: `start_season` sets `SeasonState.status = Active`.
4. During the season: players are created and delegated (`init_player` + `delegate_player`), then `join_faction`, `grant_paint`, `spray_pixels`, `moderate_pixels` run on the ER. Commits to Solana are scheduled by the program (`commit_season_accounts`); validators do not commit on a timer. Cadence and fee payer: decided in Step 3.
5. ER: `close_season` sets `SeasonState.status = Ended` and schedules commit and undelegate for season accounts and players, in batches.
6. Solana: `end_season` (after every account is back on Solana) copies `total_paint_generated` into `Season` and sets `Season.status = Ended`.

## Instructions

Column "S0" marks what ships for Season 0 (decision 0003). The rest ships in Season 1.

### Admin (`Config.admin`, or `SeasonState.moderator` on the ER)

| Instruction | Does | Runs on | S0 |
|---|---|---|---|
| `initialize(paint_authority, usdc_mint, treasury, platform_pass_bps, daily_paint_cap)` | Creates `Config` | Solana | yes |
| `update_config(...)` | Updates config fields. Changing splits or caps also needs a doc update. Never changes a season that already exists | Solana | no |
| `create_season(season_id, starts_at, ends_at, width, height, chunk_size, paint_per_pixel, pass_price)` | Creates `Season`, `SeasonState` (Pending, values copied from `Season` and `Config`) and the vault | Solana | yes |
| `create_faction(season_id, faction_id, name, color)` | Creates `Faction` | Solana | yes |
| `init_chunks(season_id, cx_start, cx_end, cy)` | Creates `CanvasChunk` accounts in batches, all pixels 255 | Solana | yes |
| `register_game(game_key, payout_wallet)` | Creates `Game` with status Live | Solana | yes |
| `create_game_stats(season_id, game_key)` | Creates `GameSeasonStats` for a Live game. Only while `SeasonState` is Pending | Solana | yes |
| `set_game_status(game_key, status)` | Pause or go live | Solana | no |
| `delegate_season_accounts(season_id, ...)` | Delegates a batch of season accounts to the ER validator. Batch size set at implementation (transaction size limit) | Solana | yes |
| `start_season(season_id)` | Requires `now >= starts_at`. Sets `SeasonState.status = Active`. Called only after `delegate_season_accounts` finished (checked by the admin script); an account left undelegated cannot be written by ER instructions, so mistakes fail closed | ER | yes |
| `commit_season_accounts(season_id, ...)` | Schedules a commit of a batch of season accounts to Solana, without undelegating | ER | yes |
| `moderate_pixels(season_id, pixels: Vec<(u16, u16)>)` | Clears pixels to empty (255) and fixes `Faction.pixels`. For reported content only; every call emits an event | ER | yes |
| `close_season(season_id, ...)` | Sets `SeasonState.status = Ended` (first call), then schedules commit and undelegate for a batch of season accounts and players. `SeasonState` goes in the last batch, because later batches need it on the ER | ER | yes |
| `end_season(season_id)` | After `close_season` finished: requires `SeasonState` back on Solana with status Ended, copies `total_paint_generated` to `Season`, sets `Season.status = Ended` | Solana | yes |
| `settle_season(season_id)` | Moves `platform_pass_bps` of the vault to `treasury`, rest stays as the dev pool. Sets Settled | Solana | no |

### Player (signed by `Player.wallet`)

| Instruction | Does | Runs on | S0 |
|---|---|---|---|
| `init_player(sgt_mint)` | Creates `Player` (faction 255). Must be co-signed by `paint_authority` (API verified SGT ownership) | Solana | yes |
| `delegate_player()` | Delegates `Player` to the ER validator. Sent in the same transaction as `init_player`, or alone when a returning player starts a new season | Solana | yes |
| `join_faction(season_id, faction_id)` | Requires `SeasonState` Active. If `Player.season_id` differs, resets `faction_id` for the new season. Sets `faction_id` once per season and increments `Faction.players` | ER | yes |
| `spray_pixels(season_id, pixels: Vec<(u16, u16)>)` | Requires `SeasonState` Active and a faction. For each pixel: checks bounds, deducts `paint_per_pixel`, writes `faction_id`, updates `Faction.pixels` for old and new owner. Max 32 pixels per tx | ER | yes |
| `buy_season_pass(season_id)` | Requires `Season.status` Draft (season not ended) and `now < ends_at`. Transfers `pass_price` USDC to the season vault and creates `PassReceipt`. Cosmetic only, never touches paint. Never reads `Player` | Solana | yes (no app UI) |
| `rotate_wallet(new_wallet)` | Moves the player to a new wallet. Co-signed by `paint_authority` | Solana, player undelegated | no |

### Paint authority (`SeasonState.paint_authority`, held by the API)

| Instruction | Does | Runs on | S0 |
|---|---|---|---|
| `grant_paint(amount, game_key)` | Requires `SeasonState` Active. Resets `paint_earned_today` if the unix day changed, clamps `amount` to `daily_paint_cap - paint_earned_today`, adds to `paint_balance`, adds the granted amount to `GameSeasonStats.paint_generated` and `SeasonState.total_paint_generated`. Fails with `DailyCapReached` when the clamp is 0 | ER | yes |

### Devs

| Instruction | Does | S0 |
|---|---|---|
| `claim_dev_payout(season_id, game_key)` | After Settled: pays `dev_pool * paint_generated / total_paint_generated` USDC to `Game.payout_wallet`. Sets `claimed` | no |

## Errors

`Unauthorized`, `SeasonNotActive`, `SeasonNotEnded`, `SeasonNotPending`, `AlreadyInFaction`, `NoFaction`, `InsufficientPaint`, `PixelOutOfBounds`, `TooManyPixels`, `DailyCapReached`, `GameNotLive`, `AlreadyClaimed`, `MathOverflow`, `InvalidSplit`.

## Events

`PaintGranted { sgt_mint, game_key, amount }`, `PixelsModerated { season_id, count }`, `PixelsSprayed { sgt_mint, faction_id, count }`, `SeasonPassBought { sgt_mint, season_id }`, `SeasonSettled { season_id, dev_pool, platform }`, `DevPaid { game_key, amount }`.

## Resolved defaults

1. `Season` is never delegated. Live season data lives in the delegated `SeasonState` (decision 0003, replaces 0002 item 1).
2. Season Pass ownership lives in a separate, never-delegated `PassReceipt` PDA, so payment stays on Solana while `Player` is delegated (decision 0002).
3. Season 0 canvas is 128 x 128 (4 chunks of 64 x 64). Confirm rent cost on devnet before creating larger canvases (decision 0002).

## Open questions for Step 3 (test on devnet, then update this file)

1. Can an ER transaction read a non-delegated account? If yes, `SeasonState` may stop copying `Config` fields.
2. Commit cadence for `CanvasChunk` during the season, and the fee payer setup (MagicBlock accepts only commits 1 to 10 without a delegated fee payer, per its fees page).
3. Delegation cost per player (`delegate_player` is one delegation session each): `[TBD: real number]`.
4. Can `init_player` and `delegate_player` run in one transaction, as planned above?
