import { canonicalJSON } from './model.ts'
import postgres from 'postgres'
import { createBuilderRuntime } from '../auth/bootstrap.ts'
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
    'native HTTP draft CRUD with real SIWS, PostgreSQL and current FE client',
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
    const runtime = await createBuilderRuntime((k) => env[k], {
      localTest: true,
    })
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
      const a = await signin(), b = await signin()
      const created = await a.createGame({ name: 'Private draft' }, 'create')
      assert(created.status === 201 && created.etag)
      const { game, revision } = created.data
      assert(created.etag === `"revision:${revision.id}:1"`)
      const initial = await a.revision(game.id, revision.id)
      assert(initial.etag === created.etag)
      assert(
        revision.artifact === null && revision.predecessorRevisionId === null,
      )
      const retry = await a.createGame({ name: 'Private draft' }, 'create')
      assert(canonicalJSON(retry) === canonicalJSON(created))
      assert(
        (await a.games()).data.length === 1 &&
          (await b.games()).data.length === 0,
      )
      assert((await a.game(game.id)).data.game.id === game.id)
      assert((await a.revisions(game.id)).data.length === 1)
      assert(
        (await a.review(game.id, revision.id)).data.decisions.length === 0,
      )
      assert((await a.metadataOptions()).data.assets.length === 0)
      const path = `games/${game.id}/revisions/${revision.id}`
      for (
        const read of [
          `games/${game.id}`,
          `games/${game.id}/revisions`,
          path,
          path + '/review',
        ]
      ) {
        assert((await raw(read, tokens[1])).status === 403)
        assert((await raw(read, null)).status === 401)
        assert((await raw(read, 'wrong')).status === 401)
      }
      assert(
        (await raw(
          `games/${game.id}/revisions`,
          tokens[1],
          'POST',
          JSON.stringify({ baseRevisionId: revision.id }),
          { 'Idempotency-Key': 'foreign' },
        )).status === 403,
      )
      assert(
        (await raw(
          path,
          tokens[1],
          'PATCH',
          JSON.stringify({ metadata: revision.metadata }),
          { 'Idempotency-Key': 'foreign', 'If-Match': created.etag },
        )).status === 403,
      )
      assert(
        (await raw(
          `games/${game.id}/revisions`,
          tokens[0],
          'POST',
          JSON.stringify({ baseRevisionId: 'invalid' }),
          { 'Idempotency-Key': 'invalid' },
        )).status === 400,
      )
      const changed = {
        metadata: { ...revision.metadata, description: 'Saved' },
      }
      const headers = { 'Idempotency-Key': 'patch', 'If-Match': created.etag }
      const patch = await raw(
        path,
        tokens[0],
        'PATCH',
        JSON.stringify(changed),
        headers,
      )
      assert(
        patch.status === 200 &&
          patch.headers.get('etag') === `"revision:${revision.id}:2"`,
      )
      const replay = await raw(
        path,
        tokens[0],
        'PATCH',
        JSON.stringify(changed),
        headers,
      )
      assert(
        replay.status === patch.status &&
          replay.headers.get('etag') === patch.headers.get('etag') &&
          canonicalJSON(JSON.parse(replay.data)) ===
            canonicalJSON(JSON.parse(patch.data)),
      )
      assert(
        (await raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
          ...headers,
          'Idempotency-Key': 'stale',
        })).status === 409,
      )
      assert(
        (await raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
          'Idempotency-Key': 'missing',
        })).status === 409,
      )
      assert(
        (await raw('games', tokens[0], 'POST', '{"name":"changed"}', {
          'Idempotency-Key': 'create',
        })).status === 409,
      )
      const tag = (await a.revision(game.id, revision.id)).etag
      for (const invalid of [`W/${tag}`, '*', `${tag}, ${tag}`]) {
        assert(
          (await raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
            'Idempotency-Key': crypto.randomUUID(),
            'If-Match': invalid,
          })).status === 409,
        )
      }
      const race = await Promise.all(
        ['r1', 'r2'].map((key) =>
          raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
            'Idempotency-Key': key,
            'If-Match': tag,
          })
        ),
      )
      assert(
        race.filter((r) => r.status === 200).length === 1 &&
          race.filter((r) => r.status === 409).length === 1,
      )
      assert(
        (await raw('games', tokens[0], 'POST', ' '.repeat(65536) + '{}', {
          'Idempotency-Key': 'large',
        })).status === 413,
      )
      assert(
        (await raw('games', tokens[0], 'POST', '{"name":"ok","extra":true}', {
          'Idempotency-Key': 'extra',
        })).status === 400,
      )
      assert((await raw('games/not-a-uuid', tokens[0])).status === 400)
      assert(
        (await raw('games', tokens[0], 'OPTIONS', undefined, {
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers':
            'Authorization,Content-Type,Idempotency-Key,If-Match',
        })).status === 204,
      )
      assert(
        (await raw('games', tokens[0], 'OPTIONS', undefined, {
          'Access-Control-Request-Method': 'DELETE',
        })).status === 403,
      )
      assert(
        (await raw('games', tokens[0], 'GET', undefined, {
          Origin: 'https://evil.invalid',
        })).status === 403,
      )
      assert(
        patch.headers.get('cache-control') === 'no-store, no-transform' &&
          patch.headers.get('vary') === 'Origin',
      )
      // Persisted review fixture only, no upload/review-write endpoint is enabled.
      const decision = crypto.randomUUID()
      await sql.begin(async (tx) => {
        await tx`update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp(),version=version+1 where id=${revision.id}`
        await tx`insert into azcade_builder.review_decisions(id,revision_id,outcome,actor_builder_id) values(${decision},${revision.id},'requestChanges',${game.ownerId})`
        await tx`insert into azcade_builder.feedback(revision_id,decision_id,message) values(${revision.id},${decision},'Revise the description')`
        await tx`update azcade_builder.revisions set review_state='changesRequested',latest_decision_id=${decision},version=version+1 where id=${revision.id}`
      })
      const history = await a.review(game.id, revision.id)
      assert(
        history.data.decisions.length === 1 &&
          history.data.review.decisionId === decision &&
          history.data.review.feedback[0].message === 'Revise the description',
      )
      assert(!JSON.stringify(history.data).includes('actor_builder_id'))
      const next = await a.createRevision(game.id, {
        baseRevisionId: revision.id,
      }, 'next')
      assert(
        next.status === 201 &&
          next.data.predecessorRevisionId === revision.id &&
          next.data.artifact === null,
      )
      const nextRetry = await a.createRevision(game.id, {
        baseRevisionId: revision.id,
      }, 'next')
      assert(canonicalJSON(nextRetry) === canonicalJSON(next))
      assert((await a.revisions(game.id)).data.length === 2)
      const restarted = await createBuilderRuntime((k) => env[k], {
        localTest: true,
      })
      try {
        const response = await restarted.fetch(
          new Request(baseUrl + 'v1/dev/games', {
            headers: { Authorization: 'Bearer ' + tokens[0] },
          }),
        )
        assert(response.status === 200 && (await response.json()).length === 1)
      } finally {
        await restarted.close()
      }
      await a.logout()
      assert((await raw('games', tokens[0])).status === 401)
      // CRUD does not consume the ten-operation SIWS limiter (4 sign-in calls + logout).
      assert((await b.games()).status === 200)
      await sql`alter table azcade_builder.revisions rename column latest_decision_id to unavailable_decision`
      const unavailable = await createBuilderRuntime((k) => env[k], {
        localTest: true,
      })
      try {
        const drafts = await unavailable.fetch(
          new Request(baseUrl + 'v1/dev/games', {
            headers: { Authorization: 'Bearer ' + tokens[1] },
          }),
        )
        assert(drafts.status === 503)
        await drafts.text()
        const auth = await unavailable.fetch(
          new Request(baseUrl + 'v1/dev/auth/challenge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              wallet: base58(crypto.getRandomValues(new Uint8Array(32))),
            }),
          }),
          { remoteAddr: { transport: 'tcp', hostname: '127.0.0.1' } },
        )
        assert(auth.status === 200)
        await auth.text()
      } finally {
        await unavailable.close()
        await sql`alter table azcade_builder.revisions rename column unavailable_decision to latest_decision_id`
      }
    } finally {
      await server.shutdown()
      await runtime.close()
      await sql.end()
    }
  },
})
