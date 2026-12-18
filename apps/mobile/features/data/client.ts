/**
 * The one place screens get data from. Uses the real AZCADE API client by default (no mock fallback).
 * `EXPO_PUBLIC_API_BASE` overrides the default Supabase Edge Functions API base URL.
 */
import {
  createStage1CatalogController,
  STAGE1_CATEGORY_LABELS,
  toStage1GameDetail,
  type Stage1GameDetail,
} from '../store/stage1-adapter'
import { getAuthToken } from './auth-token'
import { ClientError } from './client-error'
import { createStage1CatalogClient, isStage1CatalogError, type Stage1CatalogErrorCode } from './stage1-catalog'
import {
  CATEGORY_IDS,
  TBD,
  type Achievement,
  type AzcadeClient,
  type Category,
  type ClientErrorCode,
  type Discovery,
  type Game,
  type Player,
  type SearchQuery,
  type Season,
  type WalletBalance,
} from './types'

export const DEFAULT_API_BASE = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const CLIENT_ERROR_CODES = new Set<string>([
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'NO_SGT',
  'FORBIDDEN',
  'NOT_FOUND',
  'SEASON_NOT_ACTIVE',
  'SESSION_REJECTED',
  'RATE_LIMITED',
  'PAINT_CAP_REACHED',
  'INTERNAL',
  'NETWORK',
])

export interface ClientConfig {
  apiBaseUrl: string
}

export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = raw?.trim() || DEFAULT_API_BASE
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('EXPO_PUBLIC_API_BASE must be a valid URL.')
  }
  const ok = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname))
  if (!ok || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('EXPO_PUBLIC_API_BASE must be HTTPS (or localhost HTTP) without credentials, query, or hash.')
  }
  return parsed.toString().endsWith('/') ? parsed.toString() : `${parsed.toString()}/`
}

export function parseClientConfig(raw: { apiBaseUrl?: string }): ClientConfig {
  return { apiBaseUrl: normalizeApiBaseUrl(raw.apiBaseUrl) }
}

export function getApiBaseUrl(): string {
  // Expo inlines EXPO_PUBLIC_* only for direct `process.env.NAME` reads, so keep this literal.
  return normalizeApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE)
}

function mapStage1Error(code: Stage1CatalogErrorCode, message: string): ClientError {
  switch (code) {
    case 'NOT_FOUND':
      return new ClientError('NOT_FOUND', message)
    case 'BAD_REQUEST':
      return new ClientError('BAD_REQUEST', message)
    case 'RATE_LIMITED':
      return new ClientError('RATE_LIMITED', message)
    case 'NETWORK':
      return new ClientError('NETWORK', message)
    default:
      return new ClientError('INTERNAL', message)
  }
}

