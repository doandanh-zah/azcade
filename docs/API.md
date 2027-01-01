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
2. `POST /v1/auth/verify` takes `{wallet, message, signature}`. Check signature over the exact issued bytes, context, wallet and expiry. Consume the nonce atomically once before verifying ownership. Deny reuse. Perform server-side Helius Mainnet RPC verification of any genuine SGT held by that wallet. An inconclusive RPC response or timeout always fails closed with `500 INTERNAL` and never downgrades a broken RPC check to `seekerVerified: false`. Never trust the client's mint, device claim or wallet-to-player association.
3. Issue a 24-hour session bound to the verified wallet and optional SGT mint. Return `{token, player:{sgtMint, wallet, seekerVerified, hasPlayerAccount}, initPlayerTx?}`. In Milestone 1, wallets without an SGT NFT still complete SIWS sign-in and receive a 24-hour session with `sgtMint: null` and `seekerVerified: false`. Strict SGT enforcement (`403 NO_SGT`) is reserved for Phase 2 `$AZC` reward claims (and opt-in via `PLAYER_REQUIRE_SGT=true`). When an SGT mint is present, one player per SGT mint applies; reject mismatched existing wallet bindings and do not return a second player's data.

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
- `GameDto` has `{id, name, maker, category, themeKey, icon, keyArt, screenshots, description, azcPerRound, price, owned}` (per Decision 0011, `paintPerRound` is renamed to `azcPerRound`; legacy `paintPerRound` in stored metadata is accepted during transition). Use slug as ID, category ID, approved design token group key and URL images `{kind:"url", url}`, with an array for screenshots. Mock image keys are local only. Maker and `azcPerRound` use the nullable display convention. Displayed `$AZC` per round is informational. Approved catalog links and local app identifiers for installation/launch need frontend agreement.
- Price is `{kind:"free"}` or `{kind:"paid", currency, amount: BaseUnits}`. Free games have `owned:true`. Paid ownership requires a confirmed entitlement. Never mark an unresolved paid price free. Paid listing and checkout are blocked until currency is decided.
- `Discovery` has `{hero, topCharts, topPaid, newOnAzcade}`. Hero is an ordered list of `FeaturedCollection` objects `{id, eyebrow, title, games: GameDto[]}`. Other fields are ordered game lists. Top paid includes only paid games. Use published editorial selections and verified chart data. Return empty lists without data. Chart formula and editorial source are TBD.
- `installed` is absent from every wire game. Derive it locally and union locally installed AZCADE titles from the full catalog with the paid library, deduplicated by slug. Free availability alone does not put a title in Library. Keep local sort, played history and device filtering on the phone.
- `deviceGames.setEnabled(enabled)` and `deviceGames.list()` are local only. Default off with `{enabled:false, games:[]}`. After opt-in, `DeviceGamesList.games` contains `DeviceGame {packageName, name, icon, earnsPaint:false}`. No inventory, package names, local installation flags, usage or device-game telemetry ever leave the device. Do not request metadata per installed package. Device games never open SDK sessions, unlock achievements or earn Paint.

### Player and Paint

- `Player` has `{sgtMint, wallet, seekerVerified, displayName, paint, rank, pixelsSprayed, hasSeasonPass}`. In Milestone 1 `/v1/me`, `sgtMint` is `string | null`, `seekerVerified` is `true` when `sgtMint` is non-null and `false` for non-SGT sessions, and `azc: {balance, earnedToday, dailyCap}` is returned. When the SDK ledger is active, this summary comes from `azcade_sdk.get_player_azc_summary` using the authenticated session SGT and configured SDK daily cap; non-SGT sessions return zero balance and earnedToday. Repository failures return sanitized `500 INTERNAL`. When SDK is disabled or unconfigured, the Milestone 1 fallback is `{balance: 0, earnedToday: 0, dailyCap: null}`. Display name is nullable. A Season Pass is cosmetic only. Read confirmed Player and WalletBinding accounts from the configured Solana devnet RPC, separately from the mainnet identity RPC.
- `WalletBalance` has `{solLamports: BaseUnits, usdc: BaseUnits, paint:{amount, transferable:false}}`. The canonical wallet-owned Paint ATA's confirmed amount supplies both `paint.amount` here and `PaintStatus.balance` below. Validate the configured Paint mint, Token-2022 program owner, wallet authority and ATA derivation and extensions per ONCHAIN v3. The mint requires NonTransferable. No transfer, purchase, sale, bridge or redemption. Never derive balance from grants, a database counter or a client report.
- `PaintStatus` has `{balance, earnedToday, dailyCap}`. Use the program's current UTC day and authoritative mint accounting. Show zero earned after UTC rollover until the first mint of the new day. Burning never restores allowance. Rounds and achievements share one daily cap enforced atomically onchain at mint, preserved across season changes. Read the program UTC day from the Solana clock; do not reset allowance when a season changes.
- `PaintGrant` has `{requested, awarded, capReached, paint: PaintStatus}`. Use the server-configured request and the actual confirmed amount after clamping. A positive partial grant is success. `capReached` means no allowance remains after the operation. Only confirmed Paint from verified rounds contributes to a game's Season Pass dev pool share. Exclude all achievement Paint from both `GameSeasonStats.paint_generated` and `SeasonState.total_paint_generated`. Season Pass config stays 60% dev pool and 40% platform.

## Lobby data contract addendum (#502, accepted contract with staged providers)

This section records the Phase 1/2 Lobby contract accepted in #509. Deployment
status is recorded separately below; contract acceptance does not activate a route,
editorial selection, review policy, telemetry or achievement source. Remaining
proposed product policies require explicit agreement before implementation.
Decision 0011 wins over older Season/on-chain proposals. `LoginAsync` stays gated;
`programs/azcade/` and SKU commerce remain out of scope.

### Historical baseline and current implementation status

Historical baseline: the 2026-12-30 audit at main `b0637a8` and dev evidence in
#503 found only the existing catalog/download/player surfaces. There were no
mounted release, Discovery, Details, review, activity or achievement providers at
that baseline. It is historical evidence, not the current deployment report.

| Surface | Existing behavior | Integration boundary |
|---|---|---|
| `GET /v1/catalog/games` and `/:slug` | Public `GameDto`, including nullable maker | Separate from the new release and optional metadata providers |
| `POST /v1/catalog/games/:slug/downloads` | Exact current revision resolver returning `gameId,publishedRevisionId,downloadUrl,sha256,byteLength,contentType` | `gameId` here is the catalog slug; legacy descriptor fields do not establish verified APK identity |
| `GET /v1/me` | Player identity and off-chain AZC summary | No measured playtime, progress or achievement history |
| `GET /v1/catalog/releases`, `/v1/catalog/games/:slug/release`, `/v1/catalog/games/:slug/versions` | Live on dev API v45 after #524/#523 | Frozen release snapshots, current release and public revision history; five baseline APK identities remain unverified |
| `GET /v1/catalog/games/:slug/details` | Live on dev API v45 after #527/#532 | Configured source currently returns `notProvided` and null metadata; no approved production curation |
| `GET /v1/catalog/discovery` | Live on dev API v45; SQL #531 and HTTP #535 (issue #533) | No approved editorial publication; configured HTTP provider returns `notProvided`, null collections/stories and the exact v1 preference vocabulary |
| Proposed search, review, activity and achievement routes | Not newly implemented or deployed by these changes | Existing catalog search is not the proposed metadata search; unimplemented achievements return `404 NOT_FOUND`, not an authoritative empty list |

Dev verification on 2026-12-31: API v43 established release/Details behavior;
API v45 retained those providers and activated Discovery. Release evidence: release feed returned five items across three pages; ETag
revalidation returned 304, malformed query 400, invalid/expired snapshot 409,
current release and version history 200. Details returned configured
`notProvided`/null metadata with 200 and ETag 304; HEAD 200, OPTIONS 204, invalid
query 400 and draft-game lookup 404. At v45, all 42 hosted source files byte-matched merged source `cbc35fb`.
Discovery GET returned 200 with `availability:notProvided`, null collections and
stories, and the exact v1 preference vocabulary; ETag revalidation returned 304,
HEAD 200, OPTIONS 204 and unsupported query 400. Catalog, release/version and
Details reads remained 200; draft SDK release/Details reads returned 404,
unauthenticated `/v1/me` returned 401, and proposed catalog search and achievement
routes returned 404. All three public provider flags were enabled; the native
login flag remained disabled. These HTTP/source checks do not establish real-device update acceptance,
verified baseline APK identity or approved metadata. Successful `notProvided` is
not a load failure; errors retain their error envelope.

SDK verification phase 1 in #528/#511 established a real draft game/revision
identity only, with no artifact, publication or native registration. Deployed
runtime defaults are minimum 5000 ms, requested 10 AZC, UTC daily cap 500 and
hourly limit 30; corresponding override names were absent in the verified runtime
configuration. Actual award may be zero. Rebuilt APK/source-hash verification,
review/publication, a manual genuine-SGT round and native device acceptance remain
pending. Candidate APK inspection is not proof that a baseline public release is
verified. Native login remains disabled (`503` with its flag off); `LoginAsync`
remains gated by the separate runtime and Seeker acceptance requirements.

`GameDto.id` is a **catalog slug**, even when it looks like a UUID. It is not the
stable Postgres game UUID. Preserve the current `GameDto` shape and ID semantics;
new DTOs expose both `gameId` (stable UUID) and `slug` (catalog ID). Encode the slug
as one path component, never infer identity by its format or derive a package
from it. Existing transport/cache/auth errors keep their existing meaning.
Current Chill Night maker is null. Official maker/studio attribution must come
from approved owner metadata, not Git authors, wallet identity or a guessed studio.
No official maker or extra media is established by this proposal.

### Shared availability, snapshots and errors

New optional-provider responses use `availability: "available"|"notProvided"`.
`available` with an empty array or zero is a successful, authoritative empty result
within the declared coverage; `notProvided` has null data and means no authoritative
source was supplied. Nullable individual fields mean unknown/not supplied, never
false, zero, earned, owned, free or removed. A dependency/read failure returns the
sanitized error envelope, not `notProvided`, null, an empty list or stale success.
Feature absent/disabled returns `503 LOBBY_DATA_NOT_CONFIGURED`; malformed input
`400 BAD_REQUEST`; invalid Player session `401`; forbidden mutation `403`; unknown
resource `404`; stale write/snapshot `409 CONFLICT`; rate limit `429 RATE_LIMITED`;
DB/provider uncertainty `500 INTERNAL`. Current unimplemented routes still return
`404 NOT_FOUND`; clients must not infer that their proposed semantics are live.

All new paginated reads return `{snapshotId,asOf,items,nextCursor}` (plus fields
specified per resource). `asOf` is ISO UTC, `nextCursor` is opaque or null. Proposed
`limit` default 20, max 50; unsupported query keys/sort/filter values are `400`.
Cursor binds resource, filters, sort, visibility and snapshot. Exhausted/expired
snapshot returns `409 SNAPSHOT_EXPIRED`; restart rather than mix snapshots.
Public snapshots use ETag and revalidation; `304` is usable only with that exact
cached snapshot. Personalized reads and all mutations use `Cache-Control:no-store`.
No public response contains a wallet, SGT mint, owner identity, email or device data.

### Releases, updates and withdrawn catalog entries (frames 12, 14-16, 24)

Proposed public `GET /v1/catalog/releases?cursor=&limit=` is a **global** release
feed, not a query derived from installed packages. Each page has `complete` equal
to `nextCursor === null`: a one-page snapshot is complete on its first page,
including an authoritative empty snapshot with `items:[]` and `nextCursor:null`.
The client has the complete snapshot only after successfully accumulating every
page of that same snapshot through its terminal cursor; a terminal page alone
does not establish coverage of earlier pages. Pagination is ascending stable
`gameId`. Each item is:
`{gameId,slug,publicationVersion,state,changedAt,release,withdrawal}`.
`state` is `live|withdrawn|blocked`. `publicationVersion` is a monotonic positive
safe integer, never reset/reused by republish or metadata rollback. Draft/review
or failed replacement does not alter the existing live item. Snapshot publication,
release-pointer switch and native registration invalidation follow one atomic
publication transaction; serving different revision/artifact values is forbidden.
`changedAt` is when the journal projection observes or records a publication
change; it is not the original historical release time.

A live item has `withdrawal:null` and `release`:
`{publishedRevisionId,artifactId,apkSha256,byteLength,publishedAt,versionName,
versionCode,packageName,signingCertificateSha256,identityVerification,releaseNotes}`.
`publishedAt` is the authoritative atomic publication event time, or null when
that event cannot be established. Never substitute `games.updated_at`, a generic
approval time, snapshot observation time or `changedAt` for unknown history.
`byteLength` is the independently measured full immutable APK length, a positive
safe integer or null until that proof is recorded for the exact artifact. Existing
R2 confirmation persists the declared descriptor; its pending-upload HEAD size
check does not record full-byte length/hash verification or establish immutable
APK identity. Legacy unverified releases therefore retain null here unless an
independent measurement is recorded. The existing download DTO retains its
positive descriptor value and behavior; that value alone is not stronger proof.
`apkSha256` may still originate as the builder-declared hash; confirmation alone
does not prove it was server-computed. `identityVerification` is
`{status:"unverified"|"verified",verifiedAt,verificationProfileId}`. Manifest fields
and verification fields are nullable until trusted parsing/signature verification
of those exact bytes is recorded. Verified identity requires every identity field,
positive safe `versionCode`, profile and timestamp, independently measured positive
`byteLength`, and full-byte hash computation matching `apkSha256`, all bound to
the exact immutable artifact and current verification profile. A client-declared
length/hash or a descriptor/proof mismatch cannot satisfy verification;
unsupported/multiple signers
are not verified by this v1. An upload claim, R2 confirm or internal Admin approval
alone cannot set `verified`. Do not copy native registration evidence to an unrelated
release or seed fabricated certificates. `releaseNotes` is owner-approved plain
text or null, bound to this revision. Actual production versionCode must be positive.

