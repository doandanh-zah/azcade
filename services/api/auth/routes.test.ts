import { createApp } from '../app.ts'
import { type Challenge, createAuth } from './core.ts'
import type { PlayerAuthHttpOptions } from './routes.ts'
import { createHeliusSgtVerifier, TOKEN_2022_PROGRAM_ID } from './helius-sgt.ts'
import {
  PlayerBindingConflictError,
  type PlayerProfile,
  type PlayerProfileStore,
} from './postgres.ts'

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

function decodeBase58(value: string): Uint8Array {
  let decoded = 0n
  for (const character of value) {
    const digit = alphabet.indexOf(character)
    if (digit === -1) throw new Error('Invalid base58')
    decoded = decoded * 58n + BigInt(digit)
  }
  let leadingZeros = 0
  while (leadingZeros < value.length && value[leadingZeros] === '1') {
    leadingZeros += 1
  }
  const tail: number[] = []
  while (decoded > 0n) {
    tail.push(Number(decoded & 0xffn))
    decoded >>= 8n
  }
  const bytes = new Uint8Array(32)
  for (let i = 0; i < tail.length; i += 1) {
    bytes[31 - i] = tail[i]
  }
  return bytes
}

function buildSgtMintBase64(mint: string, group: string): string {
  const bytes = new Uint8Array(166 + 4 + 72)
  const view = new DataView(bytes.buffer)
  view.setBigUint64(36, 1n, true)
  bytes[45] = 1
  bytes[165] = 1
  view.setUint16(166, 22, true)
  view.setUint16(168, 72, true)
  bytes.set(decodeBase58(mint), 170)
  bytes.set(decodeBase58(group), 202)
  view.setBigUint64(234, 1n, true)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const COLLECTION_MINT = base58(new Uint8Array(32).fill(3))
const SGT_MINT_A = base58(new Uint8Array(32).fill(5))
const SGT_MINT_B = base58(new Uint8Array(32).fill(6))

function assert(
  condition: unknown,
  message = 'Assertion failed',
): asserts condition {
  if (!condition) throw new Error(message)
}

async function generateSyntheticWallet() {
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]) as CryptoKeyPair
  const wallet = base58(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  return {
    wallet,
    async sign(message: string) {
      return base58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(message),
          ),
        ),
      )
    },
  }
}

function createMemoryProfileStore(): PlayerProfileStore {
  const byWallet = new Map<string, PlayerProfile>()
  const byMint = new Map<string, string>()
  return {
    upsert(sgtMint: string | null, wallet: string) {
      const now = new Date(1800000000000).toISOString()
      if (sgtMint !== null) {
        const boundWallet = byMint.get(sgtMint)
        if (boundWallet && boundWallet !== wallet) {
          return Promise.reject(new PlayerBindingConflictError())
        }
        const existing = byWallet.get(wallet)
        if (existing) {
          if (existing.sgtMint === null) {
            const upgraded: PlayerProfile = {
              ...existing,
              sgtMint,
              updatedAt: now,
            }
            byWallet.set(wallet, upgraded)
            byMint.set(sgtMint, wallet)
            return Promise.resolve(upgraded)
          }
          if (existing.sgtMint !== sgtMint) {
            return Promise.reject(new PlayerBindingConflictError())
          }
          return Promise.resolve(existing)
        }
        const profile: PlayerProfile = {
          sgtMint,
          wallet,
          displayName: null,
          createdAt: now,
          updatedAt: now,
        }
        byWallet.set(wallet, profile)
        byMint.set(sgtMint, wallet)
        return Promise.resolve(profile)
      }
      const existing = byWallet.get(wallet)
      if (existing) return Promise.resolve(existing)
      const profile: PlayerProfile = {
        sgtMint: null,
        wallet,
        displayName: null,
        createdAt: now,
        updatedAt: now,
      }
      byWallet.set(wallet, profile)
      return Promise.resolve(profile)
    },
    get(sgtMint: string) {
      const wallet = byMint.get(sgtMint)
      return Promise.resolve(wallet ? (byWallet.get(wallet) ?? null) : null)
    },
    getByWallet(wallet: string) {
      return Promise.resolve(byWallet.get(wallet) ?? null)
    },
  }
}

