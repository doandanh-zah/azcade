/**
 * Deterministic in-memory `AzcadeClient` for Gate 1. Same options give the same data and the same results.
 * State (paint, purchases, sprays) lives in the instance and resets when a new client is created.
 */
import { ClientError } from '../client-error'
import { applyPaintGrant, type DailyPaintState, earnedToday, remainingToday, unixDayIndex } from '../paint-cap'
import {
  type AzcadeClient,
  type CanvasChunk,
  type ChunkSpray,
  type DeviceGame,
  type Game,
  MAX_PIXELS_PER_SPRAY,
  type PaintGrant,
  type PaintStatus,
  PALETTE_SIZE,
  PIXEL_EMPTY,
  type PlayerRank,
  type PurchaseQuote,
  type RoundResult,
  type SprayPixel,
  TBD,
  type WalletBalance,
} from '../types'
import {
  MOCK_ACHIEVEMENT_PAINT,
  MOCK_ACHIEVEMENTS,
  MOCK_CANVAS_GRID,
  MOCK_DEVICE_GAMES,
  MOCK_DISCOVERY_IDS,
  MOCK_GAMES,
  MOCK_OPEN_CHUNKS,
  MOCK_OTHER_PLAYERS,
  MOCK_PLAYER,
  MOCK_SEASON,
  MOCK_SECRET_REVEALS,
  MOCK_SPRAYED_AT,
  MOCK_WALLET,
  mockCategories,
  mockSeedPixel,
} from './fixtures'

/** `slow` and `error` drive the loading and error states; `offline` rejects with `NETWORK`. */
export type MockMode = 'normal' | 'slow' | 'error' | 'offline'

export const MOCK_LATENCY_MS: Record<MockMode, number> = { normal: 300, slow: 3000, error: 300, offline: 300 }

export interface MockClientOptions {
  mode?: MockMode
  /** Overrides the latency of the mode. Tests use 0. */
  latencyMs?: number
  now?: () => Date
  /** How round results come back: 200, 202 (confirms on the next poll) or 422. */
  roundResult?: 'confirmed' | 'pending' | 'rejected'
  purchaseResult?: 'success' | 'failed'
  /** Chunks whose spray transaction fails, for partial success. */
  failSprayChunks?: readonly { cx: number; cy: number }[]
  wallet?: Partial<Omit<WalletBalance, 'paint'>>
  paint?: { balance?: number; earnedToday?: number }
  deviceGames?: readonly DeviceGame[]
}

interface MockSession {
  gameId: string
  submitted: boolean
  result?: RoundResult
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const chunkKey = (cx: number, cy: number) => `${cx},${cy}`

export function createMockClient(options: MockClientOptions = {}): AzcadeClient {
  const mode = options.mode ?? 'normal'
  const latencyMs = options.latencyMs ?? MOCK_LATENCY_MS[mode]
  const now = options.now ?? (() => new Date())
  const { dailyPaintCap, paintPerPixel } = MOCK_SEASON
  const grid = MOCK_CANVAS_GRID
  const size = grid.chunkSize

  const games: Game[] = MOCK_GAMES.map(clone)
  const achievements = MOCK_ACHIEVEMENTS.map(clone)
  const wallet = { ...MOCK_WALLET, ...options.wallet }
  let paint: DailyPaintState = {
    balance: options.paint?.balance ?? MOCK_PLAYER.paintBalance,
    earnedToday: options.paint?.earnedToday ?? MOCK_PLAYER.earnedToday,
    dayIndex: unixDayIndex(now()),
  }
  let pixelsSprayed = MOCK_PLAYER.pixelsSprayed
  let deviceGamesEnabled = false
  const sessions = new Map<string, MockSession>()
  const quotes = new Map<string, PurchaseQuote>()
  const chunks = new Map<string, Uint8Array>()
  const pixelMeta = new Map<string, { by: string; at: string }>()
  const failChunks = new Set((options.failSprayChunks ?? []).map(({ cx, cy }) => chunkKey(cx, cy)))
  let idCounter = 0
  const nextId = (prefix: string) => `mock-${prefix}-${++idCounter}`

  for (const { cx, cy } of MOCK_OPEN_CHUNKS) {
    const pixels = new Uint8Array(size * size).fill(PIXEL_EMPTY)
    for (let ly = 0; ly < size; ly++) {
      for (let lx = 0; lx < size; lx++) {
        const x = cx * size + lx
        const y = cy * size + ly
        const color = mockSeedPixel(x, y)
        if (color === null) continue
        pixels[ly * size + lx] = color
        pixelMeta.set(`${x},${y}`, {
          by: MOCK_OTHER_PLAYERS[(x + y) % MOCK_OTHER_PLAYERS.length].wallet,
          at: MOCK_SPRAYED_AT,
        })
      }
    }
    chunks.set(chunkKey(cx, cy), pixels)
  }

  async function respond<T>(work: () => T): Promise<T> {
    if (latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, latencyMs))
    if (mode === 'error') throw new ClientError('INTERNAL', 'MOCK error mode')
    if (mode === 'offline') throw new ClientError('NETWORK', 'MOCK offline mode')
    return work()
  }

