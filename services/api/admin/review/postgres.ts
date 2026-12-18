import postgres from 'postgres'
import { postgresConnectionConfig } from '../../builder/auth/postgres.ts'

export type AdminRole = 'Reviewer' | 'Publisher'

export interface AdminReviewQueueArtifact {
  id: string
  objectKey: string
  byteLength: number
  sha256: string
  status: string
}

export interface AdminReviewQueueItem {
  gameId: string
  slug: string
  revisionId: string
  version: number
  reviewState: string
  metadata: Record<string, unknown>
  submittedAt: string | null
  isPublished: boolean
  publishedRevisionId: string | null
  artifact: AdminReviewQueueArtifact | null
  latestReason: string | null
  updatedAt: string
}

export interface ApproveAndPublishResult {
  gameId: string
  revisionId: string
  publishedRevisionId: string
  reviewState: string
  version: number
}

export interface RejectRevisionResult {
  gameId: string
  revisionId: string
  reviewState: string
  reason: string
  version: number
}

export interface UnpublishGameResult {
  gameId: string
  unpublished: boolean
}

export interface AdminReviewRepository {
  listReviewQueue(adminId: string): Promise<AdminReviewQueueItem[]>
  approveAndPublishRevision(input: {
    adminId: string
    gameId: string
    revisionId: string
  }): Promise<ApproveAndPublishResult>
  rejectRevision(input: {
    adminId: string
    gameId: string
    revisionId: string
    reason: string
  }): Promise<RejectRevisionResult>
  unpublishGame(input: {
    adminId: string
    gameId: string
    reason?: string
  }): Promise<UnpublishGameResult>
}

export type AdminReviewErrorCode =
  | 'BAD_REQUEST'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INTERNAL'

export class AdminReviewRepositoryError extends Error {
  constructor(
    readonly code: AdminReviewErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'AdminReviewRepositoryError'
  }
}

type Row = Record<string, unknown>

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new AdminReviewRepositoryError('INTERNAL', 'Unexpected timestamp value')
}

function toNullableIso(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return toIso(value)
}

function toRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AdminReviewRepositoryError(
      'INTERNAL',
      'Unexpected metadata object',
    )
  }
  return value as Record<string, unknown>
}

function stripPrefix(message: string, prefix: string): string {
  return message.startsWith(prefix) ? message.slice(prefix.length) : message
}

function mapPgError(error: unknown): AdminReviewRepositoryError {
  if (error instanceof AdminReviewRepositoryError) return error
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : ''
  const rawMessage = error instanceof Error ? error.message : ''

  if (code === '42501') {
    return new AdminReviewRepositoryError(
      'FORBIDDEN',
      stripPrefix(rawMessage, 'FORBIDDEN: ') || 'Forbidden',
    )
  }
  if (code === 'P0002') {
    return new AdminReviewRepositoryError(
      'NOT_FOUND',
      stripPrefix(rawMessage, 'NOT_FOUND: ') || 'Not found',
    )
  }
  if (code === '22023') {
    return new AdminReviewRepositoryError(
      'BAD_REQUEST',
      stripPrefix(rawMessage, 'BAD_REQUEST: ') || 'Bad request',
    )
  }
  if (code === '23514') {
    return new AdminReviewRepositoryError(
      'CONFLICT',
      stripPrefix(rawMessage, 'CONFLICT: ') || 'Conflict',
    )
  }
  return new AdminReviewRepositoryError('INTERNAL', 'Database error')
}

