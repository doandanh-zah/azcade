/**
 * The one place screens get data from. Uses the real AZCADE API client by default (no mock fallback).
 * `EXPO_PUBLIC_API_BASE` overrides the default Supabase Edge Functions API base URL.
 */
import { getApkInstaller } from '../install/apk-installer'
import { matchesInstalledGame } from '../install/use-apk-install'
import { STAGE1_CATEGORY_LABELS, toStage1GameDetail, type Stage1GameDetail } from '../store/stage1-adapter'
import { getAuthToken } from './auth-token'
import { ClientError, toHttpFailure } from './client-error'
import { createStage1CatalogClient, isStage1CatalogError, type Stage1CatalogErrorCode } from './stage1-catalog'
import {
  CATEGORY_IDS,
  TBD,
  type Achievement,
  type AzcadeClient,
  type AzcStatus,
  type Category,
  type CategoryId,
  type ClientErrorCode,
  type Discovery,
  type Game,
  type ImageRef,
  type Player,
  type SearchQuery,
  type Season,
  type WalletBalance,
} from './types'

export const DEFAULT_API_BASE = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const CATEGORY_SET = new Set<string>(CATEGORY_IDS)
const CLIENT_ERROR_CODES = new Set<string>([
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'NO_SGT',
  'FORBIDDEN',
  'NOT_FOUND',
  'WALLET_BINDING_CONFLICT',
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
    paintPerRound: detail.azcPerRound ?? TBD,
    price: { kind: 'free' },
    installed: false,
    owned: true,
    packageName: detail.packageName,
    publishedRevisionId: detail.publishedRevisionId,
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseUrlImage(value: unknown): ImageRef {
  if (!isObject(value) || value.kind !== 'url' || !isNonEmptyString(value.url)) {
    throw new ClientError('INTERNAL', 'Invalid catalog image.')
  }
  let parsed: URL
  try {
    parsed = new URL(value.url)
  } catch {
    throw new ClientError('INTERNAL', 'Invalid catalog image URL.')
  }
  const ok = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname))
  if (!ok || parsed.username || parsed.password) {
    throw new ClientError('INTERNAL', 'Invalid catalog image URL.')
  }
  return { kind: 'url', url: value.url }
}

/** Parses an M1-BE-04 `GameDto` returned by `GET /v1/catalog/games` or `GET /v1/catalog/games/:slug`. */
function parseCatalogGameDto(value: unknown): Game {
  if (!isObject(value)) throw new ClientError('INTERNAL', 'Invalid catalog game.')
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.name) || !isNonEmptyString(value.description)) {
    throw new ClientError('INTERNAL', 'Invalid catalog game.')
  }
  if (typeof value.category !== 'string' || !CATEGORY_SET.has(value.category)) {
    throw new ClientError('INTERNAL', 'Invalid catalog category.')
  }
  if (!isNonEmptyString(value.themeKey)) throw new ClientError('INTERNAL', 'Invalid catalog themeKey.')
  if (value.maker !== null && typeof value.maker !== 'string') {
    throw new ClientError('INTERNAL', 'Invalid catalog maker.')
  }
  if (!Array.isArray(value.screenshots)) throw new ClientError('INTERNAL', 'Invalid catalog screenshots.')
  const price = value.price
  if (!isObject(price) || price.kind !== 'free') {
    throw new ClientError('INTERNAL', 'Unsupported catalog price.')
  }
  const paintPerRound = Object.hasOwn(value, 'azcPerRound') ? value.azcPerRound : value.paintPerRound
  if (paintPerRound !== null && paintPerRound !== undefined && !isNonNegativeInt(paintPerRound)) {
    throw new ClientError('INTERNAL', 'Invalid catalog reward value.')
  }
  return {
    id: value.id,
    name: value.name,
    maker: isNonEmptyString(value.maker) ? value.maker : TBD,
    category: value.category as CategoryId,
    themeKey: value.themeKey,
    icon: parseUrlImage(value.icon),
    keyArt: parseUrlImage(value.keyArt),
    screenshots: value.screenshots.map(parseUrlImage),
    description: value.description,
    paintPerRound: typeof paintPerRound === 'number' ? paintPerRound : TBD,
    price: { kind: 'free' },
    installed: false,
    owned: true,
  }
}

function parseAzcStatus(value: unknown): AzcStatus {
  if (!isObject(value)) throw new ClientError('INTERNAL', 'Invalid player balance.')
  if (!isNonNegativeInt(value.balance) || !isNonNegativeInt(value.earnedToday)) {
    throw new ClientError('INTERNAL', 'Invalid player balance.')
  }
  if (value.dailyCap !== null && !isNonNegativeInt(value.dailyCap)) {
    throw new ClientError('INTERNAL', 'Invalid player daily cap.')
  }
  return {
    balance: value.balance,
    earnedToday: value.earnedToday,
    dailyCap: value.dailyCap,
  }
}

/**
 * Validates and normalizes `GET /v1/me` from M1-BE-03 (`azc` with nullable `dailyCap`, nullable `displayName`).
 * Also accepts legacy `paint` field if present so older fixtures continue to parse cleanly.
 */
