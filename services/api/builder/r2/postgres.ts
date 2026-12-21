import postgres from 'postgres'
import { postgresConnectionConfig } from '../auth/postgres.ts'

export type R2ArtifactStatus = 'pending' | 'uploaded' | 'failed'

export interface R2UploadCreated {
  id: string
  objectKey: string
  byteLength: number
  sha256: string
  status: R2ArtifactStatus
  createdAt: string
}

export interface R2ArtifactRecord {
  id: string
  ownerId: string
  gameId: string
  revisionId: string
  objectKey: string
  byteLength: number
  sha256: string
  contentType: string
  status: R2ArtifactStatus
  createdAt: string
  confirmedAt: string | null
}

export interface CreateR2UploadInput {
  ownerId: string
  gameId: string
  revisionId: string
  objectKey: string
  byteLength: number
  sha256: string
}

export interface R2UploadRepository {
  createUpload(input: CreateR2UploadInput): Promise<R2UploadCreated>
  confirmUpload(
    ownerId: string,
    artifactId: string,
  ): Promise<R2ArtifactRecord | null>
  getArtifact(
    ownerId: string,
    artifactId: string,
  ): Promise<R2ArtifactRecord | null>
}

export class R2RepositoryError extends Error {
  constructor(
    readonly code: 'BAD_REQUEST' | 'NOT_FOUND' | 'CONFLICT' | 'INTERNAL',
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'R2RepositoryError'
  }
}

type Row = Record<string, unknown>

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new R2RepositoryError('INTERNAL', 'Unexpected timestamp value')
}

function mapArtifact(row: Row): R2ArtifactRecord {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    gameId: row.game_id as string,
    revisionId: row.revision_id as string,
    objectKey: row.object_key as string,
    byteLength: Number(row.byte_length),
    sha256: row.sha256 as string,
    contentType: row.content_type as string,
    status: row.status as R2ArtifactStatus,
    createdAt: toIso(row.created_at),
    confirmedAt: row.confirmed_at === null ? null : toIso(row.confirmed_at),
  }
}

function mapPgError(error: unknown): never {
  if (error instanceof R2RepositoryError) throw error
  const pgCode = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : null
  const pgMessage =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : ''

  if (pgCode === '23505') {
    throw new R2RepositoryError(
      'CONFLICT',
      'Artifact object key already exists',
    )
  }
  if (pgCode === '23514') {
    if (pgMessage.includes('R2 confirmation conflicts with revision state')) {
      throw new R2RepositoryError(
        'CONFLICT',
        'R2 confirmation conflicts with revision state',
      )
    }
    if (pgMessage.includes('Owned current editable draft required')) {
      throw new R2RepositoryError(
        'NOT_FOUND',
        'Owned current editable draft required',
      )
    }
    if (pgMessage.includes('Failed artifact cannot be confirmed')) {
      throw new R2RepositoryError(
        'CONFLICT',
        'Failed artifact cannot be confirmed',
      )
    }
    throw new R2RepositoryError('BAD_REQUEST', 'Invalid R2 artifact parameters')
  }
  throw new R2RepositoryError('INTERNAL', 'Database error')
}

export function createR2Repository(
  connection: string,
  options: { localTest?: boolean } = {},
): R2UploadRepository & { close(): Promise<void> } {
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
    async createUpload(input: CreateR2UploadInput): Promise<R2UploadCreated> {
      try {
        const rows = await sql<Row[]>`
          select id, object_key, byte_length, sha256, status, created_at
          from azcade_builder.create_r2_upload(
            ${input.ownerId}::uuid,
            ${input.gameId}::uuid,
            ${input.revisionId}::uuid,
            ${input.objectKey}::text,
            ${input.byteLength}::bigint,
            ${input.sha256}::text
          )
        `
        const row = rows[0]
        if (!row) {
          throw new R2RepositoryError(
            'INTERNAL',
            'Empty create_r2_upload result',
          )
        }
        return {
          id: row.id as string,
          objectKey: row.object_key as string,
          byteLength: Number(row.byte_length),
          sha256: row.sha256 as string,
          status: row.status as R2ArtifactStatus,
          createdAt: toIso(row.created_at),
        }
      } catch (error) {
        mapPgError(error)
      }
    },

    async confirmUpload(
      ownerId: string,
      artifactId: string,
    ): Promise<R2ArtifactRecord | null> {
      try {
        const rows = await sql<Row[]>`
          select
            id, owner_id, game_id, revision_id, object_key, byte_length,
            sha256, content_type, status, created_at, confirmed_at
          from azcade_builder.confirm_r2_upload(
            ${ownerId}::uuid,
            ${artifactId}::uuid
          )
        `
        return rows[0] ? mapArtifact(rows[0]) : null
      } catch (error) {
        mapPgError(error)
      }
    },

    async getArtifact(
      ownerId: string,
      artifactId: string,
    ): Promise<R2ArtifactRecord | null> {
      try {
        const rows = await sql<Row[]>`
          select
            id, owner_id, game_id, revision_id, object_key, byte_length,
            sha256, content_type, status, created_at, confirmed_at
          from azcade_builder.get_r2_artifact(
            ${ownerId}::uuid,
            ${artifactId}::uuid
          )
        `
        return rows[0] ? mapArtifact(rows[0]) : null
      } catch (error) {
        mapPgError(error)
      }
    },

    async close(): Promise<void> {
      await sql.end()
    },
  }
}
