/**
 * PROVISIONAL data shapes for Azcade Lobby (issue #26).
 *
 * `docs/API.md` and `docs/ONCHAIN.md` still describe factions. Decision 0007 (PR #51) removes them, and the
 * backend (#5) and contract (#4) lanes update those docs next. Until then these shapes follow Figma v4.1 and
 * decision 0007. Every shape lives in this one file, so aligning with the final contracts touches one place.
 * Screens import from here and talk to an `AzcadeClient`, never to the mock directly.
 */

/** A value we do not have yet. The UI shows it as is. */
export const TBD = '[TBD]'
export type Tbd = typeof TBD
export type OrTbd<T> = T | Tbd

export type Iso8601 = string
export type Base58 = string
/** Integer amount in base units, as a string (USDC 6 decimals, SOL lamports), like `docs/API.md`. */
export type BaseUnits = string

/** Error codes from `docs/API.md` (faction codes dropped by decision 0007), plus `NETWORK` for offline. */
export type ClientErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'NO_SGT'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'WALLET_BINDING_CONFLICT'
  | 'SEASON_NOT_ACTIVE'
  | 'SESSION_REJECTED'
  | 'RATE_LIMITED'
  | 'PAINT_CAP_REACHED'
  | 'INTERNAL'
  | 'NETWORK'

// Season

export type SeasonStatus = 'pending' | 'active' | 'ended' | 'settled'

export interface Season {
  id: number
  name: string
  status: SeasonStatus
  startsAt: Iso8601
  endsAt: Iso8601
  /** Paint burned per sprayed pixel. */
  paintPerPixel: number
  /** Onchain `daily_paint_cap`. Covers round and achievement paint together. */
  dailyPaintCap: number
}

// Games catalog

/** The 12 categories in Figma order, GameFi first. Ids match the `color.category.<id>` token groups. */
export const CATEGORY_IDS = [
  'gameFi',
  'action',
  'puzzle',
  'adventure',
  'casual',
  'strategy',
  'racing',
  'sports',
  'card',
  'board',
  'multiplayer',
  'retro',
] as const
export type CategoryId = (typeof CATEGORY_IDS)[number]

export interface Category {
  id: CategoryId
  name: string
  gameCount: number
}

/** Remote artwork URL served by the API. */
export type ImageRef = { kind: 'url'; url: string }

export type PriceCurrency = 'USDC' | 'SOL' // [TBD: USDC or SOL] (decision 0007)
export type PaidPrice = { kind: 'paid'; currency: PriceCurrency; amount: BaseUnits }
export type Price = { kind: 'free' } | PaidPrice

export interface Game {
  /** Slug, as in `GET /v1/games/:slug`. */
  id: string
  name: string
  maker: OrTbd<string>
  category: CategoryId
  /** Token group `color.game.<themeKey>` for accent and ambient glow. Never a raw color. */
  themeKey: string
  icon: ImageRef
  keyArt: ImageRef
  screenshots: ImageRef[]
  description: string
  paintPerRound: OrTbd<number>
  price: Price
  /** Installed on this phone (read on the device later). */
  installed: boolean
  /** Bought by this player. Always true for free games. */
  owned: boolean
  /** Android package name when provided by the catalog. */
  packageName?: string
  /** Published revision identifier used for R2 download resolution. */
  publishedRevisionId?: string
}

// Discovery

export interface FeaturedCollection {
  id: string
  eyebrow: string
  title: string
  games: Game[]
}

export interface Discovery {
  hero: FeaturedCollection[]
  topCharts: Game[]
  topPaid: Game[]
  newOnAzcade: Game[]
}

export interface SearchQuery {
  text?: string
  category?: CategoryId
}

// Player and wallet

/** Mirrors `azc` in `GET /v1/me` (M1-BE-03). `dailyCap` is null before Season 0 caps are active. */
export interface AzcStatus {
  balance: number
  earnedToday: number
  dailyCap: number | null
}

/** @deprecated Use `AzcStatus`. Kept for isolated Phase 3 canvas files. */
export type PaintStatus = AzcStatus

export interface Player {
  sgtMint: Base58 | null
  wallet: Base58
  seekerVerified: boolean
  displayName: OrTbd<string>
  azc?: AzcStatus
  paint: AzcStatus
  /** Optional daily play streak from server; undefined when not yet tracked. */
  streakDays?: number
  /** Rank by pixels sprayed this season, null before the first spray. */
  rank: number | null
  pixelsSprayed: number
  hasSeasonPass: boolean
}

export interface WalletBalance {
  solLamports: BaseUnits
  usdc: BaseUnits
  /** Paint is a non-transferable token (decision 0007): a balance only, no send, buy or sell. */
  paint: { amount: number; transferable: false }
}

// Achievements

export type AchievementState =
  | { kind: 'unlocked'; unlockedAt: Iso8601 }
  | { kind: 'locked'; progress: { current: number; target: number } | null }
  | { kind: 'secret' }

export interface Achievement {
  id: string
  gameId: string
  /** Null while secret. */
  title: string | null
  description: string | null
  state: AchievementState
  /** Set in AZCADE config, never by the game dev. */
  paintReward: OrTbd<number>
  rarity: OrTbd<'common' | 'rare' | 'epic' | 'legendary'>
}

/** Result of one $AZC grant under the daily cap. */
export interface AzcGrant {
  requested: number
  awarded: number
  /** True when the player is at the cap after this grant. */
  capReached: boolean
  paint: AzcStatus
}

