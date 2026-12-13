# API contract

Status: **draft v0**. This file is the source of truth. Change it in the same PR as the code.

Base URL: see `docs/ENVIRONMENTS.md`. All paths below are relative to it. All bodies are JSON, UTF-8.

## Conventions

- Versioned paths: every public route starts with `/v1`.
- Auth: `Authorization: Bearer <session token>` from `/v1/auth/verify`.
- Game SDK calls also send `X-Game-Key: <game public key>` issued when a game is approved.
- Internal routes use `X-Internal-Key` and are never called from the app.
- Amounts: USDC in base units (6 decimals) as strings, paint as integers.
- Public keys: base58 strings. Transactions: base64 serialized, versioned transactions.
- Timestamps: ISO 8601 UTC.
- Transaction-building endpoints return an unsigned or partially signed transaction. The **client** signs with MWA and sends it through the Magic Router. The API never holds user keys.

### Error format

```json
{ "error": { "code": "PAINT_CAP_REACHED", "message": "Daily paint cap reached" } }
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Invalid body or params |
| 401 | `UNAUTHORIZED` | Missing or expired session |
| 403 | `NO_SGT` | Wallet does not hold a Seeker Genesis Token |
| 403 | `FORBIDDEN` | Wrong role or game key |
| 404 | `NOT_FOUND` | Unknown resource |
| 409 | `ALREADY_IN_FACTION` | Player already joined a faction this season |
| 409 | `SEASON_NOT_ACTIVE` | Action needs an active season |
| 422 | `SESSION_REJECTED` | Invalid, expired or conflicting result, or failed anti-cheat |
| 429 | `RATE_LIMITED` | Too many requests |
| 429 | `PAINT_CAP_REACHED` | Daily paint cap reached |
| 500 | `INTERNAL` | Unexpected error |

## Public

### `GET /v1/health`
`200 { "ok": true, "cluster": "devnet", "programId": "..." }`

### `GET /v1/seasons/current`
```json
{
  "id": 1,
  "status": "active",
  "startsAt": "2027-02-08T00:00:00Z",
  "endsAt": "2027-03-07T23:59:59Z",
  "canvas": { "width": 128, "height": 128, "chunkSize": 64 },
  "paintPerPixel": 1,
  "dailyPaintCap": 0,
  "passPriceUsdc": "3000000"
}
```
Values above are shape examples, real values come from the onchain `Season` and `SeasonState` accounts. `status` comes from `SeasonState` (`pending`, `active`, `ended`) while the season runs, and from `Season` after `end_season` (`ended`, `settled`).

### `GET /v1/factions?season=<id>`
`200 { "factions": [ { "id": 0, "name": "Superteam Vietnam", "color": "#E63946", "pixels": 0, "players": 0 } ] }`

### `GET /v1/games`
`200 { "games": [ { "slug": "...", "name": "...", "dev": { "name": "...", "profileUrl": "..." }, "dappStoreUrl": "...", "iconUrl": "..." } ] }`

### `GET /v1/games/:slug`
Game detail, including credits (`"Made by <Dev> · Published by AZCADE"`).

### `GET /v1/canvas/:seasonId/snapshot`
Cached full canvas for first paint of the screen. Live updates come from subscribing to `CanvasChunk` accounts on the ER endpoint, not from this API.
```json
{ "seasonId": 0, "width": 128, "height": 128, "chunkSize": 64, "slot": 0, "pixels": "<base64, 1 byte per pixel = faction id, 255 = empty>" }
```

Each pixel records only its faction or empty state. The snapshot slot identifies the read, not the placement time. Neither the snapshot nor a live chunk identifies the player or when a pixel was placed.

### `GET /v1/leaderboard/factions?season=<id>`
`200 { "factions": [ { "id": 0, "pixels": 0, "players": 0, "rank": 1 } ] }`

Read both counts from the season's `Faction` account. `players` counts members, including those with no pixels.

## Auth

### `POST /v1/auth/challenge`
Body: `{ "wallet": "<base58>" }`
`200 { "message": "<SIWS message>", "nonce": "...", "expiresAt": "..." }`

### `POST /v1/auth/verify`
Body: `{ "wallet": "<base58>", "message": "...", "signature": "<base58>" }`

Server:
1. Verifies the signature and the nonce (single use, 5 minute expiry).
2. Checks via Helius that the wallet holds a Seeker Genesis Token. Records the SGT mint.
3. Issues a session token (24 h).

`200`
```json
{
  "token": "<session token>",
  "player": { "sgtMint": "...", "wallet": "...", "hasPlayerAccount": false },
  "initPlayerTx": "<base64 transaction>"
}
```
`hasPlayerAccount` describes the account before signing. Check for `initPlayerTx` separately.

| Player state | `player.hasPlayerAccount` | `initPlayerTx` |
|---|---|---|
| No account for the verified SGT mint | `false` | `init_player` co-signed by `paint_authority`, then `delegate_player` in the same transaction |
| Existing, undelegated | `true` | `delegate_player` only |
| Already delegated | `true` | Field omitted |

When present, the transaction carries the required authority signatures per `docs/ONCHAIN.md`. The player signs with MWA and sends through the Magic Router.

Errors: `401 UNAUTHORIZED`, `403 NO_SGT`.

## Player (Bearer)

### `GET /v1/me`
```json
{
  "sgtMint": "...",
  "wallet": "...",
  "faction": { "id": 0, "name": "..." },
  "paint": { "balance": 0, "earnedToday": 0, "dailyCap": 0 },
  "hasSeasonPass": false
}
```
Always include `faction`. Return `"faction": null` if `Player.faction_id` is 255 or `Player.season_id` differs from the current season. Otherwise return the current faction's ID and name. Zero is a valid faction ID.

Read `balance` from `Player.paint_balance` and `dailyCap` from `SeasonState.daily_paint_cap`. Return `Player.paint_earned_today` as `earnedToday` only when `Player.day_index` matches the current UTC day (Unix days since epoch). At midnight UTC, return zero until the first grant of the new day resets the stored counter. Never source these fields from the DB.

### `POST /v1/factions/:id/join`
Returns a `join_faction` transaction for the player to sign. It runs on the ER, so the app sends it through the Magic Router. One faction per season.
`200 { "transaction": "<base64>" }` · `409 ALREADY_IN_FACTION`

### `POST /v1/spray/build`
Optional helper. Body: `{ "pixels": [ { "x": 10, "y": 20 } ] }` (max 32 per tx).
`200 { "transaction": "<base64 spray_pixels tx>" }`
The app may build this transaction itself from the IDL instead.

### `POST /v1/pass/checkout`
Season 1 (not built for Season 0, decision 0003).
Returns a `buy_season_pass` transaction (USDC transfer to the season vault).
`200 { "transaction": "<base64>", "priceUsdc": "3000000" }`

## Game SDK (Bearer + `X-Game-Key`)

### `POST /v1/sdk/sessions`
Body: `{ "gameId": "<game public key>" }`
`201 { "sessionId": "...", "startedAt": "...", "nonce": "..." }`

Require `gameId` to match `X-Game-Key`. The server generates an unpredictable single-use nonce for this session, bound to the authenticated SGT mint and game. It expires one hour after the server's `startedAt`. This nonce is separate from the SIWS challenge.

### `POST /v1/sdk/sessions/:id/result`
Body:
```json
{ "nonce": "...", "outcome": "win", "score": 1200, "durationMs": 95000 }
```
`outcome`: `win` | `loss` | `complete`.

1. Authenticate every attempt, including retries. Check the session ID, SGT mint, game key and nonce together. Reject mismatches without consuming the rightful player's nonce.
2. On first submission, atomically require an open, unexpired session, consume its nonce and persist the submitted fields. Only one request can claim a session. Reject an expired first submission or a changed result with `422 SESSION_REJECTED`.
3. Treat all submitted fields as claims. Verify the result against server-side game rules and evidence, including elapsed server time, minimum duration, sessions per hour and score range. Reject unverifiable results with `422 SESSION_REJECTED`. Compute paint only from the approved per-game table.
4. Persist the signed `grant_paint` transaction and signature before submitting as `paint_authority` through the Magic Router. If submission or confirmation is uncertain, reconcile that signature. Never sign a second grant for the same session.
5. Store the terminal response before replying. On confirmation, use the actual `PaintGranted.amount` after the onchain cap clamp and read the updated paint as for `/v1/me`. A zero clamp returns `429 PAINT_CAP_REACHED`.

An identical retry (same bound session, nonce and result fields) retrieves the stored response even after nonce expiry. While processing or awaiting reconciliation, return `202 { "status": "pending" }`. Retry the same request with backoff. Neither concurrent requests nor retries start another grant. Only a confirmed success reports paint earned.

The stored receipt preserves the original `paint` snapshot. An identical retry returns that snapshot unchanged, even after a spray, another grant or a UTC day change. Read `Player` again for the live balance.

`200 { "paintAwarded": 10, "paint": { "balance": 10, "earnedToday": 10, "dailyCap": 10 }, "txSignature": "..." }`

These are example values only. The daily cap comes from the active season.

## Dev portal (Bearer, role `dev`)

Season 1 (not built for Season 0, decision 0003).

### `POST /v1/dev/games`
Body: `{ "name": "...", "apkUrl": "...", "payoutWallet": "<base58>", "description": "...", "credits": "..." }`
`201 { "id": "...", "status": "in_review" }`

### `GET /v1/dev/games`
`200 { "games": [ { "id": "...", "status": "in_review | approved | live | rejected", "gameKey": "<present when approved>" } ] }`

### `GET /v1/dev/payouts`
`200 { "payouts": [ { "seasonId": 1, "paintGenerated": 0, "amountUsdc": "0", "claimable": false } ] }`

## Internal (`X-Internal-Key`)

### `POST /internal/seasons/:id/commit`
Calls `commit_season_accounts` on the ER for the canvas chunks and other season accounts. Called by cron; cadence decided in Step 3.

### `POST /internal/seasons/:id/end`
Calls `close_season` on the ER in batches until every season account and player is undelegated, then `end_season` on Solana.

### `POST /internal/seasons/:id/settle`
Season 1. Calls `settle_season` after `end_season` is confirmed.

## Rate limits (defaults)

| Route group | Limit |
|---|---|
| `/v1/auth/*` | 10 per minute per IP |
| `/v1/sdk/*` | 60 per minute per player |
| other `/v1/*` | 120 per minute per player |
