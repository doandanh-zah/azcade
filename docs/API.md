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

## APK catalog pilot proposal (Stage 1)

**For approval, not enabled.** [#90](https://github.com/doandanh-zah/azcade/issues/90), scope [#91](https://github.com/doandanh-zah/azcade/issues/91) and design [#92](https://github.com/doandanh-zah/azcade/issues/92) select Android/Unity APKs and AZCADE catalog first, in dependency order without a fixed deadline. Stage 1 needs no Paint, player SGT, payment, SDK reward validation or dApp Store publication. Web games remain excluded. The [builder portal](../apps/web/README.md) is a mock. Nothing here grants third-party distribution rights, owner consent or store approval. Implementation and public delivery wait for the approved contract and activation prerequisites below.

This proposal changes only builder and Stage 1 catalog access. Player identity and reward routes above retain their SGT gates. Sponsored Solana reconciliation is a separate proposal in [#89](https://github.com/doandanh-zah/azcade/pull/89). Coordinate both API diffs before merge.

### Independent builder identity

Propose wallet SIWS on a dedicated builder HTTPS domain/URI, with chain context `solana:devnet`, statement identifying builder sign-in and an independent nonce namespace. This is an offchain signature, not a transaction or SGT check. `POST /v1/dev/auth/challenge` takes `{wallet}` and returns `{message, nonce, expiresAt}` for five minutes. `POST /v1/dev/auth/verify` takes `{wallet,message,signature}`, verifies the exact issued context and Ed25519 signature, then atomically consumes the challenge. Invalid proofs do not burn a legitimate challenge. Successful verification returns `{token,expiresAt,builder:{id,wallet}}`.

Propose a one-hour signed builder session with distinct issuer, audience, signing secret and server-generated session ID. Every builder request checks the server session's revocation status and resolves current ownership/roles. `POST /v1/dev/auth/logout` revokes that session and returns `{revoked:true}` idempotently. No refresh token in this pilot. The browser holds the bearer token in memory only, never localStorage or a URL; a reload requires signing in again. Pending operation IDs may persist without credentials. Restrict CORS to the approved portal origin and never log tokens, proofs or secrets. These lifetime and persistence choices need Zah/FE approval.

Each pilot game has one owner subject representing its team's nominated wallet. No invitations, role self-assignment, ownership transfer or wallet recovery until separately specified. Admin reviewer and publisher capabilities are provisioned server-side and may both belong to Zah. Admin sessions use their own audience and authorization, never a builder token with a client-selected role. Reject player tokens at builder/admin endpoints and builder tokens at player/admin endpoints. A wallet proof alone does not establish game authorship or distribution rights. Shared crypto primitives from [#84](https://github.com/doandanh-zah/azcade/pull/84) may be reused after review, but its fixed mainnet identity context and mandatory SGT verifier cannot be used unchanged for builders. Auth configuration needs a separate environment-doc update before implementation.

The named azcade-dev hosted acceptance profile is an explicit development-only
exception to manual configuration. It applies only to the pinned provider project
URL, never production or an unknown project/mode. Explicit settings, including
auth disabled, take precedence. Public defaults select devnet and the project
HTTPS portal context: `BUILDER_SIWS_DOMAIN=azcade.zahdoan.space`,
`BUILDER_SIWS_URI=https://azcade.zahdoan.space/` and exact browser origin
`https://azcade.zahdoan.space`, as requested in #213/#215. The former
`https://azcade-builder.vercel.app`
origin is rejected, with no allow-origin header. Changing this issuer requires
fresh wallet login: old-context tokens fail even with the unchanged signing key.
Builder IDs and existing game, revision and receipt ownership are preserved.
Database credentials remain provider environment values.
A missing independent builder key may be derived with HKDF-SHA256 from a verified
private provider secret environment value, with project/builder-purpose separation.
Public/anon or malformed roots fail closed. Provider-root rotation invalidates
these sessions. Zah confirmed browser-wallet sign-in/logout after #135/#136/#138; that
evidence does not verify draft intake, storage or publication; no APK or Stage 2 activation is implied.

### Immutable records and portal states

All builder resources use opaque IDs. A game ID differs from its catalog slug. Timestamps use ISO UTC. The following fields are required unless nullable or optional is stated.

- `GameRecord` has `{id,ownerId,slug,draftRevisionId,publishedRevisionId,updatedAt}`. Both revision pointers are nullable. The server controls owner, slug uniqueness and pointers.
- `Revision` has `{id,gameId,predecessorRevisionId,version,metadata,artifact,review,publication,submittedAt,createdAt}`. Required `predecessorRevisionId` is `string | null`: null for the initial revision, and the owned `baseRevisionId` for a successor. `version` is a positive integer concurrency version, initialized to 1; `submittedAt` is nullable. Metadata is `DraftMetadata` below, with all eight keys present even when incomplete. Art must resolve to validated approved assets, not arbitrary server-fetched URLs. `artifact` is null until finalization allocates an artifact record, then includes the current validation projection.
- `Artifact` has `{id,byteLength,sha256,packageName,versionName,versionCode,signingCertificateSha256,validationStatus}`. Hashes are lowercase SHA-256 hex, versions are server-extracted APK values, `versionCode` is a positive safe integer. A single signing certificate is proposed for the pilot; unsupported signer changes require a reviewed migration policy. Validation is `pending`, `passed` or `failed` with `failure: null | {code,message}` containing sanitized details. `id`, `byteLength` and `validationStatus` are always present. `byteLength` is `number | null`: null until the server observes the actual immutable final object byte length, including pending copy/recovery and failures before that observation. An observed length must be a positive integer within the reserved cap; never substitute the client-declared length or zero. `sha256`, `packageName`, `versionName`, `versionCode` and `signingCertificateSha256` are nullable until verified; failed extraction may leave them null. Passed validation requires `byteLength` and all identity fields nonnull. `failure` is nonnull only when failed. Declared upload hashes are claims, never verified identity. Only the server sets these fields from the stored bytes.
- `Feedback` has `{id,revisionId,message,createdAt}`. `Review` has `{state,feedback,decisionId}` with state `draft`, `inReview`, `changesRequested`, `rejected` or `approved`; `feedback` is the latest actual decision's `Feedback[]`, or `[]` before a decision. `decisionId` references that latest actual decision, or null before one exists. Do not manufacture decision records for draft creation or submission. Builders cannot overwrite feedback.
- `ReviewDecision` has exactly `{id,revisionId,outcome,feedback,createdAt}`, with outcome `approve`, `requestChanges` or `reject` and `feedback: Feedback[]`. Review reads return exactly `{review:Review,decisions:ReviewDecision[]}`. `decisions` preserves immutable history in ascending `createdAt`, then `id` order, and is empty before any decision. Actor identity and capability remain in private admin audit records and are never exposed in these client DTOs. This explicit history shape and predecessor field are proposals requiring FE agreement, not claims of deployed support.
- `Publication` has `{id,version,state,revisionId,destination,updatedAt,failure}`; `version` is its positive integer concurrency version, initialized to 1; the whole object is null before a publish attempt. State is `publishing`, `failed`, `live` or `withdrawn`. Destination is null until verified and failure is null except on definitive failure. Review decisions and publication attempts are separate records, including failed retries.

Submitted metadata and artifact identity are immutable. Only an unsubmitted draft can be patched. Changes requested or rejection permits a new draft revision linked to its predecessor; the old snapshot and decision remain. Approval covers exactly one hash and revision. An edit, new review or failed publication must never remove the previous live revision. Publish validates the replacement first, then atomically switches the public pointer. Poll and retry the same publication ID after transport uncertainty.

| Revision review and publication | FE display |
|---|---|
| `draft`, no attempt | Draft |
| `inReview`, no attempt | In review |
| `changesRequested`, no attempt | Changes requested |
| `rejected`, no attempt | Rejected |
| `approved`, no attempt | Approved awaiting publication |
| `approved`, `publishing` | Publishing |
| `approved`, `failed` | Publication failed |
| `approved`, `live`, referenced by public pointer | Live on AZCADE |
| previous published revision with `withdrawn` | Withdrawn |

Invalid combinations are rejected. The dashboard returns the active draft/review revision separately from the currently live publication, so two rows' worth of state can coexist for one game. A superseded publication retains history but is not displayed as currently live; the public pointer is authoritative. Withdrawal removes the selected active public pointer atomically, cancels any unresolved replacement, and records an audit reason. It does not delete earlier artifacts or review history.

### Draft metadata and approved options (proposal #142)

**FE agreement and independent review recorded in merged PR #144.** This specifies future intake,
not deployed routes or approved storage policy. #143 may independently store
incomplete JSON drafts without manufacturing catalog defaults.

`DraftMetadata` always has exactly
`{name,description,maker,category,themeKey,icon,keyArt,screenshots}`. Normalize
text to NFC then trim before storage and count Unicode code points, not UTF-16
units. Reject unpaired surrogates and Unicode control characters (Cc); only
description permits LF and TAB. Reject unknown keys at every request-object
level, wrong types, nonfinite numbers and unsafe integers. Use native JSON
parsing, then validate exact fields and hash the parsed body as specified below;
no custom duplicate-key parser or duplicate-key rejection guarantee is required.

| Field | Draft validation | Submit validation |
|---|---|---|
| `name` | string, 1..80 code points | same |
| `description` | string, 0..4000 code points | 1..4000 |
| `maker` | null or string, 1..80 code points | same, null remains permitted |
| `category` | null or existing category ID | nonnull category ID |
| `themeKey` | null or approved `color.game` group name | nonnull approved group name |
| `icon`, `keyArt` | null or `UrlImage` for the approved role | nonnull approved role `UrlImage` |
| `screenshots` | array, 0..8 `UrlImage` objects with unique approved screenshot URLs | 1..8 |

Category IDs remain `gameFi`, `action`, `puzzle`, `adventure`, `casual`,
`strategy`, `racing`, `sports`, `card`, `board`, `multiplayer`, `retro` from
[mobile types](../apps/mobile/features/data/types.ts). Category display names
and theme names come from the maintained registry. The intake theme allowlist
is exactly `cometCourier`, `blockBloom`, `orbitHop`, `emberRun`, `tideTiles`,
and `runeRunner`. Scalar tokens and `accentMock` tokens are not intake groups;
token existence does not approve artwork. `UrlImage` is exactly
`{kind:"url",url:string}`, preserving the existing mobile URL-image shape.
URL strings are compared exactly, without normalization, redirect following or
server fetch. No arbitrary image URL, local MOCK reference or artwork-upload
endpoint is admitted. Submitted metadata and public catalog metadata require
the submit column; only maker remains nullable. Draft nullability never weakens
publication validation.

`POST /v1/dev/games` accepts only `{name}` and creates metadata
`{name: normalizedName, description:"", maker:null, category:null, themeKey:null,
icon:null, keyArt:null, screenshots:[]}`. `PATCH` accepts only `{metadata}` and
replaces all eight keys; omitted keys are errors, not preserved values. One
unsubmitted active draft per game is allowed. Creating a successor requires an
owned immutable `baseRevisionId` in `changesRequested`, `rejected` or `approved`
and no existing unsubmitted draft (otherwise 409). Clone its metadata into the
new draft with `predecessorRevisionId` equal to that `baseRevisionId` and artifact null; never copy validation
approval. Existing live revision stays live. No synthetic review-decision route
is added.

`GET /v1/dev/metadata-options` requires the current builder session and returns
200 `{categories:[{id,name}],themeKeys:[string],assets:[{id,kind,url}]}` with
`kind` exactly `icon`, `keyArt` or `screenshot`. The server-maintainer-approved
registry is filtered by the builder's access; IDs are opaque and URLs are
approved serving URLs without private capabilities. Asset availability is
rechecked on PATCH and submit. An unavailable selection returns 400, preserving
the saved draft for correction. `assets:[]` is valid and honest: save incomplete
drafts, block submit until approved assets exist. Existing MOCK art is not
implicitly approved. The route grants no registry write or privileged URL fetch.
FE maps a selected registry asset `{id,kind,url}` to `{kind:"url",url}`;
registry `kind` selects its role and is not the image discriminator.
Artifact policy is deliberately not added to this response; uploads remain
inactive until the separate policy below is approved and configured.

### Routes and concurrency

All `/v1/dev/*` routes except auth challenge/verify require the builder bearer session and per-object ownership. `/v1/admin/*` requires the corresponding admin capability. Cross-owner access returns 403 without leaking object details. Responses include only permitted fields. Mutations take `Idempotency-Key`, bound to subject, route and canonical body. Same key/body returns the stored operation/result; conflicting reuse returns 409 `CONFLICT`. Retention must cover pending operations and audit history under the approved policy. No retry creates a second submission, review or publication.

Private draft HTTP responses use `Cache-Control: no-store, no-transform` to prevent intermediary representation transformations from weakening resource ETags. The hosted transport must preserve the exact strong validator; weak tags remain invalid preconditions.

Clients treat server ETags as opaque and replay them unchanged; local mock tags
are not server-issued preconditions. Individual revision GET responses include exactly `ETag: "revision:<uuid>:<version>"`, with canonical lowercase UUID and positive decimal safe-integer version (no leading zeros). Individual publication GET responses include exactly `ETag: "publication:<uuid>:<version>"` using publication ID and its own version. `If-Match` accepts only that single exact quoted strong value, never wildcard, weak tags or lists. Responses never share an ETag across resource types. Draft edits, finalize, submit, review and publication commands require `If-Match` for the targeted revision; withdrawal requires the publication ETag. Missing or stale preconditions return 409 `CONFLICT`. Every successful mutation of a revision representation increments its version atomically, including PATCH, upload reservation/finalization, asynchronous artifact validation results, submit, review and attached publication state changes. Immutable submitted metadata/bytes remain unchanged while review/publication projections advance. Every publication transition, including asynchronous success/failure and withdrawal, increments its own version; attached revision projection/version changes in the same transaction. An idempotent retry is resolved before rejecting its now-stale ETag. All writes recheck authorization and transition inside the transaction.

| Request | Body and success |
|---|---|
| `GET /v1/dev/metadata-options` | Approved options as specified above |
| `GET /v1/dev/games` | `GameRecord[]` |
| `POST /v1/dev/games` | `{name}` creates game and initial draft (`predecessorRevisionId:null`); 201 `{game,revision}` |
| `GET /v1/dev/games/:id` | `{game,revision,livePublication}`; nullable pointers remain null |
| `GET /v1/dev/games/:id/revisions` | `Revision[]`, each with required `predecessorRevisionId` and current `review`; full decision history uses the review GET below |
| `POST /v1/dev/games/:id/revisions` | `{baseRevisionId}` creates the next draft from an owned immutable revision; 201 `Revision` with `predecessorRevisionId: baseRevisionId` |
| `GET /v1/dev/games/:id/revisions/:revisionId` | `Revision` and ETag |
| `PATCH /v1/dev/games/:id/revisions/:revisionId` | `{metadata}` replaces draft metadata; `Revision` |
| `POST /v1/dev/games/:id/revisions/:revisionId/uploads` | `{byteLength,sha256}` reserves a private staging object and signed upload; 201 `{uploadId,uploadUrl,expiresAt}` |
| `POST /v1/dev/games/:id/revisions/:revisionId/uploads/:uploadId/finalize` | `{}` starts validation; 202 `{artifactId,status:"pending"}` |
| `GET /v1/dev/games/:id/revisions/:revisionId/artifact` | 202 `Artifact` while pending, 200 when passed or failed; 404 before allocation |
| `POST /v1/dev/games/:id/submit` | `{revisionId}` snapshots a validated draft; `{revisionId,review}` |
| `GET /v1/dev/games/:id/revisions/:revisionId/review` | `{review:Review,decisions:ReviewDecision[]}` in the exact history shape above |
| `POST /v1/admin/games/:id/revisions/:revisionId/reviews` | `{outcome,feedback}` with outcome `approve`, `requestChanges` or `reject`; `Review` |
| `POST /v1/admin/games/:id/revisions/:revisionId/publications` | `{}` requests approved artifact publication; 202 `Publication` |
| `GET /v1/admin/games/:id/publications/:publicationId` | `Publication` and publication ETag for admin recovery and withdrawal |
| `GET /v1/dev/games/:id/publications/:publicationId` | Owned `Publication` and publication ETag for recovery |
| `POST /v1/admin/games/:id/publications/:publicationId/withdraw` | `{reason}`; terminal withdrawn `Publication` |

Draft creation and list/history reads have no revision precondition. Upload bytes directly to the provider URL bound to one reserved staging object; a partial upload requires a new attempt. A provider URL is a bearer capability, not proof of validation. Finalization verifies the exact reserved upload, revision and declared size/hash. An approved game cannot be republished from a different object under the same artifact ID. An explicit retry after definitive publication failure starts a new attempt with a new key; uncertainty always reconciles the existing attempt.

Intake JSON bodies have a 65,536-byte UTF-8 limit, including whitespace; excess
returns 413 `ARTIFACT_TOO_LARGE` (also used for oversized APKs). Idempotency keys
match `^[A-Za-z0-9._~-]{1,128}$`. Hash the parsed request using SHA-256 over
[RFC 8785 JSON canonicalization](https://www.rfc-editor.org/rfc/rfc8785), before
text normalization. Key ordering/JSON whitespace do not matter; different text,
array order, null versus omission do. Thus names differing only by trimming
still conflict under the same key. Scope by authenticated builder, HTTP method,
canonical route including object IDs, and key. Atomically persist the canonical
body hash, original HTTP status/result and resource ETag with the write. Retries
recheck current authorization, then replay the stored result before stale-tag
checks; refresh GET for current state/ETag. Keep entries for pending operations
and audit retention; no TTL may reopen a duplicate write. Never store bearer
credentials or SIWS proof in operation records.

Artifact GET uses the same Artifact shape at 202 and 200; required `byteLength`
may remain null while no immutable final bytes have been observed. Finalize may
allocate a pending artifact before copy/recovery completes. Failed validation is
a terminal resource read, not a failing GET; a failure before byte observation
also keeps `byteLength` null. Submit of failed bytes returns 422.
After asynchronous changes, GET the revision for its new ETag; artifact GET
supplies no revision precondition. Poll artifact/publication at 2 seconds,
exponentially back off to 10 seconds, and stop automatic polling after 2 minutes
or leaving the view. Pending remains pending, with manual resume by GET. Honor
valid `Retry-After` (delta seconds or HTTP date) on 429/503 as the minimum delay,
even beyond the poll window. Never auto-finalize, submit or generate new keys.

| Outcome | Client recovery |
|---|---|
| 400 `BAD_REQUEST` | Correct invalid metadata/body/key; no silent defaults |
| 401 `UNAUTHORIZED` | Clear session and sign in again |
| 403 `FORBIDDEN` | Stop, no object details or ownership inference |
| 404 `NOT_FOUND` | Artifact not allocated yet or resource absent, never success |
| 409 `CONFLICT` | Refresh revision/ETag and reconcile; explicit edit needs new key |
| 413 `ARTIFACT_TOO_LARGE` | Choose smaller input; no automatic reservation retry |
| 422 `ARTIFACT_REJECTED` | Show sanitized failure; explicit new upload attempt |
| 429 `RATE_LIMITED` | Honor Retry-After, keep operation identity |
| 503 `PILOT_NOT_ACTIVE` | Policy missing or quota unavailable; keep draft, stop writes |
| Network/500 uncertainty | GET current state, replay identical request/key if needed; never assume failure or create a second operation |

Additional proposal errors keep the existing envelope: 409 `CONFLICT` for stale/invalid transitions, 413 `ARTIFACT_TOO_LARGE`, 422 `ARTIFACT_REJECTED` for failed APK validation and 503 `PILOT_NOT_ACTIVE` for missing activation policy. Existing 400/401/403/404/429/500 apply. Return 202 for ongoing validation/publication, not a definitive failure. Feedback must be escaped by FE and cannot contain credentials or artifact access tokens.

### Artifact policy and delivery proposal

**Proposed private dev safety settings, not measurements or activation approval:**
maximum APK 50 MiB (52,428,800 bytes), owner reserved plus stored Q = 300 MiB
(314,572,800 bytes), global reserved plus stored G = 512 MiB (536,870,912 bytes),
and at most three active grants per owner. A grant is active while its staging
capability is unexpired OR its copy/finalization remains unresolved or in flight.
Token expiry can end an active-grant count only when no such work remains;
it never releases byte charges. Before issuing EVERY staging grant,
atomically reserve against both owner and global budgets the actual enforced
bucket maximum B for staging PLUS B for immutable-copy headroom, independently
of client-declared byteLength. Never reserve merely the declared size: the
capability can upload any size up to B. Include all stored staging,
failed/quarantined and final objects and outstanding reservations, without
double-counting bytes already covered by a reservation. With enforced B =
50 MiB, one new grant reserves 2B = 100 MiB. The selected Q = 6B supports the
bounded replacement scenarios below, subject to actual available global capacity.

| Scenario (B = 50 MiB) | Owner charge including new grant |
|---|---|
| Failed/quarantined attempt retains staging B and actual or uncertain copy at most B; corrected new grant reserves 2B | at most 4B = 200 MiB |
| Old live final at most B and still-retained old staging B; replacement reserves staging B plus copy headroom B | at most 4B = 200 MiB |
| Old live pair at most 2B, failed/uncertain replacement pair at most 2B, corrected new grant reserves 2B | at most 6B = 300 MiB |

These are capacity examples, not unlimited history or retries. Count all other
games, retained history and outstanding grants against the same owner/global
budgets. Admission is atomic: post-reservation owner charge <= Q, global charge
<= G (including other owners), and active grants <= 3. Equality admits only if
all other prerequisites hold. Acceptance must cover equality at each byte budget,
rejection at one byte over either owner or global budget, and rejection of a
fourth active grant even when bytes would fit. Capacity rejection returns
503 `PILOT_NOT_ACTIVE` without changing the live pointer or releasing charges
early. Expired but retained objects still consume bytes even when their grants
no longer count as active.

Only verified replacement publication success atomically switches the live
pointer. A failed or uncertain replacement preserves the old live version's
availability; reconcile the existing publication ID before retries. None of
these scenarios bypasses applicable publication or distribution gates.

Keep the full staging B charge through the provider token expiry, applicable
retention and confirmed deletion, including rejected, unfinalized and uncertain
grants. Finalization or a smaller observed upload never releases that staging
charge. Before copying, verify the actual size is within B and the reserved
headroom; never copy beyond reserved capacity. A confirmed immutable copy
converts its headroom reservation to actual stored bytes, releasing only the
unused copy headroom. If no copy was made, release headroom only after confirmed
absence and reconciliation proves no copy is in flight or can still complete.
Failed/quarantined copies retain their actual-byte charge until eligible cleanup
and confirmed deletion; uncertain copies retain full headroom until reconciled.
Live/submitted final objects retain their charge. Serialize owner/global changes
and reconcile failed/uncertain provider writes before releasing capacity.
Exhausted capacity returns 503 `PILOT_NOT_ACTIVE`, not an unreserved attempt.

The [current Supabase limits guide](https://supabase.com/docs/guides/storage/uploads/file-limits)
labels the Free maximum “50 MB”; it does not establish that this project's
configured global and bucket limits accept 52,428,800 bytes. Keep uploads
disabled until actual byte-limit configuration and boundary upload acceptance
are verified on the selected project/bucket, including both quota boundaries
and B-byte / B+1-byte uploads. If the bucket cap differs, reserve its verified
true worst case for staging and copy or block activation. Activation must
enforce verified B <= the selected 50 MiB maximum and Q >= 6B; any different
actual configuration still requires capacity review. An unknown, unbounded or
above-policy cap blocks activation. A lower actual limit requires an
explicit reviewed effective cap, never a silent MB/MiB conversion. No provider
credentials, configuration change or real upload is part of this docs PR.

Retention proposal: staging becomes cleanup-eligible at `expiresAt + 24h`;
failed/quarantined objects seven days after terminal failure; unsubmitted final
objects 30 days after finalization. Submitted/live artifacts and audit history
are never automatically deleted by these rules. Recheck references and pending
operations before deletion. These are eligibility rules, not a claim of an
implemented cleanup job; retain quota charges until deletion is confirmed.

The grant wire fields remain `{uploadId,uploadUrl,expiresAt}`. The server creates
one unique staging object with upsert disabled. The returned absolute HTTPS URL
is the native provider signed upload URL, carrying its query capability; use it
exactly, without rebuilding a path or adding credentials. `expiresAt` is the
provider's actual two-hour expiry, not a locally shortened claimed revocation.
A replay returns the original grant/expiry, never silently refreshes it.

Native browser request, following official
[uploadToSignedUrl source](https://github.com/supabase/storage-js/blob/master/src/packages/StorageFileApi.ts)
and [reference](https://supabase.com/docs/reference/javascript/storage-from-uploadtosignedurl)
(checked 2026-12-16): `PUT uploadUrl`, headers `Content-Type:
application/vnd.android.package-archive`, `Cache-Control: max-age=0`,
`x-upsert: false`; body is the raw APK ArrayBuffer, not JSON, base64 or FormData.
Use `credentials: "omit"` and `redirect: "error"`. No Authorization, apikey or
AZCADE bearer header is required. Let the browser set Content-Length. Provider
success confirms only staging upload; finalize and server validation still
follow. Provider responses are not the AZCADE error envelope. Missing/expired
capability or transport uncertainty requires reconciliation, not overwrite or
an assumed successful finalize. A genuinely new attempt reserves a new object
with an explicit new key after refreshing the revision. No new SDK dependency.
The capability is scoped to an object, not proof of an exact byte length/hash;
AZCADE checks actual bytes at finalization. Never log the URL or token.

Only signed APK files enter a private Supabase bucket. Use server-generated owner/game/revision/object namespaces, RLS and server object authorization. No anonymous draft listing, public bucket or overwriteable approved path. Validate declared length before upload and enforce the actual stream length, hash and detected file type. A storage filename or MIME header is no proof. Required max APK bytes, per-owner quotas, retention/deletion and storage plan limits must be approved before uploads activate; missing policy disables uploads rather than using guessed defaults.

Propose native [Supabase signed upload URLs](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl), documented valid for two hours. Return the provider expiry honestly. Authorization checks owner, revision, size reservation and quota before issuing a URL scoped to one staging object. Bucket limits enforce uploaded size; post-upload checks reject mismatch. Do not proxy a large APK through the Edge Function. [Project and bucket limits](https://supabase.com/docs/guides/storage/uploads/file-limits) must support the selected APK bounds.

Finalization creates a distinct unique server-owned immutable object, never grants the uploader write access to that key, and validates that exact copy. A still-valid upload URL can change only its staging object, never submitted or published bytes. Compute and verify final hash/size after the copy; validation and submission bind the final key and digest. Do not infer token revocation from finalization. Expired staging cleanup waits until the provider URL expires plus the approved retention interval, while submitted artifacts and audit history follow their own policy. Copy/validation remains pending until storage operations and final identity checks succeed.

A separate isolated validator computes SHA-256, parses the APK manifest and verifies signatures with an approved pinned Android toolchain, including certificate digest (see [apksigner](https://developer.android.com/tools/apksigner)). Require matching package and signer across replacements and strictly increasing versionCode against prior accepted versions; bind all results to exact immutable bytes. Scanner and validator versions, resource limits, quarantine and review checklist are approval dependencies. Verification does not execute the app, prove Unity provenance or establish copyright/distribution consent. Signing keys stay with their legitimate owner and are never uploaded to AZCADE.

Propose AZCADE-managed private APK storage as the pilot destination. Its verified identity is `{kind:"azcadeApk",artifactId,publishedRevisionId}` with internal storage mapping, not an arbitrary builder URL. Public delivery is disabled until owner distribution consent, applicable distribution rights and security/storage policy are recorded and admin-verifiable under #91. AZCADE approval, catalog publication and third-party dApp Store approval are distinct. Catalog-first grants none of those permissions by itself. No dApp Store destination is required for Stage 1.

Propose `GET /v1/catalog/games`, `GET /v1/catalog/games/:slug` and `POST /v1/catalog/games/:slug/downloads` as a separate, public Stage 1 surface, subject to FE/Zah agreement. Existing protected `/v1/games` routes above retain their current auth requirements. Public reads return only active published, approved revisions eligible under the distribution policy. They require no SGT or player session and include no personalized ownership. Paid listings remain blocked under the existing currency policy; no unknown price becomes free.

`GET /v1/catalog/games` returns `CatalogGame[]`; the slug detail route returns one `CatalogGame` or 404. Its exact required fields are `{id,name,maker,category,themeKey,icon,keyArt,screenshots,description,publishedRevisionId,launch,rewardEligibility}`. Public `id` is the unique catalog slug used by the detail/download routes, matching the existing catalog-slug convention; it is not the opaque private `GameRecord.id`. `publishedRevisionId` is a distinct opaque immutable revision reference. The exact projection uses normalized `name`, `description`, nullable `maker`, nonnull category and one of the six approved theme groups from the submit-valid metadata above. `icon` and `keyArt` are nonnull `UrlImage` objects, exactly `{kind:"url",url:string}`; `screenshots` is an array of 1..8 such objects with unique approved screenshot URLs. No nullable draft selection reaches this DTO. All fields are projected only from the currently approved published revision. Public art URLs must be approved serving assets, never private staging paths.

`launch` is `{packageName,versionName,versionCode,sha256,signingCertificateSha256,destination}` using server-verified artifact values. Destination is exactly `{kind:"azcadeApk",artifactId,publishedRevisionId}`; both revision references must match. Artifact ID is an opaque reference, never a bucket key or access token. No owner ID, storage key, upload URL, review notes, personalized `owned` or local `installed` appears in the public response. `rewardEligibility` is exactly `{eligible:false}` until separately approved reward activation. Publication does not mint Paint, register an SDK game or grant onchain eligibility. No package is derived from a slug.

This Stage 1 DTO deliberately contains no `price` or `paintPerRound`. It cannot be cast to `GameDto`, and FE must not supply `free`, zero reward, ownership or another guessed value to make that cast work. Stage 1 having no payment flow does not authorize publishing paid submissions as free. Price eligibility and the explicit free-distribution authorization for each admitted revision must be approved and recorded before public listing; unresolved or paid records remain blocked. This admission policy is proposed for review, not a new economy decision.

Synthetic structural example, assuming its three URLs belong to an approved
role registry for illustration only (no real asset approval is asserted):

```json
{
  "id": "example-game",
  "name": "Example Game",
  "maker": null,
  "category": "action",
  "themeKey": "cometCourier",
  "icon": { "kind": "url", "url": "https://example.invalid/icon.png" },
  "keyArt": { "kind": "url", "url": "https://example.invalid/art.png" },
  "screenshots": [{ "kind": "url", "url": "https://example.invalid/screenshot.png" }],
  "description": "Synthetic contract example",
  "publishedRevisionId": "revision-example",
  "launch": {
    "packageName": "invalid.example.game",
    "versionName": "1.0",
    "versionCode": 1,
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "signingCertificateSha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "destination": { "kind": "azcadeApk", "artifactId": "artifact-example", "publishedRevisionId": "revision-example" }
  },
  "rewardEligibility": { "eligible": false }
}
```

The example is neither a real APK nor validation evidence. FE must explicitly adapt this proposal, preserve nullable display values and avoid invented balances, prices or player ownership.

Download resolution takes `{publishedRevisionId}` and rechecks the active pointer, consent and validated destination before returning `{publishedRevisionId,downloadUrl,expiresAt,sha256,byteLength}`. The published artifact and download response require a nonnull positive server-observed `byteLength` and complete verified identity; private pending nullability never relaxes publication admission. A stale revision returns 409. Apply configured anonymous request/rate budgets without collecting device inventory. Propose a sixty-second authorized URL for the exact private object. It can outlive a later withdrawal for its remaining lifetime and downloaded copies cannot be recalled; withdrawal stops new URLs immediately. Do not promise immediate revocation of existing signed URLs. Automatic/silent installation is outside this contract; FE must use an approved Android user-consent flow and verify the actual installed package locally. No upload of installed-app inventory.

### Approval and implementation boundaries

Before implementation approve builder auth/session and browser wallet integration, the DTO/routes/status mapping, storage/validation limits and toolchain/deployment plan. Before public publication/download also record game-owner consent and applicable distribution authorization under #91. These gates can be tracked independently; private drafts do not imply public APK delivery permission. No Paint, payment, program deployment, SDK rewards, MCP service or dApp Store publication is a Stage 1 dependency. A later rights or scope change returns through an approved product decision.

Implementation issues will be created only after Zah reviews the proposed list. Each needs a small scoped brief and independent review: builder auth/ownership; schema/RLS/audit; private staging/finalization; isolated APK validation; draft/history and submission; admin review; publication/withdrawal; catalog/download resolver; FE integration and pilot E2E. The breakdown and dependencies are in the PR description. Stage 2 keeps the existing SGT, SDK evidence, Paint and chain gates. Season Pass, settlement and payouts remain outside Stage 1.


### Private validator lease foundation (#166, future internal protocol)

This protocol is internal only, not implemented HTTP or a deployed worker. The
append-only `artifact_leases` and `artifact_reports` ledgers project effective job
state without updating guarded `artifact_jobs`, artifacts or live pointers.
Provisioning is operator-only: generate 32 random bytes as an `avw_`-prefixed
capability, keep the raw value only in worker environment, and persist only its
SHA-256 lowercase hex digest. Credentials bind a worker UUID, explicit `validate`
and/or `probe` scopes and at most 24 hours of database-clock lifetime; revocation
and rotation immediately invalidate old credentials. No client registration,
builder/admin/player JWT reuse or privilege escalation is permitted. Only the
trusted backend service may look up hashes or invoke lease/report primitives.
Worker credentials never confer database or provider access.

Future routes reject unknown body fields and use `Authorization: Bearer avw_...`:

| Route | Exact request | Response |
|---|---|---|
| `POST /internal/artifacts/jobs/lease` | `{}` | 204 when no eligible work; 200 `{leaseId,jobId,artifactId,generation,expiresAt}` |
| `POST /internal/artifacts/leases/:id/prepare` | `{generation}` | 202 `{status:"pending"}` while server-owned immutable copy recovery is unresolved; 200 `{status:"ready",artifactId,byteLength,sha256,downloadUrl,expiresAt}` only after exact final object readiness |
| `POST /internal/artifacts/leases/:id/result` | `{generation,result}` | 200 `{result}` after storing a trusted report or identical replay |

`result` is exactly `{outcome:"passed",byteLength,sha256,packageName,versionName,
versionCode,signingCertificateSha256,validationProfileId}` with complete validated
Artifact identity and the required canonical profile UUID proposed below,
or `{outcome:"failed",code}` for definitive rejection, or
`{outcome:"retryable",code}` for infrastructure/toolchain uncertainty. Codes are
`size`, `digest`, `apk`, `signature`, `security`, `toolchain`; messages are fixed sanitized
server copy, never raw tool output. Retryable outcomes keep validation pending.
Only definitive byte/manifest/signature evidence or known official malware
detection under the proposed profile may reject an APK; timeouts,
crashes or missing tools cannot assert corruption. Passed identity must match the
reserved length/hash and cap. Replacement package/signer continuity and increasing
versionCode remain mandatory at trusted completion (#156), which atomically
updates the exact artifact and current revision version without changing an old
live pointer or making a superseded artifact current.

The backend computes the result hash from canonical stored JSON, never trusts a
caller-supplied hash. Same lease plus equal result is idempotent while current;
different result, stale generation or expired lease returns 409 `CONFLICT`.
Revoked, expired or scope-mismatched credentials return 401. Credentials are
rechecked before replay. Each lease lasts 300 seconds, binds worker, credential,
job, artifact and monotonic job generation, and permits at most one unfinished
unexpired lease per worker and job. Claims/reports serialize in the database;
expired or retryable work can be reclaimed with a new generation. No renewal or
automatic mutation/release of foundation artifacts is provided.

Prepare rechecks the same identity, generation, expiry and credential. Its internal `sha256` is the reserved expected digest for worker comparison, not verified public Artifact identity. The worker must hash the immutable download itself. Its URL is
an HTTPS signed download capability for the server-selected private final object,
valid for at most 60 seconds and never beyond the lease. It contains no provider
service credential. No input may choose a bucket, key, URL, artifact, worker or
client actor. Raw capabilities, download URLs, provider headers and tool output
must never enter reports, audit, fixtures or logs. No actual prepare/copy/download
adapter exists in this foundation.

The future trusted worker runs outside Edge Functions in an isolated process with
pinned Android build-tools 37.0.0 and JDK 17. One job per worker, maximum 50 MiB
input, 1 GiB memory, two CPU cores, 120-second wall timeout and 512 MiB disposable
scratch are the private validation budget; refuse work when unavailable. Parse
manifest, check exact size/hash and `apksigner` signatures without installing or
executing the app. Availability on a host is not registered validation evidence.
These integrity checks establish neither gameplay proof nor malware safety.
The validation profile below is a contract proposal, not implemented policy or
activation evidence. Its FE-visible security failure requires frontend agreement
before merge; this foundation does not claim malware-clean status or public
distribution permission.

### Proposed private validation profile (#198)

This proposal selects ClamAV 1.5.5 from the official linux/arm64 image
`clamav/clamav:1.5.5_base-debian13-slim`, pinned to
`sha256:e0fd14a48dc3188cf87fd366c444492257525066d4ab37b9b6a2d4365104be80`.
Use a complete, signature-verified official database snapshot, mounted read-only
for the whole job. Pin actual engine/runtime image, Android build-tools 37.0.0
apksig JAR, JDK 17, binary-manifest helper and database SHA-256 identities.
Neither an installed tool nor a client-declared digest is validation evidence.

A privileged operator provisions a private validation-profile UUID bound to the
worker UUID and exact credential hash. It records those immutable identities,
official database versions and timestamps, last successful verification/update
check and profile expiry. Credentials and profile authorization last at most
24 hours; profile expiry cannot outlive its bound credential. No browser can
register a profile or choose its worker, tools or actor. At report acceptance,
use the database clock: the successful official verification/update check must
be no older than 24 hours, and the signed daily database publication must be no
older than 72 hours. Unknown, future, stale, revoked or mismatched records fail
closed. Main/bytecode databases still require valid official signatures; their
older release timestamps alone do not make a current daily snapshot stale.
These are selected dev operational limits, not measurements or a safety guarantee.

The required internal passed-report `validationProfileId` must identify that
currently authorized operator profile for the exact reporting credential and
lease generation. Recheck authorization, profile freshness and actual hashes
before work and again before accepting a report, including an idempotent replay.
A trusted worker may report passed only after actual bounded bytes and SHA-256
from the immutable final snapshot match the reserved claims, binary manifest and
signatures yield complete package/version/signer identity, replacement continuity
passes, and a complete scan finishes without detection. The profile UUID alone
is no substitute for this execution. No browser-supplied scan or gameplay result
is accepted. Structural extraction proves neither Unity provenance nor rights.

One job must have hard limits of 1 GiB RAM, swap disabled, two CPU equivalents,
120 seconds wall time, 512 MiB total writable scratch and at most 50 MiB input.
Use fixed tools with bounded pipes, minimal privileges, read-only root/snapshot/
database and no scan-time network. Enforce an uncatchable container kill deadline;
a cooperative SIGTERM timeout alone is insufficient. Do not install or execute
the submitted app. The [sample evidence](../services/api/builder/artifacts/validator/linux-scan-evidence.md)
proves only its recorded sample: full 50 MiB/archive stress, hard deadline and
repeatable restart readiness remain activation prerequisites. Do not increase
budgets silently to make a workload pass.

Known official malware detection uses internal `{outcome:"failed",code:"security"}`
and quarantines/rejects the artifact. The proposed FE-visible result is existing
`validationStatus:"failed"`, `failure:{code:"security",message:"APK security validation failed."}`
and terminal Artifact GET 200, with no new portal state. **Frontend agreement is
required for this code/message before merge or implementation.** Raw signatures,
paths, scanner output and capabilities must not enter public responses or audit.

Incomplete, skipped, encrypted or overlimit archives, heuristic limit alerts,
stale databases, unsupported parsers, timeout, crash, OOM and unavailable tools
produce `{outcome:"retryable",code:"toolchain"}` and remain pending. They are
neither clean nor proof of malware or invalid gameplay. Distinguish a genuine
known detection from heuristic resource-limit alerts; ambiguous output is
retryable. Recovery preserves the existing job and reserved bytes, never blindly
issues another grant or copy.

True terminal completion must atomically persist the exact artifact result and
advance the attached revision version once, preserving immutable reports and
current-credential replay checks. Superseded work cannot regain the current
pointer; previous live artifacts stay available. Current structural inspection
or report-ledger success alone cannot pass an Artifact. Profile storage,
attestation checks, scanner execution and trusted completion still require
separate reviewed implementation and acceptance. Public publication remains
subject to its separate review, consent and distribution gates. Routes, ETags,
polling, quotas and the nine portal states are unchanged.

Official references: [ClamAV scanning](https://docs.clamav.net/manual/Usage/Scanning.html),
[FreshClam verification and updates](https://docs.clamav.net/manual/Usage/Configuration.html#freshclamconf).

`probe` is reserved for a separately reviewed operator-preprovisioned bounded
capacity probe, never usable to claim validation work. No probe controller,
arbitrary URL fetch, probe jobs, fake evidence or automatic policy activation is
implemented here. Later probe input must bind an operator job ID and requested
B <= 52,428,800 bytes; evidence must record actual private bucket configuration
and B-byte/B+1-byte acceptance before effective-cap approval. Public FE wire and
all byte/grant quotas above remain unchanged.

### Isolated operator capacity acceptance (#184)

Only on the pinned azcade-dev project, `POST /internal/artifacts/capacity-probes/:id/run`
accepts exactly `{}` and a registered probe-scope `Bearer avw_...` capability.
The opaque UUID selects an operator-provisioned immutable job; no query parameters,
bucket, key, URL, B or worker identity are accepted from the request. Browser
Origin requests are forbidden. No browser CORS is granted. The normal `/api`
function base applies. Bodies are bounded to 65,536 UTF-8 bytes.

A completed invocation returns 200 numeric evidence `{outcome,observedCap,statusB,
bytesB,statusOver,bytesOver}` with outcome `verified`, `failed` or `unknown`.
This is test evidence, never upload activation. Invalid input is 400, invalid
credentials 401, browser Origin 403, conflicting one-shot claims 409, excessive
body 413 and unavailable infrastructure 503, using the existing error envelope.
Unknown internal paths/methods return 404. Network uncertainty requires operator
reconciliation of the same job, never automatic retry or a new capability.
No credentials, signed provider URLs or provider messages appear in responses.

Operator capacity evidence preserves actual `statusOver`. New records also include
`effectiveStatusOver` and `errorCodeOver` (nullable number and fixed code).
HTTP 400 counts as size rejection only with a documented effective 413,
EntityTooLarge envelope and provider-confirmed absence. Generic 400 is never
capacity proof. Immutable legacy six-field evidence is retained unchanged.
