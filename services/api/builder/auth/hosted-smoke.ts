import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'

const origin = 'https://azcade.fun'
const domain = 'azcade.fun'
const issuer = 'https://azcade.fun/'
const base = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api'
const results: { step: string; status: number }[] = []
let token = ''
let signedExpiresAt = 0
let authRequests = 0
let receipt: Record<string, unknown> = {}

class SmokeFailure extends Error {
  constructor(readonly step: string, readonly status: number) {
    super('Hosted auth acceptance failed')
  }
}
function check(value: unknown, step: string, status = 0): asserts value {
  if (!value) throw new SmokeFailure(step, status)
}
function encode58(bytes: Uint8Array): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let value = 0n, text = ''
  for (const byte of bytes) value = value * 256n + BigInt(byte)
  while (value) {
    text = alphabet[Number(value % 58n)] + text
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte) break
    text = '1' + text
  }
  return text
}
async function request(path: string, options: RequestInit = {}) {
  if (path.startsWith('/v1/dev/auth/')) authRequests++
  return await fetch(base + path, {
    ...options,
    redirect: 'error',
    headers: { Origin: origin, ...options.headers },
    signal: AbortSignal.timeout(20000),
  })
}
async function post(path: string, body: unknown, bearer?: string) {
  return await request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
  })
}
async function expect(response: Response, status: number, step: string) {
  check(response.status === status, step, response.status)
  results.push({ step, status })
  return await response.json()
}
async function writeReceipt() {
  const root = Deno.env.get('AZCADE_SSD_ROOT')
  check(root?.startsWith('/Volumes/') && !root.includes('..'), 'ssd-root')
  const directory = `${root}/.azcade-private`
  await Deno.mkdir(directory, { recursive: true, mode: 0o700 })
  await Deno.writeTextFile(
    `${directory}/119-hosted-smoke.json`,
    JSON.stringify({ ...receipt, results }),
    { mode: 0o600 },
  )
}
async function run() {
  const health = await expect(await request('/v1/health'), 200, 'health')
  check(
    health.ok === true && health.cluster === 'devnet' &&
      health.programId === null,
    'health-shape',
  )
  const preflight = await request('/v1/dev/auth/verify', {
    method: 'OPTIONS',
    headers: {
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  })
  check(preflight.status === 204, 'cors-preflight', preflight.status)
  check(
    preflight.headers.get('Access-Control-Allow-Origin') === origin,
    'cors-origin',
  )
  check(
    preflight.headers.get('Access-Control-Allow-Methods')?.includes('POST'),
    'cors-method',
  )
  const allowedHeaders =
    preflight.headers.get('Access-Control-Allow-Headers')?.toLowerCase() ?? ''
  check(
    allowedHeaders.includes('content-type') &&
      allowedHeaders.includes('authorization'),
    'cors-headers',
  )
  results.push({ step: 'cors-preflight', status: 204 })
  for (
    const [step, rejected] of [
      ['former-api-origin', new URL(base).origin],
      ['previous-origin', 'https://azcade.zahdoan.space'],
      ['legacy-origin', 'https://azcade-builder.vercel.app'],
      ['lookalike-origin', 'https://azcade.fun.attacker.invalid'],
      ['preview-origin', 'https://azcade-builder-preview.vercel.app'],
      ['unapproved-origin', 'https://unapproved.invalid'],
    ]
  ) {
    for (const method of ['POST', 'OPTIONS']) {
      const response = await request('/v1/dev/auth/challenge', {
        method,
        headers: {
          Origin: rejected,
          'Content-Type': 'application/json',
          ...(method === 'OPTIONS'
            ? { 'Access-Control-Request-Method': 'POST' }
            : {}),
        },
        ...(method === 'POST' ? { body: '{}' } : {}),
      })
      check(
        !response.headers.has('Access-Control-Allow-Origin'),
        `${step}-${method}-no-allow-origin`,
        response.status,
      )
      await expect(response, 403, `${step}-${method}`)
    }
  }
  // Neither preflight nor rejected origins reach the SQL limiter.
  authRequests = 0
  // Start near a server-clock minute boundary so the ten-call assertion does
  // not accidentally span two rate windows. This wait is bounded to 56s.
  const serverDate = Date.parse(preflight.headers.get('Date') ?? '')
  check(Number.isFinite(serverDate), 'server-date')
  const seconds = Math.floor(serverDate / 1000) % 60
  if (seconds > 4) {
    await new Promise((resolve) => setTimeout(resolve, (61 - seconds) * 1000))
  }
  const keys = await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ]) as CryptoKeyPair
  const wallet = encode58(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  receipt = { wallet }
  const client = createBuilderClient({
    baseUrl: base,
    fetch: async (input: string, init: RequestInit) => {
      check(input.startsWith(`${base}/v1/dev/`), 'client-target')
      const response = await request(input.slice(base.length), init)
      if (input.endsWith('/auth/verify') && response.ok) {
        const data = await response.clone().json()
        token = data.token
        const payload = JSON.parse(
          atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')),
        )
        check(
          Number.isSafeInteger(payload.iat) &&
            Number.isSafeInteger(payload.exp) &&
            payload.exp - payload.iat === 3600,
          'signed-session-duration',
        )
        check(
          payload.iss === issuer && payload.aud === 'azcade-builder',
          'signed-session-context',
        )
        signedExpiresAt = payload.exp * 1000
        const verificationDate = Date.parse(response.headers.get('Date') ?? '')
        check(Number.isFinite(verificationDate), 'verification-server-date')
        // Use the HTTPS response's server clock, with 5s of gateway skew,
        // instead of assuming that the smoke runner's clock is ahead.
        const remaining = signedExpiresAt - verificationDate
        check(remaining > 3500000 && remaining <= 3605000, 'one-hour-session')
        receipt = { wallet, builderId: data.builder.id, sessionId: payload.jti }
      }
      return response
    },
  })
  // A previous run may have used this proxy peer's minute budget.
  let challengeResponse = await post('/v1/dev/auth/challenge', { wallet })
  if (challengeResponse.status === 429) {
    const delay = Number(challengeResponse.headers.get('Retry-After'))
    check(Number.isInteger(delay) && delay >= 1 && delay <= 60, 'cooldown')
    await challengeResponse.body?.cancel()
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(60, delay + 1) * 1000)
    )
    authRequests = 0
    challengeResponse = await post('/v1/dev/auth/challenge', { wallet })
  }
  const challenge = await expect(challengeResponse, 200, 'challenge')
  const lines = challenge.message.split('\n')
  check(
    lines[0] === `${domain} wants you to sign in with your Solana account:` &&
      lines.filter((line: string) => line.startsWith('URI:')).join('\n') ===
        `URI: ${issuer}` &&
      lines.filter((line: string) => line.startsWith('Chain ID:')).join(
          '\n',
        ) === 'Chain ID: solana:devnet',
    'challenge-context',
  )
  const proof = {
    wallet,
    message: challenge.message,
    signature: encode58(new Uint8Array(64)),
  }
  await expect(await post('/v1/dev/auth/verify', proof), 401, 'invalid-proof')
  proof.signature = encode58(
    new Uint8Array(
      await crypto.subtle.sign(
        'Ed25519',
        keys.privateKey,
        new TextEncoder().encode(challenge.message),
      ),
    ),
  )
  const verified = await client.verify(proof)
  check(
    client.signedIn() && verified.builder.wallet === wallet,
    'client-session',
  )
  check(
    Date.parse(verified.expiresAt) === signedExpiresAt,
    'session-expiry-match',
  )
  results.push({ step: 'valid-proof-after-invalid', status: 200 })
  await expect(await post('/v1/dev/auth/verify', proof), 401, 'replay')
  const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA')
  await expect(
    await post('/v1/dev/auth/logout', {}, tampered),
    401,
    'tampered-token',
  )
  const loggedOut = await client.logout()
  check(loggedOut?.data.revoked === true && !client.signedIn(), 'client-logout')
  results.push({ step: 'logout', status: 200 })
  await expect(
    await post('/v1/dev/auth/logout', {}, token),
    200,
    'idempotent-logout',
  )
  while (authRequests < 10) {
    await expect(
      await post('/v1/dev/auth/challenge', { wallet }),
      200,
      'budget-allowed',
    )
  }
  const limited = await post('/v1/dev/auth/challenge', { wallet })
  const delay = Number(limited.headers.get('Retry-After'))
  await expect(limited, 429, 'budget-exhausted')
  check(Number.isInteger(delay) && delay >= 1 && delay <= 60, 'retry-after')
  receipt.revocationCheckRequired = true
}

try {
  await run()
  await writeReceipt()
  console.log(JSON.stringify({ passed: true, results, receiptWritten: true }))
} catch (error) {
  await writeReceipt().catch(() => {})
  console.log(JSON.stringify({
    passed: false,
    step: error instanceof SmokeFailure ? error.step : 'transport-or-client',
    status: error instanceof SmokeFailure ? error.status : null,
    results,
  }))
  Deno.exitCode = 1
}
