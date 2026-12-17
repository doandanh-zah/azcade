import { Hono } from 'hono'
import postgres from 'postgres'
import { bindValidatorBridge, createValidatorBridge } from './bridge.ts'

const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
Deno.test({
  name:
    'native PostgreSQL internal lease/report HTTP and credential boundaries',
  ignore: !connection,
  fn: async () => {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, {
      max: 1,
      prepare: false,
      onnotice: () => {},
    })
    const bridge = createValidatorBridge(connection, { localTest: true })
    const app = new Hono()
    bindValidatorBridge(app, bridge)
    const token = 'avw_' + 'A'.repeat(43)
    const hash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)),
      ),
      (v) => v.toString(16).padStart(2, '0'),
    ).join('')
    const request = (path: string, body: unknown = {}, bearer = token) =>
      app.request('/internal/artifacts/' + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + bearer },
        body: JSON.stringify(body),
      })
    try {
      await sql`drop schema if exists azcade_builder cascade`
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      const migrations = []
      for await (const f of Deno.readDir('supabase/migrations')) {
        if (f.name.endsWith('.sql')) migrations.push(f.name)
      }
      for (const name of migrations.sort()) {
        await sql.unsafe(await Deno.readTextFile('supabase/migrations/' + name))
      }
      // Reuse the committed synthetic job fixture in its native committed mode.
      const fixture =
        (await Deno.readTextFile('supabase/tests/artifact_workers.sql')).split(
          '\\if :{?worker_race}',
        )[0] + 'commit;'
      await sql.unsafe(fixture)
      const worker = '50000000-0000-0000-0000-000000000166'
      await sql`update azcade_builder.artifact_workers set credential_hash=${hash} where id=${worker}`
      assert(
        (await request('jobs/lease', {}, 'builder.jwt.token')).status === 401,
      )
      assert(
        (await request('jobs/lease', {}, 'avw_' + 'A'.repeat(42) + 'B'))
          .status === 401,
      )
      assert((await request('jobs/lease', { workerId: worker })).status === 400)
      const leased = await request('jobs/lease')
      assert(
        leased.status === 200 &&
          !leased.headers.has('Access-Control-Allow-Origin'),
      )
      const l = await leased.json()
      assert(l.generation === 1 && l.artifactId && l.expiresAt)
      assert((await request('jobs/lease')).status === 204)
      const path = 'leases/' + l.leaseId + '/result'
      const r = {
        generation: 1,
        result: { outcome: 'retryable', code: 'toolchain' },
      }
      assert((await request(path, r)).status === 200)
      assert((await request(path, r)).status === 200)
      assert(
        (await request(path, {
          ...r,
          result: { outcome: 'failed', code: 'apk' },
        })).status === 409,
      )
      assert(
        (await request(path, {
          ...r,
          result: { ...r.result, url: 'https://invalid.example' },
        })).status === 400,
      )
      assert((await request(path, { ...r, generation: 0 })).status === 400)
      assert((await request('leases/not-a-uuid/result', r)).status === 400)
      assert(
        (await request('leases/' + l.leaseId + '/prepare', { generation: 1 }))
          .status === 503,
      )
      assert(
        (await request(path, { ...r, result: { outcome: 'passed' } }))
          .status === 400,
      )
      const next = await (await request('jobs/lease')).json()
      assert(next.generation === 2)
      const other = 'avw_' + 'B'.repeat(42) + 'A'
      const otherHash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(other),
          ),
        ),
        (v) => v.toString(16).padStart(2, '0'),
      ).join('')
      await sql`update azcade_builder.artifact_workers set scopes=array['validate'],credential_hash=${otherHash} where id='50000000-0000-0000-0000-000000000167'`
      const race = await Promise.all([
        request('jobs/lease', {}, other),
        request('jobs/lease', {}, other),
      ])
      assert(race.map((r) => r.status).sort().join(',') === '200,204')
      assert(
        (await request('leases/' + next.leaseId + '/prepare', {
          generation: 1,
        })).status === 409,
      )
      const nextPath = 'leases/' + next.leaseId + '/result'
      const [identity] = await sql`select pg_temp.passed_result() as result`
      const { validationProfileId, ...unboundIdentity } = identity.result
      const securityFailure = {
        generation: 2,
        result: { outcome: 'failed', code: 'security' },
      }
      assert(
        (await request(nextPath, {
          generation: 2,
          result: unboundIdentity,
        })).status === 400,
      )
      assert(
        (await request(nextPath, {
          generation: 2,
          result: { ...unboundIdentity, validationProfileId },
        })).status === 401,
      )
      assert(
        (await request(nextPath, {
          ...securityFailure,
          result: { ...securityFailure.result, validationProfileId },
        })).status === 400,
      )
      assert((await request(nextPath, securityFailure)).status === 401)

      // The request enters with a fresh profile, then waits until that profile expires.
      await sql`select pg_temp.provision_profile(jsonb_build_object(
        'credential_hash',${hash}::text,'expires_at',clock_timestamp()+interval '8 seconds'))`
      let waitingReport: Promise<Response> | undefined
      await sql.begin(async (tx) => {
        await tx`select id from azcade_builder.artifact_validation_profiles
          where id=${validationProfileId} for update`
        waitingReport = Promise.resolve(request(nextPath, securityFailure))
        let blocked = false
        for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
          const [lock] = await tx`select exists(
            select 1 from pg_locks waiting where not waiting.granted
            and pg_backend_pid()=any(pg_blocking_pids(waiting.pid))) as blocked`
          blocked = lock.blocked
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 20))
        }
        assert(blocked)
        await tx`select pg_sleep(greatest(0, extract(epoch from expires_at-clock_timestamp())))
          from azcade_builder.artifact_validation_profiles where id=${validationProfileId}`
      })
      assert(waitingReport && (await waitingReport).status === 401)

      // Privileged fixture ageing, never an application transition.
      await sql`alter table azcade_builder.artifact_leases disable trigger guard_artifact_leases`
      await sql`update azcade_builder.artifact_leases set created_at=statement_timestamp()-interval '10 minutes',expires_at=statement_timestamp()-interval '5 minutes' where id=${next.leaseId}`
      await sql`alter table azcade_builder.artifact_leases enable trigger guard_artifact_leases`
      assert(
        (await request('leases/' + next.leaseId + '/result', {
          ...r,
          generation: 2,
        })).status === 409,
      )

      assert((await request(path, r)).status === 409)
      const nextReport = { ...r, generation: 2 }
      await sql`update azcade_builder.artifact_workers set revoked_at=clock_timestamp() where id=${worker}`
      assert((await request(nextPath, nextReport)).status === 401)
      assert(
        (await request('leases/' + next.leaseId + '/prepare', {
          generation: 2,
        })).status === 401,
      )
      await sql`update azcade_builder.artifact_workers set revoked_at=null,scopes=array['probe'] where id=${worker}`
      assert((await request('jobs/lease')).status === 401)
      await sql`update azcade_builder.artifact_workers set scopes=array['validate'],credential_hash=repeat('c',64) where id=${worker}`
      assert((await request(path, r)).status === 401)
      await sql`update azcade_builder.artifact_workers set credential_hash=${hash},created_at=clock_timestamp()-interval '24 hours',expires_at=clock_timestamp()-interval '1 second' where id=${worker}`
      assert((await request(nextPath, nextReport)).status === 401)
      assert(
        (await request('jobs/lease', { data: 'x'.repeat(65536) })).status ===
          413,
      )
      const [counts] =
        await sql`select (select count(*) from azcade_builder.artifact_reports) as reports,(select bool_and(status='pending') from azcade_builder.artifacts) as pending`
      assert(Number(counts.reports) === 1 && counts.pending)
    } finally {
      await bridge.close()
      await sql.end()
    }
  },
})