export function parsePlayerResponse(payload: unknown): Player {
  if (!isObject(payload)) throw new ClientError('INTERNAL', 'Invalid player profile response.')
  const sgtMint = isNonEmptyString(payload.sgtMint) ? payload.sgtMint : null
  if (
    (payload.sgtMint !== null && sgtMint === null) ||
    !isNonEmptyString(payload.wallet) ||
    typeof payload.seekerVerified !== 'boolean' ||
    (payload.seekerVerified && sgtMint === null) ||
    typeof payload.hasSeasonPass !== 'boolean' ||
    !isNonNegativeInt(payload.pixelsSprayed)
  ) {
    throw new ClientError('INTERNAL', 'Invalid player profile response.')
  }
  if (payload.rank !== null && !isNonNegativeInt(payload.rank)) {
    throw new ClientError('INTERNAL', 'Invalid player rank.')
  }
  if (payload.displayName !== null && typeof payload.displayName !== 'string') {
    throw new ClientError('INTERNAL', 'Invalid player display name.')
  }
  if (payload.streakDays !== undefined && payload.streakDays !== null && !isNonNegativeInt(payload.streakDays)) {
    throw new ClientError('INTERNAL', 'Invalid player streak.')
  }
  const balanceSource = payload.azc ?? payload.paint
  const azc = parseAzcStatus(balanceSource)
  return {
    sgtMint,
    wallet: payload.wallet,
    seekerVerified: payload.seekerVerified,
    displayName: isNonEmptyString(payload.displayName) ? payload.displayName : TBD,
    azc,
    paint: azc,
    ...(typeof payload.streakDays === 'number' ? { streakDays: payload.streakDays } : {}),
    rank: payload.rank,
    pixelsSprayed: payload.pixelsSprayed,
    hasSeasonPass: payload.hasSeasonPass,
  }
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
      if (isNonEmptyString(body.error.message)) {
        message = body.error.message
      }
    }
  } catch {}
  if (!code) {
    if (res.status === 400) code = 'BAD_REQUEST'
    else if (res.status === 401) code = 'UNAUTHORIZED'
    else if (res.status === 403) code = 'FORBIDDEN'
    else if (res.status === 404) code = 'NOT_FOUND'
    else if (res.status === 409) code = 'WALLET_BINDING_CONFLICT'
    else if (res.status === 429) code = 'RATE_LIMITED'
    else code = 'INTERNAL'
  }
  return new ClientError(code, message, toHttpFailure(res))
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

  // Local device-games preference only. No mock device titles; real discovery lands in M1-FE-05.
  let deviceGamesEnabled = false

  async function requestJson(path: string, authRequired: boolean): Promise<unknown> {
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
      return await res.json()
    } catch {
      throw new ClientError('INTERNAL', 'Invalid JSON response.')
    }
  }

  async function parseStage1List(payload: unknown[]): Promise<Game[]> {
    const stage1 = createStage1CatalogClient({
      baseUrl,
      enabled: true,
      fetch: async () => new Response(JSON.stringify(payload), { status: 200 }),
    })
    try {
      return (await stage1.listGames()).map((game) => toGame(toStage1GameDetail(game)))
    } catch (error) {
      if (isStage1CatalogError(error)) throw mapStage1Error(error.code, error.message)
      throw new ClientError('INTERNAL', 'Could not load catalog.')
    }
  }

  async function parseStage1Single(slug: string, payload: unknown): Promise<Game> {
    const stage1 = createStage1CatalogClient({
      baseUrl,
      enabled: true,
      fetch: async () => new Response(JSON.stringify(payload), { status: 200 }),
    })
    try {
      return toGame(toStage1GameDetail(await stage1.getGame(slug)))
    } catch (error) {
      if (isStage1CatalogError(error)) throw mapStage1Error(error.code, error.message)
      throw new ClientError('INTERNAL', 'Could not load game.')
    }
  }

  async function getGames(): Promise<Game[]> {
    const payload = await requestJson('v1/catalog/games', false)
    if (!Array.isArray(payload)) throw new ClientError('INTERNAL', 'Catalog game list must be an array.')
    if (payload.length === 0) return []
    const first = payload[0]
    if (isObject(first) && 'launch' in first) return parseStage1List(payload)
    return payload.map(parseCatalogGameDto)
  }

  async function getGame(gameId: string): Promise<Game> {
    const slug = gameId.trim()
    if (!slug || slug !== gameId || slug === '.' || slug === '..') {
      throw new ClientError('BAD_REQUEST', 'Invalid catalog slug.')
    }
    const payload = await requestJson(`v1/catalog/games/${encodeURIComponent(slug)}`, false)
    if (isObject(payload) && 'launch' in payload) return parseStage1Single(slug, payload)
    return parseCatalogGameDto(payload)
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
      return (
        game.name.toLowerCase().includes(needle) ||
        game.description.toLowerCase().includes(needle) ||
        (game.maker !== TBD && game.maker.toLowerCase().includes(needle))
      )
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
    const discovered = await getApkInstaller().queryAzcadeGames()
    if (discovered.length === 0) return []
    const games = await getGames()
    return games
      .filter((game) => discovered.some((entry) => matchesInstalledGame(game, entry)))
      .map((game) => ({ ...game, installed: true }))
  }

  const unavailable = (feature: string) => () =>
    Promise.reject(new ClientError('NOT_FOUND', `${feature} is not available in Lean v1.`))

  return {
    getCurrentSeason: async () => (await requestJson('v1/seasons/current', false)) as Season,
    getCategories,
    getGames,
    getGame,
    getDiscovery,
    searchGames,
    getLibrary,
    getPlayer: async () => parsePlayerResponse(await requestJson('v1/me', true)),
    getWalletBalance: async () => (await requestJson('v1/me/wallet', true)) as WalletBalance,
    getAchievements: async (gameId) =>
      (await requestJson(`v1/games/${encodeURIComponent(gameId)}/achievements`, true)) as Achievement[],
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
