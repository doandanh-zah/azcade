import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
export function createDetailsRepository(
  connection: string,
  options: { localTest?: boolean } = {},
) {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    connect_timeout: 5,
    onnotice() {},
    debug: false,
  })
  return {
    async read(slug: string): Promise<unknown | null> {
      try {
        const rows = await sql.begin(async (tx) => {
          await tx`set local role service_role`
          return await tx`select azcade_curated.read_details(${slug}::text) as result`
        })
        if (rows.length !== 1 || !Object.hasOwn(rows[0], 'result')) {
          throw new Error('Invalid result')
        }
        return rows[0].result
      } catch {
        throw new Error('Details read failed')
      }
    },
    close: () => sql.end({ timeout: 5 }),
  }
}
