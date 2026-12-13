# Onchain contract (`programs/azcade`)

Status: **draft v2** (decisions 0003, 0005). Source of truth for accounts, seeds and instructions. Change it in the same PR as the program code.

Framework: Anchor 1.0.2 + MagicBlock `ephemeral-rollups-sdk` 0.18.2 (`anchor` feature). Cluster: devnet, ER region Asia (decision 0005).

## Design rules

- Paint is a `u64` field on `Player`. It is **not** an SPL token and has no transfer instruction.
- All math uses checked operations. No `unwrap()` in program code.
- PDA seeds below are final once deployed. Changing them needs a decision record and a migration plan.
- Accounts written at high frequency (`SeasonState`, `Player`, `Faction`, `CanvasChunk`, `GameSeasonStats`) are delegated to the Ephemeral Rollup (ER) during a season.
- While an account is delegated, its owner on Solana is the MagicBlock Delegation Program, so our program cannot load it on Solana. Instructions that run on Solana must never need a delegated account, and instructions that run on the ER only write delegated accounts.
- ER instructions read their season parameters from `SeasonState`, not from `Config` or `Season`. The MagicBlock FAQ says every Solana account is readable on the ER, but a non-delegated account seen from the ER is a clone that may be stale, so Season 0 does not depend on it.
- `SeasonState` is the gate for every ER instruction except `start_season` and `close_season`: it must be delegated, `status` must be Active, and the clock must be before `ends_at`. `start_season` requires `status` Pending and `now >= starts_at`. If it runs after `ends_at`, every other ER instruction still fails on the `ends_at` check and `close_season` can run, so a late start never leaves the season stuck. `close_season` requires `now >= ends_at` and `status` Active on the first call (which sets Ended), then `status` Ended for later batches. During the season, ER instructions sent to Solana fail because `SeasonState` is owned by the Delegation Program. Before delegation, the admin-only `start_season` could run on Solana; the admin script must send it to the ER only after `getDelegationStatus` reports every season account delegated. A start sent to Solana by mistake does not fail closed for a returning player whose `Player` is not delegated yet, so this check is required.
- `CanvasChunk` is a zero-copy account (`AccountLoader`), because a 4,096 byte array does not fit Anchor's stack limit for `Account<T>`.
- Accounts with the `del` attribute in delegation instructions are `UncheckedAccount`, as the SDK requires. The handler checks their PDA seeds.
- Every delegated account must stay under 10,240 bytes (MagicBlock commit limit).
- Replay protection for `grant_paint` is offchain (single-use API session). The program relies on the runtime rejecting a duplicate transaction signature.

## Accounts

| Account | Seeds | Fields | Delegated in season |
|---|---|---|---|
| `Config` | `["config"]` | `admin`, `paint_authority`, `usdc_mint`, `treasury`, `platform_pass_bps` (4000), `daily_paint_cap`, `bump` | no |
| `Season` | `["season", season_id: u32 LE]` | `season_id`, `starts_at`, `ends_at`, `status` (Draft, Ended, Settled), `width`, `height`, `chunk_size`, `paint_per_pixel`, `pass_price` (USDC base units), `total_paint_generated` (copied from `SeasonState` at `end_season`), `bump` | never |
| `SeasonState` | `["season_state", season_id: u32 LE]` | `season_id`, `status` (Pending, Active, Ended), `starts_at`, `ends_at`, `width`, `height`, `chunk_size`, `paint_per_pixel`, `daily_paint_cap`, `paint_authority`, `moderator` (= `Config.admin`), `total_paint_generated`, `faction_count` (u8, set by `create_faction`), `commits_done` (u8), `bump`. Values copied from `Season` and `Config` by `create_season` | yes |
| `Faction` | `["faction", season_id, faction_id: u8]` | `faction_id`, `name` (max 32 bytes), `color` (u32 RGB), `pixels`, `players`, `bump` | yes |
| `Player` | `["player", sgt_mint]` | `sgt_mint`, `wallet`, `season_id`, `faction_id` (255 = none), `paint_balance`, `paint_earned_today`, `day_index` (unix day of last grant), `bump` | yes, from `delegate_player` until `end_season` |
| `CanvasChunk` | `["chunk", season_id, cx: u16 LE, cy: u16 LE]` | **Zero-copy.** The explicit `_padding` byte keeps the struct free of implicit padding, which zero-copy requires. `cx`, `cy`, `pixels: [u8; 4096]` (64 x 64, faction id per pixel, 255 = empty), `bump`, `_padding: u8` | yes |
| `Game` | `["game", game_key]` | `game_key`, `payout_wallet`, `status` (Pending, Live, Paused), `bump` | never |
| `GameSeasonStats` | `["gstats", season_id, game_key]` | `paint_generated`, `claimed`, `bump` | yes |
| `PassReceipt` | `["pass", season_id, sgt_mint]` | `sgt_mint`, `season_id`, `paid_at`, `bump`. Cosmetic Season Pass ownership | never |
| Season vault | ATA of `Season` PDA for `usdc_mint` | USDC from Season Pass sales | never |

