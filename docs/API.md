# API contract

**Draft for Season 0, decision 0007.** This is a proposed wire contract for the store, games and shared world map. See [product rules](PRODUCT.md), [decision 0007](decisions/0007-store-first-no-factions-paint-token.md) and [mobile types](../apps/mobile/features/data/types.ts). The Gate 1 mock is a UI reference. These routes are not a deployment report.

**Implementation gates.** [ONCHAIN v3](ONCHAIN.md) and [decision 0008](decisions/0008-paint-token-and-canvas-onchain.md) define the sponsored Solana proposal for isolated adapter tests. Decision 0008 remains marked proposed despite its merge. Real execution stays blocked until the custody and execution changes have the required approvals and devnet verification. No program, IDL or deployment is implied. Currency, settlement, reward amounts, sponsor budgets, approved map dimensions and limits remain unresolved. Gate 2 may use an explicit dev adapter with these HTTP shapes. Never report simulated payments, grants or identity checks as real.

## Transport and trust

- Use the base URL in [ENVIRONMENTS.md](ENVIRONMENTS.md). All bodies are UTF-8 JSON. Object notation below lists required fields, `?` means optional. Success is HTTP 200 unless specified. Lists are JSON arrays, including empty lists. Encode path and query components separately.
- Public routes are health, current season, categories, challenge and verify. Other mobile routes require `Authorization: Bearer <session token>`. Derive identity from the session and check access on every request, including retries. Keep personalized responses private. SDK routes also require `X-Game-Key: <approved game public key>`. This public identifier proves no result. Internal routes require `X-Internal-Key` and must never be exposed to clients.
- IDs are opaque strings except numeric season IDs. A mobile `gameId` is the catalog slug. Resolve it server-side to the approved game key. Keys and signatures are base58, timestamps ISO 8601 UTC, serialized versioned transactions base64. All program activity and transactions use devnet. Only the player wallet signs for the player through MWA. For the 0008 path, submit sponsored program transactions directly to the configured Solana devnet RPC. Reads, live subscriptions and event indexing use Solana. No Magic Router, ER or delegation applies. Never request a private key.
- `BaseUnits` is an unsigned decimal integer string (SOL lamports, USDC base units with six decimals). Use exact integer arithmetic. Paint values and counts in the mobile contract are nonnegative JSON safe integers. Reject unsafe conversions, never round or truncate. Confirm token scaling and supported ranges before integration. A wider representation needs a coordinated client change.
- `OrTbd<T>` fields below use `T | null` over HTTP. The adapter maps null to the UI's `[TBD]` only for those fields. Other nullable values retain their meaning. Never substitute a placeholder, guessed amount or zero for a missing balance, price, credential, policy or entitlement.
- Default limits per minute: auth 10 per IP, SDK 60 per player, other authenticated v1 routes 120 per player. Enforce per-game limits in addition. Reject malformed input and unexpected authority fields, including client-selected rewards, prices or splits.

### Errors and pending work

```json
{ "error": { "code": "NO_SGT", "message": "Seeker Genesis Token required" } }
```

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | Invalid input, including unsupported filters |
| 401 | `UNAUTHORIZED` | Invalid proof, expired challenge or invalid session |
| 403 | `NO_SGT` | Verified wallet lacks an eligible SGT |
| 403 | `FORBIDDEN` | Wrong owner, role, game binding or missing entitlement |
| 404 | `NOT_FOUND` | No matching resource |
| 409 | `SEASON_NOT_ACTIVE` | Action requires an active season |
| 422 | `SESSION_REJECTED` | Invalid game evidence, expired first submission or conflicting replay |
| 429 | `RATE_LIMITED` | Too many requests |
| 429 | `PAINT_CAP_REACHED` | Verified round with no remaining mint allowance |
| 500 | `INTERNAL` | Unexpected failure or unverifiable upstream state |

Use `ClientError(code, message)` except for the round mappings below. `NETWORK` is local transport failure only. Never turn a timeout into rejection, a purchase failure or a zero balance. Connecting, cancellation, approval, loading, empty and offline states belong to the client. A 202 is not an error. Poll with backoff, respect `Retry-After` when present and preserve pending IDs across navigation. Polling timeout policy is TBD. A timeout does not expire or restart an operation.

## Sign-in and player setup

These routes sit outside `AzcadeClient`.