  function findGame(gameId: string): Game {
    const game = games.find((candidate) => candidate.id === gameId)
    if (!game) throw new ClientError('NOT_FOUND', `Unknown game ${gameId}`)
    return game
  }

  const paintStatus = (): PaintStatus => ({
    balance: paint.balance,
    earnedToday: earnedToday(paint, now()),
    dailyCap: dailyPaintCap,
  })

  function grant(requested: number): PaintGrant {
    const outcome = applyPaintGrant(paint, requested, dailyPaintCap, now())
    paint = outcome.state
    return { requested, awarded: outcome.awarded, capReached: outcome.capReached, paint: paintStatus() }
  }

  function settleRound(sessionId: string, session: MockSession): RoundResult {
    const { paintPerRound } = findGame(session.gameId)
    const requested = typeof paintPerRound === 'number' ? paintPerRound : 0
    if (remainingToday(paint, dailyPaintCap, now()) === 0) {
      return { status: 'capReached', sessionId, paint: paintStatus() }
    }
    return { status: 'confirmed', sessionId, grant: grant(requested), txSignature: nextId('tx') }
  }

  function ranks(): PlayerRank[] {
    const rows = [
      ...MOCK_OTHER_PLAYERS.map((row) => ({ ...row, isYou: false })),
      { wallet: MOCK_PLAYER.wallet, pixelsSprayed, isYou: true },
    ]
    // Stable sort: on a tie the player ranks below the others.
    rows.sort((a, b) => b.pixelsSprayed - a.pixelsSprayed)
    return rows.map((row, index) => ({ ...row, rank: index + 1, displayName: TBD }))
  }

  function balanceIn(currency: 'USDC' | 'SOL'): string {
    return currency === 'USDC' ? wallet.usdc : wallet.solLamports
  }

