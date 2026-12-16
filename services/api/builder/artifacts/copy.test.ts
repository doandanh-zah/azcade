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
    await sql`update azcade_builder.revisions set artifact_reference='40000000-0000-0000-0000-000000000166',version=version+1 where id='20000000-0000-0000-0000-000000000166'`
    let copies = 0, present = false, uncertain = false
    let sourceSize = 1,
      finalSize = 1,
      missingSource = false,
      failPersistence = true,
      ttlExtra = 0,
      growFinal = false

    const transport: typeof fetch = async (input, init) => {
      await Promise.resolve()
      const u = new URL(String(input))
      assert(u.origin === 'https://tcqqicjicarycfwxbpks.supabase.co')
      if (u.pathname.endsWith('/object/copy')) {
        copies++
        assert(new Headers(init?.headers).get('x-upsert') === 'false')
        if (uncertain) throw Error('simulated transport loss')
        present = true
        if (growFinal) finalSize = 4
        if (failPersistence) {
          await sql`revoke insert on azcade_builder.artifact_copy_observations from service_role`
        }
        return Response.json({ Key: 'opaque' })
      }
      if (init?.method === 'HEAD') {
        return new Response(null, {
          status: (u.pathname.includes('/final/') && !present) ||
              (u.pathname.includes('/staging/') && missingSource)
            ? 404
            : 200,
        })
      }
      if (u.pathname.includes('/object/info/')) {
        return Response.json({
          size: u.pathname.includes('/final/') ? finalSize : sourceSize,
          metadata: { size: 999 },
        })
      }
      if (u.pathname.includes('/object/sign/')) {
        const ttl = JSON.parse(String(init?.body)).expiresIn
        const key = u.pathname.split('/object/sign/')[1]
        const payload = btoa(
          JSON.stringify({
            url: key,
            exp: Math.floor(Date.now() / 1000) + ttl + ttlExtra,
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
      const rejects = async (run: () => Promise<unknown>, code: string) => {
        let caught = false
        try {
          await run()
        } catch (e) {
          caught = e instanceof CopyFailure && e.code === code
        }
        assert(caught)
      }
      const before = copies
      await rejects(() => repo.prepare(credential, '../unsafe', 1), 'CONFLICT')
      await rejects(() => repo.prepare(credential, lease.id, 0), 'CONFLICT')
      missingSource = true
      assert(
        (await repo.prepare(credential, lease.id, 1)).status === 'pending' &&
          copies === before,
      )
      missingSource = false
      sourceSize = 2
      await rejects(
        () => repo.prepare(credential, lease.id, 1),
        'ARTIFACT_REJECTED',
      )
      sourceSize = 0
      await rejects(
        () => repo.prepare(credential, lease.id, 1),
        'ARTIFACT_REJECTED',
      )
      sourceSize = 1
      const foreignCredential = 'avw_' + 'B'.repeat(42) + 'A'
      const foreignDigest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(foreignCredential),
          ),
        ),
        (v) => v.toString(16).padStart(2, '0'),
      ).join('')
      await sql`update azcade_builder.artifact_workers set credential_hash=${foreignDigest} where id='50000000-0000-0000-0000-000000000167'`
      await rejects(
        () => repo.prepare(foreignCredential, lease.id, 1),
        'UNAUTHORIZED',
      )
      await sql`update azcade_builder.artifact_workers set scopes=array['validate'] where id='50000000-0000-0000-0000-000000000167'`
      await rejects(
        () => repo.prepare(foreignCredential, lease.id, 1),
        'CONFLICT',
      )
      await sql`update azcade_builder.artifact_workers set created_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' where id=${worker}`
      await rejects(() => repo.prepare(credential, lease.id, 1), 'UNAUTHORIZED')
      await sql`update azcade_builder.artifact_workers set created_at=clock_timestamp(),expires_at=clock_timestamp()+interval '1 hour' where id=${worker}`
      const expired = crypto.randomUUID()
      await sql`insert into azcade_builder.artifact_leases(id,job_id,artifact_id,worker_id,credential_hash,generation,created_at,expires_at) values(${expired},'40000000-0000-0000-0000-000000000167','40000000-0000-0000-0000-000000000167',${worker},${digest},1,clock_timestamp()-interval '10 minutes',clock_timestamp()-interval '5 minutes')`
      await rejects(() => repo.prepare(credential, expired, 1), 'CONFLICT')
      await Promise.allSettled([
        repo.prepare(credential, lease.id, 1),
        repo.prepare(credential, lease.id, 1),
      ])
      assert(copies === 1)
      const [rolled] =
        await sql`select count(*) as n from azcade_builder.artifact_copy_observations`
      assert(Number(rolled.n) === 0)
      const [unchanged] =
        await sql`select version from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000166'`
      assert(Number(unchanged.version) === 2)
      await sql`grant insert on azcade_builder.artifact_copy_observations to service_role`
      failPersistence = false
      finalSize = 2
      await rejects(
        () => repo.prepare(credential, lease.id, 1),
        'ARTIFACT_REJECTED',
      )
      finalSize = 1
      const results = await Promise.all([
        repo.prepare(credential, lease.id, 1),
        repo.prepare(credential, lease.id, 1),
      ])
      assert(copies === 1 && results.every((r) => r.status === 'ready'))
      for (const result of results) {
        assert(result.status === 'ready')
        assert(
          Date.parse(result.expiresAt) <= lease.expires_at.getTime() &&
            Date.parse(result.expiresAt) <= Date.now() + 60000,
        )
      }
      ttlExtra = 1000
      await rejects(
        () => repo.prepare(credential, lease.id, 1),
        'PILOT_NOT_ACTIVE',
      )
      ttlExtra = 0
      const [obs] =
        await sql`select count(*) as n from azcade_builder.artifact_copy_observations`
      assert(Number(obs.n) === 1)
      const [r] =
        await sql`select version from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000166'`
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
        (await repo.prepare(credential, second.id, Number(second.generation)))
          .status === 'pending',
      )
      const written = copies
      assert(
        (await repo.prepare(credential, second.id, Number(second.generation)))
              .status === 'pending' &&
          copies === written,
      )
      present = true
      uncertain = false
      const historical = crypto.randomUUID()
      await sql.begin(async (tx) => {
        await tx`insert into azcade_builder.revisions(id,game_id,metadata,submitted_at,review_state) values(${historical},'10000000-0000-0000-0000-000000000166','{"name":"Synthetic historic pointer"}',clock_timestamp(),'inReview')`
        const [decision] =
          await tx`insert into azcade_builder.review_decisions(revision_id,outcome,actor_builder_id) values(${historical},'approve',${'00000000-0000-0000-0000-000000000166'}) returning id`
        await tx`update azcade_builder.revisions set review_state='approved',latest_decision_id=${decision.id},version=version+1 where id=${historical}`
      })
      await sql`update azcade_builder.games set published_revision_id=${historical}`
      await sql`update azcade_builder.revisions set artifact_reference='40000000-0000-0000-0000-000000000166',version=version+1 where id='20000000-0000-0000-0000-000000000166'`
      const [superseded] =
        await sql`select version from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000166'`
      const [live] =
        await sql`select published_revision_id from azcade_builder.games`
      assert(
        (await repo.prepare(credential, second.id, Number(second.generation)))
              .status === 'ready' &&
          copies === written,
      )
      const thirdUpload = crypto.randomUUID(),
        thirdArtifact = crypto.randomUUID(),
        shortLease = crypto.randomUUID()
      await sql`update azcade_builder.artifact_policy set enforced_cap=2`
      await sql`insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,declared_bytes,declared_sha256,staging_key,final_key,expires_at,staging_charge,copy_charge,capability_ciphertext,capability_nonce,capability_key_version)
       values(${thirdUpload},'00000000-0000-0000-0000-000000000166','10000000-0000-0000-0000-000000000166','20000000-0000-0000-0000-000000000166',2,1,${
        'a'.repeat(64)
      },${'staging/' + thirdUpload},${
        'final/' + thirdUpload
      },clock_timestamp()+interval '2 hours',2,2,decode(repeat('ab',16),'hex'),decode(repeat('ab',12),'hex'),1)`
      await sql`insert into azcade_builder.artifacts(id,upload_id,game_id,revision_id) values(${thirdArtifact},${thirdUpload},'10000000-0000-0000-0000-000000000166','20000000-0000-0000-0000-000000000166')`
      await sql`insert into azcade_builder.artifact_jobs(id,artifact_id) values(${thirdArtifact},${thirdArtifact})`
      const [short] =
        await sql`insert into azcade_builder.artifact_leases(id,job_id,artifact_id,worker_id,credential_hash,generation,created_at,expires_at) values(${shortLease},${thirdArtifact},${thirdArtifact},${worker},${digest},1,clock_timestamp()-interval '270 seconds',clock_timestamp()+interval '30 seconds') returning expires_at`
      sourceSize = 2
      await rejects(
        () => repo.prepare(credential, shortLease, 1),
        'ARTIFACT_REJECTED',
      )
      sourceSize = 1
      const shortReady = await repo.prepare(credential, shortLease, 1)
      assert(
        shortReady.status === 'ready' &&
          Date.parse(shortReady.expiresAt) <= short.expires_at.getTime(),
      )
      const allocate = async (charge: number) => {
        const upload = crypto.randomUUID(),
          artifact = crypto.randomUUID(),
          leaseId = crypto.randomUUID()
        await sql`insert into azcade_builder.artifact_uploads(id,owner_id,game_id,revision_id,cap_bytes,declared_bytes,declared_sha256,staging_key,final_key,expires_at,staging_charge,copy_charge,capability_ciphertext,capability_nonce,capability_key_version)
        select ${upload},owner_id,game_id,revision_id,4,2,declared_sha256,${
          'staging/' + upload
        },${
          'final/' + upload
        },expires_at,4,${charge},capability_ciphertext,capability_nonce,capability_key_version from azcade_builder.artifact_uploads where id=${thirdUpload}`
        await sql`insert into azcade_builder.artifacts(id,upload_id,game_id,revision_id) select ${artifact},${upload},game_id,revision_id from azcade_builder.artifacts where id=${thirdArtifact}`
        await sql`insert into azcade_builder.artifact_jobs(id,artifact_id) values(${artifact},${artifact})`
        await sql`insert into azcade_builder.artifact_leases(id,job_id,artifact_id,worker_id,credential_hash,generation,created_at,expires_at) values(${leaseId},${artifact},${artifact},${worker},${digest},1,clock_timestamp(),clock_timestamp()+interval '300 seconds')`
        return { artifact, leaseId }
      }
      await sql`update azcade_builder.artifact_policy set enforced_cap=4`
      const half = await allocate(2)
      sourceSize = 2
      finalSize = 2
      const countBefore = copies
      await rejects(
        () => repo.prepare(credential, half.leaseId, 1),
        'PILOT_NOT_ACTIVE',
      )
      assert(copies === countBefore)
      const grown = await allocate(4)
      growFinal = true
      await rejects(
        () => repo.prepare(credential, grown.leaseId, 1),
        'ARTIFACT_REJECTED',
      )
      assert(copies === countBefore + 1)
      const [noObservedGrowth] =
        await sql`select count(*) as n from azcade_builder.artifact_copy_observations where artifact_id=${grown.artifact}`
      assert(Number(noObservedGrowth.n) === 0)
      let mismatch = false
      try {
        await sql`insert into azcade_builder.artifact_copy_intents(artifact_id,lease_id) values(${half.artifact},${lease.id})`
      } catch (e) {
        mismatch = (e as { code: string }).code === '23514'
      }
      assert(mismatch)
      let badSize = false
      try {
        await sql`insert into azcade_builder.artifact_copy_observations(artifact_id,lease_id,byte_length) values(${grown.artifact},${grown.leaseId},4)`
      } catch (e) {
        badSize = (e as { code: string }).code === '23514'
      }
      assert(badSize)
      await sql`update azcade_builder.artifact_policy set enforced_cap=1`
      const [afterSuperseded] =
        await sql`select version,artifact_reference from azcade_builder.revisions where id='20000000-0000-0000-0000-000000000166'`
      const [afterLive] =
        await sql`select published_revision_id from azcade_builder.games`
      assert(
        afterSuperseded.version === superseded.version &&
          afterSuperseded.artifact_reference ===
            '40000000-0000-0000-0000-000000000166' &&
          afterLive.published_revision_id === live.published_revision_id &&
          live.published_revision_id === historical,
      )
      await sql`update azcade_builder.artifact_workers set credential_hash=${
        'c'.repeat(64)
      } where id=${worker}`
      try {
        await repo.prepare(credential, second.id, Number(second.generation))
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
