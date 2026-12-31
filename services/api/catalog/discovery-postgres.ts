import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
import type { DiscoveryRepository } from './discovery.ts'

export function createDiscoveryRepository(
  connection: string,
  options: { localTest?: boolean } = {},
): DiscoveryRepository & { close(): Promise<void> } {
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
    async read(): Promise<unknown> {
      try {
        const rows = await sql.begin(async (tx) => {
          await tx`set local role service_role`
          return await tx`select azcade_curated.read_discovery() as result`
        })
        if (rows.length !== 1 || !Object.hasOwn(rows[0], 'result')) {
          throw new Error('Invalid result')
        }
        return rows[0].result
      } catch {
        throw new Error('Discovery read failed')
      }
    },
    close: () => sql.end({ timeout: 5 }),
  }
}
