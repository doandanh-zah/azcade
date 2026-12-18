import postgres from 'postgres'
import {
  type DatabaseDiagnostic,
  databaseFailureCategory,
  postgresConnectionConfig,
} from '../auth/postgres.ts'
import { isValidPrivyUserId, PrivyAuthError } from './verify.ts'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface PrivyIdentityStore {
  resolveIdentity(privyUserId: string): Promise<string>
  ready(): Promise<void>
  close(): Promise<void>
}

/**
 * Postgres adapter for Web Builder Portal Privy identities.
 * Calls azcade_builder.resolve_privy_identity(p_privy_user_id) under service_role.
 * TLS verification is mandatory except for explicitly selected disposable loopback tests.
 */
export function createPrivyIdentityStore(
  connection: string,
  options: {
    localTest?: boolean
    onDiagnostic?: (code: DatabaseDiagnostic) => void
  } = {},
): PrivyIdentityStore {
  const report = (code: DatabaseDiagnostic) => {
    try {
      options.onDiagnostic?.(code)
    } catch {
      /* Diagnostics cannot alter authorization. */
    }
  }

  let sql: ReturnType<typeof postgres>
  try {
    const config = postgresConnectionConfig(connection, options.localTest)
    sql = postgres(config.connection, {
      ssl: config.ssl,
      max: 2,
      prepare: false,
      connect_timeout: 5,
      onnotice: () => {},
      debug: false,
    })
  } catch (error) {
    report(databaseFailureCategory(error))
    throw new PrivyAuthError(
      'SERVICE_UNAVAILABLE',
      'Invalid database configuration',
    )
  }

  async function query(
    statement: string,
    values: string[] = [],
  ): Promise<Record<string, unknown>[]> {
    try {
      const rows = await sql.begin(async (tx) => {
        await tx`set local role service_role`
        return await tx.unsafe(statement, values)
      })
      return Array.from(rows) as Record<string, unknown>[]
    } catch (error) {
      report(databaseFailureCategory(error))
      throw new PrivyAuthError('SERVICE_UNAVAILABLE', 'Database query failed')
    }
  }

  return {
    async resolveIdentity(privyUserId: string): Promise<string> {
      if (!isValidPrivyUserId(privyUserId)) {
        throw new PrivyAuthError('UNAUTHORIZED', 'Invalid Privy user ID')
      }
      const [row] = await query(
        'select azcade_builder.resolve_privy_identity($1) as identity_id',
        [privyUserId],
      )
      const id = row?.identity_id
      if (typeof id !== 'string' || !UUID_REGEX.test(id)) {
        throw new PrivyAuthError(
          'SERVICE_UNAVAILABLE',
          'Invalid resolved identity UUID',
        )
      }
      return id
    },

    async ready(): Promise<void> {
      const [row] = await query(
        "select has_function_privilege(current_user, 'azcade_builder.resolve_privy_identity(text)', 'EXECUTE') as ready",
      )
      if (row?.ready !== true) {
        throw new PrivyAuthError(
          'SERVICE_UNAVAILABLE',
          'Missing resolve_privy_identity privilege',
        )
      }
    },

    async close(): Promise<void> {
      try {
        await sql.end({ timeout: 5 })
      } catch {
        throw new PrivyAuthError(
          'SERVICE_UNAVAILABLE',
          'Failed to close database pool',
        )
      }
    },
  }
}