async function setupFixture(options: {
  sgtByWallet?: Map<string, string | null>
  heliusMode?: 'ok' | 'http500' | 'invalidJson'
  requireSgt?: boolean
  getAzcSummary?: PlayerAuthHttpOptions['getAzcSummary']
} = {}) {
  const challenges = new Map<string, Challenge>()
  const profiles = createMemoryProfileStore()
  let now = 1800000000000

  const verifySgt = createHeliusSgtVerifier({
    rpcUrl: 'https://mainnet.helius-rpc.example.invalid',
    sgtCollectionMint: COLLECTION_MINT,
    fetch: (_input, init) => {
      if (options.heliusMode === 'http500') {
        return Promise.resolve(new Response('upstream error', { status: 500 }))
      }
      if (options.heliusMode === 'invalidJson') {
        return Promise.resolve(new Response('{bad-json', { status: 200 }))
      }
      const parsed = JSON.parse(String(init?.body))
      if (parsed.method === 'getTokenAccountsByOwner') {
        const owner = parsed.params[0] as string
        const mint = options.sgtByWallet?.get(owner) ?? null
        const value = mint
          ? [{
            pubkey: COLLECTION_MINT,
            account: {
              owner: TOKEN_2022_PROGRAM_ID,
              data: {
                parsed: {
                  type: 'account',
                  info: {
                    mint,
                    owner,
                    state: 'frozen',
                    tokenAmount: { amount: '1', decimals: 0 },
                  },
                },
              },
            },
          }]
          : []
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value },
            }),
            { status: 200 },
          ),
        )
      }
      if (parsed.method === 'getMultipleAccounts') {
        const mints = parsed.params[0] as string[]
        const value = mints.map((mint) => ({
          owner: TOKEN_2022_PROGRAM_ID,
          data: [buildSgtMintBase64(mint, COLLECTION_MINT), 'base64'],
        }))
        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed.id,
              result: { value },
            }),
            { status: 200 },
          ),
        )
      }
      return Promise.resolve(
        new Response('unexpected method', { status: 400 }),
      )
    },
  })

  const auth = await createAuth({
    domain: 'api.example.invalid',
    uri: 'https://api.example.invalid/v1/auth',
    sessionSecret: crypto.randomUUID() + crypto.randomUUID(),
    now: () => now,
    store: {
      put(record: Challenge) {
        if (challenges.has(record.nonce)) throw new Error('duplicate')
        challenges.set(record.nonce, structuredClone(record))
        return Promise.resolve()
      },
      get(nonce: string) {
        return Promise.resolve(structuredClone(challenges.get(nonce) ?? null))
      },
      consume(expected: Challenge) {
        const stored = challenges.get(expected.nonce)
        const matched =
          stored && JSON.stringify(stored) === JSON.stringify(expected)
            ? stored
            : null
        if (matched) challenges.delete(expected.nonce)
        return Promise.resolve(matched)
      },
    },
    verifySgt,
    requireSgt: options.requireSgt,
  })

  const app = createApp(
    { cluster: 'devnet', programId: null },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { enabled: true, auth, profiles, getAzcSummary: options.getAzcSummary },
  )

  return {
    app,
    advance(ms: number) {
      now += ms
    },
  }
}

Deno.test('disabled player auth routes fail closed with 503', async () => {
  const app = createApp(
    { cluster: 'devnet', programId: null },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { enabled: false },
  )
  for (
    const [path, method] of [
      ['/api/v1/auth/challenge', 'POST'],
      ['/api/v1/auth/verify', 'POST'],
      ['/api/v1/me', 'GET'],
    ] as const
  ) {
    const res = await app.request(path, { method })
    assert(res.status === 503, `Expected 503 for ${path}`)
    const body = await res.json()
    assert(body.error.code === 'SERVICE_UNAVAILABLE')
  }
})

