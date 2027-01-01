import postgres from 'postgres'
import { postgresConnectionConfig } from '../auth/postgres.ts'
import {
  AdminAuthError,
  type AdminStore,
  validateActiveAdmin,
  validateAdminIdentity,
} from './core.ts'
/** Service-only adapter. All authorization/consumption remains in the approved SQL functions. */
export function createAdminPostgresStore(
  connection: string,
  options: { localTest?: boolean } = {},
): AdminStore & { close(): Promise<void> } {
  let sql: ReturnType<typeof postgres>
  try {
    const c = postgresConnectionConfig(connection, options.localTest)
    sql = postgres(c.connection, {
      ssl: c.ssl,
      max: 2,
      prepare: false,
      connect_timeout: 5,
      onnotice: () => {},
      debug: false,
    })
  } catch {
    throw new AdminAuthError('INTERNAL')
  }
  async function query(statement: string, values: (string | Date)[] = []) {
    try {
      return await sql.begin('isolation level read committed', async (tx) => {
        await tx`set local role service_role`
        return await tx.unsafe(statement, values)
      })
    } catch {
      throw new AdminAuthError('INTERNAL')
    }
  }
  return {
    async issue(c) {
      await query('select azcade_admin.issue_challenge($1,$2,$3,$4)', [
        c.nonce,
        c.wallet,
        c.message,
        new Date(c.issuedAt),
      ])
    },
    async consume(c, sessionId, hash) {
      const [r] = await query(
        'select * from azcade_admin.consume_and_create_session_with_outcome($1,$2,$3,$4,$5)',
        [c.nonce, c.wallet, c.message, sessionId, hash],
      )
      if (r?.outcome === 'invalid_proof' || r?.outcome === 'forbidden') {
        return { outcome: r.outcome }
      }
      if (
        r?.outcome !== 'ok' || typeof r.session_id !== 'string' ||
        !(r.expires_at instanceof Date) ||
        !Number.isSafeInteger(r.expires_at.getTime())
      ) throw new AdminAuthError('INTERNAL')
      return {
        outcome: 'ok',
        sessionId: r.session_id,
        expiresAt: r.expires_at.getTime(),
        admin: validateAdminIdentity(r.admin),
      }
    },
    async active(hash) {
      const [r] = await query(
        'select azcade_admin.active_session($1,$2,$3) as session',
        [hash, 'https://azcade.fun/admin', 'azcade-admin'],
      )
      if (!r || !Object.hasOwn(r, 'session')) {
        throw new AdminAuthError('INTERNAL')
      }
      return r.session === null ? null : validateActiveAdmin(r.session)
    },
    async revoke(hash) {
      const [r] = await query(
        'select azcade_admin.revoke_session($1) as revoked',
        [hash],
      )
      if (typeof r?.revoked !== 'boolean') throw new AdminAuthError('INTERNAL')
      return r.revoked
    },
    async close() {
      await sql.end({ timeout: 1 })
    },
  }
}