Withdrawn/blocked items have `release:null`, and
`withdrawal:{effectiveAt,reasonCode}` where public reason is
`publisherWithdrawn|policyBlocked`. Keep durable tombstones for previously public
game IDs; never expose private review notes. Republishing increments version and
produces a new live item. Existing downloads/installed APKs are not deleted by a
tombstone. This does not change signed URL lifetime or authorize silent uninstall.
An entirely unknown/never-public game is absent, not a withdrawn tombstone.

Proposed `GET /v1/catalog/games/:slug/release` returns the same item for an explicit
user-opened detail page. A `404`, empty catalog/feed, absent item, offline cache,
network failure or incomplete snapshot cannot establish withdrawal. FE may display
removed-from-store only after an explicit tombstone newer than its last known
publication version. Keep successful local installed-game opening available under
existing local policy; do not overwrite installation evidence with server absence.

Android installation inventory, package names, versions/certificates and successful
launch history remain local. Never POST them, send a package batch, or poll per
installed title. FE may refresh the same global feed used by all users and compare
locally. The server cannot remotely attest the phone's actual installed version.
Show Update only when the live release has verified identity, the installed package
and current single certificate match, and published versionCode is strictly higher.
Equal version means no upgrade; lower code, mismatched/unknown signer/package or
unknown local identity is not Update. Verify the downloaded bytes/manifest and use
Android user consent; do not auto-replace another signer or downgrade. On stale
revision `409`, refresh the authoritative release before another explicit attempt.

QA examples use a wrapper `{isTestData:true,dataset:"qa",data:<proposed response>}`.
That wrapper belongs only to the gated QA provider, never the normal public API.
Synthetic QA envelope (placeholders, **not a current release or verification**):

```json
{"isTestData":true,"dataset":"qa","data":{"snapshotId":"qa-snapshot","asOf":"2026-12-30T00:00:00Z","complete":true,"items":[{"gameId":"<stable UUID>","slug":"<catalog slug>","publicationVersion":2,"state":"withdrawn","changedAt":"2026-12-30T00:00:00Z","release":null,"withdrawal":{"effectiveAt":"2026-12-30T00:00:00Z","reasonCode":"publisherWithdrawn"}}],"nextCursor":null}}
```

The upgrade QA artifact pair in #503 is isolated fixture evidence only. Acceptance
must install its first signed APK, observe the higher code with the same package
and certificate, update through PackageInstaller, then prove local installed code
and bytes. Do not mutate/re-sign Chill Night or publish QA as a real upgrade.

### Discovery, preferences and editorial data (frames 06-08b, 18-20)

Proposed public `GET /v1/catalog/discovery` returns
`{snapshotId,asOf,availability,collections,stories,preferenceVocabulary}`.
Collections are `{id,kind,title,summary,artwork,gameSlugs,startsAt,endsAt,updatedAt}`,
where kind is `editorial|weekendPicks`; stories are
`{id,studioId,title,summary,body,artwork,gameSlugs,publishedAt}`.
Editorial `artwork` is `ImageRef|null`, where `ImageRef` is exactly
`{kind:"url",url:string}`; no other discriminator or object shape is accepted.
`studioId` is a public editor-managed UUID, independent of Builder, Privy, wallet
and SGT identity. It conveys no authentication, authorization or ownership.
`preferenceVocabulary` is exactly
`{version:1,ids:["quick-runs","slow-cozy","puzzles","racing","tactics"]}`,
including this ID order. Slugs reference only
currently live catalog games from the same snapshot; filter withdrawn entries
without inventing replacement selections. Explicit operator/editor curation is
the source. No random/sorted catalog fallback may be labelled Weekend picks,
trending, studio story or awards. No chart/ranking is proposed without a measured
formula/source. No supplied editorial data is `notProvided` with collections and
stories null; an available configured empty publication has empty arrays.

Proposed `GET /v1/catalog/games/:slug/details` includes optional detail data below
and `deliveryFormat:"androidApk"|"inApp"`, plus
`capabilities:{orientation,offlineSupported,oneHandedSupported,sessionMinutes,
playModes,preferenceTags}`. `deliveryFormat` describes distribution/runtime, not
gameplay. Phase 1/2 supports only `androidApk`; `inApp` is reserved and must not be
served or activated until a separately approved runtime contract exists. The
current FE `BrowseFormat` maps `all` to no delivery filter, `install` to
`deliveryFormat=androidApk`, and `inApp` to reserved `deliveryFormat=inApp`.
While unsupported, FE hides that option and the server returns `400 BAD_REQUEST`
for an explicit `deliveryFormat=inApp` filter, never an invented instant game.
Orientation is `portrait|landscape|both|null`;
booleans are `boolean|null`; sessionMinutes is `{min,max}|null` with nonnegative
safe integers and min <= max; preferenceTags is an array of the five IDs below or
null (empty only when reviewed and intentionally untagged); playModes is an array of
`singlePlayer|localMultiplayer|onlineMultiplayer` or null. These are reviewed
publisher declarations with `capabilitiesProvenance:{source:"publisherDeclaration",
revisionId,updatedAt}` or null, not measured telemetry or independent QA guarantees.
Zero minutes/false/empty arrays must not fill unknown metadata.

The exact saved preference IDs are `quick-runs`, `slow-cozy`, `puzzles`, `racing`,
`tactics` from `apps/mobile/features/onboarding/storage.ts`. Proposed vocabulary
version 1 maps each ID **only** to an identical curated `preferenceTags` value;
no name/description substring, category, session-duration or maker inference.
An item with unknown/no tags has no asserted match. FE scores selected-tag matches
locally, preserving editor order for ties, and can retain an unpersonalized list
when none match. Preferences, local inventory and play history are not sent to the
server. Category filters retain their existing category IDs; categories and taste
tags are distinct. A later semantic mapping change requires a versioned contract.

Proposed public `GET /v1/catalog/search?text=&category=&deliveryFormat=&orientation=&offline=&oneHanded=&playMode=&sort=&cursor=&limit=`
intersects supplied explicit metadata filters. Trimmed case-insensitive text
matches name, description and authoritative maker only, with no semantic promise.
Unknown capability does not match a true/false capability filter. `playMode` accepts
one of `singlePlayer|localMultiplayer|onlineMultiplayer`, independently of the
delivery filter. `sort` accepts only `relevance|name`. Omitted sort defaults to
`relevance` for nonempty trimmed text, otherwise `name`; explicit `relevance`
without nonempty text is `400 BAD_REQUEST`. Relevance uses matched field priority
name, maker, description, then normalized name and slug; name sort uses normalized
name then slug. Unsupported delivery/play-mode/sort values are `400 BAD_REQUEST`.
Quick links target explicit supported filters or curated collection IDs; literal
text links remain literal text search until this new route is implemented.
The old `/catalog/games?text=&category=` behavior remains unchanged.

### Detail metadata, ratings and reviews (frames 09-13)

Proposed details response is `{gameId,slug,snapshotId,asOf,availability,descriptionLong,
trailer,supportUrl,relatedGameSlugs,awards,copyright,deliveryFormat,capabilities,capabilitiesProvenance}`.
Trailer is `{url,posterUrl,durationSeconds}|null`, using approved HTTPS media and
rights-recorded source; missing trailer never activates a play control. Support URL
is approved HTTPS or null. Related games are editor-approved live slugs, not an
inferred recommendation; awards are `{title,issuer,awardedAt,evidenceUrl}` records
with approved evidence, or null. Copyright is owner-approved text or null. All
text is plain text, not executable HTML; URLs have no credentials or client access
tokens. No git author becomes maker/studio and no empty placeholder becomes an award.
`availability:notProvided` has these optional values null; individual missing fields
may also be null in an otherwise available response.

Proposed `GET /v1/catalog/games/:slug/versions?cursor=&limit=` returns public
historical published releases ordered by `publishedAt DESC NULLS LAST`, then
revision ID descending, with the release object above and `isCurrent`. Return one
latest public projection per published revision; republishing the same APK does
not fabricate duplicate versions. `isCurrent` follows the current publication
pointer independently of the item's position in this ordering. No draft/rejected
artifact, private feedback, storage key or unverified value presented as verified. Historic records
are not a source of new download grants; existing current-pointer checks remain.

**Review create/update eligibility approved by the maintainer:** requires a valid
Player session with genuine SGT and at least one valid, server-accepted terminal
round for that game in either `confirmed` or `capReached` state. Exclude `open`
and `rejected`; do not require `awarded > 0` or remaining daily reward capacity. This labels eligibility as `serverAcceptedRound`, never verified
purchase or proof of independently verified gameplay. Installed-app inventory and
client-reported playtime cannot grant eligibility. One review per `(SGT,gameId)`
across wallet sessions; that key stays private. Reviews have no AZC, money, token,
ranking or gameplay reward. Alternative eligibility needs explicit FE/maintainer
agreement before implementation. Approval of this eligibility rule does not activate
an endpoint or approve the proposed mutation budget or aggregate rarity policy.
This eligibility gates review creation/update, not owner deletion. An authenticated
owner may delete their own review after game withdrawal or loss of write eligibility;
retain ownership checks and identical-retry semantics without requiring a currently
qualifying round, available game or new reward eligibility. DELETE has no request
body. After deletion, authenticate and match the private ownership tombstone and
request receipt before returning an identical retry result; never expose another
player's review existence or introduce a public owner identifier.

| Proposed route | Auth and shape |
|---|---|
| `GET /v1/catalog/games/:slug/reviews?sort=&cursor=&limit=` | Public; `sort:newest|highest|lowest`, default newest; returns paged public approved `Review[]` and rating summary |
| `GET /v1/me/reviews/:slug` | Player; `{eligibility:{eligible,reason,source},review}`; reason `eligible|sgtRequired|roundRequired|gameUnavailable`; source `serverAcceptedRound|null`; own review includes moderation state |
| `PUT /v1/me/reviews/:slug` | Player; `{rating,body,displayNamePublicationConsent}`; required Idempotency-Key and If-Match (or If-None-Match:* for first create); returns `202` own pending review, ETag |
| `DELETE /v1/me/reviews/:slug` | Player owner; Idempotency-Key + If-Match; `200 {deleted:true}` with audit retained privately; repeated identical request returns stored result |
| `PUT /v1/builder/games/:gameId/reviews/:reviewId/reply` | Current owner Builder/Privy subject, checked against game server-side; `{body}` + idempotency/precondition; `202` pending developer reply |

Review fields are `{reviewId,gameId,slug,rating,body,authorDisplayName,createdAt,
updatedAt,developerReply}`; authorDisplayName is null unless the player explicitly
consents to publish their server-held display name. No public actor ID, address,
SGT, profile link or masked identity is emitted. Rating is integer 1..5; body is
plain text <= 2000 UTF-8 bytes, empty permitted for rating-only; reply <= 2000 bytes.
Public developer reply is `{body,updatedAt}` with no operator identity. User text
is untrusted; escape it for display. Public summary is
`{count,average,distribution:{one,two,three,four,five}}`; count/bin counts are safe
integers over approved visible reviews only, average null at count 0, otherwise
server-computed unrounded mean. FE formats the value. No seeded ratings/users.

Write receipts bind subject, canonical route and request body; identical retries
return stored outcome, conflicting idempotency reuse or failed ETag returns `409`.
A new edit returns review to pending and hides that review/reply from public reads
and summary until moderator approval. Moderator hide/reject/delete excludes it
immediately, retains private history, and supplies no public rejection reason.
Developer replies are separately moderated, one current reply per review; editing
a reply does not change the player's rating or moderation. Deleted reviews stay
as private tombstones and have no public text; future recreation uses the same
private uniqueness key and a fresh public review ID. Moderation requires a separate
provisioned admin capability; no new mutation is activated by this spec. Proposed
write budget is 5 mutations per subject per hour across reviews/replies; reject
excess with 429 and Retry-After. Roles/ownership are rechecked inside the write
transaction, including idempotent reads. Create/update recheck current eligibility;
owner DELETE and identical DELETE retries do not apply create/update eligibility,
so withdrawal or loss of write eligibility cannot block removal. Unknown/foreign review writes are 403
without revealing another user's private text. Public cursors freeze ordering and candidates, not authorization or moderation
visibility: recheck current moderation before emitting each
page and omit newly hidden rows, never resurrect hidden/deleted text from cache.
Review page and summary ETags must bind their current moderation/visibility
generation as well as snapshot, filters and sort. Public review reads use
`Cache-Control:no-cache, must-revalidate`; recheck current visibility before a
`304`, and never return `304` for a representation whose visible content changed.
On revalidation failure, FE does not redisplay cached review text as current.
These rules stop subsequent reads from restoring hidden text; they cannot recall
public content already delivered or copied by a client.
Order is selected rating direction, then createdAt and reviewId descending; newest
uses createdAt/reviewId descending. Rating summary has its own `asOf` coverage.

Synthetic empty-review example, **not current dev support**:

