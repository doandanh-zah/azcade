import postgres from 'postgres'
import { postgresConnectionConfig } from '../auth/postgres.ts'
import { type RevisionActor } from '../revisions/postgres.ts'
import {
  canonicalBodyHash,
  idempotencyKey,
  ModelError,
  requireETag,
  resourceETag,
} from '../revisions/model.ts'
export class FinalizeError extends Error {
  constructor(
    readonly code:
      | 'UNAUTHORIZED'
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'PILOT_NOT_ACTIVE',
  ) {
    super(code)
  }
}
/** Allocates pending work only. Never copies bytes or declares validation success. */
export function createFinalizeRepository(
  connection: string,
  options: { localTest?: boolean } = {},
) {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    onnotice: () => {},
    debug: false,
    connect_timeout: 5,
  })
  async function authorized<T>(
    a: RevisionActor,
    game: string,
    revision: string,
    work: (tx: postgres.TransactionSql) => Promise<T>,
  ) {
    return await sql.begin(async (tx) => {
      // Fresh reads after the policy lock must see reservations committed while waiting.
      await tx`set transaction isolation level read committed`
      await tx`set local role service_role`
      const s = a.session
      const rows =
        await tx`select s.id from azcade_builder.sessions s join azcade_builder.identities i on i.id=s.builder_id
        where s.id=${s.jti} and s.builder_id=${s.sub} and s.token_hash=${a.tokenHash}
        and s.issuer=${s.iss} and s.audience=${s.aud} and s.audience='azcade-builder'
        and i.wallet=${s.wallet} and s.revoked_at is null and s.issued_at=to_timestamp(${s.iat})
        and s.expires_at=to_timestamp(${s.exp}) and s.issued_at<=clock_timestamp() and s.expires_at>clock_timestamp()
        for update of s`
      if (!rows.length) throw new FinalizeError('UNAUTHORIZED')
      // Same reservation order for every command: session, policy, identity, game.
      await tx`select id from azcade_builder.artifact_policy where id for update`
      await tx`select id from azcade_builder.identities where id=${s.sub} for update`
      const [g] =
        await tx`select owner_id from azcade_builder.games where id=${game} for update`
      if (!g) throw new FinalizeError('NOT_FOUND')
      if (g.owner_id !== s.sub) throw new FinalizeError('FORBIDDEN')
      const r =
        await tx`select id from azcade_builder.revisions where id=${revision} and game_id=${game}`
      if (!r.length) throw new FinalizeError('NOT_FOUND')
      // Recheck wall time after lock waits.
      const [live] =
        await tx`select expires_at>clock_timestamp() as valid from azcade_builder.sessions where id=${s.jti}`
      if (!live.valid) throw new FinalizeError('UNAUTHORIZED')
      return await work(tx)
    }) as T
  }
  return {
    close: () => sql.end({ timeout: 5 }),
    async finalize(
      a: RevisionActor,
      game: string,
      revision: string,
      upload: string,
      key: string,
      body: unknown,
      etag: unknown,
    ) {
      idempotencyKey(key)
      if (
        !body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).length
      ) throw new ModelError('BAD_REQUEST')
      const hash = await canonicalBodyHash(body)
      const route =
        `POST /v1/dev/games/${game}/revisions/${revision}/uploads/${upload}/finalize`
      try {
        return await authorized(a, game, revision, async (tx) => {
          const [old] =
            await tx`select * from azcade_builder.game_operations where builder_id=${a.session.sub} and route=${route} and idempotency_key=${key}`
          if (old) {
            if (old.canonical_body_hash !== hash) {
              throw new ModelError('CONFLICT')
            }
            return {
              status: old.original_status as number,
              result: old.original_result as {
                artifactId: string
                status: 'pending'
              },
              etag: old.resource_etag as string,
            }
          }
          const [r] =
            await tx`select r.*,g.draft_revision_id from azcade_builder.revisions r join azcade_builder.games g on g.id=r.game_id where r.id=${revision} for update of r`
          requireETag(etag, 'revision', revision, Number(r.version))
          if (
            r.draft_revision_id !== revision || r.submitted_at !== null ||
            r.review_state !== 'draft'
          ) throw new ModelError('CONFLICT')
          const [u] = await tx`select capability_ciphertext,copy_unresolved
              from azcade_builder.artifact_uploads
              where id=${upload} and owner_id=${a.session.sub} and game_id=${game} and revision_id=${revision}`
          if (!u) throw new FinalizeError('NOT_FOUND')
          // A pending job must keep its copy charge active beyond capability expiry.
          if (u.capability_ciphertext === null || !u.copy_unresolved) {
            throw new FinalizeError('PILOT_NOT_ACTIVE')
          }
          const exists =
            await tx`select id from azcade_builder.artifacts where upload_id=${upload}`
          if (exists.length) throw new ModelError('CONFLICT')
          const [quota] = await tx`select local_active>0 as ssd_active
              from azcade_builder.artifact_quota_usage(${a.session.sub},clock_timestamp())`
          if (quota.ssd_active) throw new FinalizeError('PILOT_NOT_ACTIVE')
          const [artifact] =
            await tx`insert into azcade_builder.artifacts(upload_id,game_id,revision_id) values(${upload},${game},${revision}) returning id`
          await tx`insert into azcade_builder.artifact_jobs(artifact_id) values(${artifact.id})`
          const [updated] =
            await tx`update azcade_builder.revisions set artifact_reference=${artifact.id},version=version+1 where id=${revision} returning version`
          const tag = resourceETag(
            'revision',
            revision,
            Number(updated.version),
          )
          const result = {
            artifactId: artifact.id as string,
            status: 'pending' as const,
          }
          await tx`insert into azcade_builder.game_operations(builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result,resource_etag) values(${a.session.sub},${route},${key},${hash},202,${
            tx.json(result)
          },${tag})`
          await tx`insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data) values(${a.session.sub},'finalizeArtifact',${game},${revision},${
            tx.json({ artifactId: artifact.id })
          })`
          await tx`update azcade_builder.games set updated_at=clock_timestamp() where id=${game}`
          return { status: 202, result, etag: tag }
        })
      } catch (e) {
        if (e instanceof ModelError || e instanceof FinalizeError) throw e
        throw new FinalizeError('PILOT_NOT_ACTIVE')
      }
    },
  }
}
