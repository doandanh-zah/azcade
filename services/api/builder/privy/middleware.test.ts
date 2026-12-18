import { Hono } from 'hono'
import {
  createPrivyBuilderMiddleware,
  type PrivyBuilderEnv,
} from './middleware.ts'
import {
  buildPrivyJwksUrl,
  createPrivyVerifier,
  PrivyAuthError,
} from './verify.ts'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function assertEqual<T>(actual: T, expected: T, message: string) {
  if (actual !== expected) {
    throw new Error(
      `${message}: expected ${String(expected)}, got ${String(actual)}`,
    )
  }
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(
    /=+$/,
    '',
  )
}

function encodeJsonBase64Url(value: Record<string, unknown>): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)))
}

async function generateP256KeyPair(kid: string) {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const spki = new Uint8Array(
    await crypto.subtle.exportKey('spki', pair.publicKey),
  )
  let binary = ''
  for (let i = 0; i < spki.length; i++) {
    binary += String.fromCharCode(spki[i])
  }
  const pem = `-----BEGIN PUBLIC KEY-----\n${
    btoa(binary).match(/.{1,64}/g)?.join('\n') ?? ''
  }\n-----END PUBLIC KEY-----`

  return {
    kid,
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    jwk: {
      kty: jwk.kty,
      crv: jwk.crv,
      x: jwk.x,
      y: jwk.y,
      kid,
      use: 'sig',
      alg: 'ES256',
    },
    pem,
  }
}

async function signEs256Jwt(
  privateKey: CryptoKey,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): Promise<string> {
  const headerB64 = encodeJsonBase64Url(header)
  const payloadB64 = encodeJsonBase64Url(payload)
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      signingInput,
    ),
  )
  return `${headerB64}.${payloadB64}.${encodeBase64Url(sig)}`
}

const APP_ID = 'clsyntheticapp0001'
const PORTAL_ORIGIN = 'https://studio.azcade.example'
const SUB = 'did:privy:syntheticUser0001'
const BUILDER_UUID = '00000000-0000-4000-8000-000000000326'
const BASE_NOW_MS = 1_800_000_000_000
const BASE_NOW_SEC = Math.floor(BASE_NOW_MS / 1000)

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    iss: 'privy.io',
    aud: APP_ID,
    sub: SUB,
    iat: BASE_NOW_SEC - 10,
    exp: BASE_NOW_SEC + 3600,
    ...overrides,
  }
}

async function expectPrivyError(
  work: () => Promise<unknown>,
  expectedCode: 'UNAUTHORIZED' | 'SERVICE_UNAVAILABLE',
  label: string,
) {
  let caught: unknown
  try {
    await work()
  } catch (error) {
    caught = error
  }
  assert(
    caught instanceof PrivyAuthError && caught.code === expectedCode,
    `${label}: expected PrivyAuthError(${expectedCode}), got ${String(caught)}`,
  )
}