```json
{"isTestData":true,"dataset":"qa","data":{"snapshotId":"qa-reviews","asOf":"2026-12-30T00:00:00Z","availability":"available","items":[],"nextCursor":null,"summary":{"count":0,"average":null,"distribution":{"one":0,"two":0,"three":0,"four":0,"five":0},"asOf":"2026-12-30T00:00:00Z"}}}
```

### Profile activity and achievements (frames 21-22)

Proposed Player `GET /v1/me/activity?cursor=&limit=` returns a private page of
`{gameId,slug,lastAcceptedRoundAt,acceptedActiveDurationMs,durationCoverage,progress}`.
`acceptedActiveDurationMs` is a nonnegative safe integer sum of SDK duration claims
on terminal `confirmed` or `capReached` rounds, counting each sessionId once even
after retries/replay; exclude `open` and `rejected`. Reward amount and daily cap
do not determine duration. This is not actual OS usage or an independently measured
playtime clock. `durationCoverage` is `{source:"acceptedSdkRounds",from,to,
complete:false}` or null. Use null duration/coverage if no authoritative source;
zero is permitted only with a configured, explicitly empty coverage window.
Progress is `{ruleId,ruleVersion,current,target,updatedAt}|null` from approved
server-side progress rules/evidence, not score-to-percent guessing. Do not collect
package inventory, installed-app usage or local successful launch order. All data
is bound to session SGT; non-SGT identity receives no other player's data and
`availability:notProvided,items:null` until a separate authorized policy exists.

Proposed Player `GET /v1/games/:slug/achievements?cursor=&limit=` resolves the
catalog slug server-side and returns `{gameId,slug,snapshotId,asOf,availability,
items,nextCursor}`. The game must be public; unknown is 404. Non-SGT returns
`notProvided` and items null. Available items are
`{achievementId,title,description,badge,artwork,criteriaVersion,progress,unlockState,unlockedAt,
rarity}`. Badge/artwork are approved URL images or null. `unlockState` is exactly
`unknown|locked|unlocked`, from the authoritative adjudicated-unlock source.
For a known adjudicated unlock, use `unlocked` even when its source lacks an exact
timestamp; `unlockedAt` is that source's ISO UTC timestamp or null. For `locked`
and `unknown`, `unlockedAt` is null. Unknown/missing unlock evidence means `unknown`,
never a guessed locked/unlocked state, and null time alone determines no state.
Do not substitute round time, import time or current time for an absent unlock
timestamp. Progress uses the versioned rule shape above or null.
No fabricated unlock timestamp, progress, badge, rarity tier or placeholder artwork.
Definitions, adjudicated unlocks and independent aggregate jobs are separate sources;
current confirmed round alone is not proof of any achievement criterion.

Rarity MUST remain null until an aggregate privacy policy is explicitly approved.
A cohort of 20 is only an unapproved proposal, not sufficient authorization to
expose aggregates. The window, refresh cadence, coarsening and suppression rules
remain undecided; no exact numerator/denominator counts, ratio or inferred rarity
tier may be emitted under this proposal. A possible future aggregate source is
`acceptedAchievementLedger`; its schema and disclosure rules require agreement
before activation. No raw player membership or SGT is public, and personalized
progress remains private.
Unlock ingestion/verification is a separate SDK/server contract; no new unlock
mutation, reward mint, AZC grant or Phase 3 endpoint is authorized here.

QA datasets must be explicitly synthetic, access-restricted dev-only fixtures,
separate from public catalog/reviews/progress/rarity. A proposed QA fixture provider
requires `AZCADE_ENV=dev`, a server-provisioned QA capability and a default-off flag;
prod/unknown deployments reject it. Fixture IDs/data cannot become genuine Seeker
verification, entitlement, popularity or earned achievements. No seed into live
player profiles/ledger, no automatic fake provider fallback. This PR supplies
schemas only; actual QA achievement data waits for that isolated implementation.
The maintainer authorizes arbitrary **test** content: use visibly labelled maker
`AZCADE QA (Test maker)` and similarly synthetic copy in that QA dataset, never as
official Chill Night credit. Synthetic awards, reviews, duration, unlocks and
rarity examples must retain the wrapper and cannot contribute to real aggregates.
No random third-party trailer/music is introduced; unknown or unavailable media
stays null. Current live Chill Night maker remains unknown until separately updated
with explicit QA labelling or approved real attribution.

Synthetic unavailable-achievement example, **not a live endpoint response**:

```json
{"isTestData":true,"dataset":"qa","data":{"gameId":"<stable UUID>","slug":"<catalog slug>","snapshotId":"qa-achievements","asOf":"2026-12-30T00:00:00Z","availability":"notProvided","items":null,"nextCursor":null}}
```

### Delivery and acceptance order

1. Release/status contracts and their public read projections are accepted and
   deployed as recorded above. QA fixture update through the user-consent Android
   install path remains separate device acceptance, not inferred from HTTP checks.
2. Supply owner-approved maker/detail/capability metadata and editor-curated
   collections/stories with provenance. Public browse data must work for guests;
   preference scoring remains local. Unknown data stays absent/null.
3. Review create/update eligibility is approved as specified above; remaining
   moderation/privacy policies and proposed write budget need agreement before
   implementing review read/write/aggregate/reply routes or displaying counts.
4. Approve activity/achievement sources, ingestion and isolated QA fixtures, then
   implement reads. Verify known-empty, notProvided, offline/stale, unauthorized,
   provider failure, pagination, concurrent moderation and publication tombstones.
   Rarity remains null until its aggregate privacy policy is approved.
5. Keep backend contract approval, deployed endpoint evidence, fixture artifacts,
   device acceptance and real data provenance separate in every handoff. Report
   actual endpoint HTTP statuses; never infer deployment from contract examples.

## Verified SDK operations

### Phase 2 SDK handoff, rounds anti-cheat and off-chain `$AZC` ledger (Decision 0011)

Per [Decision 0011](decisions/0011-r2-privy-web-azc-and-phase1-scope.md), Season 0 (Phase 2) records `$AZC` balances and daily caps off-chain in Postgres (`azcade_sdk.*`) before on-chain SPL Token-2022 minting. When `SDK_ENABLED` is not active or required secrets are absent, all routes fail closed with `503 SDK_NOT_CONFIGURED`.

| Route | Auth | Request and response |
|---|---|---|
| `POST /v1/handoff/create` | Player `Authorization: Bearer <playerToken>` | `{gameSlug \| gameId, purpose: "auth" \| "checkout", payload?}` (payload <= 4096 UTF-8 bytes) returns `201 {code, deepLinkUri, expiresAt}`. |
| `POST /v1/handoff/exchange` | Unity `X-Game-Key` | `{code}` (single-use 64-hex code, bound to `gameId` and TTL) returns `200 {purpose, wallet, sgtMint, seekerVerified, payload, sdkToken}` with a short-lived HMAC-SHA256 `sdkToken` bound to `(wallet, sgtMint, gameId)`. Expired, replayed or wrong-game codes return `401 UNAUTHORIZED`. |
| `POST /v1/sdk/rounds/start` | `X-Game-Key` + `Authorization: Bearer <sdkToken \| playerToken>` | Optional `{gameId?}` returns `201 {sessionId, gameId, startedAt, expiresAt, nonce}`. Enforces per-player-per-game hourly rate limit (`429 RATE_LIMITED`). Cross-game `sdkToken` returns `403 FORBIDDEN`. |
| `POST /v1/sdk/rounds/submit` | `X-Game-Key` + `Authorization: Bearer <sdkToken \| playerToken>` | `{sessionId, nonce, outcome, score, durationMs, evidence}`. Rejects `evidence` > 4096 UTF-8 bytes with `400 BAD_REQUEST`. |

Anti-cheat and anti-Sybil rules for `POST /v1/sdk/rounds/submit`:

1. **Idempotent replay**: Identical resubmissions for an already-submitted `sessionId` return the stored result without double-crediting. Conflicting payloads on the same `sessionId` return `422 SESSION_REJECTED`.
2. **Duration and expiry anti-cheat**: Checks both client `durationMs >= minDurationMs` and server elapsed time `now - startedAt >= minDurationMs`, plus `expiresAt > now`. Violations mark the round `rejected`, award `0 $AZC`, and return `422 {error: {code: "SESSION_REJECTED", message}, sessionId}`.
3. **Anti-Sybil `$AZC` ledger**: The append-only immutable table `azcade_sdk.azc_ledger` is keyed strictly by verified `sgt_mint`.
   - Non-SGT wallets (`sgtMint: null`) can play and complete rounds (`200 {status: "confirmed", ...}`), earn `0 $AZC` (`requested: 0, awarded: 0, capReached: false, seekerVerified: false`), and write zero rows to `azcade_sdk.azc_ledger`.
   - Verified SGT wallets (`sgtMint !== null`) lock `azcade_sdk.azc_daily_totals (sgt_mint, utc_day)` `FOR UPDATE`, clamp `awarded = min(azcReward, max(0, dailyCap - earnedToday))`, append positive awards to `azcade_sdk.azc_ledger`, and return `200 {status: "confirmed", sessionId, grant: {requested, awarded, capReached, seekerVerified, azc: {balance, earnedToday, dailyCap}}}` or `429 {error: {code: "AZC_CAP_REACHED", message}, sessionId, azc: {balance, earnedToday, dailyCap}}` when remaining daily allowance is `0`.

### Unity SDK v1 public contract (#390 / #398)

This client contract becomes normative when #398 merges. It does not establish
reverse-login implementation, commerce, Unity compilation or device acceptance.
The reverse-login design has frontend agreement; its implementation gates remain.
Existing Phase 2 HTTP routes above remain implemented; Lobby/native behavior below remains
unimplemented. Resolve `needs-spec` only for the merged exchange/rounds contract;
track reverse-login trust/delivery and commerce dependencies separately. Scaffold
#391 does not satisfy runtime acceptance.

#### Public C# surface and availability

All asynchronous methods return `Task<T>` and accept a final optional
`CancellationToken cancellationToken = default`. Names below are normative for
this contract upon merge. No method accepts a private key, seed phrase or player signing secret.

| Public method/model | Contract upon merge | Availability/dependency |
|---|---|---|
| `Task<SdkIdentity> AcceptHandoffAsync(string code, CancellationToken)` | Exchange a Lobby-issued auth code using configured `X-Game-Key`; validate purpose and game context before installing credentials. | Implement against existing exchange route after spec merge and SDK scaffold dependency. |
| `Task<SdkIdentity> LoginAsync(CancellationToken)` | Reverse game -> Lobby -> game flow below. | Blocked on FE/native routing and registered return binding. Until delivered, fault with `AzcadeNotSupportedException` (`LOGIN_HANDOFF_UNAVAILABLE`), never fake login. |
| `Task<RoundSession> StartRoundAsync(CancellationToken)` | Configured game; authenticated start; retain nonce privately. | Implement independently of reverse login and commerce using accepted handoff identity. |
| `Task<RoundResult> SubmitRoundAsync(string roundId, RoundSubmission submission, CancellationToken)` | Explicit submission model; SDK attaches frozen nonce/duration. | Replaces ambiguous `(roundId, object evidence)` signature. |
| `RoundSubmission` | Required `RoundOutcome Outcome`, `long Score`, `object Evidence` (explicit null allowed). No defaults for outcome/score. | Serialize evidence as JSON as specified below. |
| `RoundOutcome` | `Win`, `Loss`, `Complete`, serialized `win`, `loss`, `complete`. | Supplied by game from actual gameplay, never inferred from evidence. |
| `RoundSession` | Read-only `string RoundId` (wire sessionId), `string GameId`, `DateTimeOffset StartedAt`, `DateTimeOffset ExpiresAt`. | Never expose nonce or bearer token. |
| `SdkIdentity` | Read-only `string Wallet`, nullable `string SgtMint`, `bool SeekerVerified`. | SDK token remains internal memory only. |
| `RoundResult` | `RoundStatus Status` (`Confirmed`, `Rejected`, `CapReached`), `string RoundId`, nullable `AzcGrant Grant`, nullable `AzcSummary Azc`. | Grant only on confirmed; summary on cap response; no transaction signature or pending-onchain status in Phase 2. |
| `AzcSummary`, `AzcGrant` | Summary: integer `Balance`, `EarnedToday`, `DailyCap`; grant: integer `Requested`, `Awarded`, booleans `CapReached`, `SeekerVerified`, `AzcSummary Azc`. | Use `long` for integer amounts and validate nonnegative JS-safe integers; do not infer missing values. |
| `Task<PurchaseResult> PurchaseAsync(string itemId, CancellationToken)` | Reserved compatibility surface; always fault with `AzcadeNotSupportedException` (`SKU_PURCHASE_UNAVAILABLE`). | Deferred pending a separately approved SKU and receipt contract. No call to game quote using itemId. |
| `Task<bool> HasOwnedAsync(string itemId, CancellationToken)` | Reserved compatibility surface; always fault with `AzcadeNotSupportedException` (`SKU_OWNERSHIP_UNAVAILABLE`). | Deferred; never return false on unsupported/query failure. |

`PurchaseResult` is reserved, with no constructible success value until a future
receipt contract is approved. Unsupported calls perform no network request or
wallet launch. Check cancellation first and surface `OperationCanceledException`
when already cancelled. `AzcadeApiException` carries HTTP status and server error
code for other failures; `AzcadeTransportException` means result unknown after a
request may have been sent. Neither is an entitlement or a terminal rejection.

