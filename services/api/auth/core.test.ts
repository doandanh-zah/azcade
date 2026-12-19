import { AuthError, type Challenge, createAuth } from './core.ts'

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
// Synthetic ephemeral signing material, never used as a real player or secret.
async function fixture(overrides: { requireSgt?: boolean } = {}) {
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]) as CryptoKeyPair
  const wallet = base58(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  const records = new Map<string, Challenge>()
  let now = 1800000000000
  let mint: string | null = wallet
  let unavailable = false
  let lookups = 0
  const options = {
    domain: 'example.invalid',
    uri: 'https://example.invalid/auth',
    sessionSecret: crypto.randomUUID() + crypto.randomUUID(),
    requireSgt: overrides.requireSgt,
    now: () => now,
    store: {
      put(record: Challenge) {
        if (records.has(record.nonce)) throw new Error('Duplicate')
        records.set(record.nonce, structuredClone(record))
        return Promise.resolve()
      },
      get(nonce: string) {
        return Promise.resolve(structuredClone(records.get(nonce) ?? null))
      },
      consume(expected: Challenge) {
        const stored = records.get(expected.nonce)
        const result =
          stored && JSON.stringify(stored) === JSON.stringify(expected)
            ? stored
            : null
        if (result) records.delete(expected.nonce)
        return Promise.resolve(result)
      },
    },
    verifySgt() {
      lookups++
      if (unavailable) return Promise.reject(new Error('Upstream unavailable'))
      return Promise.resolve(mint)
    },
  }
  const auth = await createAuth(options)
  async function proof() {
    const challenge = await auth.challenge(wallet)
    const signature = base58(
      new Uint8Array(
        await crypto.subtle.sign(
          'Ed25519',
          keys.privateKey,
          new TextEncoder().encode(challenge.message),
        ),
      ),
    )
    return { wallet, message: challenge.message, signature }
  }
  return {
    auth,
    options,
    wallet,
    records,
    proof,
    get lookups() {
      return lookups
    },
    advance: (milliseconds: number) => {
      now += milliseconds
    },
    missing: () => {
      mint = null
    },
    broken: () => {
      unavailable = true
    },
    invalid: () => {
      mint = 'not-a-mint'
    },
  }
}
Deno.test('canonical SIWS proof produces a bound 24-hour verified session', async () => {
  const f = await fixture()
  const proof = await f.proof()
  assert(
    proof.message.startsWith(
      `example.invalid wants you to sign in with your Solana account:\n${f.wallet}\n\n`,
    ),
  )
  assert(proof.message.includes('\nChain ID: solana:mainnet\n'))
  const result = await f.auth.verify(proof)
  const session = await f.auth.session(result.token)
  assert(session.wallet === f.wallet && session.sgtMint === f.wallet)
  assert(session.exp - session.iat === 86400 && f.lookups === 1)
  f.advance(86400000)
  await rejected(() => f.auth.session(result.token))
})
Deno.test('atomic consumption accepts exactly one concurrent replay', async () => {
  const f = await fixture()
  const proof = await f.proof()
  const results = await Promise.allSettled([
    f.auth.verify(proof),
    f.auth.verify(proof),
  ])
  assert(results.filter((r) => r.status === 'fulfilled').length === 1)
  assert(f.lookups === 1)
  await rejected(() => f.auth.verify(proof))
})
Deno.test('signature wallet and exact message context must agree', async () => {
  const f = await fixture()
  const other = await fixture()
  await rejected(async () =>
    f.auth.verify({ ...await f.proof(), wallet: other.wallet })
  )
  for (
    const [before, after] of [['example.invalid', 'other.invalid'], [
      'solana:mainnet',
      'solana:devnet',
    ], ['Sign in to', 'Sign into']]
  ) {
    const proof = await f.proof()
    await rejected(() =>
      f.auth.verify({ ...proof, message: proof.message.replace(before, after) })
    )
  }
  await rejected(async () =>
    f.auth.verify({ ...await f.proof(), signature: '1'.repeat(64) })
  )
  await rejected(async () =>
    f.auth.verify({ ...await f.proof(), signature: '0' })
  )
  assert(f.lookups === 0)
})
Deno.test('invalid proofs preserve the rightful challenge for a valid retry', async () => {
  const f = await fixture()
  const proof = await f.proof()
  await rejected(() =>
    f.auth.verify({
      ...proof,
      message: proof.message.replace('example.invalid', 'other.invalid'),
    })
  )
  await rejected(() => f.auth.verify({ ...proof, signature: '1'.repeat(64) }))
  assert(f.lookups === 0 && f.records.size === 1)
  await f.auth.verify(proof)
  assert(Number(f.lookups) === 1 && Number(f.records.size) === 0)
})
Deno.test('changed records and expiry during verification cannot pass consume', async () => {
  for (const expired of [false, true]) {
    const f = await fixture()
    const proof = await f.proof()
    const consume = f.options.store.consume
    f.options.store.consume = (expected: Challenge) => {
      if (expired) f.advance(300000)
      else f.records.set(expected.nonce, { ...expected, wallet: 'changed' })
      return consume(expected)
    }
    await rejected(() => f.auth.verify(proof))
    assert(f.lookups === 0)
  }
})
Deno.test('challenge expiry and future issuance fail before SGT lookup', async () => {
  const f = await fixture()
  const proof = await f.proof()
  f.advance(300000)
  await rejected(() => f.auth.verify(proof))
  const future = await f.proof()
  f.advance(-1)
  await rejected(() => f.auth.verify(future))
  assert(f.lookups === 0)
})
Deno.test('absent inconclusive or malformed SGT verification never issues session', async () => {
  for (
    const [mode, code] of [['missing', 'NO_SGT'], ['broken', 'INTERNAL'], [
      'invalid',
      'INTERNAL',
    ]] as const
  ) {
    const f = await fixture()
    f[mode]()
    await rejected(async () => f.auth.verify(await f.proof()), code)
    assert(f.lookups === 1)
  }
})
Deno.test('session rejects tampering wrong secret and wrong audience', async () => {
  const f = await fixture()
  const { token } = await f.auth.verify(await f.proof())
  const parts = token.split('.')
  await rejected(() => f.auth.session(`${parts[0]}.${parts[1]}A.${parts[2]}`))
  await rejected(() => f.auth.session(`e30.${parts[1]}.${parts[2]}`))
  await rejected(() => f.auth.session(token + '='))
  const other = await createAuth({
    ...f.options,
    sessionSecret: crypto.randomUUID(),
  })
  await rejected(() => other.session(token))
  const audience = await createAuth({
    ...f.options,
    domain: 'other.invalid',
    uri: 'https://other.invalid',
  })
  await rejected(() => audience.session(token))
  const context = await f.proof()
  await rejected(() => audience.verify(context))
})
Deno.test('requireSgt false allows non-SGT sign-in with sgtMint null while failing closed on RPC errors', async () => {
  const f = await fixture({ requireSgt: false })
  f.missing()
  const result = await f.auth.verify(await f.proof())
  assert(result.session.wallet === f.wallet && result.session.sgtMint === null)
  const verified = await f.auth.session(result.token)
  assert(verified.wallet === f.wallet && verified.sgtMint === null)
  assert(verified.exp - verified.iat === 86400 && f.lookups === 1)

  for (const mode of ['broken', 'invalid'] as const) {
    const g = await fixture({ requireSgt: false })
    g[mode]()
    await rejected(async () => g.auth.verify(await g.proof()), 'INTERNAL')
    assert(g.lookups === 1)
  }
})
