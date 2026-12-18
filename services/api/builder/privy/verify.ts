const PRIVY_ISSUER = 'privy.io'
const PRIVY_JWKS_ORIGIN = 'https://auth.privy.io'
const PRIVY_SUB_REGEX = /^did:privy:[a-zA-Z0-9_-]{8,128}$/
const PRIVY_APP_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/
const BASE64URL_SEGMENT_REGEX = /^[A-Za-z0-9_-]+$/
const MAX_TOKEN_BYTES = 8192
const MAX_JWKS_KEYS = 32
const DEFAULT_CLOCK_SKEW_SEC = 30
const DEFAULT_JWKS_TTL_MS = 5 * 60 * 1000
const DEFAULT_MIN_REFRESH_INTERVAL_MS = 10 * 1000
const DEFAULT_FETCH_TIMEOUT_MS = 5 * 1000
const ES256_SIGNATURE_BYTES = 64

export type PrivyAuthErrorCode = 'UNAUTHORIZED' | 'SERVICE_UNAVAILABLE'

export class PrivyAuthError extends Error {
  constructor(
    readonly code: PrivyAuthErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PrivyAuthError'
  }
}

export interface VerifiedPrivyToken {
  sub: string
  iss: string
  aud: string
  iat: number
  exp: number
  nbf?: number
  sid?: string
}

export interface PrivyVerifierOptions {
  appId: string
  /** Optional pinned static ECDSA P-256 public key (SPKI PEM or JWK JSON string / object). */
  verificationKey?: string | JsonWebKey
  /** Injectable fetch implementation for JWKS retrieval. */
  fetch?: typeof globalThis.fetch
  /** Injectable wall-clock in milliseconds. */
  now?: () => number
  /** Allowed clock skew in seconds for nbf and iat checks (default 30, max 300). */
  clockSkewSec?: number
  /** JWKS cache TTL in milliseconds (default 5 minutes). */
  jwksTtlMs?: number
  /** Minimum interval between unknown-kid JWKS refreshes in milliseconds (default 10s). */
  minRefreshIntervalMs?: number
  /** Fetch timeout in milliseconds (default 5s). */
  fetchTimeoutMs?: number
}

export interface PrivyTokenVerifier {
  verify(token: string): Promise<VerifiedPrivyToken>
}

interface KeyEntry {
  kid?: string
  key: CryptoKey
}

interface ParsedJwtHeader {
  alg: string
  typ?: string
  kid?: string
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function decodeBase64(input: string): Uint8Array<ArrayBuffer> {
  const binary = atob(input)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function decodeBase64Url(segment: string): Uint8Array<ArrayBuffer> {
  if (
    !segment || !BASE64URL_SEGMENT_REGEX.test(segment) ||
    segment.length % 4 === 1
  ) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid base64url segment')
  }
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padding = (4 - (normalized.length % 4)) % 4
  try {
    return decodeBase64(normalized + '='.repeat(padding))
  } catch {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid base64url encoding')
  }
}

function parseJsonObject(bytes: Uint8Array): Record<string, unknown> {
  let parsed: unknown
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    parsed = JSON.parse(text)
  } catch {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid JWT JSON')
  }
  if (!isPlainObject(parsed)) {
    throw new PrivyAuthError('UNAUTHORIZED', 'JWT segment must be an object')
  }
  return parsed
}

function parseHeader(bytes: Uint8Array): ParsedJwtHeader {
  const obj = parseJsonObject(bytes)
  if (obj.alg !== 'ES256') {
    throw new PrivyAuthError('UNAUTHORIZED', 'Unsupported JWT algorithm')
  }
  if (obj.typ !== undefined && obj.typ !== 'JWT') {
    throw new PrivyAuthError('UNAUTHORIZED', 'Unsupported JWT type')
  }
  if (obj.crit !== undefined) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Unsupported critical JWT header')
  }
  if (obj.kid !== undefined) {
    if (
      typeof obj.kid !== 'string' || obj.kid.length === 0 ||
      obj.kid.length > 256
    ) {
      throw new PrivyAuthError('UNAUTHORIZED', 'Invalid JWT kid header')
    }
  }
  return {
    alg: 'ES256',
    typ: typeof obj.typ === 'string' ? obj.typ : undefined,
    kid: typeof obj.kid === 'string' ? obj.kid : undefined,
  }
}

