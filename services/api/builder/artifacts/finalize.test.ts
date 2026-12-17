import postgres from 'postgres'
import { createFinalizeRepository } from './finalize.ts'
import { createGrantRepository } from './grants.ts'
import { createPrivateStorage, StorageFailure } from './storage.ts'
import {
  createRevisionRepository,
  type RevisionActor,
} from '../revisions/postgres.ts'
import { canonicalBodyHash } from '../revisions/model.ts'
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
async function fails(fn: () => Promise<unknown>, code: string) {
  try {
    await fn()
  } catch (e) {
    assert(e instanceof Error && 'code' in e && e.code === code)
    return
  }
  throw new Error('Expected failure ' + code)
}
Deno.test({
  name: 'native PG finalize: atomic allocation, replay, rollback and ownership',
  ignore: !connection,
  fn: async () => {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, { prepare: false, onnotice: () => {} })
    const revisions = createRevisionRepository(connection, { localTest: true })
    const finalizer = createFinalizeRepository(connection, { localTest: true })
    let mode = 'ok'
    const codec = createPrivateStorage({
      origin: 'https://storage.example.test',
      bucket: 'private-apks',
      capBytes: 52428800,
    }, 'sb_secret_' + 'x'.repeat(32))
    const storage = {
      ...codec,
      // Mock bucket verification too; this fixture must never contact a provider.
      validateBucket: () => Promise.resolve(),
      uploadGrant(id: string) {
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
    }
    const repo = createGrantRepository(connection, storage, {
      localTest: true,
    })
    try {
      await sql`drop schema if exists azcade_builder cascade`
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      const migrations = []
      for await (const f of Deno.readDir('supabase/migrations')) {
        if (f.name.endsWith('.sql')) {
          migrations.push(f.name)
        }
      }
      for (const f of migrations.sort()) {
        await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${f}`))
      }
      const actor = async (wallet: string): Promise<RevisionActor> => {
        const [b] =
          await sql`insert into azcade_builder.identities(wallet) values(${wallet}) returning id`
        const iat = Math.floor(Date.now() / 1000) - 1
        const session = {
          sub: b.id,
          wallet,
          iat,
          exp: iat + 3600,
          jti: crypto.randomUUID(),
          iss: 'https://builder.example',
          aud: 'azcade-builder',
        }
        const tokenHash = await canonicalBodyHash(crypto.randomUUID())
        await sql`insert into azcade_builder.sessions values(${session.jti},${b.id},${tokenHash},${session.iss},${session.aud},to_timestamp(${iat}),to_timestamp(${
          iat + 3600
        }),null)`
        return { session, tokenHash }
      }
      const a = await actor('1'.repeat(32)), b = await actor('2'.repeat(32))
      const make = async (owner = a) => {
        const g = await revisions.createGame(owner, crypto.randomUUID(), {
          name: 'Synthetic',
        })
        return {
          game: g.result.game.id,
          revision: g.result.revision.id,
          etag: g.etag,
        }
      }
      const input = { byteLength: 10, sha256: 'a'.repeat(64) }
      const g = await make()
      const reserve = (key: string, etag: unknown = g.etag) =>
        repo.reserve(a, g.game, g.revision, key, input, etag)
      await fails(() => reserve('disabled'), 'PILOT_NOT_ACTIVE')
      await sql`update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,verified_at=clock_timestamp(),evidence_reference=gen_random_uuid(),effective_cap_approved=true`
      // Synthetic accepted predecessor pointer, not an operational publication.
      const prior = await sql.begin(async (tx) => {
        const [r] =
          await tx`insert into azcade_builder.revisions(game_id,metadata,review_state,submitted_at) values(${g.game},'{"name":"Previous"}','inReview',clock_timestamp()) returning id`
        const [d] =
          await tx`insert into azcade_builder.review_decisions(revision_id,outcome,actor_builder_id) values(${r.id},'approve',${a.session.sub}) returning id`
        await tx`update azcade_builder.revisions set review_state='approved',latest_decision_id=${d.id} where id=${r.id}`
        await tx`update azcade_builder.games set published_revision_id=${r.id} where id=${g.game}`
        return r.id as string
      })
      const grant = await reserve('grant')
      const upload = grant.result.uploadId
      const run = (
        key = 'final',
        tag: unknown = grant.etag,
        owner = a,
        id = upload,
        body: unknown = {},
      ) => finalizer.finalize(owner, g.game, g.revision, id, key, body, tag)
      await fails(
        () => run('bad', grant.etag, a, upload, { bad: true }),
        'BAD_REQUEST',
      )
      await fails(() => run('bad', grant.etag, b), 'FORBIDDEN')
      await fails(() => run('bad', 'stale'), 'CONFLICT')
      await fails(
        () => run('bad', grant.etag, a, crypto.randomUUID()),
        'NOT_FOUND',
      )
      const [before] =
        await sql`select sum(staging_charge+copy_charge)::text as charge from azcade_builder.artifact_uploads`
      // Receipt insertion failure must roll back allocation, job, version and pointer.
      await sql`revoke insert on azcade_builder.game_operations from service_role`
      await fails(() => run(), 'PILOT_NOT_ACTIVE')
      await sql`grant insert on azcade_builder.game_operations to service_role`
      const [rolled] =
        await sql`select (select count(*) from azcade_builder.artifacts) as n,artifact_reference,version from azcade_builder.revisions where id=${g.revision}`
      assert(
        Number(rolled.n) === 0 && rolled.artifact_reference === null &&
          Number(rolled.version) === 2,
      )
      const [one, two] = await Promise.all([run(), run()])
      assert(
        one.status === 202 &&
          await canonicalBodyHash(one) === await canonicalBodyHash(two),
      )
      assert(
        await canonicalBodyHash(await run('final', 'stale')) ===
          await canonicalBodyHash(one),
      )
      await fails(() => run('different', one.etag), 'CONFLICT')
      const [state] =
        await sql`select r.artifact_reference,r.version,g.published_revision_id,a.verified_bytes,a.verified_sha256,a.status,(select count(*) from azcade_builder.artifact_jobs) as jobs,(select count(*) from azcade_builder.game_audit where action='finalizeArtifact') as audits,(select sum(staging_charge+copy_charge)::text from azcade_builder.artifact_uploads) as charge from azcade_builder.revisions r join azcade_builder.games g on g.id=r.game_id join azcade_builder.artifacts a on a.id=r.artifact_reference where r.id=${g.revision}`
      assert(
        state.artifact_reference === one.result.artifactId &&
          Number(state.version) === 3 &&
          state.published_revision_id === prior &&
          state.verified_bytes === null && state.verified_sha256 === null &&
          state.status === 'pending' && Number(state.jobs) === 1 &&
          Number(state.audits) === 1 && state.charge === before.charge,
      )
      await sql`update azcade_builder.sessions set revoked_at=clock_timestamp() where id=${a.session.jti}`
      await fails(() => run('final', 'stale'), 'UNAUTHORIZED')
      await sql`update azcade_builder.sessions set revoked_at=null where id=${a.session.jti}`
      // A second pending attempt supersedes only the draft pointer, never the old job.
      const nextGrant = await repo.reserve(
        a,
        g.game,
        g.revision,
        'replacement',
        input,
        one.etag,
      )
      // Capability expiry cannot end active accounting while copying is unresolved.
      await sql.begin(async (tx) => {
        await tx`alter table azcade_builder.artifact_uploads disable trigger guard_artifact_uploads`
        await tx`update azcade_builder.artifact_uploads
          set created_at=clock_timestamp()-interval '3 hours',expires_at=clock_timestamp()-interval '1 hour'
          where id=${nextGrant.result.uploadId}`
        await tx`alter table azcade_builder.artifact_uploads enable trigger guard_artifact_uploads`
      })
      const replacement = await run(
        'replacement',
        nextGrant.etag,
        a,
        nextGrant.result.uploadId,
      )
      const [after] =
        await sql`select artifact_reference,version,(select count(*) from azcade_builder.artifact_jobs) as jobs from azcade_builder.revisions where id=${g.revision}`
      assert(
        after.artifact_reference === replacement.result.artifactId &&
          Number(after.version) === 5 && Number(after.jobs) === 2,
      )
      assert(
        await canonicalBodyHash(await run('final', 'stale')) ===
          await canonicalBodyHash(one),
      )
      // Provider uncertainty cannot allocate a pending artifact at all.
      mode = 'unknown'
      const next = await make(b)
      await fails(
        () =>
          repo.reserve(
            b,
            next.game,
            next.revision,
            'unknown',
            input,
            next.etag,
          ),
        'PILOT_NOT_ACTIVE',
      )
      const [unknown] =
        await sql`select id from azcade_builder.artifact_uploads where owner_id=${b.session.sub}`
      await fails(
        () =>
          finalizer.finalize(
            b,
            next.game,
            next.revision,
            unknown.id,
            'unknown',
            {},
            `"revision:${next.revision}:2"`,
          ),
        'PILOT_NOT_ACTIVE',
      )
      // Model reconciled grants retaining their charges. Seed that state
      // without using the production immutable grant transition.
      mode = 'ok'
      const unused = await reserve('unused-before-ssd', replacement.etag)
      const reconcile = async (keepUnusedLive: boolean) =>
        await sql.begin(async (tx) => {
          await tx`alter table azcade_builder.artifact_uploads disable trigger guard_artifact_uploads`
          await tx`update azcade_builder.artifact_uploads
            set created_at=clock_timestamp()-interval '3 hours',
            expires_at=case when ${keepUnusedLive} and id=${unused.result.uploadId}
              then expires_at else clock_timestamp()-interval '1 hour' end,copy_unresolved=false`
          await tx`alter table azcade_builder.artifact_uploads enable trigger guard_artifact_uploads`
        })
      await reconcile(true)
      const [liveClosed] =
        await sql`select capability_ciphertext is not null as sealed,
        expires_at>clock_timestamp() and not copy_unresolved as reconciled
        from azcade_builder.artifact_uploads where id=${unused.result.uploadId}`
      assert(liveClosed.sealed && liveClosed.reconciled)
      const finalizeState = async () => {
        const [state] =
          await sql`select r.artifact_reference,r.version,g.published_revision_id,
          q.owner_bytes,q.global_bytes,q.hosted_active,q.local_active,
          (select count(*) from azcade_builder.artifact_jobs) as jobs,
          (select count(*) from azcade_builder.game_operations) as operations
          from azcade_builder.revisions r join azcade_builder.games g on g.id=r.game_id
          cross join azcade_builder.artifact_quota_usage(${a.session.sub},clock_timestamp()) q
          where r.id=${g.revision}`
        return state
      }
      // An unexpired capability alone is insufficient once copy work is
      // reconciled. Otherwise a new pending job would outlive active accounting.
      const beforeLive = await finalizeState()
      assert(
        Number(beforeLive.hosted_active) === 1 &&
          Number(beforeLive.local_active) === 0,
      )
      await fails(
        () =>
          run('unexpired-reconciled', unused.etag, a, unused.result.uploadId),
        'PILOT_NOT_ACTIVE',
      )
      assert(
        await canonicalBodyHash(await finalizeState()) ===
          await canonicalBodyHash(beforeLive),
      )

      // Hosted first: after expiry, the same grant is outside active quota.
      const waitForBlockedPID = async (
        tx: postgres.TransactionSql,
        blocker: number,
      ) => {
        for (let attempt = 0; attempt < 100; attempt++) {
          const [lock] = await tx`select l.pid from pg_locks l
            where not l.granted and ${blocker}::int=any(pg_blocking_pids(l.pid)) limit 1`
          if (lock) return Number(lock.pid)
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        throw new Error('Expected PostgreSQL lock wait')
      }
      await reconcile(false)
      const [expired] =
        await sql`select capability_ciphertext is not null as sealed,
        expires_at<clock_timestamp() and not copy_unresolved as reconciled
        from azcade_builder.artifact_uploads where id=${unused.result.uploadId}`
      assert(expired.sealed && expired.reconciled)
      const beforeHosted = await finalizeState()
      assert(
        Number(beforeHosted.hosted_active) === 0 &&
          Number(beforeHosted.local_active) === 0,
      )
      let hostedFirst: Promise<void> | undefined
      let localNext: Promise<unknown> | undefined
      await sql.begin(async (tx) => {
        // Hold the revision only, so finalize acquires the policy lock first.
        await tx`select id from azcade_builder.revisions where id=${g.revision} for update`
        const [locker] = await tx`select pg_backend_pid() as pid`
        hostedFirst = fails(
          () => run('hosted-first', unused.etag, a, unused.result.uploadId),
          'PILOT_NOT_ACTIVE',
        )
        const hostedPID = await waitForBlockedPID(tx, locker.pid)
        localNext = Promise.resolve(
          sql`select azcade_builder.check_ssd_artifact_quota(
          ${a.session.sub},105682604)`,
        )
        await waitForBlockedPID(tx, hostedPID)
      })
      await hostedFirst
      await localNext
      assert(
        await canonicalBodyHash(await finalizeState()) ===
          await canonicalBodyHash(beforeHosted),
      )
      assert(
        await canonicalBodyHash(await run('final', 'stale')) ===
          await canonicalBodyHash(one),
      )

      const operator = crypto.randomUUID()
      let blockedFinalize: Promise<void> | undefined
      const attachedSSD = await sql.begin(async (tx) => {
        const [intent] =
          await tx`select * from azcade_builder.allocate_ssd_intake(
          ${operator},'synthetic-ssd',${a.session.sub},${g.game},${g.revision},6,
          gen_random_uuid(),gen_random_uuid(),1,gen_random_uuid(),105682604,${input.sha256})`
        const [attached] =
          await tx`select * from azcade_builder.attach_ssd_pending_artifact(
          ${operator},${intent.intake_id})`
        const [quota] = await tx`select owner_bytes,global_bytes,local_active
          from azcade_builder.artifact_quota_usage(${a.session.sub},clock_timestamp())`
        const [counts] = await tx`select
          (select count(*) from azcade_builder.artifact_jobs) as jobs,
          (select count(*) from azcade_builder.game_operations) as operations`
        const [locker] = await tx`select pg_backend_pid() as pid`
        const etag = `"revision:${g.revision}:${attached.revision_version}"`
        blockedFinalize = fails(
          () => run('unused-finalize', etag, a, unused.result.uploadId),
          'PILOT_NOT_ACTIVE',
        )
        await waitForBlockedPID(tx, locker.pid)
        return { attached, counts, quota, etag }
      })
      await blockedFinalize
      const read = await revisions.getRevision(a, g.game, g.revision)
      assert(read.etag === attachedSSD.etag)
      assert(read.result.artifact?.id === attachedSSD.attached.artifact_id)
      const [kept] =
        await sql`select r.artifact_reference,r.version,g.published_revision_id,
        (select count(*) from azcade_builder.artifact_jobs) as jobs,
        (select count(*) from azcade_builder.game_operations) as operations,
        (select count(*) from azcade_builder.artifacts where upload_id=${unused.result.uploadId}) as new_hosted
        from azcade_builder.revisions r join azcade_builder.games g on g.id=r.game_id where r.id=${g.revision}`
      assert(kept.artifact_reference === attachedSSD.attached.artifact_id)
      assert(Number(kept.version) === 7 && kept.published_revision_id === prior)
      assert(kept.jobs === attachedSSD.counts.jobs && Number(kept.jobs) === 3)
      assert(
        kept.operations === attachedSSD.counts.operations &&
          Number(kept.new_hosted) === 0,
      )
      const [afterSSD] = await sql`select owner_bytes,global_bytes,local_active
        from azcade_builder.artifact_quota_usage(${a.session.sub},clock_timestamp())`
      assert(
        await canonicalBodyHash(afterSSD) ===
          await canonicalBodyHash(attachedSSD.quota),
      )
      assert(Number(afterSSD.local_active) === 1)
      assert(
        await canonicalBodyHash(await run('final', 'stale')) ===
          await canonicalBodyHash(one),
      )
      assert(
        (await revisions.getRevision(a, g.game, g.revision)).etag ===
          attachedSSD.etag,
      )
    } finally {
      await finalizer.close()
      await repo.close()
      await revisions.close()
      await sql.end({ timeout: 5 })
    }
  },
})