#### Login and handoff lifecycle

Current generated default URI is `azcade://handoff?code=...&game=...&purpose=...`,
while scaffold #391 registers `azcade-game://<slug>`. This mismatch is an explicit
BE/FE/native delivery dependency; neither default alone establishes working
Lobby-to-game launch. Resolve delivery in a separately tested implementation.

**Existing HTTP direction, native delivery pending:** Lobby authenticates with MWA/SIWS, calls
`POST /v1/handoff/create` with its Player bearer and configured game identifier,
and receives a code for delivery to that game. Actual trusted native delivery is
not implemented by these HTTP routes. Exchange uses only the public game
key. The code TTL defaults to 120 seconds; SDK bearer lifetime defaults to 3600
seconds. These are server configuration defaults, not a client renewal promise.
There is no refresh endpoint. Never persist SDK credentials or place bearer tokens
in URLs, PlayerPrefs, logs or analytics; expiration requires a new handoff.

`AcceptHandoffAsync` accepts only `purpose:"auth"`. Configure a single game ID/slug
and use its `X-Game-Key` on exchange and every round request; server binding is
authoritative. A caller supplying an auth code is explicitly accepting Lobby login
initiation; do not auto-install a token from an arbitrary URI or checkout handoff.
Concurrent duplicate deliveries of the same code share one in-flight exchange;
after success ignore repeated delivery in that process. A lost exchange response
is **not** safely retryable as a successful login: the one-use code may already be
consumed. Request a new handoff; do not return an old identity as this attempt's success.

**Proposed reverse route, not implemented:** `azcade://sdk/login?gameId=<uuid>&state=<state>`.
The game generates 32 random bytes encoded as 64 lowercase hex characters for
`state`, retains one pending request in memory and rejects a second concurrent
`LoginAsync` with `LOGIN_IN_PROGRESS`. Route contains no arbitrary callback URL,
wallet, bearer or client-selected account. Lobby resolves game ID to an approved
registered package/return intent, not caller input. A server-owned registration
of package, signing-certificate identity and allowed return destination must be
specified/implemented before enabling this route; current game lookup/public key
alone does not prove the calling Android app identity.

Lobby must present the game identity and obtain user confirmation, authenticate
or revalidate its Player session, then call existing create with
`{gameId,purpose:"auth",payload:{loginState:state}}`. Return is an explicit Android
intent addressed to the registered game package, carrying the returned code,
game slug and purpose. Existing generated `deepLinkUri` is not proof of safe
routing and must not be blindly launched as an arbitrary custom-scheme callback.
No return is sent to a caller-provided URI. FE/native integration must verify the
Lobby package/signing identity and Android intent delivery binding; if that trust
cannot be established, leave reverse login unavailable pending an approved app-link
or native protocol. Custom schemes alone do not prevent interception.

The game handles both cold-start initial URI and warm-start callbacks through one
handler. A live pending state is required for reverse login. Exchange only once,
then require `purpose == "auth"` and `payload.loginState` equal to the pending
state before installing the token or resolving success. A mismatch discards the
response and fails `LOGIN_CALLBACK_MISMATCH`. A process restart loses the pending
state/token and requires a fresh attempt; a cold-start unsolicited callback does
not silently sign in. The separate explicit `AcceptHandoffAsync` path remains
available for a deliberate Lobby-initiated launch.

Proposed local login timeout: 120 seconds from launch on a monotonic clock,
including background time, bounded also by server code expiry once known. This
is a UX deadline, not an extension of server TTL. Cancellation/timeout clears
pending state and ignores later callbacks (`OperationCanceledException` or
`AzcadeLoginTimeoutException`). Cancellation cannot revoke an already-consumed
server code. Duplicate/wrong-game/expired/replayed exchange returns `401 UNAUTHORIZED`;
stop and start fresh. An invalid callback cannot produce a successful identity.
The route, confirmation UI, Android trust registration and cold/warm device tests
are FE/native prerequisites; they are not unlocked by this docs PR alone.

#### Android login registration and result transport v1 (#422 / #423)

This contract was agreed by FE/SDK and merged in #423. Backend registry and
HTTP implementation are delivered separately in #425/#426. Native Android
components and device acceptance remain prerequisites; this is not activation.
It selects an Android Activity Result transport for reverse login, rather than
an exported URI callback. For native reverse login this transport replaces the
generic initial-URI/warm-URI delivery wording above; state lifecycle rules remain. It does not enable `LoginAsync` or native Activities, and does not block the
accepted explicit AcceptHandoff/typed-round subset.
`SDK_NATIVE_LOGIN_ENABLED` must equal `true` to allow native registration reads,
creates or exchanges; it defaults off. The dedicated read returns `503` before
authentication when off. Shared create preserves existing SDK/config and Player
authentication gates, parses the bounded JSON body, then checks this native flag
when `androidLogin` is present, before native schema/registration checks. A disabled
native exchange is detected from its stored binding without consuming the code.
The prerequisite #425 migration must be applied before deploying #426; no runtime
flag, real certificate pin or registration is provisioned by either code merge.

The entry URI remains `azcade://sdk/login?gameId=<uuid>&state=<64-lowercase-hex>`;
opening that URI with ordinary `Linking.openURL` is intentionally insufficient.

**Authoritative registration.** Server-private registration record:
`{gameId, registrationVersion, status, displayName, androidPackageName,
androidSigningCertificateSha256, callerActivityClass, callbackTransport,
callbackDataUri, publishedRevisionId, evidenceRevisionId, evidenceApkSha256, verifiedAt}`.
Version is a positive safe integer, status is `active|revoked`, certificate and
APK digests are lowercase 64-hex strings; the game must be currently published.
For v1 `callerActivityClass` is `com.azcade.sdk.LoginBridgeActivity`,
`callbackTransport` is `activity-result-v1`, and `callbackDataUri` is exactly
`azcade-game://<registered game slug>/login-result`. Package/component names,
slug and display name are read from registration, never from caller overrides.
No wildcard package, certificate, host or redirect destination is permitted.

An operator using a separately authorized service-role provisioning procedure
creates or revokes registrations; no Builder/self-service write endpoint is
introduced. Operator evidence must identify the exact immutable approved APK,
its package, and the current certificate independently extracted and verified
with the approved Android signing toolchain. Declared R2 metadata, an uploaded
SHA claim, or Admin review alone is not certificate verification. The provisioning
implementation, audit retention and least-privilege role remain delivery tasks;
no activation is allowed until they exist. Every change increments version,
retains audit history and invalidates older pending login attempts. Certificate
rotation, multiple simultaneous signers, shared-UID apps and package migration
are unsupported in v1: revoke and require a newly reviewed registration and SDK
trust configuration instead of accepting old/new signers implicitly.

The SDK release also needs a reviewed, environment-specific **Lobby trust bundle**
`{protocolVersion:1, packageName, activityClass, signingCertificateSha256}`.
No real Lobby certificate digest is established by this spec. Native builds
without a provisioned bundle fail `LOGIN_HANDOFF_UNAVAILABLE`; never learn pins
from a callback, query parameter or an unverified installed app. Debug and release
certificates require separate reviewed bundles; there is no debug bypass.

**Publication invalidation.** Active registration binds the exact current live
`publishedRevisionId` and verified immutable APK hash, not merely a game/slug.
Unpublish/withdraw, or any successful switch of the active published revision or
APK, atomically invalidates that registration and increments a durable per-game
registration generation. Draft creation, review and failed replacement do not
change the live pointer and do not invalidate it. Keep a monotonic generation
or tombstone even when there is no active registration; never reset/reuse a
version on deletion, republish or restoration. Republishing the same revision
or identical APK bytes cannot resurrect old handoff codes or native-bound tokens.
An idempotent retry of the same publication/Unpublish operation reuses its stored
result/generation; it is not another transition. Unpublish while already unpublished
without a new live-pointer transition does not advance the generation. Each real
live-pointer removal or switch advances it exactly once. These invalidations apply
to native-bound handoffs/tokens only, preserving legacy/manual token semantics below.
Reactivation requires fresh verified registration against the new live pointer
and a strictly newer generation. Existing publication audit/history and download
URL lifetime semantics remain unchanged; this revokes native login authority,
not previously downloaded APKs or already committed awards.

**Authenticated registration read (native feature gated):**
`GET /v1/sdk/android-registration/:gameId`, no request body/query. Lobby uses
Player Bearer; game uses SDK Bearer plus `X-Game-Key`, and may read only its bound
game. Player caller receives only the named published game's active registration,
not an enumeration. Response `200` is the registration object above with
`status:"active"`; omit internal operator identity and audit material. Set
`Cache-Control: no-store`. `401 UNAUTHORIZED` for invalid/missing credentials,
`403 FORBIDDEN` for cross-game SDK access, `404 NOT_FOUND` for absent, revoked or
unpublished registration, `503 SDK_NOT_CONFIGURED` while disabled/unprovisioned,
and sanitized `500 INTERNAL` for lookup uncertainty. Never fall back to catalog
metadata, a cached active record or the current custom-scheme URI after a failure.

**Native request.** The game launches its own non-exported, `standard` launch-mode bridge Activity;
Unity and bridge keep pending state/deadline in process memory only. The bridge
verifies the installed Lobby package and exact explicit Activity against its
pinned trust bundle using `PackageManager.GET_SIGNING_CERTIFICATES` and
`SigningInfo.apkContentsSigners`: require exactly one current signer whose
SHA-256 digest equals the pin. Signing history alone is insufficient. Package
visibility configuration must use named packages/components, not broad queries;
visibility/lookup failure fails closed. Recheck pins before dispatch and result
acceptance. The SDK starts that **explicit ComponentName**, for a result, with:

| Field | Exact v1 request |
|---|---|
| action | `com.azcade.lobby.action.SDK_LOGIN_V1` |
| component | Provisioned Lobby package/activity from the SDK trust bundle |
| data | Agreed `azcade://sdk/login?gameId=<uuid>&state=<64hex>` URI |
| extras | None; reject routing/identity/returnUrl overrides |
| flags | No NEW_TASK, CLEAR_TOP, FORWARD_RESULT or task-reuse flags |

Lobby login Activity is a dedicated exported `standard` launch-mode Activity,
not a generic JS deep-link handler or singleTask re-entry path. Its native bridge
captures `getCallingActivity()` and `getCallingPackage()` before any asynchronous
UI work; both must be non-null and mutually consistent. No result-expecting
caller means reject without authenticating or creating a handoff. Caller activity
must exactly match the registered package plus bridge class. Fetch registration
using the revalidated Player session, compare the installed caller's **current**
single certificate to the registered digest, and reject shared UID, ambiguity,
missing package or any mismatch. Do not trust extras, referrer, URI claims or
`getLaunchedFromPackage` as substitutes for this result-caller relationship.

The Lobby shows the registered display name and package for user confirmation
before creating a handoff. It re-reads active registration and rechecks caller
identity immediately before creating/returning the code. This authenticates the
installed caller locally; it is not remote APK attestation or server proof that
an arbitrary bearer holder ran these checks. A compromised Lobby/device is outside
this native trust guarantee. Do not add a client `packageVerified:true` claim.

**Native HTTP extension.** Existing `POST /v1/handoff/create` remains
unchanged for legacy explicit handoffs. Reverse login requires an additional
optional `androidLogin` request object `{protocolVersion:1,registrationVersion}`,
allowed only with `purpose:"auth"`, plus `payload:{loginState:<state>}` and one
game selector. Server requires exact object keys, active matching registration
version and a valid state, then stores registration version with that handoff.
No package, certificate or callback URL override is accepted. A stale/revoked
registration returns `409 LOGIN_REGISTRATION_CHANGED` and creates no code.
Presence is determined by an own `androidLogin` property, not its truthiness.
After existing configuration/authentication gates and JSON/body-size validation,
any present null, array, non-object, missing/unknown key, wrong JSON type,
`protocolVersion` other than integer 1, or `registrationVersion` other than a
positive JS-safe integer returns `400 BAD_REQUEST`. With `androidLogin` present,
`purpose` must equal `auth` and `payload.loginState` must be a string of exactly
64 lowercase hex characters; missing, uppercase, malformed or wrongly typed
state/purpose returns the same `400 BAD_REQUEST`. No malformed present value
falls back to legacy create. Only absence selects existing legacy semantics.
Schema-valid input then checks the active registration/live publication binding:
missing, revoked, unpublished or stale registration version returns
`409 LOGIN_REGISTRATION_CHANGED`, distinct from unsupported protocol version
(`400 BAD_REQUEST`). No rejected create issues/stores a code. Disabled config
returns `503 SDK_NOT_CONFIGURED` first; invalid Player auth returns `401 UNAUTHORIZED`
before body validation. Database uncertainty remains sanitized `500 INTERNAL`.
These native-create errors do not change registration-read `404` semantics below.