Deno.test('verify: accepts valid ES256 JWT with JWKS caching and key rotation', async () => {
  const key1 = await generateP256KeyPair('key-v1')
  const key2 = await generateP256KeyPair('key-v2')
  let nowMs = BASE_NOW_MS
  let fetchCount = 0
  let activeKeys = [key1.jwk]

  const mockFetch: typeof fetch = (input) => {
    fetchCount++
    assert(
      String(input) === buildPrivyJwksUrl(APP_ID),
      'Must fetch exact Privy JWKS HTTPS URL',
    )
    return Promise.resolve(
      new Response(JSON.stringify({ keys: activeKeys }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
  }

  const verifier = createPrivyVerifier({
    appId: APP_ID,
    fetch: mockFetch,
    now: () => nowMs,
    jwksTtlMs: 60_000,
    minRefreshIntervalMs: 5_000,
  })

  const token1 = await signEs256Jwt(
    key1.privateKey,
    { alg: 'ES256', typ: 'JWT', kid: key1.kid },
    validPayload({ sid: 'sess-1' }),
  )
  const verified1 = await verifier.verify(token1)
  assert(verified1.sub === SUB, 'Verified subject matches')
  assert(verified1.sid === 'sess-1', 'Verified sid matches')
  assertEqual(fetchCount, 1, 'First verification fetches JWKS once')

  // Second verification within TTL hits cache without refetching.
  nowMs += 10_000
  const verified1Again = await verifier.verify(token1)
  assert(verified1Again.sub === SUB, 'Cached verification succeeds')
  assertEqual(fetchCount, 1, 'JWKS cache prevents redundant fetches')

  // Rotate to key2; unknown kid triggers a refresh after minRefreshIntervalMs.
  activeKeys = [key1.jwk, key2.jwk]
  const token2 = await signEs256Jwt(
    key2.privateKey,
    { alg: 'ES256', kid: key2.kid },
    validPayload(),
  )
  const verified2 = await verifier.verify(token2)
  assert(verified2.sub === SUB, 'Rotated key verifies cleanly')
  assertEqual(fetchCount, 2, 'Unknown kid triggers JWKS refresh')
})

Deno.test('verify: accepts valid ES256 JWT with static JWK and SPKI PEM keys', async () => {
  const key = await generateP256KeyPair('static-k1')
  const token = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256', typ: 'JWT', kid: key.kid },
    validPayload(),
  )

  const jwkVerifier = createPrivyVerifier({
    appId: APP_ID,
    verificationKey: JSON.stringify(key.jwk),
    now: () => BASE_NOW_MS,
  })
  const fromJwk = await jwkVerifier.verify(token)
  assert(fromJwk.sub === SUB, 'Static JWK verifies token')

  const pemVerifier = createPrivyVerifier({
    appId: APP_ID,
    verificationKey: key.pem,
    now: () => BASE_NOW_MS,
  })
  const fromPem = await pemVerifier.verify(token)
  assert(fromPem.sub === SUB, 'Static SPKI PEM verifies token')
})

Deno.test('verify: rejects expired, future nbf, future iat, wrong iss/aud/alg/sub, and tampered tokens', async () => {
  const key = await generateP256KeyPair('k1')
  const otherKey = await generateP256KeyPair('k2')
  const verifier = createPrivyVerifier({
    appId: APP_ID,
    verificationKey: key.pem,
    now: () => BASE_NOW_MS,
    clockSkewSec: 30,
  })

  // Expired
  const expired = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload({ iat: BASE_NOW_SEC - 100, exp: BASE_NOW_SEC }),
  )
  await expectPrivyError(
    () => verifier.verify(expired),
    'UNAUTHORIZED',
    'expired',
  )

  // Future nbf beyond clock skew
  const futureNbf = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload({ nbf: BASE_NOW_SEC + 31 }),
  )
  await expectPrivyError(
    () => verifier.verify(futureNbf),
    'UNAUTHORIZED',
    'future nbf',
  )

  // Future iat beyond clock skew
  const futureIat = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload({ iat: BASE_NOW_SEC + 31 }),
  )
  await expectPrivyError(
    () => verifier.verify(futureIat),
    'UNAUTHORIZED',
    'future iat',
  )

  // Wrong issuer
  const wrongIss = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload({ iss: 'https://azcade.example' }),
  )
  await expectPrivyError(
    () => verifier.verify(wrongIss),
    'UNAUTHORIZED',
    'wrong iss',
  )

  // Wrong audience
  const wrongAud = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload({ aud: 'clotherapp0000001' }),
  )
  await expectPrivyError(
    () => verifier.verify(wrongAud),
    'UNAUTHORIZED',
    'wrong aud',
  )

  // Invalid subject format (e.g. Solana wallet or player token)
  const badSub = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload({ sub: '11111111111111111111111111111111' }),
  )
  await expectPrivyError(
    () => verifier.verify(badSub),
    'UNAUTHORIZED',
    'invalid sub',
  )

  // Wrong alg: HS256 and none
  const dummySig = encodeBase64Url(new Uint8Array(64))
  for (const alg of ['HS256', 'none', 'RS256']) {
    const forged = `${encodeJsonBase64Url({ alg, typ: 'JWT' })}.${
      encodeJsonBase64Url(validPayload())
    }.${dummySig}`
    await expectPrivyError(
      () => verifier.verify(forged),
      'UNAUTHORIZED',
      `alg ${alg}`,
    )
  }

  // Tampered payload
  const valid = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload(),
  )
  const [h, , s] = valid.split('.')
  const tamperedPayload = `${h}.${
    encodeJsonBase64Url(validPayload({ sub: 'did:privy:attacker0000001' }))
  }.${s}`
  await expectPrivyError(
    () => verifier.verify(tamperedPayload),
    'UNAUTHORIZED',
    'tampered payload',
  )

  // Signed by wrong key
  const wrongKeyToken = await signEs256Jwt(
    otherKey.privateKey,
    { alg: 'ES256' },
    validPayload(),
  )
  await expectPrivyError(
    () => verifier.verify(wrongKeyToken),
    'UNAUTHORIZED',
    'wrong signing key',
  )

  // Malformed segments
  await expectPrivyError(
    () => verifier.verify('not-a-jwt'),
    'UNAUTHORIZED',
    'malformed jwt',
  )
})

