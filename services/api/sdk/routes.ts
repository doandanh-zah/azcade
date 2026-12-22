import type { Context, Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'
import {
  type HandoffPurpose,
  type RoundOutcome,
  type SdkGameInfo,
  type SdkRepository,
  SdkRepositoryError,
} from './postgres.ts'

const ENCODER = new TextEncoder()
const DECODER = new TextDecoder('utf-8', { fatal: true })
const JWT_HEADER = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
const SDK_TOKEN_AUD = 'azcade-sdk'
const SDK_TOKEN_ISS = 'azcade-api'
const MAX_REQUEST_BODY_BYTES = 16_384
const MAX_JSON_BLOB_BYTES = 4_096
const DEFAULT_HANDOFF_TTL_SECONDS = 120
const DEFAULT_SDK_TOKEN_TTL_SECONDS = 3_600
const DEFAULT_DEEP_LINK_BASE_URI = 'azcade://handoff'

const HEX_64_PATTERN = /^[0-9a-f]{64}$/
const HEX_32_PATTERN = /^[0-9a-f]{32}$/
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const BASE58_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const INT32_MAX = 2_147_483_647

export interface VerifiedPlayerIdentity {
  registrationVersion?: number
  wallet: string
  sgtMint: string | null
}

export interface SdkTokenClaims {
  registrationVersion?: number
  wallet: string
  sgtMint: string | null
  gameId: string
  iat: number
  exp: number
  jti: string
  iss: string
  aud: string
}

export interface SdkHttpOptions {
  nativeLoginEnabled?: boolean
  enabled: boolean
  repository?: SdkRepository
  sdkTokenSecret?: string
  verifyPlayerToken?: (token: string) => Promise<VerifiedPlayerIdentity>
  deepLinkBaseUri?: string
  handoffTtlSeconds?: number
  sdkTokenTtlSeconds?: number
  now?: () => number
}

type ActiveSdkHttpOptions = {
  nativeLoginEnabled?: boolean
  enabled: true
  repository: SdkRepository
  sdkTokenSecret: string
  verifyPlayerToken: (token: string) => Promise<VerifiedPlayerIdentity>
  deepLinkBaseUri?: string
  handoffTtlSeconds?: number
  sdkTokenTtlSeconds?: number
  now?: () => number
}

type ErrorStatus = 409 | 400 | 401 | 403 | 404 | 413 | 422 | 429 | 500 | 503

function randomHex(byteLength: number): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(byteLength)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}

function base64UrlEncode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null
  try {
    const bytes = Uint8Array.from(
      atob(value.replaceAll('-', '+').replaceAll('_', '/')),
      (char) => char.charCodeAt(0),
    )
    if (base64UrlEncode(bytes) !== value) return null
    return bytes
  } catch {
    return null
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    'raw',
    ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export async function issueSdkToken(
  secret: string,
  identity: {
    wallet: string
    sgtMint: string | null
    gameId: string
    registrationVersion?: number
  },
  nowMs: number,
  ttlSeconds = DEFAULT_SDK_TOKEN_TTL_SECONDS,
): Promise<string> {
  const key = await importHmacKey(secret)
  const iat = Math.floor(nowMs / 1000)
  const claims: SdkTokenClaims = {
    ...(identity.registrationVersion === undefined
      ? {}
      : { registrationVersion: identity.registrationVersion }),
    wallet: identity.wallet,
    sgtMint: identity.sgtMint,
    gameId: identity.gameId,
    iat,
    exp: iat + ttlSeconds,
    jti: randomHex(16),
    iss: SDK_TOKEN_ISS,
    aud: SDK_TOKEN_AUD,
  }
  const payload = base64UrlEncode(ENCODER.encode(JSON.stringify(claims)))
  const unsigned = `${JWT_HEADER}.${payload}`
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    ENCODER.encode(unsigned),
  )
  return `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`
}

