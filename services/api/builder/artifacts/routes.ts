import type { Context, Hono } from 'hono'
import { AuthError } from '../auth/core.ts'
import type { BuilderHttpOptions, BuilderRuntime } from '../auth/routes.ts'
import { idempotencyKey, ModelError } from '../revisions/model.ts'
import { createGrantRepository, GrantError } from './grants.ts'
import { createFinalizeRepository, FinalizeError } from './finalize.ts'
export type ArtifactHttpOptions =
  & Pick<BuilderHttpOptions, 'enabled' | 'portalOrigin' | 'auth'>
  & {
    grants: Pick<ReturnType<typeof createGrantRepository>, 'reserve'>
    finalizer: Pick<ReturnType<typeof createFinalizeRepository>, 'finalize'>
  }
type Status = 400 | 401 | 403 | 404 | 409 | 413 | 500 | 503
function failure(c: Context<BuilderRuntime>, code: string, status: Status) {
  return c.json({ error: { code, message: code } }, status)
}
function uuid(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      value,
    )
  ) throw new ModelError('BAD_REQUEST')
}
async function body(request: Request): Promise<unknown> {
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    if (reader) {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 65536) {
          await reader.cancel()
          throw new RangeError('ARTIFACT_TOO_LARGE')
        }
        chunks.push(chunk.value)
      }
    }
  } finally {
    reader?.releaseLock()
  }
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json'
  ) throw new ModelError('BAD_REQUEST')
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new ModelError('BAD_REQUEST')
  }
}
/** Install before the broader revision middleware; authenticate each command once. */
export function installArtifactRoutes(
  app: Hono<BuilderRuntime>,
  options?: ArtifactHttpOptions,
) {
  const root = '/v1/dev/games/:id/revisions/:revisionId/uploads'
  for (const path of [root, root + '/:uploadId/finalize']) {
    app.on(['POST', 'OPTIONS'], path, async (c) => {
      c.header('Cache-Control', 'no-store, no-transform')
      c.header('Vary', 'Origin')
      let ready = false
      try {
        ready = options?.enabled === true && !!options.auth &&
          !!options.grants && !!options.finalizer &&
          new URL(options.portalOrigin).protocol === 'https:' &&
          new URL(options.portalOrigin).origin === options.portalOrigin
      } catch { /* fail closed */ }
      if (!ready || !options) return failure(c, 'PILOT_NOT_ACTIVE', 503)
      const origin = c.req.header('Origin')
      if (origin && origin !== options.portalOrigin) {
        return failure(c, 'FORBIDDEN', 403)
      }
      if (origin) {
        c.header('Access-Control-Allow-Origin', options.portalOrigin)
        c.header('Access-Control-Expose-Headers', 'ETag, Retry-After')
      }
      if (c.req.method === 'OPTIONS') {
        const headers =
          c.req.header('Access-Control-Request-Headers')?.split(',').map((h) =>
            h.trim().toLowerCase()
          ) ?? []
        if (
          !['POST'].includes(
            c.req.header('Access-Control-Request-Method') ?? '',
          ) || headers.some((h) =>
            !['authorization', 'content-type', 'idempotency-key', 'if-match']
              .includes(h)
          )
        ) {
          return failure(c, 'FORBIDDEN', 403)
        }
        c.header('Access-Control-Allow-Methods', 'POST')
        c.header(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, Idempotency-Key, If-Match',
        )
        return c.body(null, 204)
      }
      try {
        const authorization = c.req.header('Authorization')
        if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) {
          return failure(c, 'UNAUTHORIZED', 401)
        }
        const token = authorization.slice(7)
        const session = await options.auth.session(token)
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(token),
        )
        const actor = {
          session,
          tokenHash: [...new Uint8Array(digest)].map((b) =>
            b.toString(16).padStart(2, '0')
          ).join(''),
        }
        const game = c.req.param('id'),
          revision = c.req.param('revisionId'),
          upload = c.req.param('uploadId')
        uuid(game)
        uuid(revision)
        if (upload !== undefined) uuid(upload)
        const key = idempotencyKey(c.req.header('Idempotency-Key'))
        const input = await body(c.req.raw)
        const tag = c.req.header('If-Match')
        const result = upload === undefined
          ? await options.grants.reserve(actor, game, revision, key, input, tag)
          : await options.finalizer.finalize(
            actor,
            game,
            revision,
            upload,
            key,
            input,
            tag,
          )
        c.header('ETag', result.etag)
        return c.json(result.result, upload === undefined ? 201 : 202)
      } catch (error) {
        if (
          error instanceof RangeError && error.message === 'ARTIFACT_TOO_LARGE'
        ) return failure(c, 'ARTIFACT_TOO_LARGE', 413)
        if (error instanceof ModelError) {
          return failure(c, error.code, error.code === 'CONFLICT' ? 409 : 400)
        }
        if (error instanceof AuthError && error.code === 'UNAUTHORIZED') {
          return failure(c, 'UNAUTHORIZED', 401)
        }
        if (error instanceof GrantError || error instanceof FinalizeError) {
          const statuses = {
            UNAUTHORIZED: 401,
            FORBIDDEN: 403,
            NOT_FOUND: 404,
            PILOT_NOT_ACTIVE: 503,
            INTERNAL: 500,
            ARTIFACT_TOO_LARGE: 413,
          } as const
          return failure(c, error.code, statuses[error.code])
        }
        return failure(c, 'INTERNAL', 500)
      }
    })
  }
}
