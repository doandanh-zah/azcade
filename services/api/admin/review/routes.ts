import type { Context, Hono } from 'hono'
import type { BuilderRuntime } from '../../builder/auth/routes.ts'
import {
  type AdminReviewRepository,
  AdminReviewRepositoryError,
  type AdminRole,
} from './postgres.ts'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MAX_JSON_BODY_BYTES = 8192
const MAX_REASON_LENGTH = 1000

export interface AdminPrincipal {
  adminId: string
  roles: readonly AdminRole[]
}

export interface AdminReviewHttpOptions {
  enabled: boolean
  adminOrigin: string
  authenticateAdmin: (token: string) => Promise<AdminPrincipal | null>
  repository: AdminReviewRepository
}

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 500 | 503

function failure(
  c: Context<BuilderRuntime>,
  code: string,
  status: ErrorStatus,
  message = code,
) {
  return c.json({ error: { code, message } }, status)
}

function isConfigured(
  options?: AdminReviewHttpOptions,
): options is AdminReviewHttpOptions {
  if (
    options?.enabled !== true ||
    typeof options.authenticateAdmin !== 'function' ||
    !options.repository ||
    typeof options.adminOrigin !== 'string'
  ) {
    return false
  }
  try {
    const parsed = new URL(options.adminOrigin)
    return parsed.protocol === 'https:' &&
      parsed.origin === options.adminOrigin
  } catch {
    return false
  }
}

async function readBoundedBytes(request: Request): Promise<Uint8Array> {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array(0)
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > MAX_JSON_BODY_BYTES) {
        await reader.cancel()
        throw new RangeError('PAYLOAD_TOO_LARGE')
      }
      chunks.push(chunk.value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

function parseJsonObject(
  request: Request,
  bytes: Uint8Array,
): Record<string, unknown> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json'
  ) {
    throw new TypeError('BAD_REQUEST')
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
  return parsed as Record<string, unknown>
}

async function parseRejectBody(request: Request): Promise<{ reason: string }> {
  const bytes = await readBoundedBytes(request)
  if (bytes.byteLength === 0) {
    throw new TypeError('BAD_REQUEST')
  }
  const body = parseJsonObject(request, bytes)
  const keys = Object.keys(body)
  if (keys.length !== 1 || keys[0] !== 'reason') {
    throw new TypeError('BAD_REQUEST')
  }
  if (typeof body.reason !== 'string') {
    throw new TypeError('BAD_REQUEST')
  }
  const trimmed = body.reason.trim()
  if (trimmed.length < 1 || trimmed.length > MAX_REASON_LENGTH) {
    throw new TypeError('BAD_REQUEST')
  }
  return { reason: trimmed }
}

async function parseOptionalUnpublishBody(
  request: Request,
): Promise<{ reason?: string }> {
  const bytes = await readBoundedBytes(request)
  if (bytes.byteLength === 0) {
    return {}
  }
  const body = parseJsonObject(request, bytes)
  const keys = Object.keys(body)
  if (keys.some((key) => key !== 'reason')) {
    throw new TypeError('BAD_REQUEST')
  }
  if (!Object.hasOwn(body, 'reason') || body.reason === undefined) {
    return {}
  }
  if (typeof body.reason !== 'string') {
    throw new TypeError('BAD_REQUEST')
  }
  const trimmed = body.reason.trim()
  if (trimmed.length > MAX_REASON_LENGTH) {
    throw new TypeError('BAD_REQUEST')
  }
  return trimmed.length > 0 ? { reason: trimmed } : {}
}

type AuthOutcome =
  | { ok: true; principal: AdminPrincipal }
  | { ok: false; status: 401 | 403; code: 'UNAUTHORIZED' | 'FORBIDDEN' }