export async function verifySdkToken(
  secret: string,
  token: string,
  nowMs: number,
): Promise<SdkTokenClaims | null> {
  if (typeof token !== 'string' || token.length > 4096) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== JWT_HEADER) return null
  const signatureBytes = base64UrlDecode(parts[2])
  if (!signatureBytes || signatureBytes.length !== 32) return null

  const key = await importHmacKey(secret)
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    signatureBytes,
    ENCODER.encode(`${parts[0]}.${parts[1]}`),
  )
  if (!valid) return null

  const payloadBytes = base64UrlDecode(parts[1])
  if (!payloadBytes) return null

  let claims: SdkTokenClaims
  try {
    claims = JSON.parse(DECODER.decode(payloadBytes)) as SdkTokenClaims
  } catch {
    return null
  }
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) {
    return null
  }
  if (
    Object.keys(claims).sort().join(',') !==
      (Object.hasOwn(claims, 'registrationVersion')
        ? 'aud,exp,gameId,iat,iss,jti,registrationVersion,sgtMint,wallet'
        : 'aud,exp,gameId,iat,iss,jti,sgtMint,wallet')
  ) {
    return null
  }
  const nowSec = Math.floor(nowMs / 1000)
  if (
    (Object.hasOwn(claims, 'registrationVersion') &&
      (!Number.isSafeInteger(claims.registrationVersion) ||
        claims.registrationVersion! <= 0)) ||
    claims.iss !== SDK_TOKEN_ISS ||
    claims.aud !== SDK_TOKEN_AUD ||
    typeof claims.wallet !== 'string' ||
    !BASE58_PATTERN.test(claims.wallet) ||
    (claims.sgtMint !== null &&
      (typeof claims.sgtMint !== 'string' ||
        !BASE58_PATTERN.test(claims.sgtMint))) ||
    typeof claims.gameId !== 'string' ||
    !UUID_PATTERN.test(claims.gameId) ||
    typeof claims.jti !== 'string' ||
    !HEX_32_PATTERN.test(claims.jti) ||
    !Number.isSafeInteger(claims.iat) ||
    !Number.isSafeInteger(claims.exp) ||
    claims.iat > nowSec ||
    claims.exp <= nowSec
  ) {
    return null
  }
  return claims
}

function isConfigured(
  options?: SdkHttpOptions,
): options is ActiveSdkHttpOptions {
  if (
    options?.enabled !== true ||
    !options.repository ||
    typeof options.verifyPlayerToken !== 'function' ||
    typeof options.sdkTokenSecret !== 'string' ||
    ENCODER.encode(options.sdkTokenSecret).byteLength < 32
  ) {
    return false
  }
  const handoffTtl = options.handoffTtlSeconds ?? DEFAULT_HANDOFF_TTL_SECONDS
  if (!Number.isInteger(handoffTtl) || handoffTtl < 1 || handoffTtl > 600) {
    return false
  }
  const sdkTtl = options.sdkTokenTtlSeconds ?? DEFAULT_SDK_TOKEN_TTL_SECONDS
  if (!Number.isInteger(sdkTtl) || sdkTtl < 60 || sdkTtl > 86_400) {
    return false
  }
  return true
}

function failure(
  c: Context<BuilderRuntime>,
  code: string,
  message: string,
  status: ErrorStatus,
  extra?: Record<string, unknown>,
) {
  return c.json({ error: { code, message }, ...(extra ?? {}) }, status)
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization')
  if (!header || !/^Bearer [^\s]+$/.test(header)) return null
  return header.slice(7)
}

async function readJsonObject(
  request: Request,
  options: { allowEmpty?: boolean } = {},
): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  if (reader) {
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > MAX_REQUEST_BODY_BYTES) {
          await reader.cancel()
          throw new RangeError('PAYLOAD_TOO_LARGE')
        }
        chunks.push(chunk.value)
      }
    } finally {
      reader.releaseLock()
    }
  }
  if (size === 0) {
    if (options.allowEmpty) return {}
    throw new TypeError('BAD_REQUEST')
  }
  const contentType = request.headers.get('content-type')?.split(';')[0]
    .trim().toLowerCase()
  if (contentType !== 'application/json') {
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
    parsed = JSON.parse(DECODER.decode(bytes))
  } catch {
    throw new TypeError('BAD_REQUEST')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('BAD_REQUEST')
  }
  return parsed as Record<string, unknown>
}

