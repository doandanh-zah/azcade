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
import { createPrivateStorage } from './storage.ts'

type Storage = Pick<
  ReturnType<typeof createPrivateStorage>,
  'validateBucket' | 'uploadGrant' | 'seal' | 'unseal'
>
export class GrantError extends Error {
  constructor(
    readonly code:
      | 'UNAUTHORIZED'
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'PILOT_NOT_ACTIVE'
      | 'INTERNAL'
      | 'ARTIFACT_TOO_LARGE',
  ) {
    super(code)
  }
}
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
/** Trusted adapter injection only. No route, credential reader or activation. */
export function createGrantRepository(
  connection: string,
  storage: Storage,
  options: { localTest?: boolean } = {},
) {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    onnotice: () => {},
    debug: false,
  })
  async function authorized<T>(
    a: RevisionActor,
    game: string,
    revision: string,
    work: (tx: postgres.TransactionSql) => Promise<T>,
  ) {
    return await sql.begin(async (tx) => {
      await tx`set local role service_role`
      const s = a.session
      const rows =
        await tx`select s.id from azcade_builder.sessions s join azcade_builder.identities i on i.id=s.builder_id
        where s.id=${s.jti} and s.builder_id=${s.sub} and s.token_hash=${a.tokenHash}
        and s.issuer=${s.iss} and s.audience=${s.aud} and s.audience='azcade-builder'
        and i.wallet=${s.wallet} and s.revoked_at is null and s.issued_at=to_timestamp(${s.iat})
        and s.expires_at=to_timestamp(${s.exp}) and s.issued_at<=clock_timestamp() and s.expires_at>clock_timestamp()
        for update of s`
      if (!rows.length) throw new GrantError('UNAUTHORIZED')
      // Same reservation order for every command: session, policy, identity, game.
      await tx`select id from azcade_builder.artifact_policy where id for update`
      await tx`select id from azcade_builder.identities where id=${s.sub} for update`
      const [g] =
        await tx`select owner_id from azcade_builder.games where id=${game} for update`
      if (!g) throw new GrantError('NOT_FOUND')
      if (g.owner_id !== s.sub) throw new GrantError('FORBIDDEN')
      const r =
        await tx`select id from azcade_builder.revisions where id=${revision} and game_id=${game}`
      if (!r.length) throw new GrantError('NOT_FOUND')
      // Recheck wall time after lock waits.
      const [live] =
        await tx`select expires_at>clock_timestamp() as valid from azcade_builder.sessions where id=${s.jti}`
      if (!live.valid) throw new GrantError('UNAUTHORIZED')
      return await work(tx)
    }) as T
  }
  return {
    close: () => sql.end({ timeout: 5 }),
    async reserve(
      a: RevisionActor,
      game: string,
      revision: string,
      key: string,
      body: unknown,
      etag: unknown,
    ) {
      idempotencyKey(key)
      if (
        !body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).sort().join(',') !== 'byteLength,sha256'
      ) throw new ModelError('BAD_REQUEST')
      const b = body as { byteLength: number; sha256: string }
      if (
        !Number.isSafeInteger(b.byteLength) || b.byteLength < 1 ||
        typeof b.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(b.sha256)
      ) throw new ModelError('BAD_REQUEST')
      if (b.byteLength > 52428800) throw new GrantError('ARTIFACT_TOO_LARGE')
      const hash = await canonicalBodyHash(body)
      const route = `POST /v1/dev/games/${game}/revisions/${revision}/uploads`
      try {
        const command = await authorized(a, game, revision, async (tx) => {
          const [old] =
            await tx`select c.*,u.capability_ciphertext,u.capability_nonce,u.capability_key_version,u.expires_at
            from azcade_builder.artifact_grant_commands c join azcade_builder.artifact_uploads u on u.id=c.upload_id
            where c.owner_id=${a.session.sub} and c.route=${route} and c.idempotency_key=${key}`
          if (old) {
            if (old.body_hash !== hash) throw new ModelError('CONFLICT')
            return { fresh: false, row: old }
          }
          const [r] =
            await tx`select r.*,g.draft_revision_id from azcade_builder.revisions r join azcade_builder.games g on g.id=r.game_id where r.id=${revision}`
          requireETag(etag, 'revision', revision, Number(r.version))
          if (r.draft_revision_id !== revision || r.submitted_at !== null) {
            throw new ModelError('CONFLICT')
          }
          const [policy] =
            await tx`select enabled,enforced_cap from azcade_builder.artifact_policy where id`
          if (!policy?.enabled) throw new GrantError('PILOT_NOT_ACTIVE')
          if (b.byteLength > Number(policy.enforced_cap)) {
            throw new GrantError('ARTIFACT_TOO_LARGE')
          }
          const [upload] =
            await tx`select azcade_builder.reserve_artifact(${a.session.sub},${game},${revision},${b.byteLength},${b.sha256}) as id`
          const [updated] =
            await tx`update azcade_builder.revisions set version=version+1 where id=${revision} returning version`
          const tag = resourceETag(
            'revision',
            revision,
            Number(updated.version),
          )
          const [row] =
            await tx`insert into azcade_builder.artifact_grant_commands(owner_id,route,idempotency_key,body_hash,upload_id,resource_etag)
            values(${a.session.sub},${route},${key},${hash},${upload.id},${tag}) returning *`
          await tx`insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data) values(${a.session.sub},'reserveArtifact',${game},${revision},'{}')`
          await tx`update azcade_builder.games set updated_at=clock_timestamp() where id=${game}`
          const [reservation] =
            await tx`select cap_bytes from azcade_builder.artifact_uploads where id=${upload.id}`
          return { fresh: true, row, capBytes: Number(reservation.cap_bytes) }
        })
        const row = command.row
        const uploadId = row.upload_id as string
        let grant: { uploadUrl: string; expiresAt: string }
        if (command.fresh) {
          // Committed claim survives process death/provider timeout. Never retry issuance.
          await storage.validateBucket(command.capBytes)
          // Validation may wait on provider IO; recheck revocation/ownership before signing.
          await authorized(a, game, revision, async () => {})
          grant = await storage.uploadGrant(uploadId)
          const sealed = await storage.seal(grant, {
            ownerId: a.session.sub,
            uploadId,
            expiresAt: grant.expiresAt,
          })
          await authorized(a, game, revision, async (tx) => {
            await tx`update azcade_builder.artifact_uploads set capability_ciphertext=${
              bytes(sealed.ciphertext)
            },capability_nonce=${
              bytes(sealed.nonce)
            },capability_key_version=${sealed.version},expires_at=${grant.expiresAt} where id=${uploadId}`
            await tx`insert into azcade_builder.game_operations(builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result,resource_etag)
              values(${a.session.sub},${route},${key},${hash},201,${
              tx.json({ uploadId })
            },${row.resource_etag})`
          })
        } else {
          if (row.capability_ciphertext === null) {
            throw new GrantError('PILOT_NOT_ACTIVE')
          }
          grant = await storage.unseal({
            version: row.capability_key_version,
            nonce: base64(row.capability_nonce),
            ciphertext: base64(row.capability_ciphertext),
          }, {
            ownerId: a.session.sub,
            uploadId,
            expiresAt: (row.expires_at as Date).toISOString(),
          })
        }
        return {
          status: 201,
          result: { uploadId, ...grant },
          etag: row.resource_etag as string,
        }
      } catch (e) {
        if (e instanceof ModelError || e instanceof GrantError) throw e
        // Provider text, SQL values and capability never escape this boundary.
        throw new GrantError('PILOT_NOT_ACTIVE')
      }
    },
  }
}
