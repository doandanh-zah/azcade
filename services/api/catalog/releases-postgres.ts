import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
import { ReleaseReadError, type ReleaseRepository } from './releases.ts'

export function createReleaseRepository(
  connection: string,
  options: { localTest?: boolean } = {},
): ReleaseRepository & { close(): Promise<void> } {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    connect_timeout: 5,
    onnotice: () => {},
    debug: false,
  })
  async function read(
    statement: string,
    values: (string | number | null)[],
  ): Promise<unknown> {
    try {
      const rows = await sql.begin(async (tx) => {
        await tx`set local role service_role`
        return await tx.unsafe(statement, values)
      })
      if (rows.length !== 1 || !Object.hasOwn(rows[0], 'result')) {
        throw new ReleaseReadError('INTERNAL')
      }
      return rows[0].result
    } catch (error) {
      if (error instanceof ReleaseReadError) throw error
      const e = error as { code?: string; message?: string }
      if (e.code === '22023') throw new ReleaseReadError('BAD_REQUEST')
      if (e.code === 'P0001' && e.message === 'SNAPSHOT_EXPIRED') {
        throw new ReleaseReadError('SNAPSHOT_EXPIRED')
      }
      throw new ReleaseReadError('INTERNAL')
    }
  }
  return {
    page: (cursor, limit) =>
      read(
        'select azcade_releases.get_release_page($1::text,$2::integer) as result',
        [cursor, limit],
      ),
    current: (slug) =>
      read('select azcade_releases.get_game_release($1::text) as result', [
        slug,
      ]),
    versions: (slug, cursor, limit) =>
      read(
        'select azcade_releases.get_release_versions($1::text,$2::text,$3::integer) as result',
        [slug, cursor, limit],
      ),
    close: () => sql.end({ timeout: 5 }),
  }
}
