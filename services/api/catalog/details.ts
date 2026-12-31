import type { Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'

type Row = Record<string, unknown>
export interface DetailsHttpOptions {
  enabled: boolean
  repository?: { read(slug: string): Promise<unknown | null> }
}
const UUID = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
function invalid(): never {
  throw new Error('Invalid details source')
}
function object(value: unknown, keys: string[]): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const row = value as Row
  if (Object.keys(row).sort().join(',') !== keys.sort().join(',')) invalid()
  return row
}
function text(value: unknown): string {
  if (
    typeof value !== 'string' || value.length > 16000 || /[<>]/.test(value) ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32 && !'\n\r\t'.includes(c))
  ) invalid()
  return value
}
function id(value: unknown): string {
  const v = text(value)
  if (!UUID.test(v)) invalid()
  return v
}
function slug(value: unknown): string {
  const v = text(value)
  if (v.length > 160 || !SLUG.test(v)) invalid()
  return v
}
function date(value: unknown): string {
  const v = text(value)
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$/.test(v) ||
    !Number.isFinite(Date.parse(v))
  ) invalid()
  const normalized = new Date(v).toISOString()
  if (normalized.slice(0, 19) !== v.slice(0, 19)) invalid()
  return normalized
}
function url(value: unknown): string {
  const v = text(value)
  if (
    v.length > 2048 ||
    !/^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(\/[^\s<>?#@]*)?$/.test(
      v,
    )
  ) invalid()
  const parsed = new URL(v)
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    invalid()
  }
  return v
}
function number(value: unknown): number {
  if (
    typeof value !== 'number' || !Number.isFinite(value) || value < 0 ||
    value > Number.MAX_SAFE_INTEGER
  ) invalid()
  return value
}
function nullable<T>(value: unknown, parse: (v: unknown) => T): T | null {
  return value === null ? null : parse(value)
}
function choice(value: unknown, choices: string[]): string {
  const v = text(value)
  if (!choices.includes(v)) invalid()
  return v
}
function list(
  value: unknown,
  parse: (v: unknown) => unknown,
  max: number,
): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid()
  return value.map(parse)
}
const CAP_KEYS = [
  'orientation',
  'offlineSupported',
  'oneHandedSupported',
  'sessionMinutes',
  'playModes',
  'preferenceTags',
]
export function parseDetails(value: unknown, expectedSlug: string): Row {
  const r = object(value, [
    'gameId',
    'slug',
    'snapshotId',
    'asOf',
    'availability',
    'descriptionLong',
    'trailer',
    'supportUrl',
    'relatedGameSlugs',
    'awards',
    'copyright',
    'deliveryFormat',
    'capabilities',
    'capabilitiesProvenance',
  ])
  if (slug(r.slug) !== expectedSlug || r.deliveryFormat !== 'androidApk') {
    invalid()
  }
  const caps = object(r.capabilities, CAP_KEYS)
  const bool = (v: unknown) => {
    if (typeof v !== 'boolean') invalid()
    return v
  }
  const capabilities = {
    orientation: nullable(
      caps.orientation,
      (v) => choice(v, ['portrait', 'landscape', 'both']),
    ),
    offlineSupported: nullable(caps.offlineSupported, bool),
    oneHandedSupported: nullable(caps.oneHandedSupported, bool),
    sessionMinutes: nullable(caps.sessionMinutes, (v) => {
      const bounds = object(v, ['min', 'max'])
      const min = number(bounds.min), max = number(bounds.max)
      if (
        !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max
      ) invalid()
      return { min, max }
    }),
    playModes: nullable(
      caps.playModes,
      (v) =>
        list(
          v,
          (e) =>
            choice(e, [
              'singlePlayer',
              'localMultiplayer',
              'onlineMultiplayer',
            ]),
          100,
        ),
    ),
    preferenceTags: nullable(
      caps.preferenceTags,
      (v) =>
        list(v, (e) =>
          choice(e, [
            'quick-runs',
            'slow-cozy',
            'puzzles',
            'racing',
            'tactics',
          ]), 100),
    ),
  }
  const provenance = nullable(r.capabilitiesProvenance, (v) => {
    const p = object(v, ['source', 'revisionId', 'updatedAt'])
    if (p.source !== 'publisherDeclaration') invalid()
    return {
      source: p.source,
      revisionId: id(p.revisionId),
      updatedAt: date(p.updatedAt),
    }
  })
  if (
    provenance === null && Object.values(capabilities).some((v) => v !== null)
  ) invalid()
  const availability = choice(r.availability, ['available', 'notProvided'])
  const optional = {
    descriptionLong: nullable(r.descriptionLong, text),
    copyright: nullable(r.copyright, text),
    supportUrl: nullable(r.supportUrl, url),
    trailer: nullable(r.trailer, (v) => {
      const t = object(v, ['url', 'posterUrl', 'durationSeconds'])
      return {
        url: url(t.url),
        posterUrl: nullable(t.posterUrl, url),
        durationSeconds: nullable(t.durationSeconds, number),
      }
    }),
    relatedGameSlugs: nullable(r.relatedGameSlugs, (v) => list(v, slug, 100)),
    awards: nullable(r.awards, (v) =>
      list(v, (e) => {
        const a = object(e, ['title', 'issuer', 'awardedAt', 'evidenceUrl'])
        const title = text(a.title), issuer = text(a.issuer)
        if (!title.trim() || !issuer.trim()) invalid()
        return {
          title,
          issuer,
          awardedAt: nullable(a.awardedAt, date),
          evidenceUrl: url(a.evidenceUrl),
        }
      }, 50)),
  }
  if (
    availability === 'notProvided' &&
    (Object.values(optional).some((v) => v !== null) || provenance !== null)
  ) invalid()
  return {
    gameId: id(r.gameId),
    slug: r.slug,
    snapshotId: id(r.snapshotId),
    asOf: date(r.asOf),
    availability,
    ...optional,
    deliveryFormat: r.deliveryFormat,
    capabilities,
    capabilitiesProvenance: provenance,
  }
}
export function installDetailsRoutes(
  app: Hono<BuilderRuntime>,
  options?: DetailsHttpOptions,
) {
  const path = '/v1/catalog/games/:slug/details'
  app.options(path, (c) => {
    c.header('Access-Control-Allow-Origin', '*')
    c.header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
    c.header('Access-Control-Allow-Headers', 'If-None-Match')
    c.header('Cache-Control', 'no-store')
    return c.body(null, 204)
  })
  app.get(path, async (c) => {
    c.header('Cache-Control', 'no-store')
    c.header('Access-Control-Allow-Origin', '*')
    c.header('Access-Control-Expose-Headers', 'ETag')
    const error = (code: string, status: 400 | 404 | 500 | 503) =>
      c.json({
        error: {
          code,
          message: code === 'INTERNAL' ? 'Unexpected error' : code,
        },
      }, status)
    if (options?.enabled !== true || !options.repository) {
      return error('LOBBY_DATA_NOT_CONFIGURED', 503)
    }
    const s = c.req.param('slug') ?? ''
    if (
      !SLUG.test(s) || s.length > 160 || new URL(c.req.url).search !== '' ||
      c.req.raw.body !== null ||
      c.req.header('Content-Length') && c.req.header('Content-Length') !== '0'
    ) return error('BAD_REQUEST', 400)
    try {
      const raw = await options.repository.read(s)
      if (raw === null) return error('NOT_FOUND', 404)
      const body = parseDetails(raw, s)
      const bytes = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify(body)),
      )
      const etag = '"' + Array.from(new Uint8Array(bytes), (v) =>
        v.toString(16).padStart(2, '0')).join('') +
        '"'
      c.header('ETag', etag)
      c.header('Cache-Control', 'public, max-age=0, must-revalidate')
      const validators = c.req.header('If-None-Match')?.split(',').map((v) =>
        v.trim().replace(/^W\//, '')
      ) ?? []
      return validators.includes(etag) || validators.includes('*')
        ? c.body(null, 304)
        : c.json(body)
    } catch {
      return error('INTERNAL', 500)
    }
  })
  app.all(path, (c) => {
    c.header('Cache-Control', 'no-store')
    return c.notFound()
  })
}