function parseClaims(
  bytes: Uint8Array,
  appId: string,
  nowSec: number,
  clockSkewSec: number,
): VerifiedPrivyToken {
  const obj = parseJsonObject(bytes)
  if (obj.iss !== PRIVY_ISSUER) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid JWT issuer')
  }
  if (obj.aud !== appId) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid JWT audience')
  }
  if (typeof obj.sub !== 'string' || !PRIVY_SUB_REGEX.test(obj.sub)) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid Privy subject')
  }
  if (typeof obj.exp !== 'number' || !Number.isFinite(obj.exp)) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Missing or invalid exp claim')
  }
  if (obj.exp <= nowSec) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Token expired')
  }
  if (typeof obj.iat !== 'number' || !Number.isFinite(obj.iat)) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Missing or invalid iat claim')
  }
  if (obj.iat > nowSec + clockSkewSec) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Token issued in the future')
  }
  if (obj.exp <= obj.iat) {
    throw new PrivyAuthError('UNAUTHORIZED', 'Invalid token lifetime')
  }
  let nbf: number | undefined
  if (obj.nbf !== undefined) {
    if (typeof obj.nbf !== 'number' || !Number.isFinite(obj.nbf)) {
      throw new PrivyAuthError('UNAUTHORIZED', 'Invalid nbf claim')
    }
    if (obj.nbf > nowSec + clockSkewSec) {
      throw new PrivyAuthError('UNAUTHORIZED', 'Token not yet valid')
    }
    nbf = obj.nbf
  }
  let sid: string | undefined
  if (obj.sid !== undefined) {
    if (typeof obj.sid !== 'string' || obj.sid.length === 0) {
      throw new PrivyAuthError('UNAUTHORIZED', 'Invalid sid claim')
    }
    sid = obj.sid
  }
  return {
    sub: obj.sub,
    iss: obj.iss,
    aud: obj.aud,
    iat: obj.iat,
    exp: obj.exp,
    nbf,
    sid,
  }
}

async function importEcPublicJwk(raw: unknown): Promise<KeyEntry | null> {
  if (!isPlainObject(raw)) return null
  if (raw.kty !== 'EC' || raw.crv !== 'P-256') return null
  if (raw.use !== undefined && raw.use !== 'sig') return null
  if (raw.alg !== undefined && raw.alg !== 'ES256') return null
  if ('d' in raw && raw.d !== undefined) return null
  if (typeof raw.x !== 'string' || typeof raw.y !== 'string') return null
  const kid = typeof raw.kid === 'string' && raw.kid.length > 0
    ? raw.kid
    : undefined
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: raw.x,
        y: raw.y,
        ext: true,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    return { kid, key }
  } catch {
    return null
  }
}

async function importStaticVerificationKey(
  input: string | JsonWebKey,
): Promise<KeyEntry> {
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (trimmed.startsWith('-----BEGIN PUBLIC KEY-----')) {
      const body = trimmed
        .replace('-----BEGIN PUBLIC KEY-----', '')
        .replace('-----END PUBLIC KEY-----', '')
        .replace(/\s+/g, '')
      if (!body || !/^[A-Za-z0-9+/=]+$/.test(body)) {
        throw new Error('Invalid SPKI PEM verification key')
      }
      const der = decodeBase64(body)
      const key = await crypto.subtle.importKey(
        'spki',
        der,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      )
      return { key }
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      throw new Error('Invalid static verification key format')
    }
    const entry = await importEcPublicJwk(parsed)
    if (!entry) throw new Error('Invalid static JWK verification key')
    return entry
  }
  const entry = await importEcPublicJwk(input)
  if (!entry) throw new Error('Invalid static JWK verification key')
  return entry
}

export function buildPrivyJwksUrl(appId: string): string {
  if (!PRIVY_APP_ID_REGEX.test(appId)) {
    throw new Error('Invalid Privy appId')
  }
  const url = new URL(`/api/v1/apps/${appId}/jwks.json`, PRIVY_JWKS_ORIGIN)
  if (
    url.protocol !== 'https:' ||
    url.origin !== PRIVY_JWKS_ORIGIN ||
    url.pathname !== `/api/v1/apps/${appId}/jwks.json`
  ) {
    throw new Error('Invalid Privy JWKS URL')
  }
  return url.href
}

export function isValidPrivyUserId(value: unknown): value is string {
  return typeof value === 'string' && PRIVY_SUB_REGEX.test(value)
}