Deno.test('full SIWS challenge -> Ed25519 sign -> verify -> /v1/me flow', async () => {
  const player = await generateSyntheticWallet()
  const { app } = await setupFixture({
    sgtByWallet: new Map([[player.wallet, SGT_MINT_A]]),
  })

  const challengeRes = await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: player.wallet }),
  })
  assert(challengeRes.status === 200)
  const challenge = await challengeRes.json()
  assert(typeof challenge.message === 'string')
  assert(/^[0-9a-f]{32}$/.test(challenge.nonce))
  assert(typeof challenge.expiresAt === 'string')

  const signature = await player.sign(challenge.message)
  const verifyRes = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: player.wallet,
      message: challenge.message,
      signature,
    }),
  })
  assert(verifyRes.status === 200)
  const verified = await verifyRes.json()
  assert(typeof verified.token === 'string')
  assert(verified.player.sgtMint === SGT_MINT_A)
  assert(verified.player.wallet === player.wallet)
  assert(verified.player.seekerVerified === true)
  assert(verified.player.hasPlayerAccount === false)

  // Replay of the consumed challenge must return 401 UNAUTHORIZED.
  const replayRes = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: player.wallet,
      message: challenge.message,
      signature,
    }),
  })
  assert(replayRes.status === 401)
  assert((await replayRes.json()).error.code === 'UNAUTHORIZED')

  // /v1/me returns clean Phase 1 profile shape.
  const meRes = await app.request('/api/v1/me', {
    headers: { Authorization: `Bearer ${verified.token}` },
  })
  assert(meRes.status === 200)
  const me = await meRes.json()
  assert(me.sgtMint === SGT_MINT_A)
  assert(me.wallet === player.wallet)
  assert(me.seekerVerified === true)
  assert(me.displayName === null)
  assert(
    me.azc.balance === 0 && me.azc.earnedToday === 0 &&
      me.azc.dailyCap === null,
  )
  assert(me.rank === null)
  assert(me.pixelsSprayed === 0)
  assert(me.hasSeasonPass === false)
})

Deno.test('verify rejects absent SGT with 403 NO_SGT', async () => {
  const player = await generateSyntheticWallet()
  const { app } = await setupFixture({
    sgtByWallet: new Map([[player.wallet, null]]),
  })

  const challenge = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: player.wallet }),
  })).json()
  const signature = await player.sign(challenge.message)

  const verifyRes = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: player.wallet,
      message: challenge.message,
      signature,
    }),
  })
  assert(verifyRes.status === 403)
  assert((await verifyRes.json()).error.code === 'NO_SGT')
})

Deno.test('verify maps Helius RPC 500 and invalid JSON to 500 INTERNAL, never NO_SGT', async () => {
  for (const heliusMode of ['http500', 'invalidJson'] as const) {
    const player = await generateSyntheticWallet()
    const { app } = await setupFixture({ heliusMode })

    const challenge = await (await app.request('/api/v1/auth/challenge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ wallet: player.wallet }),
    })).json()
    const signature = await player.sign(challenge.message)

    const verifyRes = await app.request('/api/v1/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        wallet: player.wallet,
        message: challenge.message,
        signature,
      }),
    })
    assert(verifyRes.status === 500)
    assert((await verifyRes.json()).error.code === 'INTERNAL')
  }
})

Deno.test('verify rejects wrong signature with 401 UNAUTHORIZED', async () => {
  const player = await generateSyntheticWallet()
  const { app } = await setupFixture({
    sgtByWallet: new Map([[player.wallet, SGT_MINT_A]]),
  })

  const challenge = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: player.wallet }),
  })).json()

  const verifyRes = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: player.wallet,
      message: challenge.message,
      signature: '1'.repeat(64),
    }),
  })
  assert(verifyRes.status === 401)
  assert((await verifyRes.json()).error.code === 'UNAUTHORIZED')
})

Deno.test('verify rejects wallet/SGT binding conflicts with 409 WALLET_BINDING_CONFLICT', async () => {
  const walletA = await generateSyntheticWallet()
  const walletB = await generateSyntheticWallet()
  const sgtByWallet = new Map<string, string | null>([
    [walletA.wallet, SGT_MINT_A],
    [walletB.wallet, SGT_MINT_A], // Same SGT transferred to another wallet
  ])
  const { app } = await setupFixture({ sgtByWallet })

  // First wallet binds SGT_MINT_A.
  const c1 = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: walletA.wallet }),
  })).json()
  const v1 = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: walletA.wallet,
      message: c1.message,
      signature: await walletA.sign(c1.message),
    }),
  })
  assert(v1.status === 200)

  // Second wallet presenting same SGT_MINT_A must get 409 without a token.
  const c2 = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: walletB.wallet }),
  })).json()
  const v2 = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: walletB.wallet,
      message: c2.message,
      signature: await walletB.sign(c2.message),
    }),
  })
  assert(v2.status === 409)
  const body2 = await v2.json()
  assert(body2.error.code === 'WALLET_BINDING_CONFLICT')
  assert(!('token' in body2))

  // WalletA presenting a different SGT_MINT_B must also get 409.
  sgtByWallet.set(walletA.wallet, SGT_MINT_B)
  const c3 = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: walletA.wallet }),
  })).json()
  const v3 = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: walletA.wallet,
      message: c3.message,
      signature: await walletA.sign(c3.message),
    }),
  })
  assert(v3.status === 409)
  assert((await v3.json()).error.code === 'WALLET_BINDING_CONFLICT')
})