function utf8JsonByteLength(value: unknown): number {
  return ENCODER.encode(JSON.stringify(value)).byteLength
}

function buildDeepLinkUri(
  baseUri: string,
  code: string,
  gameSlug: string,
  purpose: HandoffPurpose,
): string {
  const separator = baseUri.includes('?') ? '&' : '?'
  return `${baseUri}${separator}code=${encodeURIComponent(code)}&game=${
    encodeURIComponent(gameSlug)
  }&purpose=${encodeURIComponent(purpose)}`
}

async function authenticateSdkOrPlayer(
  options: ActiveSdkHttpOptions,
  request: Request,
  game: Pick<SdkGameInfo, 'id'>,
  nowMs: number,
): Promise<
  | { ok: true; identity: VerifiedPlayerIdentity }
  | { ok: false; status: 401 | 403 | 500 | 503; code: string; message: string }
> {
  const token = extractBearerToken(request)
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Unauthorized',
    }
  }

  const sdkClaims = await verifySdkToken(options.sdkTokenSecret, token, nowMs)
  if (sdkClaims) {
    if (sdkClaims.gameId !== game.id) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        message: 'SDK token is bound to a different game',
      }
    }
    if (sdkClaims.registrationVersion !== undefined) {
      if (
        !options.nativeLoginEnabled ||
        !options.repository.getAndroidRegistration
      ) {
        return {
          ok: false,
          status: 503,
          code: 'SDK_NOT_CONFIGURED',
          message: 'Native login is not configured',
        }
      }
      try {
        if (
          !await options.repository.getAndroidRegistration(
            sdkClaims.gameId,
            sdkClaims.registrationVersion,
          )
        ) throw new SdkRepositoryError('LOGIN_REGISTRATION_CHANGED')
      } catch (error) {
        return {
          ok: false,
          status: error instanceof SdkRepositoryError &&
              error.code === 'LOGIN_REGISTRATION_CHANGED'
            ? 401
            : 500,
          code: error instanceof SdkRepositoryError &&
              error.code === 'LOGIN_REGISTRATION_CHANGED'
            ? 'UNAUTHORIZED'
            : 'INTERNAL',
          message: 'Native registration unavailable',
        }
      }
    }
    return {
      ok: true,
      identity: {
        registrationVersion: sdkClaims.registrationVersion,
        wallet: sdkClaims.wallet,
        sgtMint: sdkClaims.sgtMint,
      },
    }
  }

  // A token claiming the SDK audience never receives a second Player-auth attempt.
  try {
    const part = base64UrlDecode(token.split('.')[1] ?? '')
    if (part && JSON.parse(DECODER.decode(part))?.aud === SDK_TOKEN_AUD) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Unauthorized',
      }
    }
  } catch { /* Malformed tokens still face normal Player verification. */ }
  try {
    const player = await options.verifyPlayerToken(token)
    return { ok: true, identity: player }
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Unauthorized',
    }
  }
}

