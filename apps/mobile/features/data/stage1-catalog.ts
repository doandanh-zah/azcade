import { CATEGORY_IDS, type CategoryId } from './types'

export type Stage1ThemeKey = 'cometCourier' | 'blockBloom' | 'orbitHop' | 'emberRun' | 'tideTiles' | 'runeRunner'
export type CatalogUrlImage = { kind: 'url'; url: string }
export type CatalogDestination = { kind: 'azcadeApk'; artifactId: string; publishedRevisionId: string }
export interface CatalogLaunch {
  packageName: string
  versionName: string
  versionCode: number
  sha256: string
  signingCertificateSha256: string
  destination: CatalogDestination
}
export interface CatalogGame {
  id: string
  name: string
  maker: string | null
  category: CategoryId
  themeKey: Stage1ThemeKey
  icon: CatalogUrlImage
  keyArt: CatalogUrlImage
  screenshots: CatalogUrlImage[]
  description: string
  publishedRevisionId: string
  launch: CatalogLaunch
  azcPerRound?: number | null
  rewardEligibility: { eligible: false }
}
export const MAX_APK_BYTE_LENGTH = 536_870_912

export interface CatalogDownloadResolution {
  gameId?: string
  publishedRevisionId: string
  downloadUrl: string
  expiresAt?: string
  sha256: string
  byteLength: number
  contentType?: string
}

export type Stage1CatalogErrorCode =
  | 'DISABLED'
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'PILOT_NOT_ACTIVE'
  | 'INTERNAL'
  | 'INVALID_RESPONSE'
  | 'NETWORK'

export class Stage1CatalogError extends Error {
  constructor(
    readonly code: Stage1CatalogErrorCode,
    message: string,
    readonly status: number | null = null,
    readonly retryAfter: string | null = null,
  ) {
    super(message)
    this.name = 'Stage1CatalogError'
  }
}
export const isStage1CatalogError = (error: unknown): error is Stage1CatalogError => error instanceof Stage1CatalogError
export type Stage1CatalogClientOptions = { baseUrl: string; fetch: typeof fetch; enabled?: boolean }
export interface Stage1CatalogClient {
  isEnabled(): boolean
  listGames(): Promise<CatalogGame[]>
  getGame(slug: string): Promise<CatalogGame>
  resolveDownload(slug: string, publishedRevisionId?: string): Promise<CatalogDownloadResolution>
}

type ErrCode = Stage1CatalogErrorCode
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const CATEGORIES = new Set<string>(CATEGORY_IDS)
const THEMES = new Set('cometCourier blockBloom orbitHop emberRun tideTiles runeRunner'.split(' '))
const HTTP_CODES = new Set('BAD_REQUEST NOT_FOUND CONFLICT RATE_LIMITED PILOT_NOT_ACTIVE INTERNAL'.split(' '))
const BY_STATUS: Record<number, ErrCode> = {
  400: 'BAD_REQUEST',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
}
const SHA256_RE = /^[0-9a-f]{64}$/
const K_GAME =
  'id name maker category themeKey icon keyArt screenshots description publishedRevisionId launch rewardEligibility'
