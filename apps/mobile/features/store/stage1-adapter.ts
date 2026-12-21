import {
  isStage1CatalogError,
  type CatalogDownloadResolution,
  type CatalogGame,
  type CatalogUrlImage,
  type Stage1CatalogClient,
  type Stage1CatalogErrorCode,
  type Stage1ThemeKey,
} from '../data/stage1-catalog'
import { TBD, type CategoryId, type OrTbd } from '../data/types'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export const STAGE1_CATEGORY_LABELS: Record<CategoryId, string> = {
  gameFi: 'GameFi',
  action: 'Action',
  puzzle: 'Puzzle',
  adventure: 'Adventure',
  casual: 'Casual',
  strategy: 'Strategy',
  racing: 'Racing',
  sports: 'Sports',
  card: 'Card',
  board: 'Board',
  multiplayer: 'Multiplayer',
  retro: 'Retro',
}

export type Stage1CatalogConfig = { enabled: false; apiBaseUrl: null } | { enabled: true; apiBaseUrl: string }
export interface Stage1GameSummary {
  id: string
  name: string
  maker: OrTbd<string>
  category: CategoryId
  categoryLabel: string
  themeKey: Stage1ThemeKey
  icon: CatalogUrlImage
  keyArt: CatalogUrlImage
  publishedRevisionId: string
  versionName: string
  versionCode: number
  azcPerRound?: OrTbd<number>
  rewardEligible: false
}
export interface Stage1GameDetail extends Stage1GameSummary {
  description: string
  screenshots: CatalogUrlImage[]
  packageName: string
  sha256: string
  signingCertificateSha256: string
  artifactId: string
  rewardEligible: false
}
export interface Stage1CatalogViewError {
  code: Stage1CatalogErrorCode
  message: string
  retryAfter: string | null
}
export type Stage1CatalogListResult =
  | { status: 'disabled' | 'empty'; games: []; error: null }
  | { status: 'ready'; games: Stage1GameSummary[]; error: null }
  | { status: 'error'; games: []; error: Stage1CatalogViewError }
export type Stage1GameDetailResult =
  | { status: 'disabled'; game: null; error: null }
  | { status: 'ready'; game: Stage1GameDetail; error: null }
  | { status: 'notFound' | 'error'; game: null; error: Stage1CatalogViewError }
export type Stage1DownloadResult =
  | { status: 'disabled'; download: null; error: null }
  | { status: 'ready'; download: CatalogDownloadResolution; error: null }
  | { status: 'staleRevision' | 'notFound' | 'error'; download: null; error: Stage1CatalogViewError }
export interface Stage1CatalogController {
  loadCatalog(): Promise<Stage1CatalogListResult>
  loadGame(slug: string): Promise<Stage1GameDetailResult>
  requestDownload(slug: string, publishedRevisionId: string, expectedSha256?: string): Promise<Stage1DownloadResult>
}

const ERROR_MESSAGES: Record<Stage1CatalogErrorCode, string> = {
  DISABLED: 'Catalog preview is disabled.',
  BAD_REQUEST: 'This catalog request is not valid.',
  NOT_FOUND: 'This game is no longer available in the catalog.',
  CONFLICT: 'A newer version of this game is available. Refresh and try again.',
  PILOT_NOT_ACTIVE: 'Catalog downloads are not active yet.',
  RATE_LIMITED: 'Too many catalog requests. Please wait and try again.',
  NETWORK: 'Unable to reach the catalog. Check your connection and try again.',
  INVALID_RESPONSE: 'Received an unexpected catalog response. Please try again.',
  INTERNAL: 'The catalog is temporarily unavailable. Please try again.',
}

function validateApiBaseUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim() ?? ''
  if (!trimmed) throw new Error('Stage 1 catalog apiBaseUrl is required when enabled.')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Stage 1 catalog apiBaseUrl must be a valid URL.')
  }
  const ok = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname))
  if (!ok || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Stage 1 catalog apiBaseUrl must be HTTPS (or localhost HTTP) without credentials, query, or hash.')
  }
  return trimmed
}

