# Onchain contract (programs/azcade)

**Draft v3, 2026-12-15.** [0007](decisions/0007-store-first-no-factions-paint-token.md) plus [proposed 0008](decisions/0008-paint-token-and-canvas-onchain.md). Devnet only. No program, IDL or deployment implied. The [frontend agreement](https://github.com/doandanh-zah/azcade/issues/4#issuecomment-7735691693) covers the proposed user experience. [Maintainer approval for #79](https://github.com/doandanh-zah/azcade/pull/79#issuecomment-7735900964) covers planning and adapter work only.

**Implementation gate (2026-12-18).** Once the [#290 documentation change](https://github.com/doandanh-zah/azcade/issues/290) merges, Zah permits [#12](https://github.com/doandanh-zah/azcade/issues/12) to scaffold the Anchor workspace and run local build and smoke tests on the external SSD before Gate 2. Only the approved minimal toolchain and dependencies are in scope. This exception does not pass Gate 2, accept 0008, freeze PDA seeds or account layouts, or authorize runtime instructions, mint creation, deployments or transactions. All other program implementation still requires explicit Gate 2 confirmation and approval of the relevant design.

## Execution boundary

Season 0 proposal: Anchor 1.0.2 on Solana **base layer only**. No account delegation, ER clones, router, delegated fee payer or cross-ledger accounting. This replaces the ER execution assumptions of 0003 and 0005, subject to approval. A successful grant mints and accounts together. A successful spray burns, writes and counts together. [Solana transaction atomicity](https://solana.com/docs/core/transactions) applies per transaction, never across chunks. Failed transactions can still charge the fee payer.

The API's paint_authority sponsors player network fees, ATA and onboarding rent and first-use chunk rent. Players sign wallet operations without funding SOL. Sponsorship never pays the purchase price. Admin funds admin setup. Verify every instruction, account, signer, blockhash, fee budget and fee payer against the intended operation before co-signing. Never sign arbitrary client messages. Reserve sponsorship budget before signing and stop on exhaustion.

## Accounts

Each row lists seeds then fields in order. Use canonical bumps and exact owner, discriminator and seed checks. Strings in seeds are literal UTF-8. Integers are little-endian. Unless marked, keys are Pubkey, game_key is a fixed 32-byte registered identifier, season_id is u32, timestamps and day_index are i64, amounts and counts are u64, bump and enum tags are u8. Enum variants are numbered from zero in listed order. Use Anchor serialization except the explicitly padded chunk. Validate all relationships, canonical program IDs and writable account uniqueness. Reject extra accounts. Never trust a supplied mint or destination by address alone.

| Account | Seeds | Fields |
|---|---|---|
| Config | ["config"] | admin, paint_authority, paint_mint, usdc_mint, treasury, platform_pass_bps: u16 (4000), daily_paint_cap, achievement_paint, bump |
| Season | ["season", season_id] | season_id, starts_at, ends_at, status (Draft, Ended, Settled), width: u16, height: u16, chunk_size: u16, paint_per_pixel, pass_price, platform_pass_bps: u16, total_paint_generated, bump |
| SeasonState | ["season_state", season_id] | season_id, status (Pending, Active, Ended), starts_at, ends_at, width: u16, height: u16, chunk_size: u16, paint_per_pixel, daily_paint_cap, achievement_paint, paint_authority, moderator, total_paint_generated, bump |
| Player | ["player", sgt_mint] | sgt_mint, wallet, season_id, pixels_sprayed, paint_earned_today, day_index, bump |
| WalletBinding | ["wallet", wallet] | sgt_mint, bump |
| CanvasChunk | ["chunk", season_id, cx: u16, cy: u16] | Zero-copy AccountLoader, repr(C) after discriminator: cx: u16, cy: u16, pixels: [u8; 4096], bump, _padding: u8 (zero). Body 4102 bytes |
| Game | ["game", game_key] | game_key, payout_wallet, status (Pending, Live, Paused), bump |
| GameSeasonStats | ["gstats", season_id, game_key] | paint_generated, claimed: bool, bump |
| PassReceipt | ["pass", season_id, sgt_mint] | sgt_mint, season_id, paid_at, bump |

External accounts:

- Paint mint at AZCADE PDA ["paint_mint"], owned by Token-2022, decimals zero, NonTransferable, Config PDA as sole mint authority, no freeze authority or permanent delegate. Create with extension space and initialize NonTransferable before mint initialization. No other mint instruction. No transfers, sale, bridging or redemption.
- Paint ATA derived with wallet, Token-2022 program and Paint mint. Check program owner, mint, initialized state, wallet authority, ImmutableOwner and NonTransferableAccount. Read balance only from confirmed ATA amount. External burns never count as sprays. If closed, recreate idempotently on a grant. Never infer balance from events.
- USDC vault is the Season PDA's canonical ATA for the configured devnet USDC mint and its verified token program. Use USDC base units. Keep USDC and Paint token programs and accounts distinct.

## Instructions and signers

All calls below run on Solana. Validate authority against Config or the season snapshot, wallet against Player and WalletBinding, and season against every PDA. Derive accounts from the table. Require system, associated token and correct token programs for creations as applicable. Use checked arithmetic including conversions, bounds and counters. Fail before committing any partial change.

### Setup and lifecycle

1. Admin signs `initialize(paint_authority, usdc_mint, treasury, platform_pass_bps, daily_paint_cap, achievement_paint)` once. Require verified program upgrade authority via matching ProgramData to prevent initialization takeover. Create Config and Paint mint atomically. Validate approved split and nonzero configured rewards and cap. Values including achievement amount remain [TBD: Zah].
2. Admin signs `create_season(season_id, starts_at, ends_at, width, height, chunk_size, paint_per_pixel, pass_price)`. Require starts_at < ends_at, positive approved paint cost and valid grid. Create Draft Season, Pending SeasonState and vault. Snapshot config and season parameters, moderator = admin. Zero totals. Single-season sequencing is an admin operational guarantee. No global current-season field enforces it onchain. Admin must finalize and archive the previous season before creating another, use strictly increasing season IDs without wraparound and prevent overlapping windows. The sponsor must reject noncurrent seasons.
3. Admin signs `register_game(game_key, payout_wallet)` to create Live Game and `create_game_stats(season_id, game_key)` once per Live game while Pending, initially zero and unclaimed.
4. Admin signs `start_season(season_id)` on Pending SeasonState with now >= starts_at. Set Active. Even a late start permits close. Every grant, spray and moderation requires Active and starts_at <= Clock.unix_timestamp < ends_at. No delegated status check.
5. No daily commit instruction, commit quota, player registry for undelegation or batch drain. Solana writes are already on the base ledger. At expiry stop submissions and reconcile pending signatures. Admin alone signs `close_season(season_id)` on Active SeasonState at now >= ends_at, setting Ended. Freeze and archive the confirmed map and ranks before reusing Player counters.
6. Admin signs `end_season(season_id)` against Draft Season and matching Ended SeasonState. Copy total_paint_generated and set Season Ended once. Reconcile uncertain calls from signatures and status before retry. The sponsor and internal API key cannot replace admin signatures.

### Player and grants

- `init_player(sgt_mint, season_id)`: wallet and paint_authority sign after server verification of SGT ownership. Check Config and matching Active SeasonState. Create Player, WalletBinding and canonical ATA, accepting a valid pre-created ATA. Initialize rank and earned counters to zero and day_index to current UTC day. Existing players reuse their binding. Reject a second SGT on the same wallet or wallet change for a bound SGT. This proposed constraint needs product approval. For each grant or spray compare the validated SeasonState.season_id to Player.season_id onchain. Reject a lower ID with StaleSeason. An equal ID retains the counter. For a higher ID set Player.season_id to the new ID and zero pixels_sprayed before applying the operation atomically. Never reset daily usage at season change.
- `grant_paint(season_id, game_key, claim_id: [u8; 32], source)`: paint_authority signs after verified play. Source enum Round { amount: u64 } or Achievement. Read Config, Live Game and WalletBinding. Require matching GameSeasonStats. Write Player, Paint mint and ATA. Round amount must be positive and server-verified. Achievement requests use only SeasonState.achievement_paint. Neither client nor game sets the reward.
- Compute UTC day as floor(Clock.unix_timestamp / 86400). Reject regression. On day advance treat earned as zero, including for reads before the first grant. Award min(requested, daily_paint_cap minus earned). At zero return DailyCapReached without mint or event. For a round map to 429 PAINT_CAP_REACHED. For an achievement persist the unique unlock offchain with awarded zero and capReached true, no later award.
- For positive awards invoke Token-2022 MintToChecked with Config PDA signature, update earned and day, emit PaintGranted. Only Round increments GameSeasonStats.paint_generated and SeasonState.total_paint_generated by the actual award. Partial awards succeed. capReached means no allowance remains. Burns never restore allowance.
- Replay control is offchain. Atomically reserve each verified single-use session or unique player/game/achievement unlock. Assign each distinct grant a globally unique server-generated opaque claim_id (32 raw bytes, no player data) at reservation. Bind it to exactly one claim in durable storage. Include it in the signed instruction and grant event so even equal awards with the same blockhash have distinct messages. Enforce unique claim IDs and unique transaction signatures in storage, one grant per transaction. Persist signed bytes and signature before sending. On uncertainty reconcile the original signature against that operation and match the confirmed event's claim_id before crediting a mint. Retransmit only the original signed bytes while valid. Never sign a second grant for that claim. The program does not store or deduplicate claim IDs. Runtime duplicate rejection does not prevent a fresh signature from a compromised authority. The program enforces the cap even then.

### Canvas

Grid, bounds and zoom [TBD: frontend and Zah]. Proposal for testing: 4096 x 2048 cells, geographic longitude [-180, 180) west to east and latitude from 90 north to -90 south. Normalize longitude at the seam, clamp the south pole into the last row. Scale each axis linearly and floor. Zoom 0 to 12 changes display only. Publish the approved bounds and dimensions in CanvasGrid. Require positive dimensions divisible by 64 and chunk_size = 64 for this layout. No mock dimensions as production defaults.

- `spray_pixels(season_id, intent_id: [u8; 32], cx: u16, cy: u16, pixels: Vec<(u16,u16,u8)>)`: wallet and paint_authority sign. Check Config, SeasonState, WalletBinding and Player. Each tuple is absolute x, y and palette index 0..31. Require 1..32 distinct positions in one valid chunk. API also enforces 1..32 total per confirmation, grouping by floor(x/64), floor(y/64). Reject x >= width, y >= height or mismatched chunk. Row-major offset = (y % 64) * 64 + x % 64. Empty is 255, never a spray color.
- On the first spray initialize the chunk PDA inline with system program and sponsor rent. Fill all pixels with 255 before writing. Reuse only valid existing chunks, never reinitialize them. Concurrent attempts must recheck state. No standalone open, no separate delegation delay. Require valid authenticated intent, available Paint and per-SGT and global new-chunk reservations before sponsorship. Rate and rent budgets [TBD: measured limits]. Serialize reservations per chunk and reconcile failed or uncertain submissions. One costly cold transaction can fail without leaving an empty account.
- Check ATA balance against count times paint_per_pixel. Wallet authorizes BurnChecked against that ATA and Paint mint. Overwrite pixels, increment Player.pixels_sprayed by count even on overwrites and emit PixelsSprayed in the same transaction. Never subtract from earlier players. For each newly authorized confirmation assign each chunk group its own globally unique opaque server-generated intent_id in the signed instruction and event. This stays inside the transaction with no HTTP shape change. Persist the mapping from that confirmation and group to intent_id, signed bytes and unique signature before submission. Identical intentional sprays must use different IDs even under one blockhash. For a retry reuse the same signed bytes while valid and reconcile the same signature and event ID. Never rebuild an uncertain group as a fresh intent or replay successful groups. As with grants, deduplication is offchain. Uncertain groups stay pending. Failed groups spend no Paint and gain no rank. Refresh confirmed ATA and landed pixels for partial results.
- `moderate_pixels(season_id, cx: u16, cy: u16, pixels: Vec<(u16,u16)>)`: SeasonState.moderator signs for reported content only. Same count and coordinate checks, existing chunk required. Clear to 255 and emit PixelsModerated. No refund or rank change.

### Payments

- Season 0 program only, no app checkout: `buy_season_pass(season_id)` signed by wallet with sponsor co-signature. Verify Player, WalletBinding, Config, Draft Season and now < ends_at. Transfer exact pass_price from wallet USDC account to vault, create unique PassReceipt for that SGT and emit SeasonPassBought atomically. Cosmetic only.
- Later only: admin `settle_season(season_id)` after Ended sends snapshotted platform_pass_bps (40%) to treasury and reserves 60% for devs, then marks Settled. `claim_dev_payout(season_id, game_key)` after settlement pays only Game.payout_wallet once per unclaimed stats account, proportional to original dev pool times paint_generated divided by total_paint_generated. Settlement snapshot storage, rounding, zero denominator and claim signer policy need a later decision before enabling either instruction. Also defer update_config, set_game_status and rotate_wallet.
- No Season 0 paid-game settlement instruction. Catalog and entitlement metadata may live offchain. Real quotes and checkout remain blocked. #36 requires a configured onchain 90% developer and 10% platform split at purchase. No offchain payment substitute. Currency, settlement, recipients, replay and rounding require an approved interface.

## Events and errors

Index successful AZCADE Solana logs only. Use signature and event ordinal for deduplication, canonical slot, transaction order and log order for replay. Event tuples have the instruction types above. Reject unrelated program logs.

- PaintGranted { sgt_mint, season_id, game_key, claim_id: [u8; 32], source, requested: u64, awarded: u64, cap_reached: bool }. Use the full instruction source enum: tag 0 followed by Round amount (u64 LE), or tag 1 for Achievement with no payload.
- PixelsSprayed { sgt_mint, wallet, season_id, intent_id: [u8; 32], cx: u16, cy: u16, pixels: Vec<(u16,u16,u8)> }
- PixelsModerated { season_id, cx: u16, cy: u16, pixels: Vec<(u16,u16)> }
- SeasonPassBought { sgt_mint, season_id }

Slot is Solana slot, never a timestamp. Resolve UTC from block time when available. Return null for missing attribution or time. Clear attribution on moderation. Rebuild on forks or gaps, suppress stale metadata, finalize archives from finalized state. Rank same-season players by confirmed pixels_sprayed descending, unranked at zero. Tie policy [TBD: frontend]. No per-pixel owner storage.

Errors: Unauthorized (including binding conflicts), InvalidAccount (owner, PDA or mint), InvalidConfig, InvalidSplit, SeasonNotPending, SeasonNotActive, StaleSeason, SeasonNotEnded, AlreadyEnded, GameNotLive, DailyCapReached, ClockRegression, InsufficientPaint, InvalidChunk, InvalidPixelCount, DuplicatePixel, InvalidColor, PixelOutOfBounds, AlreadyPurchased, MathOverflow. Surface CPI failures as failed transactions, never as confirmed grants.

## Integration changes and verification

Against #36 at 9b5aa16, coordinate changes before real integration:

- #68: replace router and ER paths with Solana reads, simulation and sponsored transaction construction. Explicit dev stub only until approved and tested. Never report simulated receipts as real.
- #71: reconcile Solana grants and ATA reads. Test two distinct equal achievement awards for one player and game under one blockhash and retry the first. Require distinct claim IDs and signatures for the two claims, identical signed bytes for the retry, exactly two mints with sufficient allowance and no duplicate credit. Test concurrent claims, replay, partial clamp, cap at unlock, UTC rollover across seasons and both payout totals.
- #72: switch snapshots, live subscriptions and indexed events to Solana. Test two independently confirmed same-color sprays at one position with one blockhash and a retry of the first. Require two distinct intent IDs and signatures, two burns and two rank increments, with no additional effect on retry. Test sparse chunks, invalid bytes, lag, reorgs, ties and frozen ranks.
- #73: retire the commit cron and quota response for this path. Replace delegated registry and final batches with admin close, archive and end. Test late start, premature close, wrong role and interrupted finalization. Simulate overlapping Active states and verify that a stale earlier-season grant or spray after rollover cannot change rank, allowance, ATA or pixels.
- Frontend: agree wallet binding and display, grid, palette, pending first-use latency and partial confirmation. Update product, stack and environment guidance through the owning lanes before rollout.
- After Gate 2 test wrong signers and seeds, ATA closure, external burns, overflow rollback, duplicate chunks, pass replay and malformed colors. In #18 measure sponsored fees, rent, compute, packet fit and confirmation latency for warm and cold maximum sprays and contended grants on devnet. Results [TBD: devnet evidence]. If atomic creation does not fit, block activation and revise the spec.