async function authenticateAndAuthorize(
  request: Request,
  options: AdminReviewHttpOptions,
  allowedRoles: readonly AdminRole[],
): Promise<AuthOutcome> {
  const authorization = request.headers.get('Authorization')
  if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED' }
  }
  const token = authorization.slice(7)
  let principal: AdminPrincipal | null = null
  try {
    principal = await options.authenticateAdmin(token)
  } catch {
    return { ok: false, status: 401, code: 'UNAUTHORIZED' }
  }
  if (
    !principal ||
    typeof principal.adminId !== 'string' ||
    !UUID_PATTERN.test(principal.adminId) ||
    !Array.isArray(principal.roles)
  ) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED' }
  }
  const hasAllowedRole = principal.roles.some((role) =>
    allowedRoles.includes(role)
  )
  if (!hasAllowedRole) {
    return { ok: false, status: 403, code: 'FORBIDDEN' }
  }
  return { ok: true, principal }
}

function mapRepositoryFailure(
  c: Context<BuilderRuntime>,
  error: unknown,
) {
  if (error instanceof AdminReviewRepositoryError) {
    if (error.code === 'BAD_REQUEST') {
      return failure(c, 'BAD_REQUEST', 400, error.message)
    }
    if (error.code === 'FORBIDDEN') {
      return failure(c, 'FORBIDDEN', 403, error.message)
    }
    if (error.code === 'NOT_FOUND') {
      return failure(c, 'NOT_FOUND', 404, error.message)
    }
    if (error.code === 'CONFLICT') {
      return failure(c, 'CONFLICT', 409, error.message)
    }
  }
  return failure(c, 'INTERNAL', 500, 'Unexpected error')
}

