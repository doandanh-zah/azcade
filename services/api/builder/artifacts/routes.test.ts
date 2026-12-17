import { canonicalJSON } from '../revisions/model.ts'
import { createApp } from '../../app.ts'
import { createBuilderAuth } from '../auth/core.ts'
import { createPostgresStore } from '../auth/postgres.ts'
import { createRevisionRepository } from '../revisions/postgres.ts'
import { createGrantRepository } from './grants.ts'
import { createFinalizeRepository } from './finalize.ts'
import { createPrivateStorage, StorageFailure } from './storage.ts'
import postgres from 'postgres'
import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
function base58(bytes: Uint8Array) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = 0n, result = ''
  for (const b of bytes) n = n * 256n + BigInt(b)
  while (n) {
    result = alphabet[Number(n % 58n)] + result
    n /= 58n
  }
  for (const b of bytes) {
    if (b) break
    result = '1' + result
  }
  return result
}
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
Deno.test({
  name:
    'native artifact HTTP with real SIWS, durable PostgreSQL and mocked provider',
  ignore: !connection,
  async fn() {
    assert(
      connection &&
        ['localhost', '127.0.0.1'].includes(new URL(connection).hostname),
    )
    const sql = postgres(connection, { prepare: false, onnotice() {} })
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      AZCADE_ENV: 'dev',
      BUILDER_AUTH_ENABLED: 'true',
      BUILDER_DATABASE_URL: connection,
      BUILDER_PORTAL_ORIGIN: 'https://builder.example.invalid',
      BUILDER_SIWS_DOMAIN: 'builder.example.invalid',
      BUILDER_SIWS_URI: 'https://builder.example.invalid/auth',
      BUILDER_SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    }
    await sql.unsafe(
      'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
    )
    await sql`drop schema if exists azcade_builder cascade`
    const migrations = []
    for await (const f of Deno.readDir('supabase/migrations')) {
      if (f.name.endsWith('.sql')) migrations.push(f.name)
    }
    for (const name of migrations.sort()) {
      await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${name}`))
    }
    const store = createPostgresStore(connection, { localTest: true })
    const auth = await createBuilderAuth({
      domain: env.BUILDER_SIWS_DOMAIN,
      uri: env.BUILDER_SIWS_URI,
      sessionSecret: env.BUILDER_SESSION_SECRET,
      store,
    })
    const repository = createRevisionRepository(connection, { localTest: true })
    let mode = 'ok', calls = 0
    const codec = createPrivateStorage({
      origin: 'https://storage.example.test',
      bucket: 'private-apks',
      capBytes: 52428800,
    }, 'sb_secret_' + 'x'.repeat(32))
    const grants = createGrantRepository(connection, {
      ...codec,
      validateBucket: () => Promise.resolve(),
      uploadGrant(id: string) {
        calls++
        if (mode === 'unknown') throw new StorageFailure('unknown')
        const exp = Math.floor(Date.now() / 1000) + 7200
        const part = (v: object) =>
          btoa(JSON.stringify(v)).replaceAll('=', '').replaceAll('+', '-')
            .replaceAll('/', '_')
        const token = `${part({ alg: 'HS256' })}.${
          part({ url: `private-apks/staging/${id}`, upsert: false, exp })
        }.${'s'.repeat(43)}`
        return Promise.resolve({
          uploadUrl:
            `https://storage.example.test/storage/v1/object/upload/sign/private-apks/staging/${id}?token=${token}`,
          expiresAt: new Date(exp * 1000).toISOString(),
        })
      },
    }, { localTest: true })
    const finalizer = createFinalizeRepository(connection, { localTest: true })
    const common = {
      enabled: true,
      portalOrigin: env.BUILDER_PORTAL_ORIGIN,
      auth,
    }
    const app = createApp(
      { cluster: 'devnet', programId: null },
      { ...common, limiter: store },
      { ...common, repository },
      { ...common, grants, finalizer },
    )
    const runtime = {
      fetch: (r: Request, _info?: unknown) =>
        app.fetch(r, { trustedBuilderClientKey: 'a'.repeat(64) }),
    }
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      (r, info) => runtime.fetch(r, info),
    )
    const baseUrl = `http://127.0.0.1:${server.addr.port}/api/`
    const tokens: string[] = []
    const send = async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.set('Origin', env.BUILDER_PORTAL_ORIGIN)
      const response = await fetch(url, { ...init, headers })
      if (!url.includes('/auth/')) {
        assert(
          response.headers.get('cache-control') === 'no-store, no-transform',
        )
      }
      if (url.endsWith('/verify') && response.ok) {
        tokens.push((await response.clone().json()).token)
      }
      return response
    }
    const raw = async (
      path: string,
      token: string | null,
      method = 'GET',
      body?: string,
      extra: Record<string, string> = {},
    ) => {
      const response = await fetch(baseUrl + 'v1/dev/' + path, {
        method,
        headers: {
          Origin: env.BUILDER_PORTAL_ORIGIN,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...extra,
        },
        body,
      })
      assert(response.headers.get('cache-control') === 'no-store, no-transform')
      const data = await response.text()
      return { status: response.status, data, headers: response.headers }
    }
    const signin = async () => {
      const client = createBuilderClient({ baseUrl, fetch: send })
      const keys = await crypto.subtle.generateKey('Ed25519', true, [
        'sign',
        'verify',
      ])
      assert('publicKey' in keys)
      const wallet = base58(
        new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
      )
      const challenge = await client.challenge(wallet)
      const message = challenge.data.message
      const signature = base58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(message),
          ),
        ),
      )
      await client.verify({ wallet, message, signature })
      return client
    }
    try {
      const a = await signin()
      await signin()
      const made = await a.createGame({ name: 'Upload fixture' }, 'create')
      const { game, revision } = made.data
      const path = `games/${game.id}/revisions/${revision.id}/uploads`
      const input = { byteLength: 10, sha256: 'a'.repeat(64) }
      const post = (
        suffix = '',
        key: string = crypto.randomUUID(),
        tag: string | null = made.etag,
        body: unknown = input,
        token = tokens[0],
      ) =>
        raw(path + suffix, token, 'POST', JSON.stringify(body), {
          'Idempotency-Key': key,
          ...(tag ? { 'If-Match': tag } : {}),
        })
      assert((await post()).status === 503)
      await sql`update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,verified_at=clock_timestamp(),evidence_reference=gen_random_uuid(),effective_cap_approved=true`
      for (
        const tag of [
          null,
          'stale',
          `W/${made.etag}`,
          '*',
          `${made.etag}, ${made.etag}`,
        ]
      ) assert((await post('', crypto.randomUUID(), tag)).status === 409)
      assert(
        (await post('', 'other', made.etag, input, tokens[1])).status === 403,
      )
      assert(
        (await post('', 'extra', made.etag, { ...input, extra: true }))
          .status === 400,
      )
      assert(
        (await raw(path, tokens[0], 'POST', ' '.repeat(65536) + '{}', {
          'Idempotency-Key': 'big',
        })).status === 413,
      )
      assert(
        (await raw(path.replace(game.id, 'bad'), tokens[0], 'POST', '{}'))
          .status === 400,
      )
      assert(
        (await raw(path, tokens[0], 'POST', '{}', {
          Origin: 'https://evil.invalid',
        })).status === 403,
      )
      for (const suffix of ['', '/' + crypto.randomUUID() + '/finalize']) {
        assert(
          (await raw(path + suffix, null, 'OPTIONS', undefined, {
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers':
              'Authorization,Content-Type,Idempotency-Key,If-Match',
          })).status === 204,
        )
        assert(
          (await raw(path + suffix, null, 'OPTIONS', undefined, {
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'x-extra',
          })).status === 403,
        )
        const absent = createApp(
          { cluster: 'devnet', programId: null },
          undefined,
          { ...common, repository },
        )
        const disabled = await absent.request('/api/v1/dev/' + path + suffix, {
          method: 'POST',
        })
        assert(disabled.status === 503)
        await disabled.text()
      }
      const prior = await sql.begin(async (tx) => {
        const [r] =
          await tx`insert into azcade_builder.revisions(game_id,metadata,review_state,submitted_at) values(${game.id},'{"name":"Previous"}','inReview',clock_timestamp()) returning id`
        const [d] =
          await tx`insert into azcade_builder.review_decisions(revision_id,outcome,actor_builder_id) values(${r.id},'approve',${game.ownerId}) returning id`
        await tx`update azcade_builder.revisions set review_state='approved',latest_decision_id=${d.id} where id=${r.id}`
        await tx`update azcade_builder.games set published_revision_id=${r.id} where id=${game.id}`
        return r.id as string
      })

      const grant = await post('', 'grant')
      assert(grant.status === 201)
      assert(
        calls === 1 &&
          grant.headers.get('etag') === `"revision:${revision.id}:2"`,
      )
      const upload = JSON.parse(grant.data).uploadId
      const [empty] =
        await sql`select count(*) as n from azcade_builder.artifacts`
      assert(Number(empty.n) === 0)
      assert(
        (await post('', 'grant', made.etag, { ...input, byteLength: 11 }))
          .status === 409,
      )
      const suffix = '/' + upload + '/finalize'
      assert(
        (await post(suffix, 'bad', grant.headers.get('etag'), { extra: true }))
          .status === 400,
      )
      assert(
        (await post(suffix, 'bad', grant.headers.get('etag'), {}, tokens[1]))
          .status === 403,
      )
      assert(
        (await post('/bad/finalize', 'bad', grant.headers.get('etag'), {}))
          .status === 400,
      )
      const done = await post(suffix, 'final', grant.headers.get('etag'), {})
      assert(done.status === 202)
      assert(JSON.parse(done.data).status === 'pending')
      const poll = await raw(path.replace('/uploads', '/artifact'), tokens[0])
      assert(
        poll.status === 202 &&
          JSON.parse(poll.data).validationStatus === 'pending',
      )
      await sql`update azcade_builder.revisions set version=version+1 where id=${revision.id}`
      const retry = await post('', 'grant')
      assert(
        retry.data === grant.data &&
          retry.headers.get('etag') === grant.headers.get('etag') &&
          calls === 1,
      )
      const again = await post(suffix, 'final', grant.headers.get('etag'), {})
      assert(
        canonicalJSON(JSON.parse(again.data)) ===
            canonicalJSON(JSON.parse(done.data)) &&
          again.headers.get('etag') === done.headers.get('etag'),
      )
      assert(
        (await post(suffix, 'another', `"revision:${revision.id}:4"`, {}))
          .status === 409,
      )
      const [counts] =
        await sql`select (select count(*) from azcade_builder.artifacts) as artifacts,(select count(*) from azcade_builder.artifact_jobs) as jobs`
      assert(Number(counts.artifacts) === 1 && Number(counts.jobs) === 1)
      mode = 'unknown'
      assert(
        (await post('', 'unknown', `"revision:${revision.id}:4"`)).status ===
          503,
      )
      mode = 'ok'
      assert(
        (await post('', 'unknown', `"revision:${revision.id}:4"`)).status ===
            503 && Number(calls) === 2,
      )
      await sql`revoke insert on azcade_builder.game_operations from service_role`
      try {
        assert(
          (await post('', 'lost', `"revision:${revision.id}:5"`)).status ===
            503,
        )
      } finally {
        await sql`grant insert on azcade_builder.game_operations to service_role`
      }
      assert(
        (await post('', 'lost', `"revision:${revision.id}:5"`)).status ===
            503 && Number(calls) === 3,
      )
      const [pointer] =
        await sql`select published_revision_id from azcade_builder.games where id=${game.id}`
      assert(pointer.published_revision_id === prior)
      const isolated = createApp(
        { cluster: 'devnet', programId: null },
        undefined,
        undefined,
        { ...common, grants, finalizer },
      )
      const isolatedReplay = await isolated.request('/api/v1/dev/' + path, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + tokens[0],
          'Content-Type': 'application/json',
          'Idempotency-Key': 'grant',
        },
        body: JSON.stringify(input),
      })
      assert(isolatedReplay.status === 201)
      await isolatedReplay.text()
      await sql`update azcade_builder.sessions set revoked_at=clock_timestamp() where builder_id=${game.ownerId}`
      assert((await post('', 'grant')).status === 401)
      assert(
        (await post(suffix, 'final', grant.headers.get('etag'), {})).status ===
          401,
      )
    } finally {
      await server.shutdown()
      await grants.close()
      await finalizer.close()
      await repository.close()
      await store.close()
      await sql.end()
    }
  },
})