/** @deprecated Use `AzcGrant`. Kept for isolated Phase 3 canvas files. */
export type PaintGrant = AzcGrant

/** An achievement always unlocks. At the cap it gives no $AZC that day (`awarded` 0). */
export interface AchievementUnlockEvent {
  achievement: Achievement
  grant: AzcGrant
}

// Mock round (Figma 4a to 4f)

export interface RoundSession {
  sessionId: string
  gameId: string
  startedAt: Iso8601
}

export interface RoundSubmission {
  outcome: 'win' | 'loss' | 'complete'
  score: number
  durationMs: number
}

/** "Could not check" (4f) is a thrown `ClientError`, not a result. */
export type RoundResult =
  | { status: 'confirmed'; sessionId: string; grant: AzcGrant; txSignature: string } // 200
  | { status: 'pending'; sessionId: string } // 202, $AZC not added yet
  | { status: 'capReached'; sessionId: string; paint: AzcStatus } // 429 PAINT_CAP_REACHED
  | { status: 'rejected'; sessionId: string } // 422 SESSION_REJECTED

// Purchase (Figma 3e to 3j)

export interface PurchaseQuote {
  quoteId: string
  gameId: string
  price: PaidPrice
  balance: WalletBalance
  enoughBalance: boolean
}

export type PurchaseResult =
  | { status: 'success'; gameId: string; txSignature: string }
  | { status: 'insufficientBalance'; currency: PriceCurrency; need: BaseUnits; have: BaseUnits }
  | { status: 'failed'; reason: string }

/** Purchase sheet state: review the quote, approve in the wallet, then a result. */
export type PurchaseState =
  { step: 'review'; quote: PurchaseQuote } | { step: 'approving'; quote: PurchaseQuote } | PurchaseResult

// Canvas

export const PALETTE_SIZE = 32
export const PIXEL_EMPTY = 255
export const MAX_PIXELS_PER_SPRAY = 32
/** 0 to 31, the `color.canvas.palette.<nn>` tokens. */
export type PaletteIndex = number

/** Pixel grid laid over a geographic grid. Grid size is `[TBD: contract lane]`; chunk size follows `docs/ONCHAIN.md` (64 x 64) today. */
export interface CanvasGrid {
  width: number
  height: number
  chunkSize: number
  bounds: { west: number; south: number; east: number; north: number }
}

/** A chunk exists once someone sprayed in its area. */
export interface CanvasChunk {
  cx: number
  cy: number
  /** chunkSize x chunkSize, row major, palette index or `PIXEL_EMPTY`. */
  pixels: Uint8Array
}

export interface PixelInfo {
  x: number
  y: number
  color: PaletteIndex | null
  /** From spray events indexed offchain. */
  lastSprayedBy: Base58 | null
  sprayedAt: Iso8601 | null
}

export interface PlayerRank {
  rank: number
  wallet: Base58
  displayName: OrTbd<string>
  pixelsSprayed: number
  isYou: boolean
}

export interface SprayPixel {
  x: number
  y: number
  color: PaletteIndex
}

/** One `spray_pixels` transaction: one chunk each. */
export interface ChunkSpray {
  cx: number
  cy: number
  pixels: SprayPixel[]
  ok: boolean
}

export type SprayResult =
  | { status: 'ok' | 'partial' | 'failed'; chunks: ChunkSpray[]; paintSpent: number; paint: PaintStatus }
  | { status: 'insufficientPaint'; need: number; have: number }

// Device games (opt in, never uploaded, never earn paint)

export interface DeviceGame {
  packageName: string
  name: string
  icon: ImageRef
  earnsPaint: false
}

export interface DeviceGamesList {
  enabled: boolean
  games: DeviceGame[]
}

export interface DeviceGamesSource {
  setEnabled(enabled: boolean): Promise<void>
  list(): Promise<DeviceGamesList>
}

// Client

export interface AzcadeClient {
  getCurrentSeason(): Promise<Season>
  getCategories(): Promise<Category[]>
  getGames(): Promise<Game[]>
  getGame(gameId: string): Promise<Game>
  getDiscovery(): Promise<Discovery>
  searchGames(query: SearchQuery): Promise<Game[]>
  /** Installed or owned games. */
  getLibrary(): Promise<Game[]>
  getPlayer(): Promise<Player>
  getWalletBalance(): Promise<WalletBalance>
  getAchievements(gameId: string): Promise<Achievement[]>
  /** In production the game SDK reports this. */
  unlockAchievement(achievementId: string): Promise<AchievementUnlockEvent>
  startRound(gameId: string): Promise<RoundSession>
  submitRoundResult(sessionId: string, submission: RoundSubmission): Promise<RoundResult>
  /** Poll a pending (202) result. */
  getRoundResult(sessionId: string): Promise<RoundResult>
  quotePurchase(gameId: string): Promise<PurchaseQuote>
  /** Approve in the wallet and send. */
  confirmPurchase(quoteId: string): Promise<PurchaseResult>
  getCanvasGrid(): Promise<CanvasGrid>
  getCanvasChunks(): Promise<CanvasChunk[]>
  getPixelInfo(x: number, y: number): Promise<PixelInfo>
  /** Splits the selection into one transaction per chunk; some can fail (partial). */
  sprayPixels(pixels: SprayPixel[]): Promise<SprayResult>
  getPlayerRanks(): Promise<PlayerRank[]>
  deviceGames: DeviceGamesSource
}