Deno.test('verify: fails closed when JWKS fetch fails or returns invalid data', async () => {
  const key = await generateP256KeyPair('k1')
  const token = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256', kid: key.kid },
    validPayload(),
  )

  const networkFailVerifier = createPrivyVerifier({
    appId: APP_ID,
    fetch: () => Promise.reject(new Error('network down')),
    now: () => BASE_NOW_MS,
  })
  await expectPrivyError(
    () => networkFailVerifier.verify(token),
    'SERVICE_UNAVAILABLE',
    'network error',
  )

  const http500Verifier = createPrivyVerifier({
    appId: APP_ID,
    fetch: () => Promise.resolve(new Response('error', { status: 500 })),
    now: () => BASE_NOW_MS,
  })
  await expectPrivyError(
    () => http500Verifier.verify(token),
    'SERVICE_UNAVAILABLE',
    'http 500',
  )

  const emptyJwksVerifier = createPrivyVerifier({
    appId: APP_ID,
    fetch: () =>
      Promise.resolve(
        new Response(JSON.stringify({ keys: [] }), { status: 200 }),
      ),
    now: () => BASE_NOW_MS,
  })
  await expectPrivyError(
    () => emptyJwksVerifier.verify(token),
    'SERVICE_UNAVAILABLE',
    'empty jwks',
  )
})

Deno.test('verify: malformed static verificationKey fails closed on repeated calls without calling fetch', async () => {
  const key = await generateP256KeyPair('k1')
  const token = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256', kid: key.kid },
    validPayload(),
  )

  let fetchCount = 0
  const verifier = createPrivyVerifier({
    appId: APP_ID,
    verificationKey: 'not-a-valid-pem-or-jwk',
    fetch: () => {
      fetchCount++
      return Promise.resolve(
        new Response(JSON.stringify({ keys: [key.jwk] }), { status: 200 }),
      )
    },
    now: () => BASE_NOW_MS,
  })

  await expectPrivyError(
    () => verifier.verify(token),
    'SERVICE_UNAVAILABLE',
    'first malformed static key call',
  )
  await expectPrivyError(
    () => verifier.verify(token),
    'SERVICE_UNAVAILABLE',
    'second malformed static key call',
  )
  assertEqual(
    fetchCount,
    0,
    'Malformed static verificationKey must never fall back to JWKS fetch',
  )
})

Deno.test('middleware: authenticates valid Privy builder and sets context variables', async () => {
  const key = await generateP256KeyPair('k1')
  const verifier = createPrivyVerifier({
    appId: APP_ID,
    verificationKey: key.pem,
    now: () => BASE_NOW_MS,
  })
  const token = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256', typ: 'JWT' },
    validPayload(),
  )

  let resolvedSubject: string | null = null
  const app = new Hono<PrivyBuilderEnv>()
  app.use(
    '/v1/dev/*',
    createPrivyBuilderMiddleware({
      enabled: true,
      portalOrigin: PORTAL_ORIGIN,
      verifier,
      resolveIdentity(privyUserId) {
        resolvedSubject = privyUserId
        return Promise.resolve(BUILDER_UUID)
      },
    }),
  )
  app.get('/v1/dev/whoami', (c) => {
    return c.json({
      privyUserId: c.get('privyUserId'),
      builderIdentityId: c.get('builderIdentityId'),
      authMethod: c.get('authMethod'),
      privyBuilder: c.get('privyBuilder'),
    })
  })

  const res = await app.request('/v1/dev/whoami', {
    headers: {
      Origin: PORTAL_ORIGIN,
      Authorization: `Bearer ${token}`,
    },
  })
  assert(res.status === 200, `Expected 200, got ${res.status}`)
  assert(
    res.headers.get('Access-Control-Allow-Origin') === PORTAL_ORIGIN,
    'Sets exact portal CORS header',
  )
  assert(res.headers.get('Cache-Control') === 'no-store', 'Sets no-store')
  assert(resolvedSubject === SUB, 'resolveIdentity called with verified sub')

  const body = await res.json()
  assert(body.privyUserId === SUB, 'Context privyUserId set')
  assert(
    body.builderIdentityId === BUILDER_UUID,
    'Context builderIdentityId set',
  )
  assert(body.authMethod === 'privy', 'Context authMethod set to privy')
  assert(
    body.privyBuilder.builderIdentityId === BUILDER_UUID,
    'Context privyBuilder object set',
  )
})

