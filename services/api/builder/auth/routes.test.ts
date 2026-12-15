import { createApp } from '../../app.ts'
import { type BuilderHttpOptions } from './routes.ts'
import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'
import {
  type BuilderStore,
  type Challenge,
  createBuilderAuth,
  type StoredSession,
} from './core.ts'
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function base58(bytes: Uint8Array) {
  let value = 0n
  for (const byte of bytes) value = value * 256n + BigInt(byte)
  let result = ''
  while (value) {
    result = alphabet[Number(value % 58n)] + result
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte) break
    result = '1' + result
  }
  return result
}
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
// Test-only store and fresh synthetic keys, never used in a runtime service.
async function fixture() {
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]) as CryptoKeyPair
  const wallet = base58(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  const challenges = new Map<string, Challenge>(),
    sessions = new Map<string, StoredSession>()
  const builder = { id: crypto.randomUUID(), wallet }
  let now = 1800000000000, unavailable = false
  const ready = () => {
    if (unavailable) throw new Error('Test storage unavailable')
    return Promise.resolve()
  }
  const store: BuilderStore = {
    async put(r) {
      await ready()
      if (challenges.has(r.nonce)) throw new Error('Duplicate')
      challenges.set(r.nonce, structuredClone(r))
    },
    async get(n) {
      await ready()
      return structuredClone(challenges.get(n) ?? null)
    },
    async consume(r) {
      await ready()
      const saved = challenges.get(r.nonce)
      if (JSON.stringify(saved) !== JSON.stringify(r)) return null
      challenges.delete(r.nonce)
      return structuredClone(saved!)
    },
    async resolve(w) {
      await ready()
      if (w !== wallet) throw new Error('Wrong wallet')
      return { ...builder }
    },
    async identity(id) {
      await ready()
      return id === builder.id ? { ...builder } : null
    },
    async save(s) {
      await ready()
      if (sessions.has(s.tokenHash)) throw new Error('Duplicate')
      sessions.set(s.tokenHash, structuredClone(s))
    },
    async active(hash) {
      await ready()
      return structuredClone(sessions.get(hash) ?? null)
    },
    async revoke(hash) {
      await ready()
      const s = sessions.get(hash)
      if (s) s.revokedAt = now
    },
  }
  const options = {
    domain: 'builder.example.invalid',
    uri: 'https://builder.example.invalid/auth',
    sessionSecret: crypto.randomUUID() + crypto.randomUUID(),
    store,
    now: () => now,
  }
  const auth = await createBuilderAuth(options)
  async function proof() {
    const c = await auth.challenge(wallet)
    return {
      wallet,
      message: c.message,
      signature: base58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(c.message),
          ),
        ),
      ),
    }
  }
  return {
    auth,
    options,
    proof,
    sign: async (message: string) =>
      base58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(message),
          ),
        ),
      ),
    builder,
    challenges,
    sessions,
    advance: (ms: number) => {
      now += ms
    },
    outage: () => {
      unavailable = true
    },
  }
}