`Player` is keyed by the Seeker Genesis Token mint, so one device is one player even if the user changes wallets. `wallet` can be rotated by `rotate_wallet` (Season 1).

## Season lifecycle

1. Solana: `create_season` (creates `Season`, `SeasonState` with status Pending, and the vault), `create_faction`, `init_chunks`, `create_game_stats` for each live game.
2. Solana: `delegate_season_accounts` in batches until `SeasonState`, every `Faction`, `CanvasChunk` and `GameSeasonStats` of the season is delegated to the ER validator (`ER_VALIDATOR`).
3. ER: `start_season` sets `SeasonState.status = Active`.
4. During the season: players are created and delegated (`init_player` + `delegate_player`), then `join_faction`, `grant_paint`, `spray_pixels`, `moderate_pixels` run on the ER. Commits to Solana are scheduled by the program: `commit_season_accounts` runs once every 24 hours (decision 0005). Without a delegated fee payer MagicBlock accepts 10 commits per account, so the program allows at most 8 mid-season commits and keeps the rest for `close_season`. `Player` accounts are only committed at `close_season`.
5. ER: `close_season` sets `SeasonState.status = Ended` and schedules commit and undelegate for season accounts and players, in batches.
6. Solana: `end_season` (after every account is back on Solana) copies `total_paint_generated` into `Season` and sets `Season.status = Ended`.

## Instructions

Column "S0" marks what ships for Season 0 (decision 0003). The rest ships in Season 1.

### Admin (`Config.admin`, or `SeasonState.moderator` on the ER)

`commit_season_accounts` also accepts `SeasonState.paint_authority` (decision 0005).

| Instruction | Does | Runs on | S0 |
|---|---|---|---|
| `initialize(paint_authority, usdc_mint, treasury, platform_pass_bps, daily_paint_cap)` | Creates `Config` | Solana | yes |
| `update_config(...)` | Updates config fields. Changing splits or caps also needs a doc update. Never changes a season that already exists | Solana | no |
| `create_season(season_id, starts_at, ends_at, width, height, chunk_size, paint_per_pixel, pass_price)` | Creates `Season`, `SeasonState` (Pending, values copied from `Season` and `Config`) and the vault | Solana | yes |
| `create_faction(season_id, faction_id, name, color)` | Creates `Faction`. Increments `SeasonState.faction_count`. Only while `SeasonState` is Pending, and `faction_id` must equal the current `faction_count` | Solana | yes |
| `init_chunks(season_id, cx_start, cx_end, cy)` | Creates `CanvasChunk` accounts in batches, all pixels 255 | Solana | yes |
| `register_game(game_key, payout_wallet)` | Creates `Game` with status Live | Solana | yes |
| `create_game_stats(season_id, game_key)` | Creates `GameSeasonStats` for a Live game. Only while `SeasonState` is Pending | Solana | yes |
| `set_game_status(game_key, status)` | Pause or go live | Solana | no |
| `delegate_season_accounts(season_id, ...)` | Delegates a batch of season accounts to the ER validator. Batch size set at implementation (transaction size limit) | Solana | yes |
| `start_season(season_id)` | Requires `status` Pending and `now >= starts_at`. Sets Active. Called only after `delegate_season_accounts` finished (checked by the admin script); an account left undelegated cannot be written by ER instructions, so mistakes fail closed | ER | yes |
| `commit_season_accounts(season_id)` | Commits every season account (`SeasonState`, all `Faction`, all `CanvasChunk`, all `GameSeasonStats`) in one ER transaction, without undelegating. Increments `SeasonState.commits_done`. Fails with `CommitQuotaReached` when `commits_done` is 8. Signed by `SeasonState.paint_authority` (the API cron) or `SeasonState.moderator` | ER | yes |
| `moderate_pixels(season_id, cx, cy, pixels: Vec<(u16, u16)>)` | Clears pixels to empty (255) and fixes `Faction.pixels`. Same chunk, coordinate and `remaining_accounts` rules as `spray_pixels`, max 32 pixels per tx (`TooManyPixels`). For reported content only; every call emits an event | ER | yes |
| `close_season(season_id, ...)` | Requires `now >= ends_at`. Sets `SeasonState.status = Ended` (first call, status Active), then schedules commit and undelegate for a batch of season accounts and players. `SeasonState` goes in the last batch, because later batches need it on the ER | ER | yes |
| `end_season(season_id)` | After `close_season` finished: requires `SeasonState` back on Solana with status Ended, copies `total_paint_generated` to `Season`, sets `Season.status = Ended` | Solana | yes |
| `settle_season(season_id)` | Moves `platform_pass_bps` of the vault to `treasury`, rest stays as the dev pool. Sets Settled | Solana | no |