1. `POST /v1/auth/challenge` takes `{wallet}` and returns `{message, nonce, expiresAt}`. Bind a random server nonce to the wallet and exact SIWS challenge, including domain, URI, chain context, issuance and expiry. Lifetime is five minutes.
2. `POST /v1/auth/verify` takes `{wallet, message, signature}`. Check signature over the exact issued bytes, context, wallet and expiry. Consume the nonce atomically once before verifying ownership. Deny reuse. Require positive server-side verification of the genuine SGT held by that wallet. An inconclusive RPC response fails closed with `INTERNAL`. Never trust the client's mint, device claim or wallet-to-player association.
3. Issue a 24-hour session bound to the verified wallet and SGT mint. Return `{token, player:{sgtMint, wallet, hasPlayerAccount}, initPlayerTx?}`. One player per SGT mint. Reject mismatched existing wallet bindings. Do not return a second player's data.

Real SGT verification uses the isolated Helius read-only mainnet exception in [decision 0006](decisions/0006-sgt-read-only.md) and aligned environment documentation. Keep RPC keys server-side. No general mainnet access. A test allowlist must default off, require valid SIWS and an explicit server-selected dev environment and wallet match before lookup, and never act as fallback for failed verification. Disable it unconditionally in production or unknown environments. Test that production rejects even listed test wallets. Use isolated test identities, never mark a test identity as genuinely verified. Gate 2 requires a real Seeker check with the allowlist disabled.

| State before signing | `hasPlayerAccount` | `initPlayerTx` |
|---|---|---|
| No confirmed Player for the verified SGT | false | Sponsored `init_player(sgt_mint, season_id)`, pending devnet validation |
| Existing Player with valid wallet binding and Paint ATA | true | Omit field |

Validate `Config`, the current `SeasonState`, `Player`, reverse `WalletBinding` and canonical wallet-owned Paint Token-2022 ATA against ONCHAIN v3. `init_player` requires both wallet and `paint_authority` signatures. The authority pays supported fees, onboarding rent and ATA creation. A returning player has no delegation transaction. A missing ATA does not justify reinitializing an existing Player; the grant path may recreate it idempotently under the onchain contract.

The proposed reverse binding permits one wallet per SGT and one SGT per wallet, with no Season 0 rotation or reassignment recovery. Reject binding conflicts before signing or exposing another player's data. Frontend agreement on conflict display and approval of this proposed restriction are required before onboarding is enabled. Do not represent a conflict as `NO_SGT`. A distinct HTTP binding-conflict code is not specified yet.

Persist setup candidates and signed transaction identifiers before sending, reconcile uncertain submissions and verify confirmed accounts and bindings before recording successful setup. Issuing `initPlayerTx` proves nothing. Keep the confirmed identity registry for auth and reconciliation, without a delegated-player inventory or undelegation scan.

## Mobile reads

The adapter supplies the current season ID where required. Refresh season context after a rollover. Paths below map every read method to its HTTP response. `GameDto` conversions apply recursively, including nested lists.

| Method | Request | Response |
|---|---|---|
| `getCurrentSeason()` | `GET /v1/seasons/current` | `Season` |
| `getCategories()` | `GET /v1/categories` | `Category[]` |
| `getGames()` | `GET /v1/games` | `GameDto[]` |
| `getGame(gameId)` | `GET /v1/games/:slug` | `GameDto` |
| `getDiscovery()` | `GET /v1/discovery` | `Discovery` with `GameDto` entries |
| `searchGames(query)` | `GET /v1/games?text=...&category=...` | `GameDto[]` |
| `getLibrary()` | `GET /v1/me/library` | Owned paid `GameDto[]`, merged locally as below |
| `getPlayer()` | `GET /v1/me` | `Player` |
| `getWalletBalance()` | `GET /v1/me/wallet` | `WalletBalance` |
| `getAchievements(gameId)` | `GET /v1/games/:slug/achievements` | `Achievement[]` for this player |
| `getCanvasGrid()` | `GET /v1/canvas/:seasonId/grid` | `CanvasGrid` |
| `getCanvasChunks()` | `GET /v1/canvas/:seasonId/snapshot` | `{chunks: CanvasChunkDto[]}`, unwrap and decode |
| `getPixelInfo(x, y)` | `GET /v1/canvas/:seasonId/pixel?x=...&y=...` | `PixelInfo` |
| `getPlayerRanks()` | `GET /v1/leaderboard/players?season=...` | `PlayerRank[]` |

