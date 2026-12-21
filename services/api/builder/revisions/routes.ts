import type { Context, Hono } from 'hono'
import { AuthError } from '../auth/core.ts'
import type { BuilderHttpOptions, BuilderRuntime } from '../auth/routes.ts'
import { idempotencyKey, ModelError } from './model.ts'
import {
  type createRevisionRepository,
  RepositoryError,
  type VerifiedRevisionActor,
} from './postgres.ts'

export type RevisionHttpOptions =
  & Pick<BuilderHttpOptions, 'enabled' | 'portalOrigin'>
  & {
    auth?: BuilderHttpOptions['auth']
    authenticate?: (token: string) => Promise<VerifiedRevisionActor>
    repository: ReturnType<typeof createRevisionRepository>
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
export function installRevisionRoutes(
  app: Hono<BuilderRuntime>,
  options?: RevisionHttpOptions,
) {
  const paths = [
    '/v1/dev/metadata-options',
    '/v1/dev/games',
    '/v1/dev/games/*',
  ]
  for (const path of paths) {
    app.use(path, async (c, next) => {
      c.header('Cache-Control', 'no-store, no-transform')
      c.header('Vary', 'Origin')
      let ready = false
      try {
        ready = options?.enabled === true &&
          (!!options.auth || !!options.authenticate) &&
          !!options.repository &&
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
          !['GET', 'POST', 'PATCH'].includes(
            c.req.header('Access-Control-Request-Method') ?? '',
          ) || headers.some((h) =>
            !['authorization', 'content-type', 'idempotency-key', 'if-match']
              .includes(h)
          )
        ) {
          return failure(c, 'FORBIDDEN', 403)
        }
        c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH')
        c.header(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, Idempotency-Key, If-Match',
        )
        return c.body(null, 204)
      }
      await next()
    })
  }
  const routes = [
    ['GET', '/v1/dev/metadata-options', 'options'],
    ['GET', '/v1/dev/games', 'list'],
    ['POST', '/v1/dev/games', 'create'],
    ['GET', '/v1/dev/games/:id', 'detail'],
    ['GET', '/v1/dev/games/:id/revisions', 'history'],
    ['POST', '/v1/dev/games/:id/revisions', 'successor'],
    ['POST', '/v1/dev/games/:id/submit', 'submit'],
    ['GET', '/v1/dev/games/:id/revisions/:revisionId', 'revision'],
    ['PATCH', '/v1/dev/games/:id/revisions/:revisionId', 'patch'],
    ['GET', '/v1/dev/games/:id/revisions/:revisionId/review', 'review'],
    ['GET', '/v1/dev/games/:id/revisions/:revisionId/artifact', 'artifact'],
  ] as const
  for (const [method, path, operation] of routes) {
    app.on(method, path, async (c) => {
      if (!options) {
        return failure(c, 'PILOT_NOT_ACTIVE', 503)
      }
      try {
        const authorization = c.req.header('Authorization')
        if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) {
          return failure(c, 'UNAUTHORIZED', 401)
        }
        const token = authorization.slice(7)
        let actor: VerifiedRevisionActor
        if (options.authenticate) {
          actor = await options.authenticate(token)
        } else {
          const session = await options.auth!.session(token)
          const digest = await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(token),
          )
          actor = {
            session,
            tokenHash: [...new Uint8Array(digest)].map((b) =>
              b.toString(16).padStart(2, '0')
            ).join(''),
          }
        }
        const id = c.req.param('id')
        const revisionId = c.req.param('revisionId')
        if (id !== undefined) uuid(id)
        if (revisionId !== undefined) uuid(revisionId)
        const repository = options.repository
        if (operation === 'options') {
          return c.json(await repository.metadataOptions(actor))
        }
        if (operation === 'list') {
          return c.json(await repository.listGames(actor))
        }
        if (operation === 'detail') {
          return c.json(await repository.detail(actor, id!))
        }
        if (operation === 'history') {
          return c.json(await repository.history(actor, id!))
        }
        if (operation === 'review') {
          return c.json(
            await repository.reviewHistory(actor, id!, revisionId!),
          )
        }
        let result
        if (operation === 'artifact') {
          result = await repository.getArtifact(actor, id!, revisionId!)
        } else if (operation === 'revision') {
          result = await repository.getRevision(actor, id!, revisionId!)
        } else {
          const key = idempotencyKey(c.req.header('Idempotency-Key'))
          const input = await body(c.req.raw)
          if (operation === 'successor' || operation === 'submit') {
            const field = operation === 'submit'
              ? 'revisionId'
              : 'baseRevisionId'
            if (
              !input || typeof input !== 'object' || Array.isArray(input) ||
              Object.keys(input).length !== 1 || !(field in input)
            ) {
              throw new ModelError('BAD_REQUEST')
            }
            uuid((input as Record<string, unknown>)[field])
          }
          result = operation === 'create'
            ? await repository.createGame(actor, key, input)
            : operation === 'successor'
            ? await repository.createRevision(actor, id!, key, input)
            : operation === 'submit'
            ? await repository.submit(
              actor,
              id!,
              key,
              input,
              c.req.header('If-Match'),
            )
            : await repository.patch(
              actor,
              id!,
              revisionId!,
              key,
              input,
              c.req.header('If-Match'),
            )
        }
        if (result.etag) c.header('ETag', result.etag)
        return c.json(result.result, result.status as 200 | 201 | 202)
      } catch (error) {
        if (
          error instanceof RangeError && error.message === 'ARTIFACT_TOO_LARGE'
        ) {
          return failure(c, 'ARTIFACT_TOO_LARGE', 413)
        }
        if (error instanceof ModelError) {
          return failure(c, error.code, error.code === 'CONFLICT' ? 409 : 400)
        }
        if (error instanceof AuthError && error.code === 'UNAUTHORIZED') {
          return failure(c, 'UNAUTHORIZED', 401)
        }
        if (error instanceof RepositoryError) {
          const statuses = {
            UNAUTHORIZED: 401,
            FORBIDDEN: 403,
            NOT_FOUND: 404,
            INTERNAL: 500,
          } as const
          return failure(c, error.code, statuses[error.code])
        }
        return failure(c, 'INTERNAL', 500)
      }
    })
  }
}