const origin = 'https://builder.example.invalid'
const trusted = { trustedBuilderClientKey: 'a'.repeat(64) }
async function httpFixture() {
  const f = await fixture()
  let allowed = true, broken = false
  const options: BuilderHttpOptions = {
    enabled: true,
    portalOrigin: origin,
    auth: f.auth,
    limiter: {
      take: () => {
        if (broken) throw new Error('private limiter detail')
        return Promise.resolve({ allowed, retryAfter: allowed ? 0 : 30 })
      },
    },
  }
  const app = createApp({ cluster: 'devnet', programId: null }, options)
  async function send(
    operation: string,
    value?: unknown,
    headers: Record<string, string> = {},
    binding: { trustedBuilderClientKey?: string } = trusted,
  ) {
    return await app.fetch(
      new Request(`https://api.example.invalid/api/v1/dev/auth/${operation}`, {
        method: 'POST',
        headers: {
          Origin: origin,
          ...(value === undefined
            ? {}
            : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: value === undefined ? undefined : JSON.stringify(value),
      }),
      binding,
    )
  }
  return {
    f,
    options,
    app,
    send,
    block: () => {
      allowed = false
    },
    fail: () => {
      broken = true
    },
  }
}
Deno.test('real FE transport signs native challenge, verifies and logs out idempotently', async () => {
  const { f, app } = await httpFixture()
  const client = createBuilderClient({
    baseUrl: 'https://api.example.invalid/api',
    now: f.options.now,
    fetch: (url: string, init: RequestInit) =>
      app.fetch(new Request(url, init), trusted),
  })
  const challenge = await client.challenge(f.builder.wallet)
  const proof = {
    wallet: f.builder.wallet,
    message: challenge.data.message,
    signature: await f.sign(challenge.data.message),
  }
  const session = await client.verify(proof)
  assert(client.signedIn() && session.builder.id === f.builder.id)
  await client.logout()
  assert(!client.signedIn() && [...f.sessions.values()][0].revokedAt !== null)
  await client.logout()
})
Deno.test('exact CORS preflight and no-store apply to successes and errors', async () => {
  const h = await httpFixture()
  const response = await h.app.fetch(
    new Request('https://api.example.invalid/api/v1/dev/auth/verify', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    }),
  )
  assert(
    response.status === 204 &&
      response.headers.get('Access-Control-Allow-Origin') === origin,
  )
  assert(response.headers.get('Access-Control-Allow-Credentials') === null)
  const bad = await h.send('challenge', { wallet: h.f.builder.wallet }, {
    Origin: 'https://evil.example.invalid',
  })
  assert(
    bad.status === 403 &&
      bad.headers.get('Access-Control-Allow-Origin') === null,
  )
  assert(
    bad.headers.get('Cache-Control') === 'no-store' &&
      bad.headers.get('Vary') === 'Origin',
  )
  assert(h.f.challenges.size === 0)
})
Deno.test('activation and trusted bindings never fall back to request headers', async () => {
  const h = await httpFixture()
  const request = () =>
    new Request('https://api.example.invalid/api/v1/dev/auth/challenge', {
      method: 'POST',
    })
  assert(
    (await createApp({ cluster: 'devnet', programId: null }).fetch(request()))
      .status === 503,
  )
  h.options.enabled = false
  assert((await h.app.fetch(request(), trusted)).status === 503)
  h.options.enabled = true
  assert(
    (await h.send('challenge', { wallet: h.f.builder.wallet }, {
      'X-Forwarded-For': 'a'.repeat(64),
    }, {})).status === 503,
  )
  h.options.portalOrigin = '*'
  assert((await h.app.fetch(request(), trusted)).status === 503)
})
Deno.test('combined limiter denies requests and its outages fail closed', async () => {
  const h = await httpFixture()
  h.block()
  const response = await h.send('challenge', { wallet: h.f.builder.wallet })
  assert(
    response.status === 429 && response.headers.get('Retry-After') === '30',
  )
  assert(h.f.challenges.size === 0)
  h.fail()
  const failed = await h.send('verify', {})
  assert(
    failed.status === 500 && !(await failed.text()).includes('private limiter'),
  )
})
Deno.test('strict bodies reject authority fields, non-JSON and oversized input', async () => {
  const h = await httpFixture()
  for (
    const value of [{ wallet: h.f.builder.wallet, role: 'admin' }, [], null, {
      wallet: 4,
    }, { wallet: 'x'.repeat(8192) }]
  ) {
    assert((await h.send('challenge', value)).status === 400)
  }
  const response = await h.app.fetch(
    new Request('https://api.example.invalid/api/v1/dev/auth/challenge', {
      method: 'POST',
      body: 'not json',
    }),
    trusted,
  )
  assert(response.status === 400)
  const malformed = await h.app.fetch(
    new Request('https://api.example.invalid/api/v1/dev/auth/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    }),
    trusted,
  )
  assert(malformed.status === 400)
  assert(h.f.challenges.size === 0)
})
Deno.test('invalid signature keeps challenge and concurrent valid proof has one HTTP winner', async () => {
  const h = await httpFixture(), proof = await h.f.proof()
  const invalid = await h.send('verify', {
    ...proof,
    signature: '1'.repeat(64),
  })
  assert(invalid.status === 401)
  const responses = await Promise.all([
    h.send('verify', proof),
    h.send('verify', proof),
  ])
  assert(responses.filter((r) => r.status === 200).length === 1)
  assert(responses.filter((r) => r.status === 401).length === 1)
})
Deno.test('expired challenge and storage failure have safe error envelopes', async () => {
  const h = await httpFixture(), proof = await h.f.proof()
  h.f.advance(300001)
  assert((await h.send('verify', proof)).status === 401)
  h.f.outage()
  const response = await h.send('challenge', { wallet: h.f.builder.wallet })
  assert(
    response.status === 500 && !(await response.text()).includes('storage'),
  )
  assert((await h.send('logout')).status === 401)
})

Deno.test('SQL limiter allowed zero-wait shape succeeds while denied zero-wait fails closed', async () => {
  const h = await httpFixture()
  // Matches consume_auth_limit allowed=true, retry_after=0 after SQL row mapping.
  h.options.limiter.take = () =>
    Promise.resolve({ allowed: true, retryAfter: 0 })
  const success = await h.send('challenge', { wallet: h.f.builder.wallet })
  assert(success.status === 200 && success.headers.get('Retry-After') === null)
  h.options.limiter.take = () =>
    Promise.resolve({ allowed: false, retryAfter: 0 })
  assert(
    (await h.send('challenge', { wallet: h.f.builder.wallet })).status === 500,
  )
})