`GET /v1/health` returns `{ok: true, cluster: "devnet", programId: string | null}`. Use null until a program is configured. Health is not evidence of chain readiness.

### Store and local data

- `Season` has `{id, name, status, startsAt, endsAt, paintPerPixel, dailyPaintCap}`. Status is `pending`, `active`, `ended` or `settled`. Use authoritative season parameters for costs and cap.
- `Category` has `{id, name, gameCount}`. Return all 12 with published catalog counts, including zero. ID order: `gameFi` (GameFi), `action`, `puzzle`, `adventure`, `casual`, `strategy`, `racing`, `sports`, `card`, `board`, `multiplayer`, `retro`. Both search filters are optional. Intersect exact category and trimmed case-insensitive name substring. Blank text imposes no filter.
- `GameDto` has `{id, name, maker, category, themeKey, icon, keyArt, screenshots, description, paintPerRound, price, owned}`. Use slug as ID, category ID, approved design token group key and URL images `{kind:"url", url}`, with an array for screenshots. Mock image keys are local only. Maker and paintPerRound use the nullable display convention. Displayed paint is informational. Approved catalog links and local app identifiers for installation/launch need frontend agreement.
- Price is `{kind:"free"}` or `{kind:"paid", currency, amount: BaseUnits}`. Free games have `owned:true`. Paid ownership requires a confirmed entitlement. Never mark an unresolved paid price free. Paid listing and checkout are blocked until currency is decided.
- `Discovery` has `{hero, topCharts, topPaid, newOnAzcade}`. Hero is an ordered list of `FeaturedCollection` objects `{id, eyebrow, title, games: GameDto[]}`. Other fields are ordered game lists. Top paid includes only paid games. Use published editorial selections and verified chart data. Return empty lists without data. Chart formula and editorial source are TBD.
- `installed` is absent from every wire game. Derive it locally and union locally installed AZCADE titles from the full catalog with the paid library, deduplicated by slug. Free availability alone does not put a title in Library. Keep local sort, played history and device filtering on the phone.
- `deviceGames.setEnabled(enabled)` and `deviceGames.list()` are local only. Default off with `{enabled:false, games:[]}`. After opt-in, `DeviceGamesList.games` contains `DeviceGame {packageName, name, icon, earnsPaint:false}`. No inventory, package names, local installation flags, usage or device-game telemetry ever leave the device. Do not request metadata per installed package. Device games never open SDK sessions, unlock achievements or earn Paint.

### Player and Paint

- `Player` has `{sgtMint, wallet, seekerVerified, displayName, paint, rank, pixelsSprayed, hasSeasonPass}`. Display name is nullable. A Season Pass is cosmetic only. Read confirmed Player and WalletBinding accounts from the configured Solana devnet RPC, separately from the mainnet identity RPC.
- `WalletBalance` has `{solLamports: BaseUnits, usdc: BaseUnits, paint:{amount, transferable:false}}`. The canonical wallet-owned Paint ATA's confirmed amount supplies both `paint.amount` here and `PaintStatus.balance` below. Validate the configured Paint mint, Token-2022 program owner, wallet authority and ATA derivation and extensions per ONCHAIN v3. The mint requires NonTransferable. No transfer, purchase, sale, bridge or redemption. Never derive balance from grants, a database counter or a client report.
- `PaintStatus` has `{balance, earnedToday, dailyCap}`. Use the program's current UTC day and authoritative mint accounting. Show zero earned after UTC rollover until the first mint of the new day. Burning never restores allowance. Rounds and achievements share one daily cap enforced atomically onchain at mint, preserved across season changes. Read the program UTC day from the Solana clock; do not reset allowance when a season changes.
- `PaintGrant` has `{requested, awarded, capReached, paint: PaintStatus}`. Use the server-configured request and the actual confirmed amount after clamping. A positive partial grant is success. `capReached` means no allowance remains after the operation. Only confirmed Paint from verified rounds contributes to a game's Season Pass dev pool share. Exclude all achievement Paint from both `GameSeasonStats.paint_generated` and `SeasonState.total_paint_generated`. Season Pass config stays 60% dev pool and 40% platform.

## Verified SDK operations

### Round sessions