  function assertPixel(x: number, y: number): void {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= grid.width || y >= grid.height) {
      throw new ClientError('BAD_REQUEST', `Pixel (${x}, ${y}) is outside the canvas`)
    }
  }

  return {
    getCurrentSeason: () => respond(() => clone(MOCK_SEASON)),
    getCategories: () => respond(() => mockCategories(games)),
    getGames: () => respond(() => clone(games)),
    getGame: (gameId) => respond(() => clone(findGame(gameId))),
    getDiscovery: () =>
      respond(() => {
        const pick = (ids: readonly string[]) => ids.map((id) => clone(findGame(id)))
        return {
          hero: MOCK_DISCOVERY_IDS.hero.map(({ gameIds, ...collection }) => ({ ...collection, games: pick(gameIds) })),
          topCharts: pick(MOCK_DISCOVERY_IDS.topCharts),
          topPaid: pick(MOCK_DISCOVERY_IDS.topPaid),
          newOnAzcade: pick(MOCK_DISCOVERY_IDS.newOnAzcade),
        }
      }),
    searchGames: ({ text, category }) =>
      respond(() => {
        const needle = text?.trim().toLowerCase() ?? ''
        return clone(
          games.filter((game) => (!category || game.category === category) && game.name.toLowerCase().includes(needle)),
        )
      }),
    getLibrary: () =>
      respond(() => clone(games.filter((game) => game.installed || (game.price.kind === 'paid' && game.owned)))),
    getPlayer: () =>
      respond(() => ({
        sgtMint: MOCK_PLAYER.sgtMint,
        wallet: MOCK_PLAYER.wallet,
        seekerVerified: true,
        displayName: TBD,
        paint: paintStatus(),
        rank: pixelsSprayed > 0 ? (ranks().find((row) => row.isYou)?.rank ?? null) : null,
        pixelsSprayed,
        hasSeasonPass: false,
      })),
    getWalletBalance: () =>
      respond(() => ({ ...wallet, paint: { amount: paint.balance, transferable: false as const } })),

    getAchievements: (gameId) =>
      respond(() => {
        findGame(gameId)
        return clone(achievements.filter((achievement) => achievement.gameId === gameId))
      }),
    unlockAchievement: (achievementId) =>
      respond(() => {
        const achievement = achievements.find((candidate) => candidate.id === achievementId)
        if (!achievement) throw new ClientError('NOT_FOUND', `Unknown achievement ${achievementId}`)
        if (achievement.state.kind === 'unlocked') throw new ClientError('BAD_REQUEST', 'Already unlocked')
        Object.assign(achievement, MOCK_SECRET_REVEALS[achievement.id])
        achievement.state = { kind: 'unlocked', unlockedAt: now().toISOString() }
        return { achievement: clone(achievement), grant: grant(MOCK_ACHIEVEMENT_PAINT) }
      }),

    startRound: (gameId) =>
      respond(() => {
        const game = findGame(gameId)
        if (!game.owned) throw new ClientError('FORBIDDEN', 'Buy the game first')
        const sessionId = nextId('session')
        sessions.set(sessionId, { gameId, submitted: false })
        return { sessionId, gameId, startedAt: now().toISOString() }
      }),
    submitRoundResult: (sessionId, submission) =>
      respond(() => {
        const session = sessions.get(sessionId)
        if (!session) throw new ClientError('NOT_FOUND', `Unknown session ${sessionId}`)
        if (session.submitted) throw new ClientError('BAD_REQUEST', 'Session already used')
        if (submission.durationMs < 0 || !Number.isFinite(submission.score)) {
          throw new ClientError('BAD_REQUEST', 'Invalid result')
        }
        session.submitted = true
        const outcome = options.roundResult ?? 'confirmed'
        session.result =
          outcome === 'rejected'
            ? { status: 'rejected', sessionId }
            : outcome === 'pending'
              ? { status: 'pending', sessionId }
              : settleRound(sessionId, session)
        return clone(session.result)
      }),
    getRoundResult: (sessionId) =>
      respond(() => {
        const session = sessions.get(sessionId)
        if (!session?.result) throw new ClientError('NOT_FOUND', `No result for session ${sessionId}`)
        if (session.result.status === 'pending') session.result = settleRound(sessionId, session)
        return clone(session.result)
      }),

    quotePurchase: (gameId) =>
      respond(() => {
        const game = findGame(gameId)
        if (game.price.kind === 'free') throw new ClientError('BAD_REQUEST', 'Game is free')
        if (game.owned) throw new ClientError('BAD_REQUEST', 'Already owned')
        const price = game.price
        const quote: PurchaseQuote = {
          quoteId: nextId('quote'),
          gameId,
          price: clone(price),
          balance: { ...wallet, paint: { amount: paint.balance, transferable: false } },
          enoughBalance: BigInt(balanceIn(price.currency)) >= BigInt(price.amount),
        }
        quotes.set(quote.quoteId, quote)
        return clone(quote)
      }),
    confirmPurchase: (quoteId) =>
      respond(() => {
        const quote = quotes.get(quoteId)
        if (!quote) throw new ClientError('NOT_FOUND', `Unknown quote ${quoteId}`)
        quotes.delete(quoteId)
        const { currency, amount } = quote.price
        const have = BigInt(balanceIn(currency))
        if (have < BigInt(amount))
          return { status: 'insufficientBalance', currency, need: amount, have: have.toString() }
        if (options.purchaseResult === 'failed') return { status: 'failed', reason: 'MOCK payment failed' }
        const left = (have - BigInt(amount)).toString()
        if (currency === 'USDC') wallet.usdc = left
        else wallet.solLamports = left
        findGame(quote.gameId).owned = true
        return { status: 'success', gameId: quote.gameId, txSignature: nextId('tx') }
      }),

    getCanvasGrid: () => respond(() => clone(grid)),
    getCanvasChunks: () =>
      respond(() =>
        [...chunks].map(([key, pixels]): CanvasChunk => {
          const [cx, cy] = key.split(',').map(Number)
          return { cx, cy, pixels: pixels.slice() }
        }),
      ),
    getPixelInfo: (x, y) =>
      respond(() => {
        assertPixel(x, y)
        const color = chunks.get(chunkKey(Math.floor(x / size), Math.floor(y / size)))?.[(y % size) * size + (x % size)]
        const meta = pixelMeta.get(`${x},${y}`)
        if (color === undefined || color === PIXEL_EMPTY || !meta) {
          return { x, y, color: null, lastSprayedBy: null, sprayedAt: null }
        }
        return { x, y, color, lastSprayedBy: meta.by, sprayedAt: meta.at }
      }),
    sprayPixels: (pixels) =>
      respond(() => {
        if (pixels.length === 0 || pixels.length > MAX_PIXELS_PER_SPRAY) {
          throw new ClientError('BAD_REQUEST', `Select 1 to ${MAX_PIXELS_PER_SPRAY} pixels`)
        }
        for (const { x, y, color } of pixels) {
          assertPixel(x, y)
          if (!Number.isInteger(color) || color < 0 || color >= PALETTE_SIZE) {
            throw new ClientError('BAD_REQUEST', `Color ${color} is not in the palette`)
          }
        }
        const need = pixels.length * paintPerPixel
        if (paint.balance < need) return { status: 'insufficientPaint', need, have: paint.balance }

        const groups = new Map<string, SprayPixel[]>()
        for (const pixel of pixels) {
          const key = chunkKey(Math.floor(pixel.x / size), Math.floor(pixel.y / size))
          groups.set(key, [...(groups.get(key) ?? []), { ...pixel }])
        }
        let paintSpent = 0
        const results: ChunkSpray[] = [...groups].map(([key, group]) => {
          const [cx, cy] = key.split(',').map(Number)
          const ok = !failChunks.has(key)
          if (ok) {
            const chunk = chunks.get(key) ?? new Uint8Array(size * size).fill(PIXEL_EMPTY)
            chunks.set(key, chunk)
            for (const { x, y, color } of group) {
              chunk[(y % size) * size + (x % size)] = color
              pixelMeta.set(`${x},${y}`, { by: MOCK_PLAYER.wallet, at: now().toISOString() })
            }
            paintSpent += group.length * paintPerPixel
            pixelsSprayed += group.length
          }
          return { cx, cy, pixels: group, ok }
        })
        paint = { ...paint, balance: paint.balance - paintSpent }
        const okCount = results.filter((result) => result.ok).length
        const status = okCount === results.length ? 'ok' : okCount === 0 ? 'failed' : 'partial'
        return { status, chunks: results, paintSpent, paint: paintStatus() }
      }),
    getPlayerRanks: () => respond(ranks),

    deviceGames: {
      setEnabled: (enabled) =>
        respond(() => {
          deviceGamesEnabled = enabled
        }),
      list: () =>
        respond(() => ({
          enabled: deviceGamesEnabled,
          games: deviceGamesEnabled ? clone([...(options.deviceGames ?? MOCK_DEVICE_GAMES)]) : [],
        })),
    },
  }
}