export function createPrivyVerifier(
  options: PrivyVerifierOptions,
): PrivyTokenVerifier {
  if (!PRIVY_APP_ID_REGEX.test(options.appId)) {
    throw new Error('Invalid Privy appId')
  }
  const clockSkewSec = options.clockSkewSec ?? DEFAULT_CLOCK_SKEW_SEC
  if (
    !Number.isInteger(clockSkewSec) || clockSkewSec < 0 || clockSkewSec > 300
  ) {
    throw new Error('Invalid clockSkewSec')
  }
  const jwksTtlMs = options.jwksTtlMs ?? DEFAULT_JWKS_TTL_MS
  if (!Number.isFinite(jwksTtlMs) || jwksTtlMs <= 0) {
    throw new Error('Invalid jwksTtlMs')
  }
  const minRefreshIntervalMs = options.minRefreshIntervalMs ??
    DEFAULT_MIN_REFRESH_INTERVAL_MS
  if (!Number.isFinite(minRefreshIntervalMs) || minRefreshIntervalMs < 0) {
    throw new Error('Invalid minRefreshIntervalMs')
  }
  const fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS
  if (!Number.isFinite(fetchTimeoutMs) || fetchTimeoutMs <= 0) {
    throw new Error('Invalid fetchTimeoutMs')
  }

  const appId = options.appId
  const jwksUrl = buildPrivyJwksUrl(appId)
  const fetchFn = options.fetch ?? globalThis.fetch
  const nowFn = options.now ?? (() => Date.now())

  const hasStaticKey = options.verificationKey !== undefined
  const staticKeyInput = options.verificationKey
  let staticKeyPromise: Promise<KeyEntry> | null = null

  let cachedKeys: KeyEntry[] = []
  let cachedAt = -Infinity
  let inFlight: Promise<KeyEntry[]> | null = null

  async function fetchJwks(): Promise<KeyEntry[]> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), fetchTimeoutMs)
    let response: Response
    try {
      response = await fetchFn(jwksUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: controller.signal,
      })
    } catch {
      throw new PrivyAuthError(
        'SERVICE_UNAVAILABLE',
        'Failed to fetch Privy JWKS',
      )
    } finally {
      clearTimeout(timer)
    }

    if (!response.ok || response.status !== 200) {
      throw new PrivyAuthError(
        'SERVICE_UNAVAILABLE',
        'Privy JWKS endpoint returned error',
      )
    }

    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw new PrivyAuthError(
        'SERVICE_UNAVAILABLE',
        'Failed to parse Privy JWKS',
      )
    }

    if (
      !isPlainObject(body) || !Array.isArray(body.keys) ||
      body.keys.length === 0 || body.keys.length > MAX_JWKS_KEYS
    ) {
      throw new PrivyAuthError(
        'SERVICE_UNAVAILABLE',
        'Invalid Privy JWKS payload',
      )
    }

    const imported: KeyEntry[] = []
    for (const candidate of body.keys) {
      const entry = await importEcPublicJwk(candidate)
      if (entry) imported.push(entry)
    }

    if (imported.length === 0) {
      throw new PrivyAuthError(
        'SERVICE_UNAVAILABLE',
        'No usable ES256 keys in Privy JWKS',
      )
    }

    cachedKeys = imported
    cachedAt = nowFn()
    return imported
  }

  async function loadJwks(forceRefresh: boolean): Promise<KeyEntry[]> {
    const nowMs = nowFn()
    const expired = nowMs - cachedAt >= jwksTtlMs
    if (!forceRefresh && cachedKeys.length > 0 && !expired) {
      return cachedKeys
    }
    if (
      forceRefresh && cachedKeys.length > 0 &&
      nowMs - cachedAt < minRefreshIntervalMs
    ) {
      return cachedKeys
    }
    if (!inFlight) {
      inFlight = fetchJwks().finally(() => {
        inFlight = null
      })
    }
    return await inFlight
  }

  async function resolveCandidateKeys(kid?: string): Promise<KeyEntry[]> {
    if (hasStaticKey) {
      try {
        if (!staticKeyPromise) {
          staticKeyPromise = importStaticVerificationKey(staticKeyInput!)
        }
        const entry = await staticKeyPromise
        if (kid && entry.kid && entry.kid !== kid) {
          throw new PrivyAuthError('UNAUTHORIZED', 'Unknown key id')
        }
        return [entry]
      } catch (error) {
        if (error instanceof PrivyAuthError) throw error
        throw new PrivyAuthError(
          'SERVICE_UNAVAILABLE',
          'Invalid static Privy verification key',
        )
      }
    }

    let keys = await loadJwks(false)
    if (kid) {
      let matched = keys.filter((k) => k.kid === kid)
      if (matched.length === 0) {
        keys = await loadJwks(true)
        matched = keys.filter((k) => k.kid === kid)
      }
      if (matched.length === 0) {
        throw new PrivyAuthError('UNAUTHORIZED', 'Unknown key id')
      }
      return matched
    }
    return keys
  }

  return {
    async verify(token: string): Promise<VerifiedPrivyToken> {
      if (
        typeof token !== 'string' || token.length === 0 ||
        token.length > MAX_TOKEN_BYTES
      ) {
        throw new PrivyAuthError('UNAUTHORIZED', 'Invalid token length')
      }
      const segments = token.split('.')
      if (segments.length !== 3) {
        throw new PrivyAuthError('UNAUTHORIZED', 'Malformed JWT')
      }
      const [headerB64, payloadB64, signatureB64] = segments
      const headerBytes = decodeBase64Url(headerB64)
      const payloadBytes = decodeBase64Url(payloadB64)
      const signatureBytes = decodeBase64Url(signatureB64)

      if (signatureBytes.byteLength !== ES256_SIGNATURE_BYTES) {
        throw new PrivyAuthError('UNAUTHORIZED', 'Invalid ES256 signature size')
      }

      const header = parseHeader(headerBytes)
      const nowSec = Math.floor(nowFn() / 1000)
      const claims = parseClaims(payloadBytes, appId, nowSec, clockSkewSec)
      const candidates = await resolveCandidateKeys(header.kid)
      const signingInput = new TextEncoder().encode(
        `${headerB64}.${payloadB64}`,
      )

      for (const candidate of candidates) {
        const valid = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          candidate.key,
          signatureBytes,
          signingInput,
        )
        if (valid) {
          return claims
        }
      }

      throw new PrivyAuthError('UNAUTHORIZED', 'Invalid JWT signature')
    },
  }
}
