import { createPostgresStore, databaseFailureCategory } from './postgres.ts'
import {
  AuthError,
  type Challenge,
  createBuilderAuth,
  type StoredSession,
} from './core.ts'
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
Deno.test({
  name: 'real PostgreSQL challenge race, identity and revocable sessions',
  ignore: !connection,
  async fn() {
    const a = createPostgresStore(connection!, { localTest: true }),
      b = createPostgresStore(connection!, { localTest: true })
    try {
      const now = Date.now(), nonce = crypto.randomUUID().replaceAll('-', '')
      const c: Challenge = {
        nonce,
        wallet: '1'.repeat(32),
        domain: 'builder.example.invalid',
        uri: 'https://builder.example.invalid',
        message: 'Synthetic builder proof',
        issuedAt: now,
        expiresAt: now + 300000,
      }
      await a.put(c)
      assert(await b.consume({ ...c, message: 'wrong' }) === null)
      assert((await a.get(nonce))?.message === c.message)
      const race = await Promise.all([a.consume(c), b.consume(c)])
      assert(race.filter(Boolean).length === 1)
      assert(await a.consume(c) === null)
      const expired = {
        ...c,
        nonce: crypto.randomUUID().replaceAll('-', ''),
        issuedAt: now - 600000,
        expiresAt: now - 300000,
      }
      await a.put(expired)
      assert(await b.consume(expired) === null)
      const identities = await Promise.all([
        a.resolve(c.wallet),
        b.resolve(c.wallet),
      ])
      assert(identities[0].id === identities[1].id)
      const other = await b.resolve('2'.repeat(32))
      assert(other.id !== identities[0].id)
      assert((await a.identity(other.id))?.wallet === other.wallet)
      assert(await a.identity(crypto.randomUUID()) === null)
      const s: StoredSession = {
        id: crypto.randomUUID(),
        builderId: identities[0].id,
        tokenHash: crypto.randomUUID().replaceAll('-', '').repeat(2),
        issuer: c.uri,
        audience: 'azcade-builder',
        issuedAt: now,
        expiresAt: now + 3600000,
        revokedAt: null,
      }
      await a.save(s)
      const loaded = await b.active(s.tokenHash, s.issuer, s.audience)
      assert(
        loaded?.builderId === s.builderId && loaded.issuedAt === now &&
          loaded.expiresAt === s.expiresAt,
      )
      assert(loaded.builderId !== other.id)
      assert(
        await b.active(
          s.tokenHash,
          'https://wrong.example.invalid',
          s.audience,
        ) === null,
      )
      assert(await b.active('b'.repeat(64), s.issuer, s.audience) === null)
      await b.revoke(s.tokenHash)
      await a.revoke(s.tokenHash)
      assert(await a.active(s.tokenHash, s.issuer, s.audience) === null)
      const old = {
        ...s,
        id: crypto.randomUUID(),
        tokenHash: crypto.randomUUID().replaceAll('-', '').repeat(2),
        issuedAt: now - 7200000,
        expiresAt: now - 3600000,
      }
      await a.save(old)
      assert(await a.active(old.tokenHash, old.issuer, old.audience) === null)
    } finally {
      await Promise.all([a.close(), b.close()])
    }
  },
})
Deno.test('unsafe connection settings fail without echoing input', () => {
  for (
    const url of [
      'not-url',
      'postgres://remote.example.invalid/db',
      'postgres://127.0.0.1/db?sslmode=disable',
    ]
  ) {
    try {
      createPostgresStore(url, { localTest: true })
      throw new Error('Expected failure')
    } catch (e) {
      assert(e instanceof AuthError && e.message === 'INTERNAL')
    }
  }
})
Deno.test('untyped configuration cannot downgrade TLS with a string', () => {
  try {
    createPostgresStore(
      'postgres://postgres@127.0.0.1/postgres',
      { localTest: 'true' } as unknown as { localTest: boolean },
    )
    throw new Error('Expected rejection')
  } catch (error) {
    assert(error instanceof AuthError && error.code === 'INTERNAL')
  }
})
Deno.test('database failures are sanitized', async () => {
  const store = createPostgresStore(
    'postgres://postgres@127.0.0.1:1/postgres',
    { localTest: true },
  )
  try {
    try {
      await store.get('syntheticFailure')
      throw new Error('Expected failure')
    } catch (e) {
      assert(e instanceof AuthError && e.message === 'INTERNAL')
    }
  } finally {
    await store.close()
  }
})

Deno.test({
  name: 'native signed builder proof and logout use durable PostgreSQL',
  ignore: !connection,
  async fn() {
    const store = createPostgresStore(connection!, { localTest: true })
    function encode(bytes: Uint8Array) {
      const alphabet =
        '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
      let n = 0n
      for (const b of bytes) n = n * 256n + BigInt(b)
      let out = ''
      while (n) {
        out = alphabet[Number(n % 58n)] + out
        n /= 58n
      }
      return '1'.repeat(
        bytes.findIndex((b) => b !== 0) === -1
          ? bytes.length
          : bytes.findIndex((b) => b !== 0),
      ) + out
    }
    try {
      const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
        'sign',
        'verify',
      ]) as CryptoKeyPair
      const wallet = encode(
        new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
      )
      const auth = await createBuilderAuth({
        domain: 'builder.example.invalid',
        uri: 'https://builder.example.invalid',
        sessionSecret: crypto.randomUUID() + crypto.randomUUID(),
        store,
      })
      const c = await auth.challenge(wallet)
      const signature = encode(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(c.message),
          ),
        ),
      )
      const result = await auth.verify({
        wallet,
        message: c.message,
        signature,
      })
      assert((await auth.session(result.token)).wallet === wallet)
      await auth.logout(result.token)
      await auth.logout(result.token)
      try {
        await auth.session(result.token)
        throw new Error('Expected revoked')
      } catch (e) {
        assert(e instanceof AuthError && e.code === 'UNAUTHORIZED')
      }
    } finally {
      await store.close()
    }
  },
})

Deno.test('database diagnostic classification ignores messages and arbitrary error codes', () => {
  const secret = crypto.randomUUID()
  const expected: Record<string, string> = {
    ERR_TLS_CERT_ALTNAME_INVALID: 'database_tls',
    ECONNREFUSED: 'database_network',
    '28P01': 'database_auth',
    '42883': 'database_schema',
    '42501': 'database_permission',
    ERR_NOT_IMPLEMENTED: 'database_unsupported',
  }
  for (const [code, category] of Object.entries(expected)) {
    assert(
      databaseFailureCategory({ code, message: secret, connection: secret }) ===
        category,
    )
  }
  assert(databaseFailureCategory(new Error(secret)) === 'database_unknown')
  assert(databaseFailureCategory({ code: secret }) === 'database_unknown')
  assert(
    databaseFailureCategory(Object.defineProperty({}, 'code', {
      get() {
        throw new Error(secret)
      },
    })) === 'database_unknown',
  )
  const events: string[] = []
  try {
    createPostgresStore('not-a-url:' + secret, {
      onDiagnostic: (code) => events.push(code),
    })
  } catch (error) {
    assert(error instanceof AuthError && error.message === 'INTERNAL')
  }
  assert(events.join(',') === 'database_config')
  try {
    createPostgresStore('not-a-url:' + secret, {
      onDiagnostic: () => {
        throw new Error(secret)
      },
    })
  } catch (error) {
    assert(error instanceof AuthError && error.message === 'INTERNAL')
  }
})
