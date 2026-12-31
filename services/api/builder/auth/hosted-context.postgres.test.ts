import postgres from 'postgres'
import { canonicalJSON } from '../revisions/model.ts'
import { AZCADE_DEV_URL, createHostedReader } from './hosted.ts'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
function reader(values: Record<string, string | undefined>) {
  return (key: string) => values[key]
}
function root() {
  return 'sb_secret_' + crypto.randomUUID() + crypto.randomUUID()
}
import { createBuilderRuntime } from './bootstrap.ts'
import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'
function base58(bytes: Uint8Array) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = 0n, result = ''
  for (const byte of bytes) n = n * 256n + BigInt(byte)
  while (n) {
    result = alphabet[Number(n % 58n)] + result
    n /= 58n
  }
  for (const byte of bytes) {
    if (byte) break
    result = '1' + result
  }
  return result
}
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
Deno.test({
  name:
    'canonical native login preserves ownership and receipts while rejecting old context',
  ignore: !connection,
  async fn() {
    assert(
      connection &&
        ['localhost', '127.0.0.1'].includes(new URL(connection).hostname),
    )
    const sql = postgres(connection, { prepare: false, onnotice() {} })
    const runtimes: Awaited<ReturnType<typeof createBuilderRuntime>>[] = []
    const servers: Deno.HttpServer[] = []
    try {
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      await sql`drop schema if exists azcade_builder cascade`
      const migrations = []
      for await (const file of Deno.readDir('supabase/migrations')) {
        if (file.name.endsWith('.sql')) migrations.push(file.name)
      }
      for (const name of migrations.sort()) {
        await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${name}`))
      }
      const provider = {
        SUPABASE_URL: AZCADE_DEV_URL,
        BUILDER_DATABASE_URL: connection,
        SUPABASE_SECRET_KEYS: JSON.stringify({ default: root() }),
      }
      const current = await createHostedReader(reader(provider))
      const legacy = await createHostedReader(reader({
        ...provider,
        BUILDER_PORTAL_ORIGIN: 'https://azcade.zahdoan.space',
        BUILDER_SIWS_DOMAIN: 'azcade.zahdoan.space',
        BUILDER_SIWS_URI: 'https://azcade.zahdoan.space/',
      }))
      assert(
        current('BUILDER_SESSION_SECRET') === legacy('BUILDER_SESSION_SECRET'),
      )
      const start = async (read: ReturnType<typeof reader>) => {
        const runtime = await createBuilderRuntime(read, { localTest: true })
        runtimes.push(runtime)
        const server = Deno.serve({
          hostname: '127.0.0.1',
          port: 0,
          onListen() {},
        }, (r, i) => runtime.fetch(r, i))
        servers.push(server)
        const baseUrl = `http://127.0.0.1:${server.addr.port}/api/`
        let token = ''
        const send = async (url: string, init?: RequestInit) => {
          const headers = new Headers(init?.headers)
          headers.set('Origin', read('BUILDER_PORTAL_ORIGIN')!)
          const response = await fetch(url, { ...init, headers })
          if (url.endsWith('/verify') && response.status === 200) {
            token = (await response.clone().json()).token
          }
          return response
        }
        return {
          client: createBuilderClient({ baseUrl, fetch: send }),
          baseUrl,
          token: () => token,
        }
      }
      const old = await start(legacy), fresh = await start(current)
      const keys = await crypto.subtle.generateKey('Ed25519', true, [
        'sign',
        'verify',
      ])
      assert('publicKey' in keys)
      const wallet = base58(
        new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
      )
      const sign = async (message: string) =>
        base58(
          new Uint8Array(
            await crypto.subtle.sign(
              'Ed25519',
              keys.privateKey,
              new TextEncoder().encode(message),
            ),
          ),
        )
      const oldChallenge = (await old.client.challenge(wallet)).data
      const oldProof = {
        wallet,
        message: oldChallenge.message,
        signature: await sign(oldChallenge.message),
      }
      const original = await old.client.verify(oldProof)
      const created = await old.client.createGame({
        name: 'Synthetic migration draft',
      }, 'canonical-migration')
      assert(created.status === 201)
      const raw = async (
        path: string,
        method: string,
        token?: string,
        body?: unknown,
        origin = current('BUILDER_PORTAL_ORIGIN')!,
      ) => {
        const response = await fetch(fresh.baseUrl + 'v1/dev/' + path, {
          method,
          headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        await response.body?.cancel()
        return response
      }
      for (
        const origin of [
          'https://azcade.zahdoan.space',
          'https://azcade-builder.vercel.app',
          'https://www.azcade.fun',
          'http://azcade.fun',
          AZCADE_DEV_URL,
          'https://azcade-builder-preview.vercel.app',
          'https://azcade.fun.attacker.invalid',
        ]
      ) {
        for (const method of ['OPTIONS', 'GET']) {
          const response = await raw(
            'games',
            method,
            undefined,
            undefined,
            origin,
          )
          assert(
            response.status === 403 &&
              !response.headers.has('Access-Control-Allow-Origin'),
          )
        }
      }
      assert((await raw('games', 'GET', old.token())).status === 401)
      assert(
        (await raw('auth/verify', 'POST', undefined, oldProof)).status === 401,
      )
      const challenge = (await fresh.client.challenge(wallet)).data
      assert(
        challenge.message.startsWith(
          'azcade.fun wants you to sign in',
        ),
      )
      assert(
        challenge.message.includes('\nURI: https://azcade.fun/\n'),
      )
      assert(challenge.message.includes('solana:devnet'))
      for (
        const message of [
          challenge.message.replace(
            'azcade.fun wants',
            'azcade.zahdoan.space wants',
          ),
          challenge.message.replace(
            'URI: https://azcade.fun/',
            'URI: https://azcade.fun/wrong',
          ),
        ]
      ) {
        assert(
          (await raw('auth/verify', 'POST', undefined, {
            wallet,
            message,
            signature: await sign(message),
          })).status === 401,
        )
      }
      const verified = await fresh.client.verify({
        wallet,
        message: challenge.message,
        signature: await sign(challenge.message),
      })
      assert(verified.builder.id === original.builder.id)
      assert((await fresh.client.games()).data[0].id === created.data.game.id)
      assert(
        (await fresh.client.game(created.data.game.id)).data.game.ownerId ===
          original.builder.id,
      )
      assert(
        (await fresh.client.revision(
          created.data.game.id,
          created.data.revision.id,
        )).etag === created.etag,
      )
      const replay = await fresh.client.createGame({
        name: 'Synthetic migration draft',
      }, 'canonical-migration')
      assert(canonicalJSON(replay) === canonicalJSON(created))
      assert((await raw('games', 'GET', old.token())).status === 401)
      const capabilities =
        await sql`select capability from azcade_builder.capabilities where builder_id = ${verified.builder.id}`
      assert(capabilities.length === 0)
      const identities =
        await sql`select id from azcade_builder.identities where wallet = ${wallet}`
      assert(
        identities.length === 1 && identities[0].id === original.builder.id,
      )
      await fresh.client.logout()
      assert((await raw('games', 'GET', fresh.token())).status === 401)
    } finally {
      for (const server of servers) await server.shutdown()
      for (const runtime of runtimes) await runtime.close()
      await sql.end()
    }
  },
})