Deno.test('/v1/me rejects missing, invalid, and expired bearer tokens with 401', async () => {
  const player = await generateSyntheticWallet()
  const { app, advance } = await setupFixture({
    sgtByWallet: new Map([[player.wallet, SGT_MINT_A]]),
  })

  const headerCases: Record<string, string>[] = [
    {},
    { Authorization: 'Basic abc' },
    { Authorization: 'Bearer not-a-jwt' },
  ]
  for (const headers of headerCases) {
    const res = await app.request('/api/v1/me', { headers })
    assert(res.status === 401)
    assert((await res.json()).error.code === 'UNAUTHORIZED')
  }

  // Issue a valid token, then advance past 24h expiry.
  const c = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: player.wallet }),
  })).json()
  const { token } = await (await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: player.wallet,
      message: c.message,
      signature: await player.sign(c.message),
    }),
  })).json()

  advance(86400_000)
  const expiredRes = await app.request('/api/v1/me', {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert(expiredRes.status === 401)
  assert((await expiredRes.json()).error.code === 'UNAUTHORIZED')
})

Deno.test('challenge and verify reject malformed request bodies with 400 BAD_REQUEST', async () => {
  const { app } = await setupFixture()

  const badWallet = await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: 'not-a-wallet' }),
  })
  assert(badWallet.status === 400)
  assert((await badWallet.json()).error.code === 'BAD_REQUEST')

  const extraField = await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: '11111111111111111111111111111111',
      extra: 'nope',
    }),
  })
  assert(extraField.status === 400)
  assert((await extraField.json()).error.code === 'BAD_REQUEST')

  const wrongType = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: '{}',
  })
  assert(wrongType.status === 400)
  assert((await wrongType.json()).error.code === 'BAD_REQUEST')
})

Deno.test('Milestone 1 requireSgt false allows non-SGT wallet sign-in and /v1/me with seekerVerified false', async () => {
  const player = await generateSyntheticWallet()
  const { app } = await setupFixture({
    sgtByWallet: new Map([[player.wallet, null]]),
    requireSgt: false,
  })

  const challenge = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: player.wallet }),
  })).json()
  const signature = await player.sign(challenge.message)

  const verifyRes = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: player.wallet,
      message: challenge.message,
      signature,
    }),
  })
  assert(verifyRes.status === 200)
  const verified = await verifyRes.json()
  assert(typeof verified.token === 'string')
  assert(verified.player.sgtMint === null)
  assert(verified.player.wallet === player.wallet)
  assert(verified.player.seekerVerified === false)
  assert(verified.player.hasPlayerAccount === false)

  const meRes = await app.request('/api/v1/me', {
    headers: { Authorization: `Bearer ${verified.token}` },
  })
  assert(meRes.status === 200)
  const me = await meRes.json()
  assert(me.sgtMint === null)
  assert(me.wallet === player.wallet)
  assert(me.seekerVerified === false)
  assert(me.displayName === null)
  assert(
    me.azc.balance === 0 && me.azc.earnedToday === 0 &&
      me.azc.dailyCap === null,
  )
  assert(me.rank === null)
  assert(me.pixelsSprayed === 0)
  assert(me.hasSeasonPass === false)
})

Deno.test('Milestone 1 requireSgt false still fails closed with 500 INTERNAL on Helius RPC errors', async () => {
  for (const heliusMode of ['http500', 'invalidJson'] as const) {
    const player = await generateSyntheticWallet()
    const { app } = await setupFixture({ heliusMode, requireSgt: false })

    const challenge = await (await app.request('/api/v1/auth/challenge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ wallet: player.wallet }),
    })).json()
    const signature = await player.sign(challenge.message)

    const verifyRes = await app.request('/api/v1/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        wallet: player.wallet,
        message: challenge.message,
        signature,
      }),
    })
    assert(verifyRes.status === 500)
    assert((await verifyRes.json()).error.code === 'INTERNAL')
  }
})

