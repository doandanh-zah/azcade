import {
  AuthError,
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
async function rejected(work: () => Promise<unknown>, code = 'UNAUTHORIZED') {
  try {
    await work()
  } catch (error) {
    assert(error instanceof AuthError && error.code === code)
    return
  }
  throw new Error('Expected rejection')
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
Deno.test('builder signs without SGT and stores only a token hash', async () => {
  const f = await fixture(), proof = await f.proof()
  assert(proof.message.includes('Chain ID: solana:devnet'))
  assert(!proof.message.includes('Seeker'))
  const result = await f.auth.verify(proof),
    session = await f.auth.session(result.token)
  assert(
    result.builder.id === f.builder.id && session.sub === f.builder.id &&
      session.exp - session.iat === 3600,
  )
  const stored = [...f.sessions.values()][0]
  assert(
    /^[0-9a-f]{64}$/.test(stored.tokenHash) &&
      !JSON.stringify(stored).includes(result.token),
  )
  assert(stored.id === session.jti && stored.audience === 'azcade-builder')
})
Deno.test('invalid proof preserves nonce; concurrent valid proofs have one winner', async () => {
  const f = await fixture(), proof = await f.proof()
  await rejected(() =>
    f.auth.verify({ ...proof, signature: base58(new Uint8Array(64)) })
  )
  await rejected(() =>
    f.auth.verify({
      ...proof,
      message: proof.message.replace('AZCADE Builder', 'Something else'),
    })
  )
  const results = await Promise.allSettled([
    f.auth.verify(proof),
    f.auth.verify(proof),
  ])
  assert(
    results.filter((r) => r.status === 'fulfilled').length === 1 &&
      f.sessions.size === 1,
  )
  await rejected(() => f.auth.verify(proof))
})
Deno.test('challenge expiry and future time reject valid signatures', async () => {
  const f = await fixture(), proof = await f.proof()
  f.advance(300000)
  await rejected(() => f.auth.verify(proof))
  const g = await fixture(), future = await g.proof()
  g.advance(-1)
  await rejected(() => g.auth.verify(future))
})
Deno.test('session revocation is durable and logout idempotent', async () => {
  const f = await fixture(), { token } = await f.auth.verify(await f.proof())
  await f.auth.logout(token)
  await f.auth.logout(token)
  await rejected(() => f.auth.session(token))
  const g = await fixture(), other = await g.auth.verify(await g.proof())
  g.advance(3600000)
  await rejected(() => g.auth.session(other.token))
})
Deno.test('forged/tampered tokens and wrong context or secret are denied', async () => {
  const f = await fixture(), { token } = await f.auth.verify(await f.proof())
  await rejected(() => f.auth.session(token + 'A'))
  for (
    const change of [{ sessionSecret: crypto.randomUUID() }, {
      uri: 'https://builder.example.invalid/other',
    }]
  ) {
    const other = await createBuilderAuth({ ...f.options, ...change })
    await rejected(() => other.session(token))
  }
  const [header, payload] = token.split('.'),
    value = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')))
  for (
    const change of [{ aud: 'azcade-admin' }, {
      aud: 'builder.example.invalid',
    }, { jti: crypto.randomUUID() }]
  ) {
    const p = btoa(JSON.stringify({ ...value, ...change })).replaceAll('+', '-')
      .replaceAll('/', '_').replace(/=+$/, '')
    const unsigned = header + '.' + p,
      key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(f.options.sessionSecret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
    const signature = btoa(
      String.fromCharCode(
        ...new Uint8Array(
          await crypto.subtle.sign(
            'HMAC',
            key,
            new TextEncoder().encode(unsigned),
          ),
        ),
      ),
    ).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    await rejected(() => f.auth.session(unsigned + '.' + signature))
  }
})
Deno.test('missing, changed or unavailable store cannot establish identity', async () => {
  const f = await fixture(), { token } = await f.auth.verify(await f.proof())
  const saved = [...f.sessions.values()][0]
  f.sessions.clear()
  await rejected(() => f.auth.session(token))
  f.sessions.set(saved.tokenHash, { ...saved, builderId: crypto.randomUUID() })
  await rejected(() => f.auth.session(token))
  f.outage()
  let denied = false
  try {
    await f.auth.session(token)
  } catch {
    denied = true
  }
  assert(denied)
  const g = await fixture(), proof = await g.proof()
  g.outage()
  denied = false
  try {
    await g.auth.verify(proof)
  } catch {
    denied = true
  }
  assert(denied && g.sessions.size === 0)
})
