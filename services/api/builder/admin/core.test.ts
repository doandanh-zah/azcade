import postgres from 'postgres'
import {
  type ActiveAdmin,
  AdminAuthError,
  type AdminChallenge,
  type AdminIdentity,
  type AdminStore,
  createAdminAuth,
  validateActiveAdmin,
} from './core.ts'
import { createAdminPostgresStore } from './postgres.ts'
import { verifyAdminJwt } from '../auth/bootstrap.ts'
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
async function rejected(
  work: () => unknown | Promise<unknown>,
  code = 'UNAUTHORIZED',
) {
  try {
    await work()
  } catch (e) {
    assert(
      e instanceof AdminAuthError && e.code === code && e.message === code &&
        !JSON.stringify(e).includes('private-marker'),
    )
    return
  }
  throw new Error('Expected rejection')
}
function base58(bytes: Uint8Array) {
  let n = 0n, s = ''
  for (const b of bytes) n = n * 256n + BigInt(b)
  while (n) {
    s = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[
      Number(n % 58n)
    ] + s
    n /= 58n
  }
  for (const b of bytes) {
    if (b) break
    s = '1' + s
  }
  return s
}
const caps = ['admin:read', 'artifact:download', 'audit:read', 'review:write']
async function fixture(externalStore?: AdminStore) {
  const keys = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]) as CryptoKeyPair
  const wallet = base58(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  let now = 1800000000000, roles = true, fail = '', revoked = false
  const admin: AdminIdentity = {
    id: crypto.randomUUID(),
    wallet,
    roles: ['Reviewer'],
    capabilities: caps,
  }
  const challenges = new Map<string, AdminChallenge>(),
    sessions = new Map<string, ActiveAdmin>()
  const check = (method: string) => {
    if (fail === method) throw new Error('private synthetic database error')
    return Promise.resolve()
  }
  const store: AdminStore = {
    async issue(c) {
      await check('issue')
      assert(!challenges.has(c.nonce))
      challenges.set(c.nonce, structuredClone(c))
    },
    async consume(c, id, hash) {
      await check('consume')
      const saved = challenges.get(c.nonce)
      if (
        !saved || saved.message !== c.message || saved.wallet !== c.wallet ||
        saved.issuedAt + 300000 <= now
      ) return { outcome: 'invalid_proof' }
      if (!roles) return { outcome: 'forbidden' }
      challenges.delete(c.nonce)
      sessions.set(hash, {
        ...admin,
        sessionId: id,
        expiresAt: new Date(now + 3600000).toISOString(),
      })
      return { outcome: 'ok', admin, sessionId: id, expiresAt: now + 3600000 }
    },
    async active(hash) {
      await check('active')
      return roles && !revoked ? sessions.get(hash) ?? null : null
    },
    async revoke(hash) {
      await check('revoke')
      revoked = true
      return sessions.has(hash)
    },
  }
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const options = {
    enabled: true,
    environment: 'dev',
    cluster: 'devnet',
    origin: 'https://azcade.fun',
    domain: 'azcade.fun',
    uri: 'https://azcade.fun/admin',
    sessionSecret: secret,
    store,
    now: () => now,
  }
  const auth = await createAdminAuth({
    ...options,
    store: externalStore ?? store,
    now: externalStore ? Date.now : options.now,
  })
  const sign = async (message: string) => ({
    wallet,
    message,
    signature: base58(
      new Uint8Array(
        await crypto.subtle.sign(
          'Ed25519',
          keys.privateKey,
          new TextEncoder().encode(message),
        ),
      ),
    ),
  })
  const login = async () => {
    const c = await auth.challenge(wallet)
    return auth.verify(await sign(c.message))
  }
  return {
    auth,
    options,
    wallet,
    sign,
    login,
    challenges,
    sessions,
    admin,
    secret,
    advance: (ms: number) => now += ms,
    roles: (v: boolean) => roles = v,
    fail: (v: string) => fail = v,
  }
}
Deno.test('canonical Admin proof, dedicated JWT and current verifier compatibility', async () => {
  const f = await fixture(), c = await f.auth.challenge(f.wallet)
  assert(/^[0-9a-f]{64}$/.test(c.nonce))
  assert(c.message.includes('Chain ID: solana:devnet'))
  assert(
    c.message.includes(
      'Sign in to AZCADE Admin. This does not authorize distribution.',
    ),
  )
  const r = await f.auth.verify(await f.sign(c.message))
  assert((await f.auth.session(r.token)).id === f.admin.id)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(f.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const existing = await verifyAdminJwt(r.token, key, 1800000000)
  assert(existing !== null && existing.sub === undefined)
  await rejected(
    () => f.auth.session(r.token, 'publication:write'),
    'FORBIDDEN',
  )
  await rejected(async () => f.auth.verify(await f.sign(c.message)))
  await f.auth.logout(r.token)
  await f.auth.logout(r.token)
  await rejected(() => f.auth.session(r.token))
})
Deno.test('signed context alterations and invalid signatures do not consume challenges', async () => {
  const f = await fixture(), c = await f.auth.challenge(f.wallet)
  for (
    const [a, b] of [
      ['azcade.fun', 'evil.invalid'],
      ['https://azcade.fun/admin', 'https://azcade.fun/admin/'],
      ['solana:devnet', 'solana:mainnet'],
      ['Sign in to AZCADE Admin.', 'Sign in to AZCADE Builder.'],
    ]
  ) {
    await rejected(async () =>
      f.auth.verify(await f.sign(c.message.replace(a, b)))
    )
  }
  const proof = await f.sign(c.message)
  await rejected(() =>
    f.auth.verify({ ...proof, signature: base58(new Uint8Array(64)) })
  )
  assert(f.challenges.has(c.nonce))
  await f.auth.verify(proof)
})
Deno.test('forbidden roles preserve valid challenge; revoked roles deny active sessions', async () => {
  const f = await fixture(),
    c = await f.auth.challenge(f.wallet),
    proof = await f.sign(c.message)
  f.roles(false)
  await rejected(() => f.auth.verify(proof), 'FORBIDDEN')
  assert(f.challenges.has(c.nonce))
  f.roles(true)
  const r = await f.auth.verify(proof)
  f.roles(false)
  await rejected(() => f.auth.session(r.token))
  f.roles(true)
  assert((await f.auth.session(r.token)).wallet === f.wallet)
})
Deno.test('challenge/session expiry, concurrent replay and malformed inputs fail closed', async () => {
  const f = await fixture(), c = await f.auth.challenge(f.wallet)
  f.advance(300000)
  await rejected(async () => f.auth.verify(await f.sign(c.message)))
  const c2 = await f.auth.challenge(f.wallet),
    p = await f.sign(c2.message),
    results = await Promise.allSettled([f.auth.verify(p), f.auth.verify(p)])
  assert(results.filter((r) => r.status === 'fulfilled').length === 1)
  const good = results.find((r) => r.status === 'fulfilled')
  assert(good?.status === 'fulfilled')
  f.advance(3600000)
  await rejected(() => f.auth.session(good.value.token))
  await rejected(() => f.auth.logout(good.value.token))
  await rejected(() => f.auth.challenge('0'))
  await rejected(() => f.auth.session('builder-or-player-credential'))
})
Deno.test('disabled, unknown and legacy config reject before storage access', async () => {
  const f = await fixture()
  for (
    const delta of [
      { enabled: false },
      { environment: 'production' },
      { cluster: 'mainnet' },
      { domain: 'azcade.zahdoan.space' },
      { uri: 'https://azcade.zahdoan.space/admin' },
      { origin: 'https://preview.invalid' },
      { sessionSecret: 'short' },
      { store: undefined },
    ]
  ) {
    await rejected(
      () => createAdminAuth({ ...f.options, ...delta } as typeof f.options),
      'INTERNAL',
    )
  }
})
Deno.test('all store failures are sanitized and consume failure yields no session', async () => {
  const f = await fixture()
  f.fail('issue')
  await rejected(() => f.auth.challenge(f.wallet), 'INTERNAL')
  f.fail('')
  const c = await f.auth.challenge(f.wallet), p = await f.sign(c.message)
  f.fail('consume')
  await rejected(() => f.auth.verify(p), 'INTERNAL')
  assert(f.sessions.size === 0 && f.challenges.has(c.nonce))
  f.fail('')
  const r = await f.auth.verify(p)
  f.fail('active')
  await rejected(() => f.auth.session(r.token), 'INTERNAL')
  f.fail('revoke')
  await rejected(() => f.auth.logout(r.token), 'INTERNAL')
})
Deno.test('signed Builder/player audience or issuer cannot authenticate or logout', async () => {
  const f = await fixture(),
    r = await f.login(),
    parts = r.token.split('.'),
    claims = JSON.parse(
      atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')),
    )
  const enc = (x: string) =>
    btoa(x).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(f.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  for (
    const delta of [
      { aud: 'azcade-builder' },
      { aud: 'azcade.fun' },
      { iss: 'https://azcade.fun/' },
      { iss: 'https://azcade.zahdoan.space/admin' },
      { sub: f.wallet },
    ]
  ) {
    const unsigned = parts[0] + '.' +
      enc(JSON.stringify({ ...claims, ...delta }))
    const token = unsigned + '.' +
      enc(
        String.fromCharCode(
          ...new Uint8Array(
            await crypto.subtle.sign(
              'HMAC',
              key,
              new TextEncoder().encode(unsigned),
            ),
          ),
        ),
      )
    await rejected(() => f.auth.session(token))
    await rejected(() => f.auth.logout(token))
  }
})
Deno.test('adapter database and unsafe configuration failures are sanitized', async () => {
  await rejected(
    () =>
      createAdminPostgresStore('postgres://remote.invalid/db', {
        localTest: true,
      }),
    'INTERNAL',
  )
  const store = createAdminPostgresStore(
    'postgres://postgres@127.0.0.1:1/postgres',
    { localTest: true },
  )
  try {
    await rejected(() => store.active('a'.repeat(64)), 'INTERNAL')
  } finally {
    await store.close()
  }
})

Deno.test('malformed nonnull session state is INTERNAL before credential binding', async () => {
  const f = await fixture(),
    r = await f.login(),
    valid = structuredClone([...f.sessions.values()][0])
  const malformed: unknown[] = [
    {},
    [],
    0,
    false,
    '',
    undefined,
    'private-marker',
    true,
    { ...valid, id: 'private-marker' },
    { ...valid, wallet: 'private-marker' },
    { ...valid, roles: [] },
    { ...valid, roles: [1] },
    { ...valid, roles: ['Unknown'] },
    { ...valid, capabilities: null },
    { ...valid, capabilities: [1] },
    { ...valid, capabilities: [] },
    { ...valid, sessionId: undefined },
    { ...valid, sessionId: 'private-marker' },
    { ...valid, expiresAt: 0 },
    { ...valid, expiresAt: 'private-marker' },
    { ...valid, expiresAt: '2030-02-30T00:00:00Z' },
    { ...valid, expiresAt: '2030-01-01' },
  ]
  for (const value of malformed) {
    f.options.store.active = () => Promise.resolve(value as ActiveAdmin)
    await rejected(() => f.auth.session(r.token), 'INTERNAL')
  }
  f.options.store.active = () => Promise.resolve(null)
  await rejected(() => f.auth.session(r.token))
  for (
    const value of [{ ...valid, sessionId: crypto.randomUUID() }, {
      ...valid,
      wallet: '1'.repeat(32),
    }, { ...valid, expiresAt: new Date(1800000000000).toISOString() }]
  ) {
    f.options.store.active = () => Promise.resolve(value)
    await rejected(() => f.auth.session(r.token))
  }
  for (
    const expiresAt of [
      valid.expiresAt.replace('Z', '+00:00'),
      '2030-01-01T07:00:00.123456+07:00',
    ]
  ) {
    f.options.store.active = () => Promise.resolve({ ...valid, expiresAt })
    assert((await f.auth.session(r.token)).id === valid.id)
  }
  assert(
    validateActiveAdmin({ ...valid, expiresAt: '2030-01-01T07:00:00+07:00' })
      .expiresAt === '2030-01-01T00:00:00.000Z',
  )
})
Deno.test('malformed successful login identity is sanitized INTERNAL', async () => {
  const f = await fixture(),
    c = await f.auth.challenge(f.wallet),
    proof = await f.sign(c.message)
  const consume = f.options.store.consume
  f.options.store.consume = async (...args) => {
    const r = await consume(...args)
    return r.outcome === 'ok'
      ? { ...r, admin: { ...r.admin, wallet: 'private-marker' } }
      : r
  }
  await rejected(() => f.auth.verify(proof), 'INTERNAL')
})

const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
Deno.test({
  name:
    'native Admin adapter atomically consumes proof and enforces current roles/revocation',
  ignore: !connection,
  async fn() {
    assert(
      connection &&
        ['localhost', '127.0.0.1'].includes(new URL(connection).hostname),
    )
    const sql = postgres(connection, { prepare: false, onnotice() {} }),
      store = createAdminPostgresStore(connection, { localTest: true })
    try {
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      await sql.unsafe('drop schema if exists azcade_admin cascade')
      const names = [
        '20261218010000_admin_identity.sql',
        '20261218020000_admin_login_outcome.sql',
        '20270101050000_admin_canonical_context.sql',
      ]
      for (const n of names) {
        await sql.unsafe(await Deno.readTextFile('supabase/migrations/' + n))
      }
      const f = await fixture(store),
        [a] =
          await sql`insert into azcade_admin.identities(wallet) values(${f.wallet}) returning id`
      await sql`insert into azcade_admin.roles(admin_id,role) values(${a.id},'Reviewer')`
      const c = await f.auth.challenge(f.wallet),
        proof = await f.sign(c.message)
      await rejected(() =>
        f.auth.verify({ ...proof, signature: base58(new Uint8Array(64)) })
      )
      const [unspent] =
        await sql`select consumed_at from azcade_admin.challenges where nonce=${c.nonce}`
      assert(unspent.consumed_at === null)
      const results = await Promise.allSettled([
        f.auth.verify(proof),
        f.auth.verify(proof),
      ])
      assert(results.filter((r) => r.status === 'fulfilled').length === 1)
      const result = results.find((r) => r.status === 'fulfilled')
      assert(result?.status === 'fulfilled')
      const token = result.value.token
      assert((await f.auth.session(token)).id === a.id)
      await sql`delete from azcade_admin.roles where admin_id=${a.id}`
      await rejected(() => f.auth.session(token))
      await f.auth.logout(token)
      await f.auth.logout(token)
      await sql`insert into azcade_admin.roles(admin_id,role) values(${a.id},'Reviewer')`
      await rejected(() => f.auth.session(token))
      const expired = await f.auth.challenge(f.wallet),
        expiredProof = await f.sign(expired.message)
      await sql`update azcade_admin.challenges set issued_at=issued_at-interval '6 minutes',expires_at=expires_at-interval '6 minutes' where nonce=${expired.nonce}`
      await rejected(() => f.auth.verify(expiredProof))
      const [expiredRow] =
        await sql`select consumed_at from azcade_admin.challenges where nonce=${expired.nonce}`
      assert(expiredRow.consumed_at === null)
      const c2 = await f.auth.challenge(f.wallet), p2 = await f.sign(c2.message)
      await sql`delete from azcade_admin.roles where admin_id=${a.id}`
      await rejected(() => f.auth.verify(p2), 'FORBIDDEN')
      const [unconsumed] =
        await sql`select consumed_at from azcade_admin.challenges where nonce=${c2.nonce}`
      assert(unconsumed.consumed_at === null)
      await sql`insert into azcade_admin.roles(admin_id,role) values(${a.id},'Reviewer')`
      await sql.unsafe(
        'alter table azcade_admin.sessions add constraint synthetic_consume_failure check(false) not valid',
      )
      await rejected(() => f.auth.verify(p2), 'INTERNAL')
      const [rollback] =
        await sql`select consumed_at from azcade_admin.challenges where nonce=${c2.nonce}`
      assert(rollback.consumed_at === null)
      await sql.unsafe(
        'alter table azcade_admin.sessions drop constraint synthetic_consume_failure',
      )
      const success = await f.auth.verify(p2)
      assert((await f.auth.session(success.token)).id === a.id)
      const [counts] =
        await sql`select count(*)::integer n from azcade_admin.sessions`
      assert(counts.n === 2)
      // Corrupt-provider fixture only in this disposable database, never deployed.
      await sql.unsafe(
        "create or replace function azcade_admin.active_session(p_hash text,p_issuer text,p_audience text) returns jsonb language sql as $$ select '{}'::jsonb $$",
      )
      await rejected(() => store.active('a'.repeat(64)), 'INTERNAL')
      await rejected(() => f.auth.session(success.token), 'INTERNAL')
    } finally {
      await store.close()
      await sql.end({ timeout: 1 })
    }
  },
})
