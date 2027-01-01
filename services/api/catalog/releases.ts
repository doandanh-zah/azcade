import type { Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'

export class ReleaseReadError extends Error {
  constructor(readonly code: 'BAD_REQUEST' | 'SNAPSHOT_EXPIRED' | 'INTERNAL') {
    super(code)
  }
}

type JsonRecord = Record<string, unknown>
export interface ReleaseRepository {
  page(cursor: string | null, limit: number): Promise<unknown>
  current(slug: string): Promise<unknown | null>
  versions(
    slug: string,
    cursor: string | null,
    limit: number,
  ): Promise<unknown | null>
}
export interface ReleaseHttpOptions {
  enabled: boolean
  repository?: ReleaseRepository
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHA = /^[0-9a-f]{64}$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/
function invalid(): never {
  throw new ReleaseReadError('INTERNAL')
}
function record(value: unknown, keys: string[]): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const result = value as JsonRecord
  if (Object.keys(result).sort().join(',') !== keys.sort().join(',')) invalid()
  return result
}
function text(value: unknown, pattern?: RegExp): string {
  if (
    typeof value !== 'string' || !value || (pattern && !pattern.test(value))
  ) invalid()
  return value
}
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    invalid()
  }
  return value
}
function timestamp(value: unknown): string {
  const raw = text(value)
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(raw) || !Number.isFinite(Date.parse(raw))) {
    invalid()
  }
  return new Date(raw).toISOString()
}
function nullable<T>(value: unknown, parse: (v: unknown) => T): T | null {
  return value === null ? null : parse(value)
}

const RELEASE_KEYS = [
  'publishedRevisionId',
  'artifactId',
  'apkSha256',
  'byteLength',
  'publishedAt',
  'versionName',
  'versionCode',
  'packageName',
  'signingCertificateSha256',
  'identityVerification',
  'releaseNotes',
]
function release(value: unknown, history = false): JsonRecord {
  const r = record(value, [...RELEASE_KEYS, ...(history ? ['isCurrent'] : [])])
  const verification = record(r.identityVerification, [
    'status',
    'verifiedAt',
    'verificationProfileId',
  ])
  if (
    verification.status !== 'verified' && verification.status !== 'unverified'
  ) invalid()
  const result: JsonRecord = {
    publishedRevisionId: text(r.publishedRevisionId, UUID),
    artifactId: text(r.artifactId, UUID),
    apkSha256: text(r.apkSha256, SHA),
    byteLength: nullable(r.byteLength, integer),
    publishedAt: nullable(r.publishedAt, timestamp),
    versionName: nullable(r.versionName, text),
    versionCode: nullable(r.versionCode, integer),
    packageName: nullable(r.packageName, (v) => text(v, PACKAGE)),
    signingCertificateSha256: nullable(
      r.signingCertificateSha256,
      (v) => text(v, SHA),
    ),
    identityVerification: {
      status: verification.status,
      verifiedAt: nullable(verification.verifiedAt, timestamp),
      verificationProfileId: nullable(verification.verificationProfileId, text),
    },
    releaseNotes: r.releaseNotes === null || typeof r.releaseNotes === 'string'
      ? r.releaseNotes
      : invalid(),
  }
  if (
    verification.status === 'verified' && [
      result.byteLength,
      result.versionName,
      result.versionCode,
      result.packageName,
      result.signingCertificateSha256,
      verification.verifiedAt,
      verification.verificationProfileId,
    ].some((v) => v === null)
  ) invalid()
  if (verification.status === 'unverified' && result.byteLength !== null) {
    invalid()
  }
  if (history) {
    if (typeof r.isCurrent !== 'boolean') invalid()
    result.isCurrent = r.isCurrent
  }
  return result
}
export function parseReleaseItem(value: unknown): JsonRecord {
  const r = record(value, [
    'gameId',
    'slug',
    'publicationVersion',
    'state',
    'changedAt',
    'release',
    'withdrawal',
  ])
  if (r.state !== 'live' && r.state !== 'withdrawn' && r.state !== 'blocked') {
    invalid()
  }
  let withdrawal: JsonRecord | null = null
  if (r.state === 'live') {
    if (r.withdrawal !== null) invalid()
  } else {
    if (r.release !== null) invalid()
    const w = record(r.withdrawal, ['effectiveAt', 'reasonCode'])
    const expectedReason = r.state === 'withdrawn'
      ? 'publisherWithdrawn'
      : 'policyBlocked'
    if (w.reasonCode !== expectedReason) invalid()
    withdrawal = {
      effectiveAt: timestamp(w.effectiveAt),
      reasonCode: w.reasonCode,
    }
  }
  return {
    gameId: text(r.gameId, UUID),
    slug: text(r.slug, SLUG),
    publicationVersion: integer(r.publicationVersion),
    state: r.state,
    changedAt: timestamp(r.changedAt),
    release: r.state === 'live' ? release(r.release) : null,
    withdrawal,
  }
}
export function parseReleasePage(value: unknown, history = false): JsonRecord {
  const p = record(value, [
    'snapshotId',
    'asOf',
    'items',
    'nextCursor',
    ...(history ? [] : ['complete']),
  ])
  if (!Array.isArray(p.items) || p.items.length > 50) invalid()
  const nextCursor = nullable(p.nextCursor, text)
  if (
    !history &&
    (typeof p.complete !== 'boolean' || p.complete !== (nextCursor === null))
  ) invalid()
  return {
    snapshotId: text(p.snapshotId),
    asOf: timestamp(p.asOf),
    items: p.items.map((item) =>
      history ? release(item, true) : parseReleaseItem(item)
    ),
    nextCursor,
    ...(history ? {} : { complete: p.complete }),
  }
}

