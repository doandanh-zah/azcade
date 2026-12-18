import type { Context, MiddlewareHandler } from 'hono'
import { PrivyAuthError, type PrivyTokenVerifier } from './verify.ts'

const BEARER_REGEX = /^Bearer ([^\s]+)$/
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_PREFLIGHT_METHODS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
])
const ALLOWED_PREFLIGHT_HEADERS = new Set([
  'authorization',
  'content-type',
  'if-match',
])

export interface PrivyBuilderIdentity {
  privyUserId: string
  builderIdentityId: string
  authMethod: 'privy'
}

export interface PrivyBuilderVariables {
  privyUserId: string
  builderIdentityId: string
  authMethod: 'privy'
  privyBuilder: PrivyBuilderIdentity
}

export interface PrivyBuilderEnv {
  Variables: PrivyBuilderVariables
}

export interface PrivyBuilderMiddlewareOptions {
  /** Must be explicitly true to activate Web Builder Portal Privy auth. */
  enabled: boolean
  /** Exact HTTPS origin of the Web Builder Portal (e.g. https://studio.azcade.io). */
  portalOrigin: string
  /** Verifier created via createPrivyVerifier(...). */
  verifier: PrivyTokenVerifier
  /** Resolves a verified did:privy:... subject to a stable azcade_builder.identities UUID. */
  resolveIdentity(privyUserId: string): Promise<string>
}

function failure(
  c: Context,
  code: string,
  status: 401 | 403 | 500 | 503,
) {
  return c.json({ error: { code, message: code } }, status)
}

function isValidHttpsOrigin(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && parsed.origin === value
  } catch {
    return false
  }
}

function isConfigured(
  options?: PrivyBuilderMiddlewareOptions,
): options is PrivyBuilderMiddlewareOptions {
  return (
    options?.enabled === true &&
    isValidHttpsOrigin(options.portalOrigin) &&
    typeof options.verifier?.verify === 'function' &&
    typeof options.resolveIdentity === 'function'
  )
}

/**
 * Hono authentication middleware exclusively for the Web Builder Portal.
 * Verifies Privy ES256 access tokens, enforces exact portal CORS origin, and
 * resolves the builder's Postgres identity UUID. Never accepts player or admin tokens.
 */
export function createPrivyBuilderMiddleware(
  options?: PrivyBuilderMiddlewareOptions,
): MiddlewareHandler<PrivyBuilderEnv> {
  return async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('Vary', 'Origin')

    if (!isConfigured(options)) {
      return failure(c, 'PRIVY_AUTH_DISABLED', 503)
    }

    const origin = c.req.header('Origin')
    if (origin !== undefined) {
      if (origin !== options.portalOrigin) {
        return failure(c, 'FORBIDDEN', 403)
      }
      c.header('Access-Control-Allow-Origin', options.portalOrigin)
    }

    if (c.req.method === 'OPTIONS') {
      if (!origin) {
        return failure(c, 'FORBIDDEN', 403)
      }
      const reqMethod = c.req.header('Access-Control-Request-Method')
      const reqHeaders = c.req
        .header('Access-Control-Request-Headers')
        ?.split(',')
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length > 0) ?? []

      if (
        !reqMethod ||
        !ALLOWED_PREFLIGHT_METHODS.has(reqMethod) ||
        reqHeaders.some((h) => !ALLOWED_PREFLIGHT_HEADERS.has(h))
      ) {
        return failure(c, 'FORBIDDEN', 403)
      }

      c.header(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, PATCH, DELETE',
      )
      c.header(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, If-Match',
      )
      return c.body(null, 204)
    }

    const authorization = c.req.header('Authorization')
    const match = authorization ? BEARER_REGEX.exec(authorization) : null
    if (!match) {
      return failure(c, 'UNAUTHORIZED', 401)
    }

    let privyUserId: string
    try {
      const claims = await options.verifier.verify(match[1])
      privyUserId = claims.sub
    } catch (error) {
      if (error instanceof PrivyAuthError) {
        if (error.code === 'SERVICE_UNAVAILABLE') {
          return failure(c, 'AUTH_UNAVAILABLE', 503)
        }
        return failure(c, 'UNAUTHORIZED', 401)
      }
      return failure(c, 'UNAUTHORIZED', 401)
    }

    let builderIdentityId: string
    try {
      const resolved = await options.resolveIdentity(privyUserId)
      if (typeof resolved !== 'string' || !UUID_REGEX.test(resolved)) {
        return failure(c, 'INTERNAL', 500)
      }
      builderIdentityId = resolved
    } catch (error) {
      if (
        error instanceof PrivyAuthError && error.code === 'SERVICE_UNAVAILABLE'
      ) {
        return failure(c, 'AUTH_UNAVAILABLE', 503)
      }
      return failure(c, 'INTERNAL', 500)
    }

    const identity: PrivyBuilderIdentity = {
      privyUserId,
      builderIdentityId,
      authMethod: 'privy',
    }
    c.set('privyUserId', identity.privyUserId)
    c.set('builderIdentityId', identity.builderIdentityId)
    c.set('authMethod', identity.authMethod)
    c.set('privyBuilder', identity)

    await next()
  }
}