const K_LAUNCH = 'packageName versionName versionCode sha256 signingCertificateSha256 destination'
const K_DEST = 'kind artifactId publishedRevisionId'
const DL_ALLOWED_KEYS = new Set([
  'gameId',
  'publishedRevisionId',
  'downloadUrl',
  'expiresAt',
  'sha256',
  'byteLength',
  'contentType',
])
const DL_REQUIRED_KEYS = ['publishedRevisionId', 'downloadUrl', 'sha256', 'byteLength'] as const

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
function invalid(msg: string, status: number | null = null): never {
  throw new Stage1CatalogError('INVALID_RESPONSE', msg, status, null)
}
const reqObj = (v: unknown, spec: string, msg: string): Record<string, unknown> => {
  const keys = spec.split(' ')
  return isObj(v) && Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k)) ? v : invalid(msg)
}
const reqStr = (v: unknown, msg: string): string => (isStr(v) ? v : invalid(msg))
const reqSha = (v: unknown, msg: string): string => (typeof v === 'string' && SHA256_RE.test(v) ? v : invalid(msg))
const reqInt = (v: unknown, msg: string): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : invalid(msg)
function reqHttps(v: unknown, msg: string): string {
  if (!isStr(v)) invalid(msg)
  try {
    const u = new URL(v)
    if (u.protocol === 'https:' && !u.username && !u.password) return v
  } catch {}
  invalid(msg)
}
function reqDownloadUrl(v: unknown, msg: string): string {
  if (!isStr(v)) invalid(msg)
  try {
    const u = new URL(v)
    const ok = u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))
    if (ok && !u.username && !u.password) return v
  } catch {}
  invalid(msg)
}
function normalizeBaseUrl(raw: string): string {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new Error('Stage 1 catalog baseUrl must be a valid URL.')
  }
  const ok = u.protocol === 'https:' || (u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))
  if (!ok || u.username || u.password || u.search || u.hash) {
    throw new Error('Stage 1 catalog baseUrl must be HTTPS (or local dev HTTP) without credentials, query, or hash.')
  }
  return u.toString().endsWith('/') ? u.toString() : `${u.toString()}/`
}
function parseSlug(slug: string): string {
  const s = typeof slug === 'string' ? slug.trim() : ''
  if (!s || s !== slug || s === '.' || s === '..') throw new Stage1CatalogError('BAD_REQUEST', 'Invalid catalog slug.')
  return encodeURIComponent(s)
}
function parseImage(v: unknown): CatalogUrlImage {
  const o = reqObj(v, 'kind url', 'Invalid catalog image.')
  if (o.kind !== 'url') invalid('Invalid catalog image kind.')
  return { kind: 'url', url: reqHttps(o.url, 'Invalid catalog image URL.') }
}
function parseGame(v: unknown): CatalogGame {
  if (!isObj(v)) invalid('Invalid catalog game.')
  const { azcPerRound, paintPerRound, ...base } = v
  const g: Record<string, unknown> = {
    ...reqObj(base, K_GAME, 'Invalid catalog game.'),
    ...(Object.hasOwn(v, 'azcPerRound') ? { azcPerRound } : { paintPerRound }),
  }
  const maker = g.maker === null ? null : reqStr(g.maker, 'Invalid catalog maker.')
  if (typeof g.category !== 'string' || !CATEGORIES.has(g.category)) invalid('Invalid catalog category.')
  if (typeof g.themeKey !== 'string' || !THEMES.has(g.themeKey)) invalid('Invalid catalog themeKey.')
  if (!Array.isArray(g.screenshots) || g.screenshots.length < 1 || g.screenshots.length > 8)
    invalid('Invalid screenshots.')
  const screenshots = g.screenshots.map(parseImage)
  if (new Set(screenshots.map((s) => s.url)).size !== screenshots.length) invalid('Duplicate screenshot URLs.')
  if (reqObj(g.rewardEligibility, 'eligible', 'Invalid rewardEligibility.').eligible !== false)
    invalid('Invalid rewardEligibility.')
  const publishedRevisionId = reqStr(g.publishedRevisionId, 'Invalid publishedRevisionId.')
  const l = reqObj(g.launch, K_LAUNCH, 'Invalid catalog launch.')
  const d = reqObj(l.destination, K_DEST, 'Invalid catalog destination.')
  if (d.kind !== 'azcadeApk' || d.publishedRevisionId !== publishedRevisionId) invalid('Invalid catalog destination.')
  const reward = Object.hasOwn(g, 'azcPerRound') ? g.azcPerRound : g.paintPerRound
  if (
    reward !== undefined &&
    reward !== null &&
    (typeof reward !== 'number' || !Number.isSafeInteger(reward) || reward < 0)
  )
    invalid('Invalid azcPerRound.')
  return {
    azcPerRound: typeof reward === 'number' ? reward : null,
    id: reqStr(g.id, 'Invalid game id.'),
    name: reqStr(g.name, 'Invalid game name.'),
    maker,
    category: g.category as CategoryId,
    themeKey: g.themeKey as Stage1ThemeKey,
    icon: parseImage(g.icon),
    keyArt: parseImage(g.keyArt),
    screenshots,
    description: reqStr(g.description, 'Invalid game description.'),
    publishedRevisionId,
    launch: {
      packageName: reqStr(l.packageName, 'Invalid packageName.'),
      versionName: reqStr(l.versionName, 'Invalid versionName.'),
      versionCode: reqInt(l.versionCode, 'Invalid versionCode.'),
      sha256: reqSha(l.sha256, 'Invalid launch sha256.'),
      signingCertificateSha256: reqSha(l.signingCertificateSha256, 'Invalid signingCertificateSha256.'),
      destination: { kind: 'azcadeApk', artifactId: reqStr(d.artifactId, 'Invalid artifactId.'), publishedRevisionId },
    },
    rewardEligibility: { eligible: false },
  }
}