Deno.test('non-SGT profile upgrades cleanly to SGT and rejects cross-wallet conflict with 409', async () => {
  const walletA = await generateSyntheticWallet()
  const walletB = await generateSyntheticWallet()
  const sgtByWallet = new Map<string, string | null>([
    [walletA.wallet, null],
    [walletB.wallet, null],
  ])
  const { app } = await setupFixture({ sgtByWallet, requireSgt: false })

  // 1. walletA signs in without SGT.
  const c1 = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: walletA.wallet }),
  })).json()
  const v1 = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: walletA.wallet,
      message: c1.message,
      signature: await walletA.sign(c1.message),
    }),
  })
  assert(v1.status === 200)
  assert((await v1.json()).player.seekerVerified === false)

  // 2. walletA later verifies with SGT_MINT_A and upgrades seamlessly.
  sgtByWallet.set(walletA.wallet, SGT_MINT_A)
  const c2 = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: walletA.wallet }),
  })).json()
  const v2 = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: walletA.wallet,
      message: c2.message,
      signature: await walletA.sign(c2.message),
    }),
  })
  assert(v2.status === 200)
  const body2 = await v2.json()
  assert(body2.player.sgtMint === SGT_MINT_A)
  assert(body2.player.seekerVerified === true)

  const meRes = await app.request('/api/v1/me', {
    headers: { Authorization: `Bearer ${body2.token}` },
  })
  assert(meRes.status === 200)
  const me = await meRes.json()
  assert(me.sgtMint === SGT_MINT_A && me.seekerVerified === true)

  // 3. walletB attempting to bind the same SGT_MINT_A gets 409 WALLET_BINDING_CONFLICT.
  sgtByWallet.set(walletB.wallet, SGT_MINT_A)
  const c3 = await (await app.request('/api/v1/auth/challenge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet: walletB.wallet }),
  })).json()
  const v3 = await app.request('/api/v1/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      wallet: walletB.wallet,
      message: c3.message,
      signature: await walletB.sign(c3.message),
    }),
  })
  assert(v3.status === 409)
  assert((await v3.json()).error.code === 'WALLET_BINDING_CONFLICT')
})

Deno.test('/v1/me reads authenticated ledger summary and fails closed on errors', async () => {
  for (const hasSgt of [true, false]) {
    const player = await generateSyntheticWallet()
    let calls = 0
    let fail = false
    const expectedMint = hasSgt ? SGT_MINT_A : null
    const summary = {
      balance: hasSgt ? 123 : 0,
      earnedToday: hasSgt ? 23 : 0,
      dailyCap: 500,
    }
    const { app } = await setupFixture({
      requireSgt: false,
      sgtByWallet: new Map(hasSgt ? [[player.wallet, SGT_MINT_A]] : []),
      getAzcSummary: (mint) => {
        calls++
        assert(mint === expectedMint)
        if (fail) throw new Error('private database details')
        return Promise.resolve(summary)
      },
    })
    const missing = await app.request('/api/v1/me')
    assert(missing.status === 401 && calls === 0)
    const challenge = await (await app.request('/api/v1/auth/challenge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ wallet: player.wallet }),
    })).json()
    const verified = await (await app.request('/api/v1/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        wallet: player.wallet,
        message: challenge.message,
        signature: await player.sign(challenge.message),
      }),
    })).json()
    const headers = { Authorization: `Bearer ${verified.token}` }
    const me = await app.request('/api/v1/me?sgtMint=untrusted', { headers })
    assert(me.status === 200)
    assert(me.headers.get('cache-control') === 'no-store')
    assert(JSON.stringify((await me.json()).azc) === JSON.stringify(summary))
    assert(Number(calls) === 1)
    fail = true
    const unavailable = await app.request('/api/v1/me', { headers })
    assert(unavailable.status === 500)
    assert(
      JSON.stringify(await unavailable.json()) ===
        JSON.stringify({
          error: { code: 'INTERNAL', message: 'Unexpected error' },
        }),
    )
  }
})
