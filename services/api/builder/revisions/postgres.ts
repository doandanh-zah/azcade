import postgres from 'postgres'
import { createCatalog } from '../../catalog/model.ts'
import { type Session } from '../auth/core.ts'
import { postgresConnectionConfig } from '../auth/postgres.ts'
import {
  type Artifact,
  canonicalBodyHash,
  type Feedback,
  type GameRecord,
  idempotencyKey,
  initialMetadata,
  type MetadataOptions,
  ModelError,
  patchMetadata,
  requireETag,
  resourceETag,
  type ReviewDecision,
  type ReviewHistory,
  type Revision,
  THEME_KEYS,
  validateSubmission,
} from './model.ts'

type Tx = postgres.TransactionSql
type Row = Record<string, unknown>
/** Produced by the HTTP verifier, never constructed from request JSON. */
export type RevisionActor = { session: Session; tokenHash: string }
export type PrivyRevisionActor = {
  authMethod: 'privy'
  builderId: string
  privyUserId: string
  expiresAt: number
}
export type VerifiedRevisionActor = RevisionActor | PrivyRevisionActor
function actorId(actor: VerifiedRevisionActor): string {
  return 'authMethod' in actor ? actor.builderId : actor.session.sub
}
export class RepositoryError extends Error {
  constructor(
    readonly code: 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL',
  ) {
    super(code)
  }
}
export type Result<T> = { status: number; result: T; etag: string | null }
const iso = (value: unknown) => (value as Date).toISOString()
function game(r: Row): GameRecord {
  return {
    id: r.id as string,
    ownerId: r.owner_id as string,
    slug: r.slug as string,
    draftRevisionId: r.draft_revision_id as string | null,
    publishedRevisionId: r.published_revision_id as string | null,
    updatedAt: iso(r.updated_at),
  }
}
function revision(
  r: Row,
  history: ReviewHistory,
  artifact: Artifact | null,
  r2Artifact: Revision['r2Artifact'],
): Revision {
  return {
    id: r.id as string,
    gameId: r.game_id as string,
    predecessorRevisionId: r.predecessor_revision_id as string | null,
    version: Number(r.version),
    metadata: r.metadata as Revision['metadata'],
    artifact,
    r2Artifact,
    review: history.review,
    publication: r.publication as Revision['publication'],
    submittedAt: r.submitted_at === null ? null : iso(r.submitted_at),
    createdAt: iso(r.created_at),
  }
}
export function createRevisionRepository(
  connection: string,
  options: { localTest?: boolean } = {},
) {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    connect_timeout: 5,
    onnotice: () => {},
    debug: false,
  })
  async function transaction<T>(
    actor: VerifiedRevisionActor,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    try {
      return await sql.begin(async (tx) => {
        await tx`set local role service_role`
        if ('authMethod' in actor) {
          const [identity] =
            await tx`select azcade_builder.resolve_privy_identity(${actor.privyUserId}) as id,
            clock_timestamp() < to_timestamp(${actor.expiresAt}) as active`
          if (identity.id !== actor.builderId || !identity.active) {
            throw new RepositoryError('UNAUTHORIZED')
          }
          return await work(tx)
        }
        const s = actor.session
        const rows =
          await tx`select s.id,s.expires_at from azcade_builder.sessions s
          join azcade_builder.identities i on i.id=s.builder_id
          where s.id=${s.jti} and s.builder_id=${s.sub} and s.token_hash=${actor.tokenHash}
          and s.issuer=${s.iss} and s.audience=${s.aud} and s.audience='azcade-builder'
          and i.wallet=${s.wallet} and s.revoked_at is null
          and s.issued_at=to_timestamp(${s.iat}) and s.expires_at=to_timestamp(${s.exp})
          and s.issued_at<=clock_timestamp() and s.expires_at>clock_timestamp()
          for update of s`
        if (!rows.length) throw new RepositoryError('UNAUTHORIZED')
        const [clock] = await tx`select clock_timestamp() as now`
        if (rows[0].expires_at <= clock.now) {
          throw new RepositoryError('UNAUTHORIZED')
        }
        return await work(tx)
      }) as T
    } catch (error) {
      if (error instanceof RepositoryError || error instanceof ModelError) {
        throw error
      }
      throw new RepositoryError('INTERNAL')
    }
  }
  async function owned(tx: Tx, actor: VerifiedRevisionActor, id: string) {
    const [r] =
      await tx`select * from azcade_builder.games where id=${id} for update`
    if (!r) throw new RepositoryError('NOT_FOUND')
    if (r.owner_id !== actorId(actor)) throw new RepositoryError('FORBIDDEN')
    return r
  }
  async function row(tx: Tx, gameId: string, id: string) {
    const [r] =
      await tx`select * from azcade_builder.revisions where game_id=${gameId} and id=${id}`
    if (!r) throw new RepositoryError('NOT_FOUND')
    return r
  }
  async function reviewHistory(tx: Tx, r: Row): Promise<ReviewHistory> {
    const decisions =
      await tx`select id,revision_id,outcome,created_at from azcade_builder.review_decisions where revision_id=${r
        .id as string} order by created_at,id`
    const feedback =
      await tx`select id,revision_id,decision_id,message,created_at from azcade_builder.feedback where revision_id=${r
        .id as string} order by created_at,id`
    const history: ReviewDecision[] = decisions.map((d) => ({
      id: d.id,
      revisionId: d.revision_id,
      outcome: d.outcome,
      createdAt: iso(d.created_at),
      feedback: feedback.filter((f) => f.decision_id === d.id).map(
        (f) => ({
          id: f.id,
          revisionId: f.revision_id,
          message: f.message,
          createdAt: iso(f.created_at),
        } as Feedback),
      ),
    }))
    const latest = history.find((d) => d.id === r.latest_decision_id)
    if (r.latest_decision_id && !latest) throw new RepositoryError('INTERNAL')
    return {
      review: {
        state: r.review_state as Revision['review']['state'],
        feedback: latest?.feedback ?? [],
        decisionId: latest?.id ?? null,
      },
      decisions: history,
    }
  }
  async function artifact(tx: Tx, r: Row): Promise<Artifact | null> {
    if (r.artifact_reference === null) return null
    const [a] =
      await tx`select a.id,a.status,a.verified_bytes,a.verified_sha256,
      a.package_name,a.version_name,a.version_code,a.signing_certificate_sha256,
      a.failure_code,a.transport,u.cap_bytes from azcade_builder.artifacts a
      left join azcade_builder.artifact_uploads u
      on (u.id,u.game_id,u.revision_id)=(a.upload_id,a.game_id,a.revision_id)
      where a.id=${r.artifact_reference as string} and a.game_id=${r
        .game_id as string}
      and a.revision_id=${r.id as string}
      and (a.transport='ssd' or u.id is not null)`
    if (!a) throw new RepositoryError('INTERNAL')
    const messages: Record<string, string> = {
      size: 'APK size validation failed.',
      digest: 'APK digest validation failed.',
      apk: 'APK format validation failed.',
      signature: 'APK signature validation failed.',
      toolchain: 'APK verification unavailable.',
      security: 'APK security validation failed.',
    }
    const status = a.status === 'quarantined' ? 'failed' : a.status
    const length = a.verified_bytes === null ? null : Number(a.verified_bytes)
    const version = a.version_code === null ? null : Number(a.version_code)
    const hash = (v: unknown) =>
      v === null ||
      (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v))
    const text = (v: unknown) =>
      v === null ||
      (typeof v === 'string' && v.trim().length > 0)
    if (
      !['pending', 'passed', 'failed'].includes(status) ||
      (a.transport === 'ssd' && (status !== 'pending' || length !== null)) ||
      (length !== null && (!Number.isSafeInteger(length) || length <= 0 ||
        length > Number(a.cap_bytes))) ||
      ((length === null) !== (a.verified_sha256 === null)) ||
      !hash(a.verified_sha256) || !hash(a.signing_certificate_sha256) ||
      !text(a.package_name) || !text(a.version_name) ||
      (version !== null && (!Number.isSafeInteger(version) || version <= 0)) ||
      (status === 'failed'
        ? !Object.hasOwn(messages, a.failure_code)
        : a.failure_code !== null) ||
      (status === 'passed' &&
        [
          length,
          a.verified_sha256,
          a.package_name,
          a.version_name,
          version,
          a.signing_certificate_sha256,
        ].includes(null))
    ) throw new RepositoryError('INTERNAL')
    return {
      id: a.id,
      byteLength: length,
      sha256: a.verified_sha256,
      packageName: a.package_name,
      versionName: a.version_name,
      versionCode: version,
      signingCertificateSha256: a.signing_certificate_sha256,
      validationStatus: status,
      failure: status === 'failed'
        ? { code: a.failure_code, message: messages[a.failure_code] }
        : null,
    }
  }
  async function projected(tx: Tx, r: Row) {
    const gameId = r.game_id as string
    const revisionId = r.id as string
    const [a] = await tx`select * from azcade_builder.get_revision_r2_artifact(
      (select owner_id from azcade_builder.games where id=${gameId}),${gameId},${revisionId})`
    const r2Artifact: Revision['r2Artifact'] = a
      ? {
        id: a.id as string,
        byteLength: Number(a.byte_length),
        sha256: a.sha256 as string,
        status: 'uploaded',
        confirmedAt: iso(a.confirmed_at),
      }
      : null
    return revision(
      r,
      await reviewHistory(tx, r),
      await artifact(tx, r),
      r2Artifact,
    )
  }
  async function metadataOptions(
    tx: Tx,
    owner: string,
  ): Promise<MetadataOptions> {
    const assets =
      await tx`select id,kind,url from azcade_builder.approved_assets
      where (owner_id is null or owner_id=${owner}) and revoked_at is null
      and approved_at<=clock_timestamp() order by id for share`
    return {
      categories: createCatalog([], [...THEME_KEYS]).categories().map((
        { id, name },
      ) => ({ id, name })),
      themeKeys: [...THEME_KEYS],
      assets: assets.map((a) => ({ id: a.id, kind: a.kind, url: a.url })),
    }
  }
  async function mutation<T>(
    actor: VerifiedRevisionActor,
    route: string,
    key: string,
    body: unknown,
    gameId: string | null,
    work: (tx: Tx, g: Row | null) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    idempotencyKey(key)
    const hash = await canonicalBodyHash(body)
    return transaction(actor, async (tx) => {
      const g = gameId === null ? null : await owned(tx, actor, gameId)
      const scope = JSON.stringify([actorId(actor), route, key])
      await tx`select pg_advisory_xact_lock(hashtextextended(${scope},0))`
      const [receipt] = await tx`select * from azcade_builder.game_operations
        where builder_id=${
        actorId(actor)
      } and route=${route} and idempotency_key=${key}`
      if (receipt) {
        if (receipt.canonical_body_hash !== hash) {
          throw new ModelError('CONFLICT')
        }
        if (gameId === null && route === 'POST /v1/dev/games') {
          const result = receipt.original_result as { game?: { id?: unknown } }
          if (typeof result?.game?.id !== 'string') {
            throw new RepositoryError('INTERNAL')
          }
          await owned(tx, actor, result.game.id)
        }
        return {
          status: receipt.original_status,
          result: receipt.original_result as T,
          etag: receipt.resource_etag,
        }
      }
      const result = await work(tx, g)
      await tx`insert into azcade_builder.game_operations
        (builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result,resource_etag)
        values (${actorId(actor)},${route},${key},${hash},${result.status},${
        tx.json(result.result as postgres.JSONValue)
      },${result.etag})`
      return result
    })
  }
  async function audit(
    tx: Tx,
    actor: VerifiedRevisionActor,
    action: string,
    gameId: string,
    revisionId: string,
  ) {
    await tx`insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data)
      values(${actorId(actor)},${action},${gameId},${revisionId},'{}'::jsonb)`
  }
  return {
    close: () => sql.end({ timeout: 5 }),
    ready: async () => {
      try {
        await sql.begin(async (tx) => {
          await tx`set local role service_role`
          await tx`select g.id,g.owner_id,g.slug,g.draft_revision_id,g.published_revision_id,g.updated_at,
            r.id,r.game_id,r.metadata,r.version,r.predecessor_revision_id,
            r.artifact_reference,r.r2_artifact_id,r.publication,r.latest_decision_id,r.review_state,r.submitted_at,r.created_at,
            o.builder_id,o.route,o.idempotency_key,o.canonical_body_hash,o.original_status,o.original_result,o.resource_etag,
            a.id,a.kind,a.url,a.owner_id,a.revoked_at,a.approved_at,
            d.id,d.revision_id,d.outcome,d.created_at,
            f.id,f.revision_id,f.decision_id,f.message,f.created_at,
            audit.actor_builder_id,audit.action,audit.game_id,audit.revision_id,audit.data
            from azcade_builder.games g
            cross join azcade_builder.revisions r
            cross join azcade_builder.game_operations o
            cross join azcade_builder.approved_assets a
            cross join azcade_builder.review_decisions d
            cross join azcade_builder.feedback f
            cross join azcade_builder.game_audit audit limit 0`
        })
      } catch {
        throw new RepositoryError('INTERNAL')
      }
    },
    metadataOptions: (a: VerifiedRevisionActor) =>
      transaction(a, (tx) => metadataOptions(tx, actorId(a))),
    listGames: (a: VerifiedRevisionActor) =>
      transaction(
        a,
        async (tx) =>
          (await tx`select * from azcade_builder.games where owner_id=${
            actorId(a)
          } order by updated_at,id`)
            .map(game),
      ),
    detail: (a: VerifiedRevisionActor, id: string) =>
      transaction(a, async (tx) => {
        const g = await owned(tx, a, id)
        const current = g.draft_revision_id
          ? await row(tx, id, g.draft_revision_id)
          : null
        const live = g.published_revision_id
          ? await row(tx, id, g.published_revision_id)
          : null
        return {
          game: game(g),
          revision: current ? await projected(tx, current) : null,
          livePublication: live?.publication ?? null,
        }
      }),
    history: (a: VerifiedRevisionActor, id: string) =>
      transaction(a, async (tx) => {
        await owned(tx, a, id)
        return await Promise.all(
          (await tx`select * from azcade_builder.revisions where game_id=${id} order by created_at,id`)
            .map((r) => projected(tx, r)),
        )
      }),
    reviewHistory: (a: VerifiedRevisionActor, id: string, revisionId: string) =>
      transaction(a, async (tx) => {
        await owned(tx, a, id)
        return await reviewHistory(tx, await row(tx, id, revisionId))
      }),
    getArtifact: (a: VerifiedRevisionActor, id: string, revisionId: string) =>
      transaction(a, async (tx) => {
        await owned(tx, a, id)
        const result = await artifact(tx, await row(tx, id, revisionId))
        if (!result) throw new RepositoryError('NOT_FOUND')
        return {
          status: result.validationStatus === 'pending' ? 202 : 200,
          result,
          etag: null,
        }
      }),
    getRevision: (a: VerifiedRevisionActor, id: string, revisionId: string) =>
      transaction(a, async (tx) => {
        await owned(tx, a, id)
        const r = await projected(tx, await row(tx, id, revisionId))
        return {
          status: 200,
          result: r,
          etag: resourceETag('revision', r.id, r.version),
        }
      }),
    createGame: (a: VerifiedRevisionActor, key: string, body: unknown) =>
      mutation(a, 'POST /v1/dev/games', key, body, null, async (tx) => {
        const metadata = initialMetadata(body)
        const [g] =
          await tx`insert into azcade_builder.games(owner_id,slug) values(${
            actorId(a)
          },${crypto.randomUUID()}) returning *`
        const [r] =
          await tx`insert into azcade_builder.revisions(game_id,metadata) values(${g.id},${
            tx.json(metadata)
          }) returning *`
        const [updated] =
          await tx`update azcade_builder.games set draft_revision_id=${r
            .id as string} where id=${g.id} returning *`
        await audit(tx, a, 'createGame', g.id, r.id)
        return {
          status: 201,
          result: { game: game(updated), revision: await projected(tx, r) },
          etag: resourceETag('revision', r.id, 1),
        }
      }),
    patch: (
      a: VerifiedRevisionActor,
      id: string,
      revisionId: string,
      key: string,
      body: unknown,
      etag: unknown,
    ) =>
      mutation(
        a,
        `PATCH /v1/dev/games/${id}/revisions/${revisionId}`,
        key,
        body,
        id,
        async (tx, g) => {
          const old = await row(tx, id, revisionId)
          requireETag(etag, 'revision', revisionId, Number(old.version))
          if (
            old.submitted_at !== null || g?.draft_revision_id !== revisionId
          ) throw new ModelError('CONFLICT')
          const metadata = patchMetadata(
            body,
            await metadataOptions(tx, actorId(a)),
          )
          const [r] = await tx`update azcade_builder.revisions set metadata=${
            tx.json(metadata)
          },version=version+1 where id=${revisionId} returning *`
          await tx`update azcade_builder.games set updated_at=clock_timestamp() where id=${id}`
          await audit(tx, a, 'patchMetadata', id, revisionId)
          return {
            status: 200,
            result: await projected(tx, r),
            etag: resourceETag('revision', revisionId, Number(r.version)),
          }
        },
      ),
    submit: (
      a: VerifiedRevisionActor,
      id: string,
      key: string,
      body: unknown,
      etag: string | undefined,
    ) =>
      mutation(
        a,
        `POST /v1/dev/games/${id}/submit`,
        key,
        body,
        id,
        async (tx, g) => {
          if (
            !body || typeof body !== 'object' || Array.isArray(body) ||
            Object.keys(body).length !== 1 || !('revisionId' in body) ||
            typeof body.revisionId !== 'string' ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
              .test(body.revisionId)
          ) {
            throw new ModelError('BAD_REQUEST')
          }
          const old = await row(tx, id, body.revisionId)
          requireETag(etag, 'revision', body.revisionId, Number(old.version))
          if (
            old.submitted_at !== null || old.review_state !== 'draft' ||
            g?.draft_revision_id !== body.revisionId
          ) {
            throw new ModelError('CONFLICT')
          }
          validateSubmission(
            old.metadata,
            await metadataOptions(tx, actorId(a)),
          )
          const [bound] =
            await tx`select * from azcade_builder.lock_revision_r2_artifact(${
              actorId(a)
            },${id},${body.revisionId})`
          if (!bound) throw new ModelError('CONFLICT')
          const [updated] =
            await tx`update azcade_builder.revisions set submitted_at=clock_timestamp(),
          review_state='inReview',version=version+1 where id=${body.revisionId} returning *`
          await tx`update azcade_builder.games set draft_revision_id=null,updated_at=clock_timestamp() where id=${id}`
          await audit(tx, a, 'submitRevision', id, body.revisionId)
          return {
            status: 200,
            result: {
              revisionId: body.revisionId,
              review: (await reviewHistory(tx, updated)).review,
            },
            etag: resourceETag(
              'revision',
              body.revisionId,
              Number(updated.version),
            ),
          }
        },
      ),
    createRevision: (
      a: VerifiedRevisionActor,
      id: string,
      key: string,
      body: unknown,
    ) =>
      mutation(
        a,
        `POST /v1/dev/games/${id}/revisions`,
        key,
        body,
        id,
        async (tx, _g) => {
          if (
            !body || typeof body !== 'object' || Array.isArray(body) ||
            Object.keys(body).join(',') !== 'baseRevisionId' ||
            !('baseRevisionId' in body) ||
            typeof body.baseRevisionId !== 'string'
          ) throw new ModelError('BAD_REQUEST')
          const base = await row(tx, id, body.baseRevisionId)
          const [draft] =
            await tx`select id from azcade_builder.revisions where game_id=${id} and submitted_at is null`
          if (
            draft || base.submitted_at === null ||
            !['changesRequested', 'rejected', 'approved'].includes(
              base.review_state,
            )
          ) throw new ModelError('CONFLICT')
          const [r] =
            await tx`insert into azcade_builder.revisions(game_id,metadata,predecessor_revision_id) values(${id},${
              tx.json(base.metadata)
            },${base.id}) returning *`
          await tx`update azcade_builder.games set draft_revision_id=${r
            .id as string},updated_at=clock_timestamp() where id=${id}`
          await audit(tx, a, 'createRevision', id, r.id)
          return {
            status: 201,
            result: await projected(tx, r),
            etag: resourceETag('revision', r.id, 1),
          }
        },
      ),
  }
}