function parseDownload(v: unknown, expectedRev?: string): CatalogDownloadResolution {
  if (!isObj(v)) invalid('Invalid download resolution.')
  const keys = Object.keys(v)
  if (keys.some((k) => !DL_ALLOWED_KEYS.has(k)) || !DL_REQUIRED_KEYS.every((k) => Object.hasOwn(v, k))) {
    invalid('Invalid download resolution.')
  }
  const publishedRevisionId = reqStr(v.publishedRevisionId, 'Invalid download publishedRevisionId.')
  if (publishedRevisionId.trim() !== publishedRevisionId) invalid('Invalid download publishedRevisionId.')
  if (expectedRev !== undefined && publishedRevisionId !== expectedRev) {
    invalid('Mismatched download publishedRevisionId.')
  }
  const byteLength = reqInt(v.byteLength, 'Invalid download byteLength.')
  if (byteLength > MAX_APK_BYTE_LENGTH) invalid('Download byteLength exceeds maximum allowed size.')
  const resolution: CatalogDownloadResolution = {
    publishedRevisionId,
    downloadUrl: reqDownloadUrl(v.downloadUrl, 'Invalid download URL.'),
    sha256: reqSha(v.sha256, 'Invalid download sha256.'),
    byteLength,
  }
  if (v.expiresAt !== undefined) {
    const expiresAt = reqStr(v.expiresAt, 'Invalid download expiresAt.')
    if (!Number.isFinite(Date.parse(expiresAt))) invalid('Invalid download expiresAt.')
    resolution.expiresAt = expiresAt
  }
  if (v.gameId !== undefined) {
    resolution.gameId = reqStr(v.gameId, 'Invalid download gameId.')
  }
  if (v.contentType !== undefined) {
    resolution.contentType = reqStr(v.contentType, 'Invalid download contentType.')
  }
  return resolution
}

async function mapHttpError(res: Response): Promise<Stage1CatalogError> {
  const retry = res.headers.get('Retry-After')?.trim() || null
  let envCode: ErrCode | null = null
  try {
    const body: unknown = await res.json()
    if (isObj(body) && isObj(body.error) && typeof body.error.code === 'string' && HTTP_CODES.has(body.error.code)) {
      envCode = body.error.code as ErrCode
    }
  } catch {}
  const code = envCode ?? BY_STATUS[res.status] ?? 'INTERNAL'
  return new Stage1CatalogError(code, `Catalog request failed (${code}).`, res.status, retry)
}

export function createStage1CatalogClient(options: Stage1CatalogClientOptions): Stage1CatalogClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl)
  if (typeof options.fetch !== 'function') throw new Error('Stage 1 catalog client requires a fetch function.')
  const { fetch: fetchFn } = options
  const enabled = options.enabled === true
  const checkEnabled = () => {
    if (!enabled) throw new Stage1CatalogError('DISABLED', 'Stage 1 catalog client is disabled.')
  }
  async function requestJson(path: string, method: 'GET' | 'POST', body?: string): Promise<unknown> {
    checkEnabled()
    const headers: Record<string, string> = body
      ? { Accept: 'application/json', 'Content-Type': 'application/json' }
      : { Accept: 'application/json' }
    let res: Response
    try {
      const init: RequestInit = { method, headers, body, credentials: 'omit', redirect: 'error', cache: 'no-store' }
      res = await fetchFn(new URL(path, baseUrl).toString(), init)
    } catch {
      throw new Stage1CatalogError('NETWORK', 'Catalog network request failed.')
    }
    if (!res.ok) throw await mapHttpError(res)
    try {
      return await res.json()
    } catch {
      invalid('Invalid JSON response.', res.status)
    }
  }
  return {
    isEnabled: () => enabled,
    async listGames() {
      const payload = await requestJson('v1/catalog/games', 'GET')
      if (!Array.isArray(payload)) invalid('Catalog game list must be an array.')
      return payload.map(parseGame)
    },
    async getGame(slug) {
      checkEnabled()
      return parseGame(await requestJson(`v1/catalog/games/${parseSlug(slug)}`, 'GET'))
    },
    async resolveDownload(slug, publishedRevisionId) {
      checkEnabled()
      const encoded = parseSlug(slug)
      let body: string | undefined
      if (publishedRevisionId !== undefined) {
        if (!isStr(publishedRevisionId) || publishedRevisionId.trim() !== publishedRevisionId) {
          throw new Stage1CatalogError('BAD_REQUEST', 'Invalid publishedRevisionId.')
        }
        body = JSON.stringify({ publishedRevisionId })
      }
      return parseDownload(
        await requestJson(`v1/catalog/games/${encoded}/downloads`, 'POST', body),
        publishedRevisionId,
      )
    },
  }
}