function mapQueueRow(row: Row): AdminReviewQueueItem {
  const hasArtifact = typeof row.artifact_id === 'string' &&
    typeof row.object_key === 'string'
  return {
    gameId: row.game_id as string,
    slug: row.slug as string,
    revisionId: row.revision_id as string,
    version: Number(row.version),
    reviewState: row.review_state as string,
    metadata: toRecord(row.metadata),
    submittedAt: toNullableIso(row.submitted_at),
    isPublished: Boolean(row.is_published),
    publishedRevisionId: (row.published_revision_id as string | null) ?? null,
    artifact: hasArtifact
      ? {
        id: row.artifact_id as string,
        objectKey: row.object_key as string,
        byteLength: Number(row.byte_length),
        sha256: row.sha256 as string,
        status: row.artifact_status as string,
      }
      : null,
    latestReason: (row.latest_reason as string | null) ?? null,
    updatedAt: toIso(row.updated_at),
  }
}

export function createAdminReviewRepository(
  connection: string,
  options: { localTest?: boolean } = {},
): AdminReviewRepository & { close(): Promise<void> } {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    connect_timeout: 5,
    onnotice: () => {},
    debug: false,
  })

  return {
    async listReviewQueue(adminId: string): Promise<AdminReviewQueueItem[]> {
      try {
        const rows = await sql<Row[]>`
          select
            game_id,
            slug,
            revision_id,
            version,
            review_state,
            metadata,
            submitted_at,
            is_published,
            published_revision_id,
            artifact_id,
            object_key,
            byte_length,
            sha256,
            artifact_status,
            latest_reason,
            updated_at
          from azcade_admin.list_review_queue(${adminId}::uuid)
        `
        return rows.map(mapQueueRow)
      } catch (error) {
        throw mapPgError(error)
      }
    },

    async approveAndPublishRevision(input: {
      adminId: string
      gameId: string
      revisionId: string
    }): Promise<ApproveAndPublishResult> {
      try {
        const rows = await sql<Row[]>`
          select
            game_id,
            revision_id,
            published_revision_id,
            review_state,
            version
          from azcade_admin.approve_and_publish_revision(
            ${input.adminId}::uuid,
            ${input.gameId}::uuid,
            ${input.revisionId}::uuid
          )
        `
        const row = rows[0]
        if (!row) {
          throw new AdminReviewRepositoryError(
            'INTERNAL',
            'Missing approve result',
          )
        }
        return {
          gameId: row.game_id as string,
          revisionId: row.revision_id as string,
          publishedRevisionId: row.published_revision_id as string,
          reviewState: row.review_state as string,
          version: Number(row.version),
        }
      } catch (error) {
        throw mapPgError(error)
      }
    },

    async rejectRevision(input: {
      adminId: string
      gameId: string
      revisionId: string
      reason: string
    }): Promise<RejectRevisionResult> {
      try {
        const rows = await sql<Row[]>`
          select
            game_id,
            revision_id,
            review_state,
            reason,
            version
          from azcade_admin.reject_revision(
            ${input.adminId}::uuid,
            ${input.gameId}::uuid,
            ${input.revisionId}::uuid,
            ${input.reason}::text
          )
        `
        const row = rows[0]
        if (!row) {
          throw new AdminReviewRepositoryError(
            'INTERNAL',
            'Missing reject result',
          )
        }
        return {
          gameId: row.game_id as string,
          revisionId: row.revision_id as string,
          reviewState: row.review_state as string,
          reason: row.reason as string,
          version: Number(row.version),
        }
      } catch (error) {
        throw mapPgError(error)
      }
    },

    async unpublishGame(input: {
      adminId: string
      gameId: string
      reason?: string
    }): Promise<UnpublishGameResult> {
      try {
        const rows = await sql<Row[]>`
          select
            game_id,
            unpublished
          from azcade_admin.unpublish_game(
            ${input.adminId}::uuid,
            ${input.gameId}::uuid,
            ${input.reason ?? null}::text
          )
        `
        const row = rows[0]
        if (!row) {
          throw new AdminReviewRepositoryError(
            'INTERNAL',
            'Missing unpublish result',
          )
        }
        return {
          gameId: row.game_id as string,
          unpublished: Boolean(row.unpublished),
        }
      } catch (error) {
        throw mapPgError(error)
      }
    },

    async close(): Promise<void> {
      await sql.end()
    },
  }
}