| Client method | Route | Request and adapter |
|---|---|---|
| `startRound(gameId)` | `POST /v1/sdk/sessions` | `{gameId}` returns 201 `{sessionId, gameId, startedAt, nonce}`. Retain nonce privately in the SDK and expose only `RoundSession`. |
| `submitRoundResult(sessionId, submission)` | `POST /v1/sdk/sessions/:id/result` | Send `{nonce, outcome, score, durationMs, evidence}`. The SDK adds nonce and approved evidence to `RoundSubmission`. |
| `getRoundResult(sessionId)` | `GET /v1/sdk/sessions/:id/result` | Read the same player's bound result. Return 404 before submission. Polling must never mint. |

1. Require an active season, approved SDK game matching the header, verified player and entitlement. Bind an unpredictable server nonce to the session, SGT mint, game and season. It is independent of SIWS and expires one hour after server `startedAt`. Enforce per-game sessions per hour at opening.
2. Check identity, game and nonce before consuming any session. On the first valid envelope, atomically require an unexpired open session and persist the exact claim with its consumed nonce. Reject a different claim on the same session or expired first submission. Identical authenticated retries return the stored status even after nonce expiry. Concurrent requests cannot create a second award.
3. Treat outcome (`win`, `loss`, `complete`), finite score and nonnegative integer duration in milliseconds as claims. Check server elapsed time, per-game minimum duration, score bounds, rate limits and independently verifiable evidence against approved rules. Evidence schema and verifier per game are TBD and block awards. The mock round button cannot prove play. Compute the amount only from the approved table.
4. At atomic reservation assign each distinct verified claim a globally unique server-generated `claim_id` (32 opaque bytes, no player data), bound durably to that claim. `grant_paint(season_id, game_key, claim_id, source)` is signed by `paint_authority` only. Round source carries the server-verified amount; Achievement source uses the season's configured reward. Persist the original signed bytes and unique signature before sending, with one grant per transaction. Match the confirmed `PaintGranted` event's claim ID, source, season and actual awarded amount before crediting the receipt. On uncertainty reconcile the same signature and retransmit only the original bytes while valid. Never rebuild or sign a second mint for that claim. Separate intentional equal awards require separate claim IDs and signatures even under the same blockhash. The program does not deduplicate claim IDs; durable offchain uniqueness is required. Store the terminal receipt before replying. Apply these rules to achievement grants as well.

| HTTP response for POST or GET | Mobile `RoundResult` |
|---|---|
| 200 `{status:"confirmed", sessionId, grant: PaintGrant, txSignature}` | Same shape, only after confirmation |
| 202 `{status:"pending", sessionId}` | Same shape, no balance increment. Leave the screen freely and poll the GET. |
| 422 `error.code=SESSION_REJECTED` | `{status:"rejected", sessionId}` |
| 429 `error.code=PAINT_CAP_REACHED` with top-level `paint: PaintStatus` | `{status:"capReached", sessionId, paint}` |

Pending example:

```json
{ "status": "pending", "sessionId": "<session ID>" }
```

For errors take the session ID from the request. Other errors, including 429 `RATE_LIMITED`, throw `ClientError`. If a POST response is lost, retry the identical submission. A stored receipt preserves its original snapshot after spending or day rollover. Refresh `getPlayer()` for live Paint.

### Achievements

`Achievement` has `{id, gameId, title, description, state, paintReward, rarity}`. Return `{kind:"secret"}` with null title and description until reveal, `{kind:"locked", progress:null | {current,target}}` or `{kind:"unlocked", unlockedAt}`. Reward and rarity use nullable display values. Rarity, when known, is `common`, `rare`, `epic` or `legendary`.

`unlockAchievement(achievementId)` by ID alone is mock-only. Production SDK proposal:

1. `POST /v1/sdk/achievements/:id/unlock` takes `{sessionId, evidence}`. Authorize the player, game and entitlement. Require verified server-side gameplay evidence bound to that session and achievement. Validate configured unlock criteria and progress independently. Reject unverifiable evidence with 422. The SDK proof format and session handoff are TBD. Never accept a client unlock flag or reward.
2. Atomically record one unlock per player, game and achievement ID. Deduplicate repeated evidence and concurrent claims. Source reward only from AZCADE config. Reject missing policy before granting. Never replay an unlock on a later day for more Paint.
3. Return 200 `AchievementUnlockEvent {achievement, grant}` after reconciliation. At the cap the achievement still unlocks with `awarded:0` and `capReached:true`. No deferred award. During reconciliation return 202 `{status:"pending", sessionId}`. Retry the exact request with backoff, without unlocking or minting again.
4. The SDK resolves the mobile event only on a terminal success. Show the in-app or SDK overlay toast once, with the actual award or the no-Paint cap message. Secret fields reveal only after unlock. The Gate 1 helper that chooses the next locked ID must not be used in production.