The corresponding exchange must atomically recheck the same active registration
version before consuming, return `401 UNAUTHORIZED` if invalidated, and include
`androidLogin:{protocolVersion:1,registrationVersion}` only for these bound codes.
Legacy exchange shape/behavior is unchanged when the optional object is absent.
Native-flow SDK tokens additionally carry internal registration version binding.
Every future SDK-token-authenticated operation, including registration reads and
round start/submit (including identical replay), must re-read active matching
registration and exact live publication binding before proceeding;
revocation/version/publication change invalidates these tokens with `401 UNAUTHORIZED`. DB
uncertainty returns sanitized `500 INTERNAL`; disabled native registration support
returns `503 SDK_NOT_CONFIGURED`, not legacy-token acceptance. Never silently downgrade a native
token to legacy validation. Tokens already issued by legacy/manual exchange have
no registration binding and retain existing semantics; registry revocation does
not retrospectively revoke them. Enabling native login requires this distinction
and enforcement across all SDK-token consumers, not only at exchange.
Future runtime must serialize registration revoke/version updates with native
create/exchange and round start/submit plus award (including stored-result replay)
using the same transaction ordering: lock the stable game identity row first,
then any revision/artifact rows required by the operation in the established
game -> revision -> artifact order, then its registration row when present, and
then round/daily-ledger rows if required. Native round integration must acquire
the game/registration locks before its round/award locks; never add a reverse
registration-to-game or round-to-game path. Audit all participating mutation
functions against this common order during runtime integration. Every live publication mutation uses
that same ordering and commits its pointer change plus generation invalidation
atomically. This also serializes first registration and tombstone cases. If revocation
commits first, the operation rejects. An operation that acquires and validates
registration first may commit as ordered before revocation; revocation does not
cancel an already committed award. Read-only checks use the current statement or
transaction snapshot and do not promise revocation of bytes already returned.
For authenticated reads, a native-bound token invalidated by registration change
returns `401 UNAUTHORIZED` before target lookup; a valid Player token querying an
absent/revoked target receives `404 NOT_FOUND`. Global disable remains
`503 SDK_NOT_CONFIGURED`, and database uncertainty remains sanitized `500 INTERNAL`.
This needs a separate reviewed migration/runtime PR; current arbitrary handoff
payload does not implement the server version binding. Lobby cannot enable the
new transport using the old create/exchange behavior.

**Result and canonical return.** Lobby does not launch a separate game Activity.
It uses `setResult(RESULT_OK, resultIntent)` and finishes, returning through the
OS-held original result-caller channel. The result Intent carries the registered
package/component as consistency fields, action
`com.azcade.sdk.action.LOGIN_RESULT_V1`, data equal to registered
`azcade-game://<slug>/login-result` with **no query/fragment**, and exactly these
extras: `protocolVersion` (int 1), `gameId` (UUID string), `state` (64-hex string),
`purpose` (string `auth`), `registrationVersion` (positive long), `code` (64-hex),
`expiresAt` (ISO timestamp). These strings are protocol claims, not authentication.
Source trust comes from the result of the explicitly launched, pinned Lobby
Activity tied to this live request, not from result Intent package/extras alone.
No bearer, player wallet, signing material or evidence is placed in the result.
No permission grants, ClipData, file URI or nested Intent is allowed.

This is an explicit result Intent delivered to the original registered caller,
not `startActivity(callbackUri)` or a second explicit launch. It intentionally
refines #398's generic return-Intent wording and requires FE/SDK agreement.
The `azcade-game` URI is canonical **result data**, not a new exported callback
filter; scaffold's existing discovery filter is not a login receiver. Ignore
`azcade://handoff` generated by legacy HTTP create for this transport. Never
rewrite and launch that legacy URI, use an implicit scheme resolver, or fall
back to an unsolicited deep link when a result channel is absent. Existing
Lobby-initiated explicit AcceptHandoff delivery remains a separate unimplemented
native path; this spec does not silently claim that direction works.

On result, SDK verifies pending request identity, pinned Lobby again, result code,
action/data/exact extras, state/game/purpose and monotonic deadline before exchange.
Keep the returned SDK token tentative and private until exchange's purpose/state
and androidLogin version match; use that tentative bearer for the authenticated
registration read, compare current active registration/version/package and own
current certificate, then install the session. Any error discards credentials.
No successful result from either URI fields or an exchange alone may bypass this
final registration check. No arbitrary caller-supplied code auto-signs in.

Cancel/back in Lobby returns `RESULT_CANCELED` without data/code. Failure returns
`RESULT_FIRST_USER` with action `com.azcade.sdk.action.LOGIN_RESULT_V1` and only
`protocolVersion`, `gameId`, `state`, `errorCode` (one of
`LOGIN_UNAVAILABLE|LOGIN_REGISTRATION_CHANGED|LOGIN_AUTH_FAILED`). The SDK treats
errors as local protocol failures, never identity success. Untrusted/malformed
results fail `LOGIN_CALLBACK_MISMATCH`; do not exchange their code. Generic URI
entry without a valid caller must not disclose a code or send an error to an
arbitrary destination.

The #398 120-second monotonic local deadline includes background time. Cancellation
or timeout invalidates local pending state immediately; it does not revoke a code
already issued. Late/duplicate results are ignored, codes are exchanged at most
once, and an uncertain exchange needs a fresh login. Activity recreation must
register the result callback consistently; process death loses pending state and
requires restart, even if Android restores/delivers a result. Cold Lobby launch
is supported only from a live game request; a cold unsolicited game callback
cannot sign in. Do not persist state/token/nonce to simulate process recovery.

Before enabling, split delivery into BE registration/provisioning + read/versioned
handoff, FE dedicated native login Activity/consent/result bridge, and SDK bridge,
trust configuration and typed result validation. FE and SDK must explicitly agree
this result-channel refinement. Require independent review and a Seeker matrix:
cold/warm Lobby, game Activity recreation/process death, wrong state/game/package/
certificate/component, null caller, forged URI/referrer/result, duplicate/expired/
replayed code, revoked/version-changed registration, cancellation/timeout and late
callback. Compile/EditMode/IL2CPP ARM64/merged-manifest checks remain required.
Future backend tests must race Unpublish/replacement/registration revocation
against create, exchange, start and submit/award, including identical-result
replay. Assert both commit orders, atomic rollback, monotonic tombstones and
republish of the same APK rejecting all old codes/native tokens; fresh verified
registration must work only at its newer generation. Table-driven create tests
cover every malformed-present variant, unsupported protocol vs stale registration,
configuration/auth precedence and zero code issuance/consumption on failure.
Exchange after invalidation returns `401` without consuming the code; a later
republish cannot make that code valid again. These are required tests for future
runtime work, not tests executed by this docs-only PR.
No test result, certificate pin or native support is asserted by this proposal.