function query(
  request: Request,
  paginated: boolean,
): { cursor: string | null; limit: number } {
  const params = new URL(request.url).searchParams
  if (
    request.body !== null ||
    Number(request.headers.get('content-length') ?? '0') > 0
  ) throw new ReleaseReadError('BAD_REQUEST')
  for (const key of params.keys()) {
    if (
      !paginated || !['cursor', 'limit'].includes(key) ||
      params.getAll(key).length !== 1
    ) throw new ReleaseReadError('BAD_REQUEST')
  }
  const cursor = params.get('cursor')
  const rawLimit = params.get('limit') ?? '20'
  if (
    (cursor !== null &&
      (!cursor || cursor.length > 512 || /\s/.test(cursor) ||
        Array.from(cursor).some((char) => char.charCodeAt(0) < 32))) ||
    !/^[1-9]\d*$/.test(rawLimit) || Number(rawLimit) > 50
  ) throw new ReleaseReadError('BAD_REQUEST')
  return { cursor, limit: Number(rawLimit) }
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const r = value as JsonRecord
    return '{' + Object.keys(r).sort().map((key) =>
      JSON.stringify(key) + ':' + canonical(r[key])
    ).join(',') + '}'
  }
  return JSON.stringify(value) ?? invalid()
}
async function etag(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical(value)),
  )
  return '"' +
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0'))
      .join('') +
    '"'
}

export function installReleaseRoutes(
  app: Hono<BuilderRuntime>,
  options?: ReleaseHttpOptions,
) {
  for (const kind of ['feed', 'current', 'versions'] as const) {
    const path = kind === 'feed'
      ? '/v1/catalog/releases'
      : '/v1/catalog/games/:slug/' +
        (kind === 'current' ? 'release' : 'versions')
    app.options(path, (c) => {
      c.header('Cache-Control', 'no-store')
      c.header('Access-Control-Allow-Origin', '*')
      c.header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
      c.header('Access-Control-Allow-Headers', 'If-None-Match')
      return c.body(null, 204)
    })
    app.get(path, async (c) => {
      c.header('Cache-Control', 'no-store')
      c.header('Access-Control-Allow-Origin', '*')
      c.header('Access-Control-Expose-Headers', 'ETag')
      if (options?.enabled !== true || !options.repository) {
        return c.json({
          error: {
            code: 'LOBBY_DATA_NOT_CONFIGURED',
            message: 'Release data is not configured',
          },
        }, 503)
      }
      try {
        const q = query(c.req.raw, kind !== 'current')
        const slug = kind === 'feed' ? '' : c.req.param('slug') ?? ''
        if (kind !== 'feed' && (typeof slug !== 'string' || !SLUG.test(slug))) {
          throw new ReleaseReadError('BAD_REQUEST')
        }
        const raw = kind === 'feed'
          ? await options.repository.page(q.cursor, q.limit)
          : kind === 'current'
          ? await options.repository.current(slug)
          : await options.repository.versions(slug, q.cursor, q.limit)
        if (raw === null) {
          if (kind === 'feed') invalid()
          return c.json({
            error: { code: 'NOT_FOUND', message: 'Release not found' },
          }, 404)
        }
        const body = kind === 'current'
          ? parseReleaseItem(raw)
          : parseReleasePage(raw, kind === 'versions')
        if (kind === 'current' && body.slug !== slug) invalid()
        if (kind !== 'current' && (body.items as unknown[]).length > q.limit) {
          invalid()
        }
        const tag = await etag(body)
        c.header('ETag', tag)
        c.header('Cache-Control', 'public, max-age=0, must-revalidate')
        const validators = c.req.header('If-None-Match')?.split(',').map((v) =>
          v.trim().replace(/^W\//, '')
        ) ?? []
        if (validators.includes(tag) || validators.includes('*')) {
          return c.body(null, 304)
        }
        return c.json(body)
      } catch (error) {
        const code = error instanceof ReleaseReadError ? error.code : 'INTERNAL'
        const status = code === 'BAD_REQUEST'
          ? 400
          : code === 'SNAPSHOT_EXPIRED'
          ? 409
          : 500
        return c.json({
          error: {
            code,
            message: code === 'INTERNAL' ? 'Unexpected error' : code,
          },
        }, status)
      }
    })
    app.all(path, (c) => {
      c.header('Cache-Control', 'no-store')
      return c.notFound()
    })
  }
}