export function installAdminReviewRoutes(
  app: Hono<BuilderRuntime>,
  options?: AdminReviewHttpOptions,
) {
  const paths = ['/v1/admin/reviews', '/v1/admin/games/*']
  for (const path of paths) {
    app.use(path, async (c, next) => {
      c.header('Cache-Control', 'no-store, no-transform')
      c.header('Vary', 'Origin')
      if (!isConfigured(options)) {
        return failure(
          c,
          'ADMIN_REVIEW_NOT_CONFIGURED',
          503,
          'Admin review API is not configured',
        )
      }
      const origin = c.req.header('Origin')
      if (origin && origin !== options.adminOrigin) {
        return failure(c, 'FORBIDDEN', 403, 'Origin not allowed')
      }
      if (origin) {
        c.header('Access-Control-Allow-Origin', options.adminOrigin)
      }
      if (c.req.method === 'OPTIONS') {
        const requestedMethod = c.req.header('Access-Control-Request-Method') ??
          ''
        const requestedHeaders =
          c.req.header('Access-Control-Request-Headers')?.split(',').map((h) =>
            h.trim().toLowerCase()
          ).filter((h) => h.length > 0) ?? []
        if (
          !['GET', 'POST'].includes(requestedMethod) ||
          requestedHeaders.some((h) =>
            !['authorization', 'content-type'].includes(h)
          )
        ) {
          return failure(c, 'FORBIDDEN', 403, 'Preflight not allowed')
        }
        c.header('Access-Control-Allow-Methods', 'GET, POST')
        c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        return c.body(null, 204)
      }
      await next()
    })
  }

  app.get('/v1/admin/reviews', async (c) => {
    if (!isConfigured(options)) {
      return failure(
        c,
        'ADMIN_REVIEW_NOT_CONFIGURED',
        503,
        'Admin review API is not configured',
      )
    }

    const auth = await authenticateAndAuthorize(c.req.raw, options, [
      'Reviewer',
      'Publisher',
    ])
    if (!auth.ok) {
      return failure(c, auth.code, auth.status)
    }

    try {
      const items = await options.repository.listReviewQueue(
        auth.principal.adminId,
      )
      return c.json({ items }, 200)
    } catch (error) {
      return mapRepositoryFailure(c, error)
    }
  })

  app.post(
    '/v1/admin/games/:gameId/revisions/:revisionId/approve',
    async (c) => {
      if (!isConfigured(options)) {
        return failure(
          c,
          'ADMIN_REVIEW_NOT_CONFIGURED',
          503,
          'Admin review API is not configured',
        )
      }

      const auth = await authenticateAndAuthorize(c.req.raw, options, [
        'Reviewer',
        'Publisher',
      ])
      if (!auth.ok) {
        return failure(c, auth.code, auth.status)
      }

      const gameId = c.req.param('gameId')
      const revisionId = c.req.param('revisionId')
      if (!UUID_PATTERN.test(gameId) || !UUID_PATTERN.test(revisionId)) {
        return failure(c, 'BAD_REQUEST', 400, 'Invalid game or revision ID')
      }

      try {
        const result = await options.repository.approveAndPublishRevision({
          adminId: auth.principal.adminId,
          gameId,
          revisionId,
        })
        return c.json(
          {
            gameId: result.gameId,
            revisionId: result.revisionId,
            publishedRevisionId: result.publishedRevisionId,
            status: 'published',
            version: result.version,
          },
          200,
        )
      } catch (error) {
        return mapRepositoryFailure(c, error)
      }
    },
  )

  app.post(
    '/v1/admin/games/:gameId/revisions/:revisionId/reject',
    async (c) => {
      if (!isConfigured(options)) {
        return failure(
          c,
          'ADMIN_REVIEW_NOT_CONFIGURED',
          503,
          'Admin review API is not configured',
        )
      }

      const auth = await authenticateAndAuthorize(c.req.raw, options, [
        'Reviewer',
      ])
      if (!auth.ok) {
        return failure(c, auth.code, auth.status)
      }

      const gameId = c.req.param('gameId')
      const revisionId = c.req.param('revisionId')
      if (!UUID_PATTERN.test(gameId) || !UUID_PATTERN.test(revisionId)) {
        return failure(c, 'BAD_REQUEST', 400, 'Invalid game or revision ID')
      }

      let body: { reason: string }
      try {
        body = await parseRejectBody(c.req.raw)
      } catch (error) {
        if (error instanceof RangeError) {
          return failure(c, 'PAYLOAD_TOO_LARGE', 413)
        }
        return failure(
          c,
          'BAD_REQUEST',
          400,
          'Rejection reason must be between 1 and 1000 characters',
        )
      }

      try {
        const result = await options.repository.rejectRevision({
          adminId: auth.principal.adminId,
          gameId,
          revisionId,
          reason: body.reason,
        })
        return c.json(
          {
            gameId: result.gameId,
            revisionId: result.revisionId,
            status: 'changesRequested',
            reason: result.reason,
            version: result.version,
          },
          200,
        )
      } catch (error) {
        return mapRepositoryFailure(c, error)
      }
    },
  )

  app.post('/v1/admin/games/:gameId/unpublish', async (c) => {
    if (!isConfigured(options)) {
      return failure(
        c,
        'ADMIN_REVIEW_NOT_CONFIGURED',
        503,
        'Admin review API is not configured',
      )
    }

    const auth = await authenticateAndAuthorize(c.req.raw, options, [
      'Publisher',
    ])
    if (!auth.ok) {
      return failure(c, auth.code, auth.status)
    }

    const gameId = c.req.param('gameId')
    if (!UUID_PATTERN.test(gameId)) {
      return failure(c, 'BAD_REQUEST', 400, 'Invalid game ID')
    }

    let body: { reason?: string }
    try {
      body = await parseOptionalUnpublishBody(c.req.raw)
    } catch (error) {
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 413)
      }
      return failure(c, 'BAD_REQUEST', 400, 'Invalid unpublish request body')
    }

    try {
      const result = await options.repository.unpublishGame({
        adminId: auth.principal.adminId,
        gameId,
        reason: body.reason,
      })
      return c.json(
        {
          gameId: result.gameId,
          status: 'unpublished',
        },
        200,
      )
    } catch (error) {
      return mapRepositoryFailure(c, error)
    }
  })
}
