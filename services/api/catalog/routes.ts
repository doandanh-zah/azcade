import type { Context, Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'
import {
  buildPublicDownloadUrl,
  MAX_PRESIGN_EXPIRES_SECONDS,
  type R2Signer,
} from '../builder/r2/signer.ts'
import { CatalogError, createCatalog } from './model.ts'
import type { CatalogRepository, PublishedCatalogRow } from './postgres.ts'

export const APPROVED_THEME_KEYS = [
  'cometCourier',
  'blockBloom',
  'orbitHop',
  'emberRun',
  'tideTiles',
  'runeRunner',
] as const

export const DEFAULT_DOWNLOAD_EXPIRES_SECONDS = 60
const MAX_DOWNLOAD_BODY_BYTES = 8192
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export interface CatalogHttpOptions {
  enabled: boolean
  repository: CatalogRepository
  signer?: Pick<R2Signer, 'presignGet'>
  publicBaseUrl?: string | null
  approvedThemeKeys?: readonly string[]
  downloadExpiresInSeconds?: number
  now?: () => Date
}

type ErrorStatus = 400 | 404 | 409 | 413 | 500 | 503

function failure(
  c: Context<BuilderRuntime>,
  code: string,
  status: ErrorStatus,
  message = code,
) {
  return c.json({ error: { code, message } }, status)
}

function isValidPublicBaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.search === '' &&
      parsed.hash === ''
  } catch {
    return false
  }
}

function isConfigured(
  options?: CatalogHttpOptions,
): options is CatalogHttpOptions {
  if (options?.enabled !== true || !options.repository) {
    return false
  }
  const rawPublic = options.publicBaseUrl?.trim() ?? ''
  const hasPublicBase = rawPublic !== ''
  if (hasPublicBase && !isValidPublicBaseUrl(rawPublic)) {
    return false
  }
  if (!hasPublicBase && !options.signer) {
    return false
  }
  const expires = options.downloadExpiresInSeconds ??
    DEFAULT_DOWNLOAD_EXPIRES_SECONDS
  if (
    !Number.isInteger(expires) ||
    expires < 1 ||
    expires > MAX_PRESIGN_EXPIRES_SECONDS
  ) {
    return false
  }
  const themes = options.approvedThemeKeys ?? APPROVED_THEME_KEYS
  if (themes.some((key) => typeof key !== 'string' || !key.trim())) {
    return false
  }
  return true
}

function toCatalogSource(row: PublishedCatalogRow) {
  const metadata = row.metadata
  const azcPerRound = metadata.azcPerRound ?? metadata.paintPerRound ?? null
  return {
    id: row.slug,
    name: metadata.name,
    maker: metadata.maker ?? null,
    category: metadata.category,
    themeKey: metadata.themeKey,
    icon: metadata.icon,
    keyArt: metadata.keyArt,
    screenshots: metadata.screenshots,
    description: metadata.description,
    azcPerRound,
    price: { kind: 'free' },
  }
}

function parseListQuery(
  rawUrl: string,
): { category?: string; text?: string } {
  const params = new URL(rawUrl).searchParams
  const seen = new Set<string>()
  const query: { category?: string; text?: string } = {}
  for (const [key, value] of params.entries()) {
    if (seen.has(key) || (key !== 'category' && key !== 'text')) {
      throw new CatalogError('invalidQuery', 'Invalid catalog filters')
    }
    seen.add(key)
    if (key === 'category') query.category = value
    if (key === 'text') query.text = value
  }
  return query
}

async function parseOptionalDownloadBody(
  request: Request,
): Promise<{ publishedRevisionId?: string }> {
  const reader = request.body?.getReader()
  if (!reader) return {}
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > MAX_DOWNLOAD_BODY_BYTES) {
        await reader.cancel()
        throw new RangeError('PAYLOAD_TOO_LARGE')
      }
      chunks.push(chunk.value)
    }
  } finally {
    reader.releaseLock()
  }
  if (size === 0) return {}

  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json'
  ) {
    throw new TypeError('BAD_REQUEST')
  }

  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new TypeError('BAD_REQUEST')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('BAD_REQUEST')
  }
  const body = parsed as Record<string, unknown>
  const keys = Object.keys(body)
  if (keys.some((key) => key !== 'publishedRevisionId')) {
    throw new TypeError('BAD_REQUEST')
  }
  if (Object.hasOwn(body, 'publishedRevisionId')) {
    const rev = body.publishedRevisionId
    if (
      typeof rev !== 'string' || rev.trim().length === 0 || rev.trim() !== rev
    ) {
      throw new TypeError('BAD_REQUEST')
    }
    return { publishedRevisionId: rev }
  }
  return {}
}