Android basis: [Activity caller/result APIs](https://developer.android.com/reference/android/app/Activity#getCallingPackage()),
[Activity Result lifecycle](https://developer.android.com/training/basics/intents/result),
[PackageManager signing checks](https://developer.android.com/reference/android/content/pm/PackageManager#hasSigningCertificate(java.lang.String,%20byte[],%20int))
and [SigningInfo current signers](https://developer.android.com/reference/android/content/pm/SigningInfo#getApkContentsSigners()).
`getReferrer()` is explicitly not a security feature; `hasSigningCertificate`
includes signing history, so v1 uses current signer inspection instead.

#### Submission timing, evidence and retry policy

Start succeeds only after `201`. SDK keeps `(sessionId, nonce, identity, gameId)`
in private memory; nonce is exactly the returned 32-hex string. Measure active
elapsed gameplay with a monotonic clock starting when successful start is delivered
to the game, never with wall-clock timestamps. Accumulate only while the application
is focused and not paused; a unified active/inactive state prevents double subtraction
when pause and focus callbacks overlap. Stop timing at the first submit attempt,
floor milliseconds, require `0 <= durationMs <= 2147483647`. No caller-supplied or
fabricated duration. Backend still checks its own elapsed time, minimum and expiry;
the SDK timing is a claim and is not anti-cheat proof. Process death loses the round;
no restart recovery or fabricated continuation. A game that needs play after terminal
submit must start a new round.

Score must be an explicit nonnegative integer <= 9007199254740991, not a C# long
outside the JS-safe range. Evidence may be any finite JSON value (including null),
with no undefined, NaN, Infinity, circular references or implicit Unity-object
serialization. Require caller-owned DTOs/JSON values; reject ambiguous serialization
locally. Evidence is not an envelope for outcome/score. The server checks
`UTF8(JSON.stringify(parsedEvidence)).Length <= 4096` for non-null evidence;
this includes JSON quotes, keys, escapes and multibyte text, **not** the entire
submission object. Null is allowed. SDK must emit compact, finite JSON and apply
an equivalent conservative preflight byte check; server parsing/reserialization
is authoritative at the boundary. In addition, the current SQL function checks
`octet_length(evidence::text) <= 4096` after JSONB normalization, which can add
spaces/escaping; both checks must pass. The total HTTP body limit is separately 16,384 UTF-8 bytes
(`MAX_REQUEST_BODY_BYTES`); larger bodies return `413 PAYLOAD_TOO_LARGE`.
A compact 4096-byte value is therefore not guaranteed accepted. Until a separate
backend normalization change is agreed, the SDK must report `BAD_REQUEST` from
either boundary without claiming an exact usable payload capacity.
Do not claim arbitrary evidence is independently
verified gameplay: current Phase 2 checks are shape/size, duration, replay and cap.

On first submit, snapshot outcome, score, evidence JSON, private nonce and measured
duration into an immutable internal envelope. Mutating the caller's evidence later
must not alter retries. A subsequent call for that round with different supplied
submission data fails locally with `InvalidOperationException`; never silently
ignore new arguments. An identical retry reuses the frozen envelope.
Retry the same session and frozen envelope, never recompute
duration, invent a nonce, start a replacement round or award locally after uncertainty.
Backend compares parsed JSONB evidence (object order is not significant), outcome,
score and duration; a conflicting retry returns `422 SESSION_REJECTED`.
Identical replay retains the original terminal status and award; its AZC summary
is a current query at replay time, not a guaranteed original balance snapshot.

| Response | SDK result/action |
|---|---|
| `200 status:"confirmed"` | `Confirmed`, copy server grant; non-SGT may legitimately receive zero. No automatic retry. |
| `422 SESSION_REJECTED` | `Rejected`, terminal, no automatic retry or award. |
| `429 AZC_CAP_REACHED` | `CapReached` with server AZC summary, terminal for this submitted round; do not retry after midnight to seek another award. |
| `429 RATE_LIMITED` on start | API exception, no automatic start retry; caller waits and makes a deliberate new attempt. No fixed hourly reset timestamp is promised. |
| `400`, `401`, `403`, `404`, `413 PAYLOAD_TOO_LARGE`, `503` | `AzcadeApiException`, no automatic retry. Fix payload/config, obtain fresh auth or report missing session; do not turn into rejection/false/success. |
| Network failure, timeout, `500` after submit | Unknown outcome. Keep frozen envelope in memory and permit explicit identical retry. Proposed optional retry: at most two retries with 1s then 2s exponential delays plus random jitter up to 250ms, respecting cancellation. No infinite retries. |

Start/exchange are non-idempotent and must not be automatically retried after an
uncertain transport response. No Phase 2 round-result GET exists. Cancellation
stops waiting/retrying locally but cannot roll back server acceptance; retain a
possibly-sent submit envelope for explicit reconciliation while the process lives.
After process death, surface unknown rather than claim success. Refresh Lobby
`GET /v1/me` for current AZC; replay balances can change with later rounds/day rollover.

Synthetic wire examples below illustrate implemented shapes, not a real identity,
game, award, device or deployment acceptance. Identifiers are placeholders.

```http
POST /v1/handoff/create
Authorization: Bearer <playerToken>
Content-Type: application/json

{"gameId":"<game UUID>","purpose":"auth","payload":{"loginState":"<64-hex state>"}}
```

```json
{"code":"<64-hex code>","deepLinkUri":"<server generated URI>","expiresAt":"<ISO timestamp>"}
```

```http
POST /v1/handoff/exchange
X-Game-Key: <configured game slug or UUID>
Content-Type: application/json

{"code":"<64-hex code>"}
```

```json
{"purpose":"auth","wallet":"<wallet>","sgtMint":null,"seekerVerified":false,"payload":{"loginState":"<64-hex state>"},"sdkToken":"<memory-only bearer>"}
```

```http
POST /v1/sdk/rounds/start
Authorization: Bearer <sdkToken>
X-Game-Key: <configured game slug or UUID>
Content-Type: application/json

{}
```

```json
{"sessionId":"<round UUID>","gameId":"<game UUID>","startedAt":"<ISO timestamp>","expiresAt":"<ISO timestamp>","nonce":"<32-hex nonce>"}
```

```http
POST /v1/sdk/rounds/submit
Authorization: Bearer <sdkToken>
X-Game-Key: <configured game slug or UUID>
Content-Type: application/json

{"sessionId":"<round UUID>","nonce":"<32-hex nonce>","outcome":"complete","score":12,"durationMs":30000,"evidence":{"checkpoints":[1,2]}}
```

```json
{"status":"confirmed","sessionId":"<round UUID>","grant":{"requested":0,"awarded":0,"capReached":false,"seekerVerified":false,"azc":{"balance":0,"earnedToday":0,"dailyCap":500}}}
```

```json
{"error":{"code":"SESSION_REJECTED","message":"Round submission rejected"},"sessionId":"<round UUID>"}
```

```json
{"error":{"code":"AZC_CAP_REACHED","message":"Daily $AZC cap reached"},"sessionId":"<round UUID>","azc":{"balance":500,"earnedToday":500,"dailyCap":500}}
```

Other envelopes include `401 {"error":{"code":"UNAUTHORIZED","message":"Unauthorized"}}`
and `429 {"error":{"code":"RATE_LIMITED","message":"<server message>"}}`.
The example score/duration/checkpoints are sample claims only, not approved game rules;
500 is an illustrative cap, never hardcoded by the SDK.

#### Commerce boundary and implementation handoff

Phase 2 Checkout currently sells **games**, identified by exactly one `gameSlug`
or `gameId`, using a Lobby **Player bearer**. `sdkToken` is not accepted by checkout.
Lobby creates the quote, builds the unsigned transaction, obtains the player's
MWA signature on devnet and confirms through backend receipt verification. SDK
must never sign, select price, substitute a game identifier for a SKU or hardcode
fee percentages. Quote/server publishing-tier configuration determines the split.

There is no approved SKU registry, item price source, SDK item authorization,
SDK-authenticated receipt lookup or authoritative SDK ownership endpoint. The
legacy proposed `GET /v1/me/library` must not be treated as an implemented SDK
entitlement service. `purpose:"checkout"` and arbitrary handoff payload support
do not create those missing contracts. `PurchaseAsync` and `HasOwnedAsync` are
therefore deferred to a separately approved commerce spec (tracked as future SDK
payments in `M3-SDK-01`); this does not authorize Phase 3 implementation now.
No ownership cache is authoritative, including offline or after a callback.

A future purchase contract must bind SKU, player, game, quote and receipt on the
server; specify authoritative receipt/entitlement query and distinguish confirmed
owned, confirmed not-owned and unknown. A deep-link status or txSignature alone
is only a wake-up hint and can never resolve `PurchaseResult` success. Cancel,
error, timeout or process death must remain non-success/unknown until authenticated
server reconciliation; recovery must use a persisted non-secret operation ID,
not a stored SDK token. Cache requires explicit expiry/refresh after confirmation;
offline returns unavailable/unknown, never grants entitlement or converts an error
to false. These are requirements for that future spec, not new endpoints in this PR.

After merge, M2-SDK-02 may implement AcceptHandoff, typed rounds, lifecycle
guard, errors and memory-only auth independently. Reverse LoginAsync remains gated
by FE/native delivery/trust tests. M2-SDK-03 may build simulator fixtures and
pre-flight checks around the approved available subset, labeling mock results as
simulation and unavailable commerce as unsupported. Manager/prefab integration
must not claim reverse login or payment acceptance; real Unity compilation,
EditMode, Android IL2CPP ARM64, merged-manifest inspection and Seeker cold/warm
acceptance remain separate evidence gates. Keep scaffold #391 draft under its
own validation/approval requirements. Do not remove any `needs-spec` blocker for
future SKU/ownership or unimplemented reverse-login merely because rounds are specified.

### Round sessions (Phase 3 on-chain proposal)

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

## Paid games and atomic checkout (Phase 2, Decision 0011)

No Anchor program is required for Phase 2 paid checkout (`programs/azcade/` remains frozen). Games use dynamic publishing tiers enforced in Postgres (`azcade_builder.games.publishing_tier` and `fee_bps`):

| Tier | `feeBps` | Developer share | Platform share | Transfer instructions |
|---|---|---|---|---|
| `founding_0` | `0` | 100% | 0% | 1 transfer (100% to `devWallet`) + Memo |
| `standard_15` | `1500` | 85% | 15% | 2 transfers (`devWallet` + `treasuryWallet`) + Memo |
| `full_service_30` | `3000` | 70% | 30% | 2 transfers (`devWallet` + `treasuryWallet`) + Memo |

Supported currencies are `USDC` (SPL Token, 6 decimals, with `createAssociatedTokenAccountIdempotent` + `TransferChecked`) and `SOL` (9 decimals, SystemProgram `Transfer`). Splits use exact integer arithmetic: `platformBaseUnits = floor(totalBaseUnits * feeBps / 10000)` and `devBaseUnits = totalBaseUnits - platformBaseUnits`. All base-unit fields are unsigned decimal integer strings (`BaseUnits`). Every route fails closed with `503 CHECKOUT_NOT_CONFIGURED` when checkout is disabled or unconfigured.

- `POST /v1/checkout/quote` (authenticated player, `Authorization: Bearer <playerToken>`): takes `{gameSlug}` or `{gameId}` (exactly one). Rejects unpriced games or games without `payoutWallet` with `409`. Persists a short-lived server quote in `azcade_checkout.quotes` and returns `200 {quoteId, gameId, currency, totalBaseUnits, devBaseUnits, platformBaseUnits, feeBps, publishingTier, devWallet, treasuryWallet, expiresAt}`.
- `POST /v1/checkout/build-tx` (authenticated player): takes `{quoteId}`. Verifies quote ownership, open status and expiry, fetches `getLatestBlockhash` (`confirmed`) from Solana devnet RPC, and builds an unsigned atomic legacy transaction containing the tier transfers plus SPL Memo `azcade:quote:<quoteId>`. Returns `200 {quoteId, transaction, recentBlockhash, lastValidBlockHeight, instructionsCount}`.
- `POST /v1/checkout/confirm` (authenticated player): takes `{quoteId, txSignature}`. Independently queries Solana devnet RPC `getTransaction` (`jsonParsed`, `confirmed`) and verifies `meta.err === null`, `buyerWallet` signed, Memo matches `azcade:quote:<quoteId>`, and recipient balance deltas satisfy `devBaseUnits` and (when `platformBaseUnits > 0`) `platformBaseUnits`. Atomically inserts an immutable receipt in `azcade_checkout.receipts` (idempotent on identical `quoteId` + `txSignature`, unique on `txSignature` across all quotes) and marks the quote `confirmed`. Returns `200 {status:"confirmed", quoteId, gameId, txSignature, solscanUrl}` with `https://solscan.io/tx/<txSignature>?cluster=devnet`.
- `GET /v1/builder/games/:id/revenue` (authenticated builder, owner of `:id`): returns `200 {gameId, publishingTier, feeBps, payoutWallet, totals:{salesCount, byCurrency}, receipts:[{receiptId, quoteId, txSignature, solscanUrl, currency, totalBaseUnits, devBaseUnits, platformBaseUnits, feeBps, confirmedAt}]}`.

All responses set `Cache-Control: no-store`. Never trust client-supplied prices, splits, or unverified signatures.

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
HTTPS portal context: `BUILDER_SIWS_DOMAIN=azcade.fun`,
`BUILDER_SIWS_URI=https://azcade.fun/` and exact browser origin
`https://azcade.fun`, as requested in #515/#516. The former
`https://azcade.zahdoan.space` and `https://azcade-builder.vercel.app`
origins are rejected, with no allow-origin header. Changing this issuer requires
fresh wallet login: old-context tokens fail even with the unchanged signing key.
Builder IDs and existing game, revision and receipt ownership are preserved.
Privy subjects and audience remain unchanged; the same verified Privy user maps
to the same builder identity after signing in on the new origin. Mobile/player
SIWS contexts, signing secrets and session records are unchanged. The web API
base URL is unchanged. Explicit runtime overrides must be aligned with these
canonical values during cutover; source defaults never override an explicit
old or malformed setting. Deploy the approved frontend first, then switch the
backend configuration and deploy its approved source, then redirect the old browser host to the HTTPS apex while preserving path and
query. No parallel backend CORS origin or wildcard is introduced. Recording
this contract does not establish hosted login or upload acceptance.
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

Under Decision 0011, the metadata, game and revision routes below also accept
Web Builder Privy access JWTs. The server verifies the Privy signature, issuer,
audience and expiry, resolves the subject to its stable builder identity, and
checks that binding and expiry again inside each repository transaction.
Ownership, approved assets, idempotency and audit records use that identity;
Privy identities are never automatically linked to wallet identities. Existing
Builder wallet sessions retain their session-row and revocation checks. Player
and admin tokens are not Builder credentials. These routes require a configured
Builder verifier, repository and HTTPS portal origin, including in Privy-only
configurations; disabled or unavailable configuration remains fail-closed.

#### One-time SDK verification draft owner migration (#550)

Zah explicitly approved the development-only exception in
[Decision 0012](decisions/0012-sdk-verification-owner-migration.md).
Only game `ec87f9d6-18af-4d77-acca-3750620eb903`, slug
`sdk-target-verification`, and pristine draft
`cde8dd7d-0a30-4461-ac50-ffb8d5b0b970` may move from the original Privy
identity to the maintainer-confirmed, freshly SIWS-authenticated Builder wallet.
There is no HTTP ownership transfer, account linking or recovery endpoint.
The independently reviewed operator transaction pins the private source/target,
current session, approval/readback evidence and exact APK v2 hash. It requires
the expected empty version-1 draft, no artifact, submission, publication,
SDK round/handoff or native registration; otherwise it stops without repair.

The procedure locks the target session before the game, keeps the identity
trigger enabled, and uses a transaction-local exception for only this exact
old/new owner transition. The original guard definition is restored and checked
before commit. Failure rolls back both DDL and data. Game/revision IDs, slug,
APK and historical records remain unchanged. Revision version becomes 2, so the
old ETag cannot authorize a mutation. Existing media approvals remain owned by
the old identity; exactly three separately audited target-owner approvals are
created for the reviewed v2 canonical URLs. An identical operator retry returns
the original receipt and asset IDs without another version increment or write,
including after later ordinary draft/publication progress. Changed input fails.

Every Builder read/mutation still checks current game ownership. Replaying a
`POST /v1/dev/games` receipt also rechecks the returned game's current owner,
returning `403 FORBIDDEN` to the former owner rather than its cached snapshot.
No identity or session is forged, repurposed, linked or transferred. Upload,
metadata, submit and Admin publication continue through existing authenticated
routes only after genuine new-owner reads succeed. This operation neither
uploads/publishes the APK nor provisions native login. `LoginAsync` remains
unavailable and `SDK_NATIVE_LOGIN_ENABLED=false`.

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
| `GET /v1/dev/games/:id/revisions/:revisionId/artifact` | 202 `Artifact` while pending, 200 when passed or failed; 404 when no Artifact is attached |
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
valid `Retry-After` (delta seconds or HTTP date) wherever returned by polling,
including 202/200 and 429/503 responses, as the minimum delay,
even beyond the poll window. For the exact approved browser origin, all Stage 1
builder/admin responses (including auth challenge/verify and allowed-origin
errors) must include `Access-Control-Expose-Headers: ETag, Retry-After` with
the matching allow-origin header. This includes artifact/publication polling
and rate-limited responses, regardless of whether an ETag is present. Sending
Retry-After without exposing it does not satisfy the browser contract. Never
auto-finalize, submit or generate new keys.

| Outcome | Client recovery |
|---|---|
| 400 `BAD_REQUEST` | Correct invalid metadata/body/key; no silent defaults |
| 401 `UNAUTHORIZED` | Clear session and sign in again |
| 403 `FORBIDDEN` | Stop, no object details or ownership inference |
| 404 `NOT_FOUND` | Artifact not attached or resource absent, never success |
| 409 `CONFLICT` | Refresh revision/ETag and reconcile; explicit edit needs new key |
| 413 `ARTIFACT_TOO_LARGE` | Choose smaller input; no automatic reservation retry |
| 422 `ARTIFACT_REJECTED` | Show sanitized failure; explicit new upload attempt |
| 429 `RATE_LIMITED` | Honor Retry-After, keep operation identity |
| 503 `PILOT_NOT_ACTIVE` | Policy missing or quota unavailable; keep draft, stop writes |
| Network/500 uncertainty | GET current state, replay identical request/key if needed; never assume failure or create a second operation |

Additional proposal errors keep the existing envelope: 409 `CONFLICT` for stale/invalid transitions, 413 `ARTIFACT_TOO_LARGE`, 422 `ARTIFACT_REJECTED` for failed APK validation and 503 `PILOT_NOT_ACTIVE` for missing activation policy. Existing 400/401/403/404/429/500 apply. Return 202 for ongoing validation/publication, not a definitive failure. Feedback must be escaped by FE and cannot contain credentials or artifact access tokens.

### Owner readback for proposed local SSD intake

The operator-only intake from [merged PR #264](https://github.com/doandanh-zah/azcade/pull/264)
remains inactive. Activation requires approved quota and intake policy and
runtime acceptance. The [frontend agreement on #264](https://github.com/doandanh-zah/azcade/pull/264#issuecomment-7804758404)
uses the existing authenticated revision and Artifact GETs, with the same owner,
game, revision and attachment checks and the same wire fields.

- After operator allocation, including after a reload, revision GET can show a
  pending `revision.artifact` and Artifact GET can return 202 without a browser
  finalize response. `byteLength` stays `null` until the server observes the
  sealed immutable snapshot. Once ready, it is the actual observed byte length,
  a positive safe integer bounded by the approved local policy and the cap
  reserved for that intake. It may exceed 50 MiB. The hosted upload cap remains
  50 MiB and hosted browser upload stays disabled.
- The sealed-readiness update records the observed `byteLength` and advances
  the attached revision's strong ETag by one version in the same transaction.
  Replaying that observation leaves both values unchanged. Terminal validation
  has its own version advance. Artifact GET has no revision ETag. Refresh
  revision GET when polling observes `byteLength` become numeric or validation
  becomes terminal to obtain the current `revision.artifact` and ETag.
- Retirement detaches the Artifact and advances the revision version once in
  the same transaction only if the editable draft still references that exact
  pending Artifact. A superseding attachment and submitted or live references
  remain intact. After detachment, Artifact GET returns 404. Refresh revision
  GET to read `artifact: null` and the new strong ETag, or the current attachment
  if it has since changed. Never trigger an automatic upload or mutation. For
  a terminal security failure, keep the existing `security` code and exact
  message `APK security validation failed.`

### Admin integration proposal (#242, not enabled)

This section specifies future Stage 1 admin HTTP behavior for FE agreement.
It does not activate the read-only `apps/web/admin-console.mjs` preview. All
paths use the existing `/api` deployment prefix. No role editor, asset upload,
platform-switch mutation, SDK verification or season operation is added here.

#### Independent admin authentication and capabilities

Canonical dev browser origin is exactly `https://azcade.fun`, domain
`azcade.fun`, admin URI and JWT issuer
`https://azcade.fun/admin`, audience `azcade-admin`, fixed SIWS chain
context `solana:devnet`. The former `https://azcade.zahdoan.space` browser
origin and `/admin` issuer are rejected after the #516 cutover; existing
admin JWTs require fresh authentication, without rotating the signing key or
changing current identity/role records. These values are server-selected; no redirects or
caller-selected origin, URI, environment, roles or audience. The admin URI is
an identity namespace, not a requirement to change the FE hash router. SIWS
statement is exactly `Sign in to AZCADE Admin. This does not authorize distribution.`
Use separate admin challenge/session tables, nonce namespace and random signing
secret, never the builder/player key or their hosted key derivation. Same browser
origin does not mean interchangeable identity. No SGT lookup or transaction.
Before implementation, environment guidance must define the dedicated key,
explicit enable flag (default off), canonical context and durable store wiring.
Unknown deployment/context or absent rate limiter/store fails closed.

| Route | Exact request and success response |
|---|---|
| `POST /v1/admin/auth/challenge` | `{wallet}` -> 200 `{message,nonce,expiresAt}` |
| `POST /v1/admin/auth/verify` | `{wallet,message,signature}` -> 200 `{token,expiresAt,admin:AdminIdentity}` |
| `GET /v1/admin/me` | No body -> 200 `AdminIdentity` |
| `POST /v1/admin/auth/logout` | `{}` -> 200 `{revoked:true}` |

`AdminIdentity` is exactly `{id,wallet,roles,capabilities}`; id is an opaque UUID,
roles is a unique sorted subset of `Publisher`, `Reviewer`. Capabilities is the
unique lexicographically sorted union below, derived from current server records:

| Current role | Capabilities |
|---|---|
| Reviewer | `admin:read`, `artifact:download`, `audit:read`, `review:write` |
| Publisher | `admin:read`, `artifact:download`, `audit:read`, `distribution:write`, `publication:write` |

Provision/revoke roles only through audited privileged operator records, never a
browser request or a configured automatic maintainer-wallet default. Empty roles
cannot sign in (403). Every request and mutation commit rechecks current roles,
active admin identity, session revocation and relevant capability; removed roles
take effect immediately, including during idempotent replay. `me` is discovery,
not an authorization cache. A Reviewer cannot publish; a Publisher cannot review
unless also assigned Reviewer. No self-service provisioning/recovery endpoint.

Challenges last five minutes, use 32 random bytes encoded as 64 lowercase hex
characters, and bind exact issued bytes, wallet, context and timestamps. Ed25519
signature is base58 encoding of exactly 64 bytes. Wallet is canonical base58 of
32 bytes. Message is UTF-8, at most 2048 bytes; signature at most 88 ASCII bytes.
Verification consumes the challenge atomically only after valid proof and current
role checks. Replayed/expired/invalid proof returns 401. No proof logging. Apply
5 challenge and 5 verify requests per minute per IP and wallet (both budgets).
Sessions last one hour, HS256 with at least 32 random key bytes, server session
UUID and token SHA-256 in durable storage. Check issuer/audience/signature/time
and revocation on every request. Keep token in instance memory only, no cookies,
refresh token, localStorage or URL. Logout requires a valid admin-issued token;
repeat logout of the same revoked session returns success until token expiry.
Builder/player tokens always return 401 here, including logout. Valid admin
without required capability returns 403. DB/auth uncertainty returns sanitized
500 `INTERNAL`, never a permissive fallback. Allow CORS only for the exact origin,
set `Access-Control-Expose-Headers: ETag, Retry-After`, allow
Authorization/Content-Type/Idempotency-Key/If-Match, and do not use credentialed
cookies. For that exact canonical origin, include the allow-origin and expose
headers on every admin response, success or error, including unauthenticated
challenge/verify, their 429 responses, authorization failures and polling reads.
Absent or disallowed origins receive no allow-origin header; never reflect them.
Add `Cache-Control: no-store` to all admin responses.

#### Bounded queue, inspection and audit reads

All reads require `admin:read`; audit also requires `audit:read`. IDs in paths,
filters and bodies are canonical lowercase UUIDs unless explicitly stated.
Timestamps are UTC RFC3339 strings. Reject unknown query/body keys, duplicate
query keys, invalid enum/UUID, noninteger limits and oversized inputs with 400.
Admin JSON bodies are limited to 8192 UTF-8 bytes (413 on excess); general error
envelope remains `{error:{code,message}}`, with sanitized fixed messages.
Read budget is 60 requests/minute per session and 300/minute per admin identity;
mutations 10/minute per identity. Exhaustion is 429 with integer `Retry-After`
seconds; challenge/verify budgets above are separate. No cross-role count leaks.

Pagination is `{items,nextCursor}` with default limit 20, integer range 1..50,
null nextCursor at end, no total count. Cursor is an opaque authenticated token
of at most 512 ASCII bytes, bound to subject, normalized filters, sort and a
snapshot cutoff, expiring after ten minutes. Invalid/expired/mismatched cursor
returns 400; restart the query. Stable descending timestamp then UUID order,
keyset pagination. The cutoff excludes later inserts; mutable projections may
change and must be refreshed before actions. This is not a historical snapshot.

| Route | Query / exact item or response |
|---|---|
| `GET /v1/admin/submissions` | `view` enum below (default needsReview), optional `q`, `limit`, `cursor`; items `AdminSubmission` ordered by submittedAt then revisionId |
| `GET /v1/admin/games/:id/revisions/:revisionId` | No query; `{game,revision,livePublication,distribution}` plus existing revision ETag; `GameRecord`, `Revision`, nullable `Publication`, nullable `DistributionRecord` |
| `GET /v1/admin/games/:id/revisions/:revisionId/review` | No query; existing `{review,decisions}` shape, no private actor fields |
| `POST /v1/admin/games/:id/revisions/:revisionId/artifact/downloads` | `{artifactId,sha256}`; 200 `{artifactId,revisionId,sha256,byteLength,downloadUrl,expiresAt}` |
| `GET /v1/admin/audit` | Optional `gameId`, `revisionId`, `action`, `limit`, `cursor`; items `AdminAudit`, ordered by createdAt then id |

`AdminSubmission` is exactly `{gameId,revisionId,name,icon,submittedAt,artifact,
review,publication,livePublication}`. Artifact is the existing nullable Artifact
shape, review is Review, publication/livePublication are nullable Publication.
`icon` is `UrlImage | null`: exactly `{kind:"url",url:string}` for the revision's
currently approved, available serving icon. URL is absolute HTTPS, at most 2048
UTF-8 bytes, in the approved serving-asset registry. Never return private paths,
staging URLs or a substitute
from another revision. Missing, unavailable or revoked approval yields null;
return the row and its real states, never omit it or fabricate art. FE shows an
explicit artwork-unavailable placeholder for null and must not infer permission
or publication eligibility from an icon URL. Recheck current asset approval on
every queue read; a stale displayed icon never authorizes a later action. Queue
projects the icon directly, without requiring an inspection fetch per row.

Each row is a submitted immutable revision, not an inferred game state. Allowed
views are `needsReview`, `readyToPublish`, `publishing`, `failed`, `live`, `withdrawn`.
`needsReview` means inReview; `readyToPublish` means approved with no attempt;
`publishing` means the revision has the current unresolved publication attempt,
including uncertain worker outcomes; `failed` means latest attempt definitively
failed; `live` means current active pointer; `withdrawn` means latest attempt
withdrawn. Different revisions of one game can appear in different views.
In `publishing`, publication is required nonnull with state `publishing` and
its durable current attempt `id`; publication.revisionId must match row revisionId. It remains
discoverable after reload, lost client state or a fresh admin login until the
attempt's outcome is known. The same row carries livePublication for the old
active revision when a replacement is publishing, or null when none is live.
The old revision also remains discoverable in `live`. These are distinct IDs,
not two attempts for the replacement. Recover via
`GET /v1/admin/games/:id/publications/:publicationId` using row gameId and
publication.id; GET is available with `admin:read`. A queue row is no mutation
precondition; fetch the targeted revision/publication for its current ETag.
Do not retry/create a new attempt while this attempt is publishing or uncertain;
only definitive failure permits an explicit new attempt under the existing rules.
`q` is trimmed 1..100 Unicode characters, case-insensitive literal substring
of submitted name or extracted package name, never a regex or wallet search.
Example empty queue response (a wire example, not a live service result):
`{"items":[],"nextCursor":null}`. Example dual-role capability discovery below
uses an illustrative UUID and wallet placeholder, never a real identity:

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "wallet": "[canonical base58 public key]",
  "roles": ["Publisher", "Reviewer"],
  "capabilities": ["admin:read", "artifact:download", "audit:read", "distribution:write", "publication:write", "review:write"]
}
```

No fabricated counters/wait times; FE derives waiting from submittedAt. No global
control-center metrics endpoint is included in this increment.

Inspection may also target an allocated draft to diagnose pending validation;
submitted metadata/bytes remain immutable while status projections advance.
A missing game/revision or wrong game-revision relationship returns 404. Private
download requires `artifact:download`, a submitted revision with passed validation,
exact artifact/hash match, current review authorization and private storage mapping.
No pending/quarantined artifact download and no arbitrary object/URL input.
Mismatch returns 409; missing artifact 404; unavailable policy 503 PILOT_NOT_ACTIVE.
Issue an audited signed HTTPS URL for the exact immutable object, lifetime at most
60 seconds, at most 5 requests/minute per identity. Require Idempotency-Key; replay
returns the original expiry/URL, even if expired. An explicit new request needs a
new key. Revocation stops new grants, not issued URLs or downloaded copies. Never
forward AZCADE credentials to storage. Private inspection grants no public consent
and never authorizes installing/executing an APK.

`AdminAudit` is exactly `{id,createdAt,actorId,capability,gameId,revisionId,
publicationId,action,result,reason}`. ActorId is opaque admin UUID or null for a
system transition; capability nullable for system events; resource IDs nullable
when inapplicable. Result is `accepted`, `succeeded`, `failed` or `denied`.
Action enum is `roleProvision`, `roleRevoke`, `review`, `privateDownload`,
`distributionRecord`, `distributionRevoke`, `publish`, `publicationResult`,
`withdraw`. Reason is a sanitized nullable string, maximum 2000 characters.
Do not expose wallets, emails, IPs, tokens, SIWS proofs, storage paths/URLs,
scanner output or original legal documents. Audit writes are append-only and
atomic with decisions/pointers/grants, including failed attempts and recovery;
idempotent replay must not append duplicate accepted operations. Durable denial
events use only known authorized references, not attacker-supplied private data.
Audit and consent evidence follow a separately reviewed access/retention policy,
not a claim of indefinite legally required retention. No automatic deletion of
submitted artifacts/audit is introduced; existing cleanup policy is unchanged.

#### Submission, decisions and publication recovery

Use the existing submit/review/publication/withdraw routes above without alias
commands. Submit is builder-only, with revision If-Match and Idempotency-Key.
Require active owned draft, all submit-valid metadata/options and approved assets,
final immutable passed artifact with complete server identity, continuity and
capacity/security policy acceptance. Atomically snapshot submittedAt, move to
inReview and increment revision version. Duplicate retry yields the same result.
No direct resubmit mutation: requestChanges/reject allows a successor through
`POST /v1/dev/games/:id/revisions` with baseRevisionId, then upload/validate/submit
under a new revision. Preserve predecessor, decisions and prior live pointer.

Review requires `review:write`, inReview and existing revision precondition.
Request `{outcome,feedback}` uses a feedback array of 0..10 plain-text strings,
each trimmed 1..2000 Unicode characters. requestChanges/reject require at least
one message; approve permits an empty array. Server creates Feedback IDs/times;
never accept client actor/decision IDs. Existing Review response and immutable
ReviewDecision history remain unchanged. Approval is of exact revision/hash,
not publication permission. Race/stale transition is 409, no duplicate decision.

Publish/retry/withdraw require `publication:write`. POST publication keeps `{}`,
revision If-Match and Idempotency-Key; bind operation to authenticated subject,
game, revision, artifact/hash, approval decision and distribution record. Only an
approved revision with current passed artifact, approved assets, active exact FREE
authorization and approved destination/policy can begin. Missing activation or
rights policy returns 503 PILOT_NOT_ACTIVE; invalid state returns 409. Only one
unresolved attempt per game. Poll existing publication GET after uncertainty;
never create a new key/attempt while publishing or unknown. Definitively failed
attempt permits explicit POST on the same revision with refreshed revision ETag
and a new key, creating a new Publication ID, preserving prior attempts in audit.

Workers reconcile the durable attempt ID and verify destination maps to exact
artifact/hash/revision before completing it. Recheck approval, roles/authorization,
consent/assets and cancellation in the same transaction as the public-pointer
switch. Record destination `{kind:"azcadeApk",artifactId,publishedRevisionId}`
only after verification. Definitive failure never changes an old live pointer;
uncertainty stays publishing. Withdraw keeps `{reason}`, trimmed 1..2000 characters,
publication If-Match and Idempotency-Key, targeting only current active publication.
Atomically clear pointer, cancel unresolved replacements and append audit; a late
worker cannot restore it. Old live remains available through replacement failure,
subject to its own continuing authorization. Revoked rights cannot be preserved
merely to maintain availability. Existing signed URLs expire naturally.

#### Operator-verifiable FREE distribution record

Before any public listing/download, an operator must verify owner identity and
applicable rights, explicit written authorization to distribute this exact APK
for FREE through the AZCADE catalog, and approval for every serving artwork asset.
Neither wallet signature, upload, approval nor catalog-first scope proves consent.
No legal sufficiency is asserted here. Missing actual signed APK, approved artwork
or applicable owner authorization is an external prerequisite, never mock evidence.

`DistributionRecord` is exactly `{id,gameId,revisionId,artifactId,sha256,ownerId,
route,priceAuthorization,evidenceRef,assetApprovalIds,verifiedBy,verifiedAt,
revokedAt,revocationReason}`. Route is `azcadeCatalog`, priceAuthorization is
exactly `FREE`; all resource/actor/evidence refs are opaque UUIDs, hash is verified
lowercase SHA-256. assetApprovalIds is a unique array of 3..10 approval UUIDs
covering icon, keyArt and all screenshots, bound to immutable served bytes.
verifiedAt is server timestamp, revokedAt/revocationReason initially null.
Private evidenceRef resolves only in an access-controlled operator evidence store,
never a client URL or public DTO. verifiedBy is the recording operator identity;
the evidence records verified owner authority, explicit FREE scope, exact revision/
hash, rights coverage, restrictions and authorization date. Any unresolved rights,
paid terms or mismatch blocks admission. New revision/hash requires a new record.

Publisher operator command proposal: `POST /v1/admin/games/:id/revisions/:revisionId/distribution-records`
takes exactly `{artifactId,sha256,evidenceRef,assetApprovalIds,priceAuthorization:"FREE"}`,
with revision If-Match and Idempotency-Key, returns 201 DistributionRecord. The
server verifies pre-reviewed evidence and approvals, derives owner/actor/time and
route; a submitted reference alone cannot grant authorization. No raw legal text
or evidence upload is accepted. Record creation requires passed submitted bytes
and increments revision projection version. GET inspection returns the current
record or null. Records are immutable; no overwrite/edit endpoint.
`POST /v1/admin/games/:id/revisions/:revisionId/distribution-records/:recordId/revoke`
takes `{reason}` (trimmed 1..2000 characters), revision If-Match and Idempotency-Key,
returns 200 DistributionRecord with server revocation timestamp/reason. Atomically
invalidate eligibility, cancel affected pending attempts, withdraw any affected
active pointer and record audit. Existing asset-approval revocation must have the
same fail-closed effect; asset registry mutation is separately scoped. Approval
of a record never switches public delivery on. Applicable third-party policy and
written Solana Mobile confirmation requirements in PRODUCT remain in force.

#### Source inventory and ordered implementation slices

Inventory at base PR #250 (`5bd9cfa`), preserving #179 pending-byte policy,
nullable Artifact fields and the accepted #198 validation-profile proposal.
This is not hosted acceptance evidence:

| Surface | Source / deployment distinction |
|---|---|
| Builder SIWS, logout, metadata-options, owned game/draft/history/review/artifact reads, draft PATCH | Wired in `services/api/app.ts`, builder auth/bootstrap and revisions/routes; hosted login has prior acceptance noted above, no new live probe here |
| Upload/finalize commands, copy/validator grants and reports | #250 wires inactive upload/finalize command routes; hosted activation/real upload is not established by source. Private foundations are not proof of trusted terminal Artifact completion or deployed scan policy |
| Submit, admin auth/reads/decisions, publication, distribution record, public catalog/download | Proposed contract, no routes wired by createApp at this base; no deployed acceptance established |
| Clean Studio admin | Read-only MOCK, no session/transport; counters, assets, builders, gates and SDK screens do not establish backend support |

Implementation list for maintainer review, not issues created or gates passed:

1. Admin auth foundation: dedicated durable challenges/sessions and operator roles,
   environment-doc wiring, strict context/CORS, revocation/rate limits. Depends on
   this contract approval and FE agreement; prove cross-token denial and replay.
2. Admin queue/inspection/audit reads and private download grants: depends on 1,
   service-only schema/RLS and durable audit; test filters/cursors, redaction,
   bounds, relationship checks and expired/revoked grants. Cover publishing recovery
   after fresh login while another revision stays live, nullable revoked icons,
   and exact-origin ETag/Retry-After exposure on auth errors and polling. No APK execution.
3. Submit/review/resubmit transitions: depends on 1/2 and separate trusted terminal
   artifact/profile completion (#156/#198), real approved asset registry and
   byte-policy acceptance. Test immutable snapshots, ETags and concurrent retries.
4. Distribution operator records/revocation: depends on 1/2 and private evidence/
   asset approval records; implement exact FREE scope and revocation transactions.
   Actual owner evidence is an external input, not generated by implementation.
5. Publication/reconciliation/withdrawal and audit: depends on 3/4; test uncertain
   retries, definitive failures, role/consent revocation, late worker cancellation,
   verified destination and preservation of authorized previous live versions.
6. Catalog reads/download resolver: depends on 5 and explicit distribution/storage
   activation approval; test stale pointers, eligibility, URL expiry and absence
   of private fields. Remains disabled while external permissions are unresolved.
7. FE integration and acceptance: depends on 1..6, approved FE designs, real signed
   APK/artwork/consent, validator and storage boundary evidence. Separate browser/
   Seeker acceptance, restart/race/revocation checks and operator activation review.

Each slice needs its own small issue/brief, worker and independent reviewer; split
schema and adapter work further if size requires it. None grants Paint, payments,
Turnkey custody, dApp Store publication or public distribution activation.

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


### Direct R2 pending-upload recovery (#401)

`POST /v1/builder/r2/uploads/presign` accepts `{gameId,revisionId,byteLength,sha256}`
for the authenticated builder's current editable draft. An explicit retry for
the exact same pending object returns `201` with the original `artifactId` and
a fresh signed PUT expiry. Owner, game, revision, object key, size and digest
must match; uploaded/failed artifacts or mismatched descriptors return `409 CONFLICT`.
Stale/submitted drafts and non-owners remain denied. Recovery does not mark the
object uploaded or bypass the existing HEAD/confirm checks; an uncertain PUT
remains uncertain until confirmed. No automatic retry is implied.

### Phase 1 R2 submission proposal (#406, approval pending)

This is a **contract proposal**, not deployed behavior or acceptance evidence.
It needs independent review, frontend agreement and `Approved by Zah` before
merge or runtime implementation. Issue #405 remains the implementation follow-up.
Decision 0011 replaces SSD intake with direct R2 transport; this proposal does
not resume the frozen intake/scanner pipeline or manufacture legacy validation.

The existing documented `POST /v1/dev/games/:id/submit` route has no active
implementation. R2 confirmation currently records uploaded storage, while Admin
review requires a submitted revision. Existing Admin/Catalog queries select the
latest confirmed artifact for a revision; that selection alone cannot establish
an immutable submitted artifact identity.

**New choices requiring approval:**

1. A server-confirmed R2 upload is eligible for **manual Admin review**, subject
   to the complete metadata/artwork checks below. Uploaded storage is not a
   malware scan or a legacy `validationStatus:"passed"` result. Submission never
   approves or publishes automatically. This explicitly defines the Phase 1 R2
   review criterion; it does not claim a scanner exists or that an APK is clean.
2. Add required `Revision.r2Artifact`, either null or
   `{id,byteLength,sha256,status:"uploaded",confirmedAt}`. IDs are opaque,
   `byteLength` is a positive integer within the existing R2 cap, `sha256` is
   lowercase 64-hex, and `confirmedAt` is ISO 8601 UTC. No storage key, signed URL,
   package/signing identity or scan verdict is inferred. Before submission this
   projects the current confirmed upload selected by the server; after submission
   it projects only the bound artifact. No confirmed upload means null. Existing
   `artifact` keeps its distinct legacy validation meaning and is not synthesized.
3. Persist one immutable submitted R2 artifact binding to the exact revision,
   owner, size and digest. Admin queue/approve and Catalog/download must resolve
   that binding, never a later/latest upload. First successful confirmation
   advances the revision version exactly once because its R2 projection changes;
   confirmation replay does not. A different pending upload cannot be confirmed
   after submission; replay of the already-confirmed bound artifact remains
   idempotent. No unsubmitted historical row is silently promoted into the binding.

**Existing route and guarantees retained:**

- Request remains exactly `{revisionId}` on the existing submit route. Use the
  verified Privy or existing wallet Builder identity, exact portal origin,
  `Idempotency-Key` and current strong revision `If-Match`. Response remains
  `200 {revisionId,review}` with the new revision ETag. No new endpoint or caller
  supplied artifact/owner/approval fields are introduced.
- In one transaction authorize the actor, lock the owned game/current draft,
  authorize and resolve an identical idempotent replay before rejecting its old
  ETag, then require an editable unsubmitted draft and the current revision tag.
  Reuse `validateSubmission` against locked, current owner-approved metadata
  options: name, description, category, theme, icon, key art and screenshots stay
  required as already documented; maker stays nullable. Empty approved assets
  blocks submission. No MOCK art or arbitrary URLs become approved by this change.
- Bind the server-selected confirmed R2 artifact, snapshot `submittedAt`, move
  review to `inReview`, advance the version once, and record audit/receipt
  atomically. Neither metadata nor artifact identity can change after submission.
  Serialize confirmation/submission with a consistent game/revision/artifact lock
  order. Preserve the previous live publication throughout review or failure.
- Retain existing error envelopes: invalid metadata/body is `400 BAD_REQUEST`,
  invalid auth `401 UNAUTHORIZED`, non-owner `403 FORBIDDEN`, missing owned
  resources `404 NOT_FOUND`, and stale tags, state/receipt conflicts or missing
  confirmed upload `409 CONFLICT`. No successful submission is inferred from
  storage confirmation, transport uncertainty or an Admin deep link.

Runtime work must separately implement the binding/schema and confirmation/read
projection, bind Admin/Catalog queries, and mount/test the existing submit command.
FE must consume storage status separately from legacy validation and remove no
submission gate before that implementation lands. Required regression evidence:
Privy/wallet ownership, malformed/stale preconditions, identical/conflicting
retries, metadata and revoked/unavailable artwork, concurrent/late confirmation,
bound-artifact stability, unchanged previous live revision and Admin authorization.
Actual approved serving artwork, a valid Admin session and hardware download/hash/
install acceptance remain independent prerequisites. This proposal supplies none
of those operational records and does not mark end-to-end delivery complete.
### One published SDK-v2 custody exception (#553)

Decision 0013 authorizes a separate, database-owner-only azcade-dev operator
transaction for game `ec87f9d6-18af-4d77-acca-3750620eb903`, its approved current
revision `cde8dd7d-0a30-4461-ac50-ffb8d5b0b970` at version 5 and confirmed R2
artifact `50f9b30a-8191-47b3-8617-eb15dafb88b3`. Issue #550 remains pristine-only
and must reject this published state. This adds no HTTP route, generic transfer
or automatic Privy/wallet linking. The maintainer-selected target needs actual
canonical Builder SIWS and independently pinned current session proof.

The reviewed exact-input transaction changes only game and same-artifact
`owner_id`, increments the private revision version once to 6, creates three
separate target-owner approvals for the already approved v2 image URLs and
appends one custody audit/idempotency receipt. Original uploader, approval,
review and request history remain unchanged. The confirmed descriptor's owner
means its current custodian only through this explicit exception. IDs, object
key, bytes/hash/status/confirmation time, frozen metadata/submission/review state,
game `updated_at`, live pointer and all public projection/journal/native source
remain unchanged. No upload, replacement publication, identity-proof admission
or native registration occurs. Both existing guards stay enabled; exact
transaction-local exceptions are restored with identical definitions/owners/ACLs
before commit, and any assertion failure rolls back DDL plus data together.

Require the exact one-revision/one-artifact publication, no other draft/upload,
no checkout quote/receipt, no price/payout wallet and no game SDK handoff, round,
ledger or native registration. Preserve the actual native epoch/audit baseline.
Any drift stops execution. Lock the genuine session before game writers, then
revision/artifact and registry state. Recheck validity after lock waits and
before completion. Descriptor accounting moves exactly 25,880,830 bytes between
custodians with global descriptor totals and status counts preserved. These
are metadata counters, not measured bucket usage. Active R2 currently has a
per-APK bound, without an aggregate per-owner/global admission policy; do not
invent one or borrow frozen SSD-intake caps. No capacity or aggregate-quota
compliance is claimed by custody transfer.

A stored identical operator packet is read-only on retry, including after later
normal draft activity; changed input fails. Existing old-owner authorization
checks still apply to reads, mutations, R2 binding and receipt replay. A missing
owner-filtered R2 row follows its existing null/404 behavior, not an invented
403 mapping. Code review, isolated tests and separately reviewed private
input/runner hashes precede exact-hash execution GO. Live evidence must prove
target-wallet access to the same confirmed binding and unchanged public
catalog/release/versions/Details and download bytes. Real old-owner HTTP tests
require a genuine session; otherwise report NOT RUN separately from isolated
repository denial tests. `LoginAsync` remains unavailable and native login OFF.
