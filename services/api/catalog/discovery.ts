import type { Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'

type ObjectValue = Record<string, unknown>
export interface DiscoveryRepository {
  read(): Promise<unknown>
}
export interface DiscoveryHttpOptions {
  enabled: boolean
  repository?: DiscoveryRepository
}
class InvalidSource extends Error {}
function invalid(): never {
  throw new InvalidSource()
}
function object(value: unknown, keys: string[]): ObjectValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const data = value as ObjectValue
  if (Object.keys(data).sort().join(',') !== [...keys].sort().join(',')) {
    invalid()
  }
  return data
}
function text(value: unknown, pattern?: RegExp, max = 16000): string {
  if (
    typeof value !== 'string' || Array.from(value).length > max ||
    (pattern && !pattern.test(value))
  ) invalid()
  return value
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const VOCABULARY = ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics']
function plain(value: unknown, nonblank = false): string | null {
  if (value === null && !nonblank) return null
  const result = text(value)
  if (
    (/[<>]/.test(result) || Array.from(result).some((char) => {
      const code = char.charCodeAt(0)
      return (code < 32 && ![9, 10, 13].includes(code)) ||
        (code >= 127 && code <= 159)
    })) ||
    (nonblank && !result.trim())
  ) invalid()
  return result
}
function date(value: unknown): string {
  const result = text(value)
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|\+00:00)$/
      .exec(result)
  const parsed = new Date(result)
  if (
    !match || !Number.isFinite(parsed.getTime()) ||
    [
      parsed.getUTCFullYear(),
      parsed.getUTCMonth() + 1,
      parsed.getUTCDate(),
      parsed.getUTCHours(),
      parsed.getUTCMinutes(),
      parsed.getUTCSeconds(),
    ].some((v, i) => v !== Number(match[i + 1]))
  ) invalid()
  return result
}
function nullableDate(value: unknown): string | null {
  return value === null ? null : date(value)
}
function artwork(value: unknown): ObjectValue | null {
  if (value === null) return null
  const data = object(value, ['kind', 'url'])
  if (data.kind !== 'url') invalid()
  return {
    kind: 'url',
    url: text(
      data.url,
      /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?:\/[^\s<>?#@]*)?$/,
      2048,
    ),
  }
}
function slugs(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100) invalid()
  const result = value.map((v) => text(v, SLUG, 160))
  if (new Set(result).size !== result.length) invalid()
  return result
}
function entries(value: unknown, story: boolean): ObjectValue[] {
  if (
    !Array.isArray(value) || value.length > 100 ||
    new TextEncoder().encode(JSON.stringify(value)).length > 262144
  ) invalid()
  const result = value.map((raw) => {
    const data = object(
      raw,
      story
        ? [
          'id',
          'studioId',
          'title',
          'summary',
          'body',
          'artwork',
          'gameSlugs',
          'publishedAt',
        ]
        : [
          'id',
          'kind',
          'title',
          'summary',
          'artwork',
          'gameSlugs',
          'startsAt',
          'endsAt',
          'updatedAt',
        ],
    )
    const base = {
      id: text(data.id, ID, 100),
      title: plain(data.title, true),
      summary: plain(data.summary),
      artwork: artwork(data.artwork),
      gameSlugs: slugs(data.gameSlugs),
    }
    if (story) {
      return {
        ...base,
        studioId: text(data.studioId, UUID),
        body: plain(data.body, true),
        publishedAt: nullableDate(data.publishedAt),
      }
    }
    if (
      typeof data.kind !== 'string' ||
      !['editorial', 'weekendPicks'].includes(data.kind)
    ) invalid()
    const startsAt = nullableDate(data.startsAt),
      endsAt = nullableDate(data.endsAt)
    if (startsAt && endsAt && Date.parse(startsAt) > Date.parse(endsAt)) {
      invalid()
    }
    return {
      ...base,
      kind: data.kind,
      startsAt,
      endsAt,
      updatedAt: nullableDate(data.updatedAt),
    }
  })
  if (new Set(result.map((v) => v.id)).size !== result.length) invalid()
  return result
}
export function parseDiscovery(value: unknown): ObjectValue {
  const data = object(value, [
    'snapshotId',
    'asOf',
    'availability',
    'collections',
    'stories',
    'preferenceVocabulary',
  ])
  const vocab = object(data.preferenceVocabulary, ['version', 'ids'])
  if (
    vocab.version !== 1 || !Array.isArray(vocab.ids) ||
    JSON.stringify(vocab.ids) !== JSON.stringify(VOCABULARY)
  ) invalid()
  let collections: ObjectValue[] | null = null,
    stories: ObjectValue[] | null = null
  if (data.availability === 'available') {
    collections = entries(data.collections, false)
    stories = entries(data.stories, true)
  } else if (
    data.availability !== 'notProvided' || data.collections !== null ||
    data.stories !== null
  ) invalid()
  return {
    snapshotId: text(data.snapshotId, UUID),
    asOf: date(data.asOf),
    availability: data.availability,
    collections,
    stories,
    preferenceVocabulary: { version: 1, ids: [...VOCABULARY] },
  }
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const r = value as ObjectValue
    return '{' + Object.keys(r).sort().map((k) =>
      JSON.stringify(k) + ':' + canonical(r[k])
    ).join(',') + '}'
  }
  return JSON.stringify(value) ?? invalid()
}
export function installDiscoveryRoutes(
  app: Hono<BuilderRuntime>,
  options?: DiscoveryHttpOptions,
) {
  const path = '/v1/catalog/discovery'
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
          message: 'Discovery data is not configured',
        },
      }, 503)
    }
    if (
      new URL(c.req.url).search || c.req.raw.body !== null ||
      c.req.header('Content-Length') || c.req.header('Transfer-Encoding')
    ) {
      return c.json({
        error: { code: 'BAD_REQUEST', message: 'Unsupported discovery input' },
      }, 400)
    }
    try {
      const body = parseDiscovery(await options.repository.read())
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(canonical(body)),
      )
      const tag = '"' + Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, '0')).join('') +
        '"'
      c.header('ETag', tag)
      c.header('Cache-Control', 'public, max-age=0, must-revalidate')
      const validators = c.req.header('If-None-Match')?.split(',').map((v) =>
        v.trim().replace(/^W\//, '')
      ) ?? []
      if (validators.includes(tag) || validators.includes('*')) {
        return c.body(null, 304)
      }
      return c.json(body)
    } catch {
      return c.json({
        error: { code: 'INTERNAL', message: 'Unexpected error' },
      }, 500)
    }
  })
  app.all(path, (c) => {
    c.header('Cache-Control', 'no-store')
    return c.notFound()
  })
}