Deno.test('middleware: denies wrong origin, missing/malformed Bearer, JWKS outage, and disabled config', async () => {
  const key = await generateP256KeyPair('k1')
  const verifier = createPrivyVerifier({
    appId: APP_ID,
    verificationKey: key.pem,
    now: () => BASE_NOW_MS,
  })
  const token = await signEs256Jwt(
    key.privateKey,
    { alg: 'ES256' },
    validPayload(),
  )

  let handlerCalled = false
  const app = new Hono<PrivyBuilderEnv>()
  app.use(
    '/v1/dev/*',
    createPrivyBuilderMiddleware({
      enabled: true,
      portalOrigin: PORTAL_ORIGIN,
      verifier,
      resolveIdentity: () => Promise.resolve(BUILDER_UUID),
    }),
  )
  app.get('/v1/dev/whoami', (c) => {
    handlerCalled = true
    return c.json({ ok: true })
  })

  // Wrong Origin -> 403
  const wrongOrigin = await app.request('/v1/dev/whoami', {
    headers: {
      Origin: 'https://evil.example',
      Authorization: `Bearer ${token}`,
    },
  })
  assert(wrongOrigin.status === 403, 'Wrong origin rejected with 403')
  assert(
    wrongOrigin.headers.get('Access-Control-Allow-Origin') === null,
    'No CORS allow header on rejected origin',
  )

  // Missing Authorization -> 401
  const missingAuth = await app.request('/v1/dev/whoami')
  assert(missingAuth.status === 401, 'Missing Authorization rejected with 401')

  // Malformed Authorization -> 401
  const malformedAuth = await app.request('/v1/dev/whoami', {
    headers: { Authorization: `Token ${token}` },
  })
  assert(malformedAuth.status === 401, 'Malformed Bearer rejected with 401')

  // Valid preflight OPTIONS -> 204
  const preflight = await app.request('/v1/dev/whoami', {
    method: 'OPTIONS',
    headers: {
      Origin: PORTAL_ORIGIN,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    },
  })
  assert(preflight.status === 204, 'Valid preflight succeeds with 204')

  assert(!handlerCalled, 'Protected handler must never run on rejected calls')

  // Disabled config -> 503 fail-closed
  const disabledApp = new Hono<PrivyBuilderEnv>()
  disabledApp.use(
    '/v1/dev/*',
    createPrivyBuilderMiddleware({
      enabled: false,
      portalOrigin: PORTAL_ORIGIN,
      verifier,
      resolveIdentity: () => Promise.resolve(BUILDER_UUID),
    }),
  )
  disabledApp.get('/v1/dev/whoami', (c) => c.json({ ok: true }))
  const disabledRes = await disabledApp.request('/v1/dev/whoami', {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert(
    disabledRes.status === 503,
    'Disabled middleware fails closed with 503',
  )

  // Malformed portalOrigin (http instead of https) -> 503 fail-closed
  const httpOriginApp = new Hono<PrivyBuilderEnv>()
  httpOriginApp.use(
    '/v1/dev/*',
    createPrivyBuilderMiddleware({
      enabled: true,
      portalOrigin: 'http://studio.azcade.example',
      verifier,
      resolveIdentity: () => Promise.resolve(BUILDER_UUID),
    }),
  )
  httpOriginApp.get('/v1/dev/whoami', (c) => c.json({ ok: true }))
  const httpOriginRes = await httpOriginApp.request('/v1/dev/whoami', {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert(
    httpOriginRes.status === 503,
    'Non-HTTPS portalOrigin fails closed with 503',
  )

  // JWKS outage -> 503 fail-closed
  const outageApp = new Hono<PrivyBuilderEnv>()
  outageApp.use(
    '/v1/dev/*',
    createPrivyBuilderMiddleware({
      enabled: true,
      portalOrigin: PORTAL_ORIGIN,
      verifier: createPrivyVerifier({
        appId: APP_ID,
        fetch: () => Promise.reject(new Error('offline')),
        now: () => BASE_NOW_MS,
      }),
      resolveIdentity: () => Promise.resolve(BUILDER_UUID),
    }),
  )
  outageApp.get('/v1/dev/whoami', (c) => c.json({ ok: true }))
  const outageRes = await outageApp.request('/v1/dev/whoami', {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert(outageRes.status === 503, 'JWKS outage fails closed with 503')

  // Identity store outage (PrivyAuthError SERVICE_UNAVAILABLE) -> 503 AUTH_UNAVAILABLE
  const dbOutageApp = new Hono<PrivyBuilderEnv>()
  dbOutageApp.use(
    '/v1/dev/*',
    createPrivyBuilderMiddleware({
      enabled: true,
      portalOrigin: PORTAL_ORIGIN,
      verifier,
      resolveIdentity: () =>
        Promise.reject(
          new PrivyAuthError('SERVICE_UNAVAILABLE', 'Database query failed'),
        ),
    }),
  )
  dbOutageApp.get('/v1/dev/whoami', (c) => c.json({ ok: true }))
  const dbOutageRes = await dbOutageApp.request('/v1/dev/whoami', {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert(
    dbOutageRes.status === 503,
    'Identity store SERVICE_UNAVAILABLE maps to 503',
  )
  const dbOutageBody = await dbOutageRes.json()
  assert(
    dbOutageBody.error?.code === 'AUTH_UNAVAILABLE',
    'Identity store SERVICE_UNAVAILABLE returns AUTH_UNAVAILABLE code',
  )
})
