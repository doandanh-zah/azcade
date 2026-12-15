import type { Context, Hono } from 'hono'
import { AuthError, type createBuilderAuth } from './core.ts'

export interface BuilderRuntime {
  Bindings: { trustedBuilderClientKey?: string }
}
export interface BuilderHttpOptions {
  enabled: boolean
  portalOrigin: string
  auth: Awaited<ReturnType<typeof createBuilderAuth>>
  /** Backed by an atomic durable limiter, shared by all three auth operations. */
  limiter: {
    take(key: string): Promise<{ allowed: boolean; retryAfter: number }>
  }
}
const prefix = '/v1/dev/auth'
const limit = 8192
function failure(
  c: Context<BuilderRuntime>,
  code: string,
  status: 400 | 401 | 403 | 429 | 500 | 503,
) {
  return c.json({ error: { code, message: code } }, status)
}
function configured(
  options?: BuilderHttpOptions,
): options is BuilderHttpOptions {
  if (options?.enabled !== true || !options.auth || !options.limiter?.take) {
    return false
  }
  try {
    const origin = new URL(options.portalOrigin)
    return origin.protocol === 'https:' &&
      origin.origin === options.portalOrigin
  } catch {
    return false
  }
}
async function body(
  request: Request,
  fields: string[],
  empty = false,
): Promise<Record<string, string>> {
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  if (reader) {
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.byteLength
        if (bytes > limit) {
          await reader.cancel()
          throw new Error('body')
        }
        chunks.push(chunk.value)
      }
    } finally {
      reader.releaseLock()
    }
  }
  if (bytes === 0 && empty) return {}
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json'
  ) throw new Error('body')
  const data = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.byteLength
  }
  const value: unknown = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(data),
  )
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('body')
  }
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== fields.length ||
    fields.some((key) => typeof record[key] !== 'string' || !record[key])
  ) throw new Error('body')
  return record as Record<string, string>
}
export function installBuilderRoutes(
  app: Hono<BuilderRuntime>,
  options?: BuilderHttpOptions,
) {
  app.use(`${prefix}/*`, async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('Vary', 'Origin')
    if (!configured(options)) return failure(c, 'PILOT_NOT_ACTIVE', 503)
    const origin = c.req.header('Origin')
    if (origin && origin !== options.portalOrigin) {
      return failure(c, 'FORBIDDEN', 403)
    }
    if (origin) {
      c.header('Access-Control-Allow-Origin', options.portalOrigin)
      c.header('Access-Control-Expose-Headers', 'Retry-After, ETag')
    }
    if (c.req.method === 'OPTIONS') {
      const method = c.req.header('Access-Control-Request-Method')
      const headers =
        c.req.header('Access-Control-Request-Headers')?.split(',').map((s) =>
          s.trim().toLowerCase()
        ) ?? []
      if (
        method !== 'POST' ||
        headers.some((h) => !['authorization', 'content-type'].includes(h))
      ) return failure(c, 'FORBIDDEN', 403)
      c.header('Access-Control-Allow-Methods', 'POST')
      c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      return c.body(null, 204)
    }
    const key = c.env?.trustedBuilderClientKey
    if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) {
      return failure(c, 'PILOT_NOT_ACTIVE', 503)
    }
    try {
      const decision = await options.limiter.take(key)
      if (
        typeof decision.allowed !== 'boolean' ||
        !Number.isInteger(decision.retryAfter) ||
        decision.retryAfter < (decision.allowed ? 0 : 1) ||
        decision.retryAfter > 60
      ) throw new Error('limiter')
      if (!decision.allowed) {
        c.header('Retry-After', String(decision.retryAfter))
        return failure(c, 'RATE_LIMITED', 429)
      }
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
    await next()
  })
  for (const operation of ['challenge', 'verify', 'logout'] as const) {
    app.post(`${prefix}/${operation}`, async (c) => {
      if (!configured(options)) return failure(c, 'PILOT_NOT_ACTIVE', 503)
      let input: Record<string, string>
      try {
        input = await body(
          c.req.raw,
          operation === 'challenge'
            ? ['wallet']
            : operation === 'verify'
            ? ['wallet', 'message', 'signature']
            : [],
          operation === 'logout',
        )
      } catch {
        return failure(c, 'BAD_REQUEST', 400)
      }
      try {
        if (operation === 'challenge') {
          return c.json(await options.auth.challenge(input.wallet))
        }
        if (operation === 'verify') {
          return c.json(
            await options.auth.verify({
              wallet: input.wallet,
              message: input.message,
              signature: input.signature,
            }),
          )
        }
        const authorization = c.req.header('Authorization')
        if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) {
          return failure(c, 'UNAUTHORIZED', 401)
        }
        return c.json(await options.auth.logout(authorization.slice(7)))
      } catch (error) {
        return error instanceof AuthError && error.code === 'UNAUTHORIZED'
          ? failure(c, 'UNAUTHORIZED', 401)
          : failure(c, 'INTERNAL', 500)
      }
    })
  }
}
