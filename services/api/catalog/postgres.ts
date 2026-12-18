import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'

export interface PublishedCatalogArtifact {
  id: string
  objectKey: string
  byteLength: number
  sha256: string
  contentType: string
}

export interface PublishedCatalogRow {
  slug: string
  publishedRevisionId: string
  metadata: Record<string, unknown>
  artifact: PublishedCatalogArtifact
  updatedAt: string
}

export interface CatalogRepository {
  listPublished(): Promise<PublishedCatalogRow[]>
  getPublishedBySlug(slug: string): Promise<PublishedCatalogRow | null>
}

export class CatalogRepositoryError extends Error {
  constructor(
    readonly code: 'INTERNAL',
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'CatalogRepositoryError'
  }
}

type Row = Record<string, unknown>

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new CatalogRepositoryError('INTERNAL', 'Unexpected timestamp value')
}

function toRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new CatalogRepositoryError('INTERNAL', 'Unexpected metadata object')
  }
  return value as Record<string, unknown>
}

function mapPublishedRow(row: Row): PublishedCatalogRow {
  return {
    slug: row.slug as string,
    publishedRevisionId: row.published_revision_id as string,
    metadata: toRecord(row.metadata),
    artifact: {
      id: row.artifact_id as string,
      objectKey: row.object_key as string,
      byteLength: Number(row.byte_length),
      sha256: row.sha256 as string,
      contentType: row.content_type as string,
    },
    updatedAt: toIso(row.updated_at),
  }
}

export function createCatalogRepository(
  connection: string,
  options: { localTest?: boolean } = {},
): CatalogRepository & { close(): Promise<void> } {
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
    async listPublished(): Promise<PublishedCatalogRow[]> {
      try {
        const rows = await sql<Row[]>`
          select
            slug,
            published_revision_id,
            metadata,
            artifact_id,
            object_key,
            byte_length,
            sha256,
            content_type,
            updated_at
          from azcade_builder.list_published_catalog()
        `
        return rows.map(mapPublishedRow)
      } catch (error) {
        if (error instanceof CatalogRepositoryError) throw error
        throw new CatalogRepositoryError('INTERNAL', 'Database error')
      }
    },

    async getPublishedBySlug(
      slug: string,
    ): Promise<PublishedCatalogRow | null> {
      try {
        const rows = await sql<Row[]>`
          select
            slug,
            published_revision_id,
            metadata,
            artifact_id,
            object_key,
            byte_length,
            sha256,
            content_type,
            updated_at
          from azcade_builder.get_published_catalog_game(${slug}::text)
        `
        return rows[0] ? mapPublishedRow(rows[0]) : null
      } catch (error) {
        if (error instanceof CatalogRepositoryError) throw error
        throw new CatalogRepositoryError('INTERNAL', 'Database error')
      }
    },

    async close(): Promise<void> {
      await sql.end()
    },
  }
}