### Player (signed by `Player.wallet`)

| Instruction | Does | Runs on | S0 |
|---|---|---|---|
| `init_player(sgt_mint)` | Creates `Player` (faction 255). `paint_authority` co-signs (the API verified SGT ownership) and pays the fee and rent | Solana | yes |
| `delegate_player()` | Delegates `Player` to the ER validator. `paint_authority` co-signs and is the fee payer and the delegation payer, both for a new player and for a returning player. Sent in the same transaction as `init_player`, or alone when a returning player starts a new season | Solana | yes |
| `join_faction(season_id, faction_id)` | Requires `SeasonState` Active. If `Player.season_id` differs, resets `faction_id` for the new season. Sets `faction_id` once per season and increments `Faction.players` | ER | yes |
| `spray_pixels(season_id, cx, cy, pixels: Vec<(u16, u16)>)` | Requires `SeasonState` Active and a faction. Every pixel must be inside chunk (`cx`, `cy`) and inside the canvas. Pixel coordinates (x, y) are absolute canvas coordinates. A pixel must satisfy `cx * chunk_size <= x < (cx + 1) * chunk_size`, the same for y, and `x < width`, `y < height`, else `PixelOutOfBounds`. `remaining_accounts` holds every `Faction` of the season once, ordered by `faction_id`, count equal to `SeasonState.faction_count`. Checks the total cost first, then for each pixel deducts `paint_per_pixel`, writes `faction_id`, and updates `Faction.pixels` for the old and new owner (no change when they are the same). Max 32 pixels per tx | ER | yes |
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

`Unauthorized`, `SeasonNotActive`, `SeasonNotEnded`, `SeasonNotPending`, `AlreadyInFaction`, `NoFaction`, `InsufficientPaint`, `PixelOutOfBounds`, `TooManyPixels`, `DailyCapReached`, `GameNotLive`, `AlreadyClaimed`, `MathOverflow`, `InvalidSplit`, `InvalidFactionAccounts`, `InvalidChunk`, `CommitQuotaReached`.

Error conditions: `InvalidChunk`: (`cx`, `cy`) is outside the chunk grid (`cx >= width / chunk_size` or `cy >= height / chunk_size`), or the `CanvasChunk` account is not the PDA for (`season_id`, `cx`, `cy`). `InvalidFactionAccounts`: `remaining_accounts` length differs from `SeasonState.faction_count`, or account i is not the `Faction` PDA for (`season_id`, i). `CommitQuotaReached`: `SeasonState.commits_done` is already 8.

## Events

`PaintGranted { sgt_mint, game_key, amount }`, `PixelsModerated { season_id, cx, cy, pixels: Vec<(u16, u16)> }`, `PixelsSprayed { sgt_mint, season_id, faction_id, cx, cy, pixels: Vec<(u16, u16)> }`, `SeasonPassBought { sgt_mint, season_id }`, `SeasonSettled { season_id, dev_pool, platform }`, `DevPaid { game_key, amount }`.

Sprayed and moderated coordinates are in the events so an indexer can rebuild who sprayed each pixel and when. The events are in ER transaction logs (read them from the ER endpoint), and the slot is the ER slot. Compute cost is measured in the spray task.

## Resolved defaults

1. `Season` is never delegated. Live season data lives in the delegated `SeasonState` (decision 0003, replaces 0002 item 1).
2. Season Pass ownership lives in a separate, never-delegated `PassReceipt` PDA, so payment stays on Solana while `Player` is delegated (decision 0002).
3. Season 0 canvas is 128 x 128 (4 chunks of 64 x 64). Confirm rent cost on devnet before creating larger canvases (decision 0002).
4. Versions, payer, commit cadence and chunk layout for Season 0: decision 0005.

## Open questions for Step 3 (test on devnet, then update this file)

1. Answered (2026-12-13): an ER transaction can read a non-delegated account (MagicBlock FAQ). Season 0 keeps the copy in `SeasonState`. Revisit in Season 1.
2. Decided in 0005: commits every 24 hours, no delegated fee payer, max 8 mid-season commits.
3. Delegation cost per player, paid by `paint_authority`: `[TBD: real number]`, measured on devnet in the player task.
4. Can `init_player` and `delegate_player` run in one transaction? The MagicBlock Anchor guide suggests yes (call `exit` before delegating). Confirm on devnet in the player task.
5. How far does `Clock::unix_timestamp` on the ER drift from Solana? The `grant_paint` day reset and the `starts_at` and `ends_at` checks depend on it. Measure on devnet in the season lifecycle task.