function toGame(detail: Stage1GameDetail): Game {
  return {
    id: detail.id,
    name: detail.name,
    maker: detail.maker,
    category: detail.category,
    themeKey: detail.themeKey,
    icon: detail.icon,
    keyArt: detail.keyArt,
    screenshots: detail.screenshots,
    description: detail.description,
    paintPerRound: TBD,
    price: { kind: 'free' },
    installed: false,
    owned: true,
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function mapHttpError(res: Response): Promise<ClientError> {
  let code: ClientErrorCode | null = null
  let message = `Request failed (${res.status}).`
  try {
    const body: unknown = await res.json()
    if (isObject(body) && isObject(body.error)) {
      if (typeof body.error.code === 'string' && CLIENT_ERROR_CODES.has(body.error.code)) {
        code = body.error.code as ClientErrorCode
      }
      if (typeof body.error.message === 'string' && body.error.message.trim().length > 0) {
        message = body.error.message
      }
    }
  } catch {}
  if (!code) {
    if (res.status === 400) code = 'BAD_REQUEST'
    else if (res.status === 401) code = 'UNAUTHORIZED'
    else if (res.status === 403) code = 'FORBIDDEN'
    else if (res.status === 404) code = 'NOT_FOUND'
    else if (res.status === 429) code = 'RATE_LIMITED'
    else code = 'INTERNAL'
  }
  return new ClientError(code, message)
}

export interface ApiClientOptions {
  apiBaseUrl: string
  fetch?: typeof fetch
  getToken?: () => string | null
}

export function createApiClient(options: ApiClientOptions): AzcadeClient {
  const baseUrl = normalizeApiBaseUrl(options.apiBaseUrl)
  const fetchFn = options.fetch ?? globalThis.fetch
  const getToken = options.getToken ?? getAuthToken

  const stage1 = createStage1CatalogClient({ baseUrl, fetch: fetchFn, enabled: true })
  const stage1Controller = createStage1CatalogController({ client: stage1 })

  // Local device-games preference only. No mock device titles; real discovery lands in M1-FE-05.
  let deviceGamesEnabled = false

  async function requestJson<T>(path: string, authRequired: boolean): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (authRequired) {
      const token = getToken()
      if (!token) throw new ClientError('UNAUTHORIZED', 'Sign in required.')
      headers.Authorization = `Bearer ${token}`
    }
    let res: Response
    try {
      res = await fetchFn(new URL(path, baseUrl).toString(), {
        method: 'GET',
        headers,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
    } catch {
      throw new ClientError('NETWORK', 'Network request failed.')
    }
    if (!res.ok) throw await mapHttpError(res)
    try {
      return (await res.json()) as T
    } catch {
      throw new ClientError('INTERNAL', 'Invalid JSON response.')
    }
  }

  async function getGames(): Promise<Game[]> {
    try {
      const list = await stage1.listGames()
      return list.map((game) => toGame(toStage1GameDetail(game)))
    } catch (error) {
      if (isStage1CatalogError(error)) throw mapStage1Error(error.code, error.message)
      throw new ClientError('INTERNAL', 'Could not load catalog.')
    }
  }

  async function getGame(gameId: string): Promise<Game> {
    const result = await stage1Controller.loadGame(gameId)
    if (result.status === 'ready') return toGame(result.game)
    throw mapStage1Error(result.error?.code ?? 'INTERNAL', result.error?.message ?? 'Could not load game.')
  }

  async function getDiscovery(): Promise<Discovery> {
    const games = await getGames()
    return {
      hero: games.length
        ? [{ id: 'azcade-picks', eyebrow: 'AZCADE picks', title: 'Built for Seeker', games: games.slice(0, 3) }]
        : [],
      topCharts: games,
      topPaid: [],
      newOnAzcade: games,
    }
  }

  async function searchGames(query: SearchQuery): Promise<Game[]> {
    const games = await getGames()
    const needle = query.text?.trim().toLowerCase() ?? ''
    return games.filter((game) => {
      if (query.category && game.category !== query.category) return false
      if (!needle) return true
      return game.name.toLowerCase().includes(needle) || game.description.toLowerCase().includes(needle)
    })
  }

  async function getCategories(): Promise<Category[]> {
    const games = await getGames()
    const counts = new Map<string, number>()
    for (const game of games) counts.set(game.category, (counts.get(game.category) ?? 0) + 1)
    return CATEGORY_IDS.map((id) => ({
      id,
      name: STAGE1_CATEGORY_LABELS[id],
      gameCount: counts.get(id) ?? 0,
    }))
  }

  async function getLibrary(): Promise<Game[]> {
    return []
  }

  const unavailable = (feature: string) => () =>
    Promise.reject(new ClientError('NOT_FOUND', `${feature} is not available in Lean v1.`))

  return {
    getCurrentSeason: () => requestJson<Season>('v1/seasons/current', false),
    getCategories,
    getGames,
    getGame,
    getDiscovery,
    searchGames,
    getLibrary,
    getPlayer: () => requestJson<Player>('v1/me', true),
    getWalletBalance: () => requestJson<WalletBalance>('v1/me/wallet', true),
    getAchievements: (gameId) =>
      requestJson<Achievement[]>(`v1/games/${encodeURIComponent(gameId)}/achievements`, true),
    unlockAchievement: unavailable('Achievements unlock'),
    startRound: unavailable('Rounds'),
    submitRoundResult: unavailable('Rounds'),
    getRoundResult: unavailable('Rounds'),
    quotePurchase: unavailable('Purchases'),
    confirmPurchase: unavailable('Purchases'),
    getCanvasGrid: unavailable('Canvas'),
    getCanvasChunks: unavailable('Canvas'),
    getPixelInfo: unavailable('Canvas'),
    sprayPixels: unavailable('Canvas'),
    getPlayerRanks: unavailable('Canvas ranks'),
    deviceGames: {
      async setEnabled(enabled: boolean) {
        deviceGamesEnabled = enabled
      },
      async list() {
        return { enabled: deviceGamesEnabled, games: [] }
      },
    },
  }
}

export function createClient(config: ClientConfig): AzcadeClient {
  return createApiClient({ apiBaseUrl: config.apiBaseUrl })
}

let client: AzcadeClient | undefined

export function getClient(): AzcadeClient {
  // Expo inlines EXPO_PUBLIC_* only for direct `process.env.NAME` reads, so keep this literal.
  client ??= createClient(
    parseClientConfig({
      apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE,
    }),
  )
  return client
}

/** Tests can swap the client; pass undefined to go back to the real API client. */
export function setClient(next: AzcadeClient | undefined): void {
  client = next
}
