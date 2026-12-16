import postgres from 'postgres'
import { CopyFailure, createCopyPreparer } from './copy.ts'
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
const credential = 'avw_' + 'A'.repeat(43)
function assert(v: unknown): asserts v {
  if (!v) throw Error('Assertion failed')
}
Deno.test({
  name:
    'native copy: one write, observed size, bound URL and conservative recovery',
  ignore: !connection,
  fn: async () => {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, {
      prepare: false,
      max: 1,
      onnotice: () => {},
    })
    const fixture = await Deno.readTextFile(
      'supabase/tests/artifact_workers.sql',
    )
    await sql.unsafe(fixture.split('\\if')[0] + 'commit;')
    const worker = '50000000-0000-0000-0000-000000000166'
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(credential),
        ),
      ),
      (v) => v.toString(16).padStart(2, '0'),
    ).join('')
    await sql`update azcade_builder.artifact_workers set credential_hash=${digest} where id=${worker}`
    await sql`update azcade_builder.artifact_policy set enabled=true,enforced_cap=1,verified_at=clock_timestamp(),evidence_reference=gen_random_uuid(),effective_cap_approved=true`
    await sql`update azcade_builder.artifact_uploads set capability_ciphertext=decode(repeat('ab',16),'hex'),capability_nonce=decode(repeat('ab',12),'hex'),capability_key_version=1,expires_at=clock_timestamp()+interval '2 hours'`
    await sql`update azcade_builder.games set draft_revision_id='20000000-0000-0000-0000-000000000166'`
    await sql`update azcade_builder.revisions set artifact_reference='40000000-0000-0000-0000-000000000166',version=version+1`
    let copies = 0, present = false, uncertain = false
    const transport: typeof fetch = async (input, init) => {
      await Promise.resolve()
      const u = new URL(String(input))
      assert(u.origin === 'https://tcqqicjicarycfwxbpks.supabase.co')
      if (u.pathname.endsWith('/object/copy')) {
        copies++
        assert(new Headers(init?.headers).get('x-upsert') === 'false')
        if (uncertain) throw Error('simulated transport loss')
        present = true
        return Response.json({ Key: 'opaque' })
      }
      if (init?.method === 'HEAD') {
        return new Response(null, {
          status: u.pathname.includes('/final/') && !present ? 404 : 200,
        })
      }
      if (u.pathname.includes('/object/info/')) {
        return Response.json({ size: 1, metadata: { size: 999 } })
      }
      if (u.pathname.includes('/object/sign/')) {
        const ttl = JSON.parse(String(init?.body)).expiresIn
        const key = u.pathname.split('/object/sign/')[1]
        const payload = btoa(
          JSON.stringify({
            url: key,
            exp: Math.floor(Date.now() / 1000) + ttl,
          }),
        ).replaceAll('=', '')
        return Response.json({
          signedURL: `/object/sign/${key}?token=e30.${payload}.signature`,
        })
      }
      throw Error('Unexpected private operation')
    }
    const repo = createCopyPreparer(connection, 'sb_secret_' + 'x'.repeat(32), {
      localTest: true,
      transport,
    })
    try {
      const [lease] =
        await sql`select * from azcade_builder.lease_artifact(${worker},${digest})`
      const results = await Promise.all([
        repo.prepare(credential, lease.id, 1),
        repo.prepare(credential, lease.id, 1),
      ])
      assert(
        copies === 1 && results.some((r) => r.status === 'ready'),
      )
      const [obs] =
        await sql`select count(*) as n from azcade_builder.artifact_copy_observations`
      assert(Number(obs.n) === 1)
      const [r] = await sql`select version from azcade_builder.revisions`
      assert(Number(r.version) === 3)
      await repo.prepare(credential, lease.id, 1)
      assert(copies === 1)
      let denied = false
      try {
        await repo.prepare(credential, lease.id, 2)
      } catch (e) {
        denied = e instanceof CopyFailure && e.code === 'CONFLICT'
      }
      assert(denied)
      await sql`select azcade_builder.report_artifact(${worker},${digest},${lease.id},1,'{"outcome":"retryable","code":"toolchain"}'::jsonb)`
      try {
        await repo.prepare(credential, lease.id, 1)
        throw Error('accepted reported lease')
      } catch (e) {
        assert(e instanceof CopyFailure && e.code === 'CONFLICT')
      }
      // The old artifact is reclaimed with a newer lease; observation replay is read-only.
      const [next] =
        await sql`select * from azcade_builder.lease_artifact(${worker},${digest})`
      await repo.prepare(credential, next.id, Number(next.generation))
      assert(copies === 1)
      await sql`update azcade_builder.artifact_workers set revoked_at=clock_timestamp() where id=${worker}`
      try {
        await repo.prepare(credential, next.id, Number(next.generation))
        throw Error('accepted revoked')
      } catch (e) {
        assert(e instanceof CopyFailure && e.code === 'UNAUTHORIZED')
      }
      const [quota] =
        await sql`select bool_and(staging_charge=cap_bytes and copy_charge=cap_bytes and copy_unresolved) as held from azcade_builder.artifact_uploads`
      assert(quota.held)
      await sql`update azcade_builder.artifact_workers set revoked_at=null where id=${worker}`
      await sql`select azcade_builder.report_artifact(${worker},${digest},${next.id},${
        Number(next.generation)
      },'{"outcome":"failed","code":"apk"}'::jsonb)`
      const [second] =
        await sql`select * from azcade_builder.lease_artifact(${worker},${digest})`
      present = false
      uncertain = true
      assert(
        (await repo.prepare(credential, second.id, 1)).status === 'pending',
      )
      const written = copies
      assert(
        (await repo.prepare(credential, second.id, 1)).status === 'pending' &&
          copies === written,
      )
      present = true
      uncertain = false
      assert(
        (await repo.prepare(credential, second.id, 1)).status === 'ready' &&
          copies === written,
      )
      await sql`update azcade_builder.artifact_workers set credential_hash=${
        'c'.repeat(64)
      } where id=${worker}`
      try {
        await repo.prepare(credential, second.id, 1)
        throw Error('accepted rotation')
      } catch (e) {
        assert(e instanceof CopyFailure && e.code === 'UNAUTHORIZED')
      }
    } finally {
      await repo.close()
      await sql.end()
    }
  },
})