## Paid games

**Blocked.** Currency is TBD (USDC or SOL). Settlement program, eligible payment asset, recipient validation, rounding, fees, expiry policy and replay protection require approved contracts before real quotes or payment builds. Paint is display-only. The following HTTP sequence is proposed for review.

- `quotePurchase(gameId)` calls `POST /v1/purchases/quotes` with `{gameId}`. Reject free or already-owned games. Return `PurchaseQuote {quoteId, gameId, price: PaidPrice, balance: WalletBalance, enoughBalance}`. Bind a short-lived quote server-side to the authenticated wallet, player, game, price, asset, recipient and config version. Only server-approved prices apply. `review` and `approving` are local `PurchaseState` steps.
- `confirmPurchase(quoteId)` first calls `POST /v1/purchases/:quoteId/build` with an empty object. Recheck ownership, quote expiry, price, spendable funds and fees. Return `{status:"insufficientBalance", currency, need, have}` in base units if short, otherwise `{transaction}`. Apply the configured 90% developer and 10% platform split onchain at purchase. Protect against overlapping quotes and duplicate payment executions.
- The wallet reviews and signs through MWA. The client sends the transaction and calls `POST /v1/purchases/:quoteId/confirm` with `{txSignature}`. Independently verify confirmed devnet success, signer, exact approved transaction, quote binding, asset, amount, recipients and split. Never accept a quote ID or supplied signature as proof. Enforce unique consumption of signature and quote and persist entitlement and receipt atomically.
- While unresolved, return 202 `{status:"pending"}`. Reconcile the same operation with `GET /v1/purchases/:quoteId`. On a lost send response, reconcile the signed transaction before any new payment. Do not rebuild or charge twice. Pending is internal to the adapter, outside `PurchaseResult`. Return 200 `{status:"success", gameId, txSignature}` only for a verified purchase or its identical replay, or `{status:"failed", reason}` on definitive payment failure. Only success changes paid ownership. Wallet cancellation before sending is local.

## Shared world map and player ranks

- `CanvasGrid` has `{width, height, chunkSize, bounds:{west,south,east,north}}`. Map provider, projection and grid settings are TBD. Do not hardcode mock dimensions. A chunk opens on first spray. Snapshot includes open chunks only. Read confirmed chunks and subscribe to live changes through Solana devnet RPC after initialization. Refresh authoritative state after subscription gaps or forks.
- `CanvasChunkDto` has `{cx, cy, pixels}`. Decode base64 `pixels` into the client's `Uint8Array`, exactly `chunkSize * chunkSize` bytes in row-major order. Palette indices 0 through 31 are valid. Byte 255 marks an empty cell. Reject invalid lengths and indices.
- `PixelInfo` has `{x, y, color, lastSprayedBy, sprayedAt}`. Use absolute in-bounds integer grid coordinates. Later sprays overwrite. Return null for all three data fields on empty cells. Index successful AZCADE Solana transaction logs only, deduplicated by signature and event ordinal, in canonical slot, transaction and log order. For painted cells resolve the last confirmed spray wallet from these events, clear attribution on moderation and map Solana slot to block time when available. Return null for unavailable attribution or time, never infer them from snapshot time or a stale event. A slot is not a timestamp. Rebuild after forks or gaps and suppress stale metadata; use finalized state for archives.
- `PlayerRank` has `{rank, wallet, displayName, pixelsSprayed, isYou}`, using nullable display name. Rank players by confirmed season pixels sprayed, descending. An overwrite does not subtract from the prior player's count. Derive `isYou` from authenticated identity. Use the same ranking for `/v1/me`, with null rank before the first spray. Tie policy is TBD. Freeze final ranks with the archived map.

### Spray

`sprayPixels(pixels)` calls `POST /v1/spray/build` with `{seasonId, pixels: SprayPixel[]}`. Each entry is `{x,y,color}`. Require 1 to 32 pixels **total** per confirmation and integer palette colors 0 to 31 and distinct positions. Validate bounds against the active grid. Compute cost from season config and confirmed Paint. For insufficient funds return `{status:"insufficientPaint", need, have}`.