export function installSdkRoutes(
  app: Hono<BuilderRuntime>,
  options?: SdkHttpOptions,
) {
  const clock = () => (options?.now ? options.now() : Date.now())

  app.get('/v1/sdk/android-registration/:gameId', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (
      !isConfigured(options) || !options.nativeLoginEnabled ||
      !options.repository.getAndroidRegistration
    ) {
      return failure(
        c,
        'SDK_NOT_CONFIGURED',
        'Native login is not configured',
        503,
      )
    }
    const gameId = c.req.param('gameId')
    if (!UUID_PATTERN.test(gameId) || new URL(c.req.url).search) {
      return failure(c, 'BAD_REQUEST', 'Invalid registration request', 400)
    }
    const token = extractBearerToken(c.req.raw)
    if (!token) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    try {
      const claims = await verifySdkToken(
        options.sdkTokenSecret,
        token,
        clock(),
      )
      if (claims) {
        if (claims.registrationVersion !== undefined) {
          if (
            !await options.repository.getAndroidRegistration(
              claims.gameId,
              claims.registrationVersion,
            )
          ) throw new SdkRepositoryError('LOGIN_REGISTRATION_CHANGED')
        }
        if (
          claims.gameId !== gameId ||
          !(await options.repository.resolveGameByKey(
            c.req.header('X-Game-Key') ?? '',
          )) ||
          (await options.repository.resolveGameByKey(
              c.req.header('X-Game-Key') ?? '',
            ))?.id !== gameId
        ) return failure(c, 'FORBIDDEN', 'Game mismatch', 403)
      } else {
        const part = base64UrlDecode(token.split('.')[1] ?? '')
        let sdkAudience = false
        try {
          sdkAudience = !!part &&
            JSON.parse(DECODER.decode(part))?.aud === SDK_TOKEN_AUD
        } catch {
          return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
        }
        if (sdkAudience) {
          return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
        }
        try {
          await options.verifyPlayerToken(token)
        } catch {
          return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
        }
      }
      const record = await options.repository.getAndroidRegistration(
        gameId,
        claims?.registrationVersion,
      )
      return record
        ? c.json(record, 200)
        : failure(c, 'NOT_FOUND', 'Registration not found', 404)
    } catch (error) {
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.post('/v1/handoff/create', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!isConfigured(options)) {
      return failure(c, 'SDK_NOT_CONFIGURED', 'SDK is not configured', 503)
    }

    const token = extractBearerToken(c.req.raw)
    if (!token) {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }

    let player: VerifiedPlayerIdentity
    try {
      player = await options.verifyPlayerToken(token)
    } catch {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw)
    } catch (error) {
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 'Request body too large', 413)
      }
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    let registrationVersion: number | undefined
    if (Object.hasOwn(body, 'androidLogin')) {
      if (
        !options.nativeLoginEnabled ||
        !options.repository.getAndroidRegistration
      ) {
        return failure(
          c,
          'SDK_NOT_CONFIGURED',
          'Native login is not configured',
          503,
        )
      }
      const n = body.androidLogin as Record<string, unknown> | null
      const payload = body.payload as Record<string, unknown> | null
      if (
        !n || typeof n !== 'object' || Array.isArray(n) ||
        Object.keys(n).sort().join(',') !==
          'protocolVersion,registrationVersion' ||
        n.protocolVersion !== 1 ||
        !Number.isSafeInteger(n.registrationVersion) ||
        (n.registrationVersion as number) <= 0 || body.purpose !== 'auth' ||
        !payload || typeof payload !== 'object' ||
        typeof payload.loginState !== 'string' ||
        !HEX_64_PATTERN.test(payload.loginState) ||
        (body.gameId === undefined) === (body.gameSlug === undefined)
      ) return failure(c, 'BAD_REQUEST', 'Invalid androidLogin', 400)
      registrationVersion = n.registrationVersion as number
    }
    const allowedKeys = new Set([
      'gameSlug',
      'gameId',
      'purpose',
      'payload',
      'androidLogin',
    ])
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return failure(c, 'BAD_REQUEST', 'Unexpected field in request body', 400)
    }

    const purpose = body.purpose
    if (purpose !== 'auth' && purpose !== 'checkout') {
      return failure(c, 'BAD_REQUEST', 'Invalid handoff purpose', 400)
    }

    const gameSlug = body.gameSlug
    const gameId = body.gameId
    if (gameSlug === undefined && gameId === undefined) {
      return failure(c, 'BAD_REQUEST', 'gameSlug or gameId is required', 400)
    }
    if (
      gameSlug !== undefined &&
      (typeof gameSlug !== 'string' || !SLUG_PATTERN.test(gameSlug))
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid gameSlug', 400)
    }
    if (
      gameId !== undefined &&
      (typeof gameId !== 'string' || !UUID_PATTERN.test(gameId))
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid gameId', 400)
    }

    let payload: Record<string, unknown> = {}
    if (body.payload !== undefined) {
      if (
        !body.payload || typeof body.payload !== 'object' ||
        Array.isArray(body.payload)
      ) {
        return failure(
          c,
          'BAD_REQUEST',
          'payload must be a JSON object',
          400,
        )
      }
      if (utf8JsonByteLength(body.payload) > MAX_JSON_BLOB_BYTES) {
        return failure(
          c,
          'BAD_REQUEST',
          'payload exceeds 4096 bytes',
          400,
        )
      }
      payload = body.payload as Record<string, unknown>
    }

    let game: SdkGameInfo | null
    try {
      game = await options.repository.resolveGameByIdOrSlug({
        gameId: gameId as string | undefined,
        gameSlug: gameSlug as string | undefined,
      })
    } catch {
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
    if (!game) {
      return registrationVersion === undefined
        ? failure(c, 'NOT_FOUND', 'Game not found', 404)
        : failure(c, 'LOGIN_REGISTRATION_CHANGED', 'Registration changed', 409)
    }

    const code = randomHex(32)
    const ttlSeconds = options.handoffTtlSeconds ?? DEFAULT_HANDOFF_TTL_SECONDS
    try {
      const handoff = await options.repository.createHandoff({
        registrationVersion,
        code,
        purpose,
        gameId: game.id,
        wallet: player.wallet,
        sgtMint: player.sgtMint,
        payload,
        ttlSeconds,
      })
      const baseUri = options.deepLinkBaseUri ?? DEFAULT_DEEP_LINK_BASE_URI
      return c.json(
        {
          code: handoff.code,
          deepLinkUri: buildDeepLinkUri(
            baseUri,
            handoff.code,
            game.slug,
            handoff.purpose,
          ),
          expiresAt: handoff.expiresAt,
        },
        201,
      )
    } catch (error) {
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, error.code, 'Registration changed', 409)
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.post('/v1/handoff/exchange', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!isConfigured(options)) {
      return failure(c, 'SDK_NOT_CONFIGURED', 'SDK is not configured', 503)
    }

    const gameKey = c.req.header('X-Game-Key')?.trim()
    if (!gameKey) {
      return failure(c, 'UNAUTHORIZED', 'Missing X-Game-Key header', 401)
    }

    let game: SdkGameInfo | null
    try {
      game = await (options.repository.resolveExchangeGameByKey?.(gameKey) ??
        options.repository.resolveGameByKey(gameKey))
    } catch (error) {
      if (error instanceof SdkRepositoryError && error.code === 'FORBIDDEN') {
        return failure(c, 'FORBIDDEN', 'Unapproved game key', 403)
      }
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'SDK_NOT_CONFIGURED'
      ) return failure(c, error.code, 'Native login is not configured', 503)
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
    if (!game) {
      return failure(c, 'FORBIDDEN', 'Unapproved game key', 403)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw)
    } catch (error) {
      if (error instanceof SdkRepositoryError && error.code === 'FORBIDDEN') {
        return failure(c, 'FORBIDDEN', 'Unapproved game key', 403)
      }
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 'Request body too large', 413)
      }
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    const keys = Object.keys(body)
    if (
      keys.length !== 1 || keys[0] !== 'code' ||
      typeof body.code !== 'string' || !HEX_64_PATTERN.test(body.code)
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid handoff code', 400)
    }

    try {
      const handoff = await options.repository.exchangeHandoff(
        body.code,
        game.id,
        options.nativeLoginEnabled === true,
      )
      if (!handoff) {
        return failure(
          c,
          'UNAUTHORIZED',
          'Invalid or expired handoff code',
          401,
        )
      }
      const sdkToken = await issueSdkToken(
        options.sdkTokenSecret,
        {
          registrationVersion: handoff.registrationVersion,
          wallet: handoff.wallet,
          sgtMint: handoff.sgtMint,
          gameId: game.id,
        },
        clock(),
        options.sdkTokenTtlSeconds ?? DEFAULT_SDK_TOKEN_TTL_SECONDS,
      )
      return c.json(
        {
          ...(handoff.registrationVersion === undefined ? {} : {
            androidLogin: {
              protocolVersion: 1,
              registrationVersion: handoff.registrationVersion,
            },
          }),
          purpose: handoff.purpose,
          wallet: handoff.wallet,
          sgtMint: handoff.sgtMint,
          seekerVerified: handoff.sgtMint !== null,
          payload: handoff.payload,
          sdkToken,
        },
        200,
      )
    } catch (error) {
      if (error instanceof SdkRepositoryError && error.code === 'FORBIDDEN') {
        return failure(c, 'FORBIDDEN', 'Unapproved game key', 403)
      }
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'SDK_NOT_CONFIGURED'
      ) return failure(c, error.code, 'Native login is not configured', 503)
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.post('/v1/sdk/rounds/start', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!isConfigured(options)) {
      return failure(c, 'SDK_NOT_CONFIGURED', 'SDK is not configured', 503)
    }

    // Validate native authority before a publication lookup can hide invalidation.
    const bearer = extractBearerToken(c.req.raw)
    const nativeClaims = bearer
      ? await verifySdkToken(options.sdkTokenSecret, bearer, clock())
      : null
    if (nativeClaims?.registrationVersion !== undefined) {
      const guard = await authenticateSdkOrPlayer(options, c.req.raw, {
        id: nativeClaims.gameId,
      }, clock())
      if (!guard.ok) return failure(c, guard.code, guard.message, guard.status)
    }
    const gameKey = c.req.header('X-Game-Key')?.trim()
    if (!gameKey) {
      return failure(c, 'UNAUTHORIZED', 'Missing X-Game-Key header', 401)
    }

    let game: SdkGameInfo | null
    try {
      game = await options.repository.resolveGameByKey(gameKey)
    } catch {
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
    if (!game) {
      return failure(c, 'FORBIDDEN', 'Unapproved game key', 403)
    }

    const authResult = await authenticateSdkOrPlayer(
      options,
      c.req.raw,
      game,
      clock(),
    )
    if (!authResult.ok) {
      return failure(c, authResult.code, authResult.message, authResult.status)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw, { allowEmpty: true })
    } catch (error) {
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 'Request body too large', 413)
      }
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    const bodyKeys = Object.keys(body)
    if (bodyKeys.some((key) => key !== 'gameId')) {
      return failure(c, 'BAD_REQUEST', 'Unexpected field in request body', 400)
    }
    if (
      body.gameId !== undefined &&
      body.gameId !== game.id &&
      body.gameId !== game.slug
    ) {
      return failure(c, 'FORBIDDEN', 'gameId does not match X-Game-Key', 403)
    }

    const nonce = randomHex(16)
    try {
      const started = await options.repository.startRound({
        registrationVersion: authResult.identity.registrationVersion,
        gameId: game.id,
        wallet: authResult.identity.wallet,
        sgtMint: authResult.identity.sgtMint,
        nonce,
        maxPerHour: game.maxRoundsPerHour,
      })
      return c.json(
        {
          sessionId: started.roundId,
          gameId: started.gameId,
          startedAt: started.startedAt,
          expiresAt: started.expiresAt,
          nonce: started.nonce,
        },
        201,
      )
    } catch (error) {
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      if (
        error instanceof SdkRepositoryError && error.code === 'RATE_LIMITED'
      ) {
        return failure(c, 'RATE_LIMITED', 'Too many rounds started', 429)
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.post('/v1/sdk/rounds/submit', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!isConfigured(options)) {
      return failure(c, 'SDK_NOT_CONFIGURED', 'SDK is not configured', 503)
    }

    // Validate native authority before a publication lookup can hide invalidation.
    const bearer = extractBearerToken(c.req.raw)
    const nativeClaims = bearer
      ? await verifySdkToken(options.sdkTokenSecret, bearer, clock())
      : null
    if (nativeClaims?.registrationVersion !== undefined) {
      const guard = await authenticateSdkOrPlayer(options, c.req.raw, {
        id: nativeClaims.gameId,
      }, clock())
      if (!guard.ok) return failure(c, guard.code, guard.message, guard.status)
    }
    const gameKey = c.req.header('X-Game-Key')?.trim()
    if (!gameKey) {
      return failure(c, 'UNAUTHORIZED', 'Missing X-Game-Key header', 401)
    }

    let game: SdkGameInfo | null
    try {
      game = await options.repository.resolveGameByKey(gameKey)
    } catch {
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
    if (!game) {
      return failure(c, 'FORBIDDEN', 'Unapproved game key', 403)
    }

    const authResult = await authenticateSdkOrPlayer(
      options,
      c.req.raw,
      game,
      clock(),
    )
    if (!authResult.ok) {
      return failure(c, authResult.code, authResult.message, authResult.status)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw)
    } catch (error) {
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 'Request body too large', 413)
      }
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    const requiredKeys = [
      'sessionId',
      'nonce',
      'outcome',
      'score',
      'durationMs',
      'evidence',
    ]
    if (
      Object.keys(body).length !== requiredKeys.length ||
      requiredKeys.some((key) => !Object.hasOwn(body, key))
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid round submission fields', 400)
    }

    const sessionId = body.sessionId
    const nonce = body.nonce
    const outcome = body.outcome
    const score = body.score
    const durationMs = body.durationMs
    const evidence = body.evidence

    if (typeof sessionId !== 'string' || !UUID_PATTERN.test(sessionId)) {
      return failure(c, 'BAD_REQUEST', 'Invalid sessionId', 400)
    }
    if (typeof nonce !== 'string' || !HEX_32_PATTERN.test(nonce)) {
      return failure(c, 'BAD_REQUEST', 'Invalid nonce', 400)
    }
    if (outcome !== 'win' && outcome !== 'loss' && outcome !== 'complete') {
      return failure(c, 'BAD_REQUEST', 'Invalid outcome', 400)
    }
    if (
      typeof score !== 'number' || !Number.isSafeInteger(score) || score < 0
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid score', 400)
    }
    if (
      typeof durationMs !== 'number' ||
      !Number.isSafeInteger(durationMs) ||
      durationMs < 0 ||
      durationMs > INT32_MAX
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid durationMs', 400)
    }
    if (evidence !== null) {
      if (utf8JsonByteLength(evidence) > MAX_JSON_BLOB_BYTES) {
        return failure(
          c,
          'BAD_REQUEST',
          'Evidence exceeds 4096 bytes',
          400,
        )
      }
    }

    try {
      const result = await options.repository.submitRound({
        roundId: sessionId,
        registrationVersion: authResult.identity.registrationVersion,
        gameId: game.id,
        wallet: authResult.identity.wallet,
        nonce,
        outcome: outcome as RoundOutcome,
        score,
        durationMs,
        evidence,
        minDurationMs: game.minDurationMs,
        azcReward: game.azcPerRound,
        dailyCap: game.dailyCap,
      })

      if (result.status === 'rejected') {
        return failure(
          c,
          'SESSION_REJECTED',
          'Round submission rejected',
          422,
          { sessionId: result.roundId },
        )
      }

      if (result.status === 'capReached') {
        return failure(
          c,
          'AZC_CAP_REACHED',
          'Daily $AZC cap reached',
          429,
          {
            sessionId: result.roundId,
            azc: {
              balance: result.balance,
              earnedToday: result.earnedToday,
              dailyCap: result.dailyCap,
            },
          },
        )
      }

      return c.json(
        {
          status: 'confirmed',
          sessionId: result.roundId,
          grant: {
            requested: result.azcRequested,
            awarded: result.azcAwarded,
            capReached: result.capReached,
            seekerVerified: result.seekerVerified,
            azc: {
              balance: result.balance,
              earnedToday: result.earnedToday,
              dailyCap: result.dailyCap,
            },
          },
        },
        200,
      )
    } catch (error) {
      if (
        error instanceof SdkRepositoryError &&
        error.code === 'LOGIN_REGISTRATION_CHANGED'
      ) return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
      if (error instanceof SdkRepositoryError) {
        if (error.code === 'ROUND_NOT_FOUND') {
          return failure(c, 'NOT_FOUND', 'Round not found', 404)
        }
        if (error.code === 'CONFLICT') {
          return failure(
            c,
            'SESSION_REJECTED',
            'Conflicting round replay',
            422,
            { sessionId },
          )
        }
        if (error.code === 'EVIDENCE_TOO_LARGE') {
          return failure(
            c,
            'BAD_REQUEST',
            'Evidence exceeds 4096 bytes',
            400,
          )
        }
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })
}
