import postgres from 'postgres'
import { createCapacityProbe, ProbeFailure } from './probe.ts'
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
const credential = 'avw_' + 'A'.repeat(43)
const worker = '00000000-0000-4000-8000-000000000183'
const root = 'sb_secret_' + 'x'.repeat(32)
const bucket = 'azcade-private-apk-dev'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
Deno.test({
  name:
    'native capacity executor: committed claims, exact PUT and conservative recovery',
  ignore: !connection,
  fn: async () => {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, { prepare: false, onnotice: () => {} })
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(credential),
        ),
      ),
      (v) => v.toString(16).padStart(2, '0'),
    ).join('')
    await sql`insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at) values(${worker},${digest},array['probe'],clock_timestamp()+interval '1 hour')`
    let mode = 'ok', puts = 0, providerCalls = 0
    const objects = new Map<string, number>()
    const transport =
      (async (input: string | URL | Request, init?: RequestInit) => {
        providerCalls++
        const u = new URL(String(input)),
          path = u.pathname.replace('/storage/v1', '')
        const headers = new Headers(init?.headers)
        if (init?.method === 'PUT') {
          puts++
          assert(
            headers.get('apikey') === null &&
              headers.get('authorization') === null,
          )
          assert(
            headers.get('x-upsert') === 'false' &&
              headers.get('cache-control') === 'max-age=0',
          )
          assert(
            init?.credentials === 'omit' && init.redirect === 'error' &&
              init.signal,
          )
          const reader = (init.body as ReadableStream<Uint8Array>).getReader()
          let count = 0
          while (true) {
            const part = await reader.read()
            if (part.done) break
            assert(part.value.length <= 65536)
            count += part.value.length
          }
          assert(count === Number(headers.get('content-length')))
          if (mode === 'timeout') {
            throw new Error('private provider output must not escape')
          }
          if (count === 9 && mode !== 'oversize') {
            return new Response(
              mode === 'generic'
                ? '{}'
                : '{"statusCode":"413","code":"EntityTooLarge"}',
              { status: mode === 'crossSize' ? 404 : 400 },
            )
          }
          objects.set(path.split('/').at(-1)!, count)
          if (mode === 'dbfailure') {
            await sql`revoke execute on function azcade_builder.record_storage_probe(uuid,text,jsonb) from service_role`
          }
          return new Response('{}')
        }
        assert(headers.get('apikey') === root)
        if (path === '/bucket') return new Response('{}', { status: 409 })
        if (path === `/bucket/${bucket}`) {
          return Response.json({
            id: bucket,
            public: mode === 'public',
            file_size_limit: mode === 'cap' ? 9 : 8,
            allowed_mime_types: ['application/vnd.android.package-archive'],
          })
        }
        if (path.startsWith('/object/upload/sign/')) {
          const [state] =
            await sql`select count(*)::int n from azcade_builder.storage_probes where claimed_at is not null`
          assert(state.n > 0)
          const exp = Math.floor(Date.now() / 1000) + 7200
          const part = (x: object) =>
            btoa(JSON.stringify(x)).replaceAll('=', '').replaceAll('+', '-')
              .replaceAll('/', '_')
          const token = `${part({ alg: 'HS256' })}.${
            part({
              url: bucket + '/staging/' + path.split('/').at(-1),
              upsert: false,
              exp,
            })
          }.${'s'.repeat(43)}`
          return Response.json({ url: path + '?token=' + token })
        }
        if (mode === 'rotate') {
          await sql`update azcade_builder.artifact_workers set credential_hash=repeat('f',64) where id=${worker}`
        }
        const id = path.split('/').at(-1)!
        if (init?.method === 'HEAD') {
          return new Response(null, {
            status: objects.has(id) ? 200 : mode === 'crossMissing' ? 400 : 404,
          })
        }
        if (mode === 'crossMissing' && !objects.has(id)) {
          return Response.json({ code: 'NoSuchKey', statusCode: '404' }, {
            status: 413,
          })
        }
        return Response.json({
          size: objects.get(id),
          metadata: { size: 999999 },
        })
      }) as typeof fetch
    const probe = createCapacityProbe(connection, root, {
      localTest: true,
      transport,
    })
    async function job() {
      const [r] =
        await sql`insert into azcade_builder.storage_probes(project_ref,bucket,cap_bytes) values('tcqqicjicarycfwxbpks',${bucket},8) returning id`
      return r.id as string
    }
    async function fail(id: string, token = credential) {
      try {
        await probe.run(token, id)
      } catch (e) {
        assert(
          e instanceof ProbeFailure && !e.message.includes('provider output'),
        )
        return
      }
      throw new Error('Expected failure')
    }
    try {
      const id = await job()
      const pair = await Promise.allSettled([
        probe.run(credential, id),
        probe.run(credential, id),
      ])
      assert(
        pair.filter((x) => x.status === 'fulfilled').length === 1,
      )
      assert(
        pair.some((x) =>
          x.status === 'fulfilled' && x.value.outcome === 'verified'
        ),
      )
      assert(puts === 2)
      const calls = providerCalls
      await fail(id)
      assert(providerCalls === calls)
      mode = 'oversize'
      assert((await probe.run(credential, await job())).outcome === 'failed')
      mode = 'public'
      assert((await probe.run(credential, await job())).outcome === 'unknown')
      const blocked = await job()
      const before = providerCalls
      await fail(blocked)
      assert(providerCalls === before)
      await sql`update azcade_builder.artifact_workers set revoked_at=clock_timestamp() where id=${worker}`
      await fail(await job())
      assert(providerCalls === before)
      const [charges] =
        await sql`select sum(charge)::int n from azcade_builder.storage_probes`
      assert(charges.n === 54)
      for (
        const fault of [
          'crossMissing',
          'crossSize',
          'generic',
          'timeout',
          'dbfailure',
          'cap',
        ]
      ) {
        await sql.unsafe('drop schema azcade_builder cascade')
        const files = []
        for await (const file of Deno.readDir('supabase/migrations')) {
          files.push(file.name)
        }
        for (const file of files.sort()) {
          await sql.unsafe(
            await Deno.readTextFile('supabase/migrations/' + file),
          )
        }
        await sql`insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at) values(${worker},${digest},array['probe'],clock_timestamp()+interval '1 hour')`
        mode = fault
        const next = await job()
        if (fault === 'dbfailure') await fail(next)
        else {assert(
            (await probe.run(credential, next)).outcome ===
              (['generic', 'crossSize'].includes(fault) ? 'failed' : 'unknown'),
          )}
        const prior = providerCalls
        await fail(next)
        assert(providerCalls === prior)
        const [row] =
          await sql`select charge::int n from azcade_builder.storage_probes where id=${next}`
        assert(row.n === 18)
      }
    } finally {
      await probe.close()
      await sql.end()
    }
  },
})