Otherwise return `{transactions:[{cx,cy,transaction}]}`, always an array. Group by `floor(x / chunkSize)` and `floor(y / chunkSize)`, retaining absolute coordinates and individual colors. For the 0008 path, each same-chunk `spray_pixels` transaction requires wallet and `paint_authority` signatures. Validate every account, signer, instruction, fee payer and blockhash before co-signing. Reserve per-SGT and global sponsorship and first-use chunk budgets before signing; budget values remain TBD and block sponsorship until approved. The sponsor covers supported network fees and rent, never a purchase price.

Assign each newly authorized chunk group a globally unique server-generated `intent_id` (32 opaque bytes), included in its signed instruction and event. Persist its mapping to the confirmation, chunk group, original signed bytes and unique signature before submission. Separate intentional equal sprays require distinct IDs and signatures even under one blockhash. The program does not deduplicate these IDs. A retry reconciles the same signature and event ID, retransmitting only the original signed bytes while valid. Never rebuild an uncertain group as a new intent or resend a confirmed group.

Request wallet signatures together via MWA and track each Solana submission independently. Token burn, chunk creation if needed, pixel write and rank increment are atomic within that chunk transaction, never across groups. A failed transaction spends no Paint and grants no rank, but may still charge its sponsor a network fee. Sparse chunk creation, rent payer and confirmation latency require devnet evidence before activation.

The adapter constructs terminal `SprayResult {status, chunks, paintSpent, paint}` from confirmed outcomes and a refreshed ATA read. Each `ChunkSpray` has `{cx,cy,pixels,ok}`. Use `ok` for all succeeded, `partial` for mixed outcomes and `failed` for none succeeded. Uncertain groups remain pending; persist their identifiers and recovery state across navigation or restart and do not turn them into `ok:false`. Only resolve the terminal result after reconciling every group. Show only landed pixels and confirmed burns. A built transaction is never a receipt. Polling and recovery UX still require frontend coordination; no new mobile result shape is introduced here.

## Internal season operations

For the 0008 path there is no commit instruction, cron, commit quota, delegated-player inventory or undelegation drain. Retire `POST /internal/seasons/:id/commit` and `COMMIT_QUOTA_REACHED` from this contract; do not schedule or implement them. The following start and close routes are proposed additions for review. They are internal only and require `X-Internal-Key` plus the actual admin signature, not merely access to the internal key or `paint_authority`.

- `POST /internal/seasons/:id/start`: admin signs `start_season` on Pending SeasonState with `now >= starts_at`. Set Active. A late start must still permit close. Grants and sprays require the current season, Active and `starts_at <= now < ends_at`.
- `POST /internal/seasons/:id/close`: at expiry stop submissions and reconcile pending signatures. Admin signs `close_season` on Active SeasonState with `now >= ends_at`, setting Ended. Freeze and archive the confirmed map and ranks before Player counters are reused for another season. There are no close batches or delegation accounts.
- `POST /internal/seasons/:id/end`: admin signs `end_season` against Draft Season and matching Ended SeasonState. Copy `total_paint_generated` and mark Season Ended once. Reconcile uncertain calls from their signatures and account status before retrying.

Finalize and archive the previous season before creating another, use strictly increasing IDs and prevent overlapping windows operationally. The sponsor rejects noncurrent seasons. Grants and sprays must reject stale earlier-season IDs after rollover; resetting the spray counter for a new season must never reset daily mint allowance. Enable no lifecycle route until its account/signature contract and devnet tests pass.

## Builder portal and later work

The [web portal](../apps/web/README.md) is a static mock. Proposed builder-only routes require authenticated builder identity and ownership checks independent of player access. Keep revision history. Never let a builder set review state, reward policy or publication rights.

| Proposed route | Purpose |
|---|---|
| `GET /v1/dev/games` | List the builder's submissions with IDs, names, review status and update time |
| `GET /v1/dev/games/:id` | Read one submission and its review checklist and feedback |
| `POST /v1/dev/games` | Create a private draft. Metadata, upload validation and artifact storage contract TBD |
| `POST /v1/dev/games/:id/submit` | Submit or resubmit a specific revision for review |

Portal states are `draft`, `review`, `changes` and `live`. Only drafts and requested changes can enter review. Submission never deploys a game. Require authorized review and separate confirmed publication before live status. Third-party release also requires the written approvals in PRODUCT.md. Builder auth, reviewer permissions, MCP endpoint and tool schemas, skill distribution endpoint, Unity package names, commands and URLs are TBD. No integration should treat placeholders as live services.

Season Pass checkout, settlement and payouts remain outside Season 0. The pass is cosmetic and grants no Paint or gameplay advantage.