export function parseStage1CatalogConfig(raw: { enabled?: string; apiBaseUrl?: string }): Stage1CatalogConfig {
  const flag = raw.enabled?.trim() ?? ''
  if (flag === '' || flag === 'false' || flag === '0') return { enabled: false, apiBaseUrl: null }
  if (flag === 'true' || flag === '1') return { enabled: true, apiBaseUrl: validateApiBaseUrl(raw.apiBaseUrl) }
  throw new Error(`Stage 1 catalog enabled flag must be "true", "false", "1", or "0", got "${flag}".`)
}

export function toStage1GameSummary(game: CatalogGame): Stage1GameSummary {
  return {
    id: game.id,
    name: game.name,
    maker: game.maker ?? TBD,
    category: game.category,
    categoryLabel: STAGE1_CATEGORY_LABELS[game.category],
    themeKey: game.themeKey,
    icon: game.icon,
    keyArt: game.keyArt,
    publishedRevisionId: game.publishedRevisionId,
    versionName: game.launch.versionName,
    versionCode: game.launch.versionCode,
    azcPerRound: game.azcPerRound ?? TBD,
    rewardEligible: false as const,
  }
}

export function toStage1GameDetail(game: CatalogGame): Stage1GameDetail {
  return {
    ...toStage1GameSummary(game),
    description: game.description,
    screenshots: [...game.screenshots],
    packageName: game.launch.packageName,
    sha256: game.launch.sha256,
    signingCertificateSha256: game.launch.signingCertificateSha256,
    artifactId: game.launch.destination.artifactId,
    azcPerRound: game.azcPerRound ?? TBD,
    rewardEligible: false as const,
  }
}

function toViewError(error: unknown): Stage1CatalogViewError {
  if (isStage1CatalogError(error)) {
    return { code: error.code, message: ERROR_MESSAGES[error.code], retryAfter: error.retryAfter }
  }
  return { code: 'INTERNAL', message: ERROR_MESSAGES.INTERNAL, retryAfter: null }
}

export function createStage1CatalogController({ client }: { client: Stage1CatalogClient }): Stage1CatalogController {
  return {
    async loadCatalog() {
      if (!client.isEnabled()) return { status: 'disabled', games: [], error: null }
      try {
        const games = await client.listGames()
        if (games.length === 0) return { status: 'empty', games: [], error: null }
        return { status: 'ready', games: games.map(toStage1GameSummary), error: null }
      } catch (error) {
        return { status: 'error', games: [], error: toViewError(error) }
      }
    },
    async loadGame(slug) {
      if (!client.isEnabled()) return { status: 'disabled', game: null, error: null }
      try {
        return { status: 'ready', game: toStage1GameDetail(await client.getGame(slug)), error: null }
      } catch (error) {
        const viewError = toViewError(error)
        return { status: viewError.code === 'NOT_FOUND' ? 'notFound' : 'error', game: null, error: viewError }
      }
    },
    async requestDownload(slug, publishedRevisionId, expectedSha256) {
      if (!client.isEnabled()) return { status: 'disabled', download: null, error: null }
      try {
        const download = await client.resolveDownload(slug, publishedRevisionId)
        if (expectedSha256 !== undefined && download.sha256 !== expectedSha256) {
          return {
            status: 'error',
            download: null,
            error: {
              code: 'INVALID_RESPONSE',
              message: 'Download verification failed. Refresh and try again.',
              retryAfter: null,
            },
          }
        }
        return { status: 'ready', download, error: null }
      } catch (error) {
        const viewError = toViewError(error)
        if (viewError.code === 'CONFLICT') return { status: 'staleRevision', download: null, error: viewError }
        if (viewError.code === 'NOT_FOUND') return { status: 'notFound', download: null, error: viewError }
        return { status: 'error', download: null, error: viewError }
      }
    },
  }
}