export function installCatalogRoutes(
  app: Hono<BuilderRuntime>,
  options?: CatalogHttpOptions,
) {
  const paths = ['/v1/catalog/games', '/v1/catalog/games/*']
  for (const path of paths) {
    app.use(path, async (c, next) => {
      c.header('Cache-Control', 'no-store')
      c.header('Access-Control-Allow-Origin', '*')
      if (c.req.method === 'OPTIONS') {
        c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        c.header('Access-Control-Allow-Headers', 'Content-Type')
        return c.body(null, 204)
      }
      if (!isConfigured(options)) {
        return failure(
          c,
          'PILOT_NOT_ACTIVE',
          503,
          'Public catalog is not configured',
        )
      }
      await next()
    })
  }

  app.get('/v1/catalog/games', async (c) => {
    if (!isConfigured(options)) {
      return failure(
        c,
        'PILOT_NOT_ACTIVE',
        503,
        'Public catalog is not configured',
      )
    }

    const themes = options.approvedThemeKeys ?? APPROVED_THEME_KEYS
    let query: { category?: string; text?: string }
    try {
      query = parseListQuery(c.req.url)
      // Validate filter query before querying Postgres
      createCatalog([], themes).list(query)
    } catch (error) {
      if (error instanceof CatalogError && error.kind === 'invalidQuery') {
        return failure(c, 'BAD_REQUEST', 400, error.message)
      }
      return failure(c, 'INTERNAL', 500)
    }

    let rows: PublishedCatalogRow[]
    try {
      rows = await options.repository.listPublished()
    } catch {
      return failure(c, 'INTERNAL', 500)
    }

    try {
      const catalog = createCatalog(rows.map(toCatalogSource), themes)
      return c.json(catalog.list(query), 200)
    } catch (error) {
      if (error instanceof CatalogError && error.kind === 'invalidQuery') {
        return failure(c, 'BAD_REQUEST', 400, error.message)
      }
      return failure(c, 'INTERNAL', 500)
    }
  })

  app.get('/v1/catalog/games/:slug', async (c) => {
    if (!isConfigured(options)) {
      return failure(
        c,
        'PILOT_NOT_ACTIVE',
        503,
        'Public catalog is not configured',
      )
    }

    const slug = c.req.param('slug')
    if (!SLUG_PATTERN.test(slug)) {
      return failure(c, 'BAD_REQUEST', 400, 'Invalid catalog slug')
    }

    let row: PublishedCatalogRow | null
    try {
      row = await options.repository.getPublishedBySlug(slug)
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
    if (!row) {
      return failure(c, 'NOT_FOUND', 404, 'Game not found')
    }

    const themes = options.approvedThemeKeys ?? APPROVED_THEME_KEYS
    try {
      const catalog = createCatalog([toCatalogSource(row)], themes)
      const game = catalog.detail(slug)
      if (!game) {
        return failure(c, 'NOT_FOUND', 404, 'Game not found')
      }
      return c.json(game, 200)
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
  })

  app.post('/v1/catalog/games/:slug/downloads', async (c) => {
    if (!isConfigured(options)) {
      return failure(
        c,
        'PILOT_NOT_ACTIVE',
        503,
        'Public catalog is not configured',
      )
    }

    const slug = c.req.param('slug')
    if (!SLUG_PATTERN.test(slug)) {
      return failure(c, 'BAD_REQUEST', 400, 'Invalid catalog slug')
    }

    let body: { publishedRevisionId?: string }
    try {
      body = await parseOptionalDownloadBody(c.req.raw)
    } catch (error) {
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 413)
      }
      return failure(c, 'BAD_REQUEST', 400, 'Invalid download request body')
    }

    let row: PublishedCatalogRow | null
    try {
      row = await options.repository.getPublishedBySlug(slug)
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
    if (!row) {
      return failure(c, 'NOT_FOUND', 404, 'Game not found')
    }

    const themes = options.approvedThemeKeys ?? APPROVED_THEME_KEYS
    try {
      createCatalog([toCatalogSource(row)], themes)
    } catch {
      return failure(c, 'INTERNAL', 500)
    }

    if (
      body.publishedRevisionId !== undefined &&
      body.publishedRevisionId !== row.publishedRevisionId
    ) {
      return failure(c, 'CONFLICT', 409, 'Published revision has changed')
    }

    try {
      const rawPublic = options.publicBaseUrl?.trim() ?? ''
      let downloadUrl: string
      let expiresAt: string | undefined

      if (rawPublic !== '') {
        downloadUrl = buildPublicDownloadUrl(rawPublic, row.artifact.objectKey)
      } else if (options.signer) {
        const signed = await options.signer.presignGet({
          objectKey: row.artifact.objectKey,
          expiresInSeconds: options.downloadExpiresInSeconds ??
            DEFAULT_DOWNLOAD_EXPIRES_SECONDS,
          now: options.now ? options.now() : new Date(),
        })
        downloadUrl = signed.downloadUrl
        expiresAt = signed.expiresAt
      } else {
        return failure(c, 'PILOT_NOT_ACTIVE', 503)
      }

      return c.json(
        {
          gameId: row.slug,
          publishedRevisionId: row.publishedRevisionId,
          downloadUrl,
          sha256: row.artifact.sha256,
          byteLength: row.artifact.byteLength,
          contentType: row.artifact.contentType,
          ...(expiresAt !== undefined ? { expiresAt } : {}),
        },
        200,
      )
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
  })
}
