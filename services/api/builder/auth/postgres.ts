import postgres from 'postgres'
import {
  AuthError,
  type BuilderStore,
  type Challenge,
  type StoredSession,
} from './core.ts'

type Row = Record<string, unknown>
type Value = string | Date | null
function text(row: Row, key: string): string {
  if (typeof row[key] !== 'string' || !row[key]) {
    throw new Error('Invalid stored row')
  }
  return row[key]
}
function time(row: Row, key: string): number {
  const value = row[key]
  if (!(value instanceof Date) || !Number.isSafeInteger(value.getTime())) {
    throw new Error('Invalid stored time')
  }
  return value.getTime()
}
function challenge(row: Row): Challenge {
  return {
    nonce: text(row, 'nonce'),
    wallet: text(row, 'wallet'),
    domain: text(row, 'domain'),
    uri: text(row, 'uri'),
    message: text(row, 'message'),
    issuedAt: time(row, 'issued_at'),
    expiresAt: time(row, 'expires_at'),
  }
}
function session(row: Row): StoredSession {
  if (row.audience !== 'azcade-builder') throw new Error('Invalid audience')
  return {
    id: text(row, 'id'),
    builderId: text(row, 'builder_id'),
    tokenHash: text(row, 'token_hash'),
    issuer: text(row, 'issuer'),
    audience: row.audience,
    issuedAt: time(row, 'issued_at'),
    expiresAt: time(row, 'expires_at'),
    revokedAt: row.revoked_at === null ? null : time(row, 'revoked_at'),
  }
}
export type DatabaseDiagnostic =
  | 'database_config'
  | 'database_config_url'
  | 'database_config_scheme'
  | 'database_config_fragment'
  | 'database_config_query'
  | 'database_config_local_test_type'
  | 'database_config_local_test_nonloopback'
  | 'database_config_loopback_query'
  | 'database_config_ssl_disable'
  | 'database_config_ssl_allow'
  | 'database_config_ssl_prefer'
  | 'database_config_ssl_verify_ca'
  | 'database_config_ssl_no_verify'
  | 'database_config_ssl_other'
  | 'database_tls'
  | 'database_network'
  | 'database_auth'
  | 'database_schema'
  | 'database_permission'
  | 'database_unsupported'
  | 'database_unknown'
export function databaseFailureCategory(error: unknown): DatabaseDiagnostic {
  let code: unknown
  try {
    code = error && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined
  } catch {
    return 'database_unknown'
  }
  if (typeof code !== 'string') return 'database_unknown'
  if (
    [
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'CERT_HAS_EXPIRED',
      'SELF_SIGNED_CERT_IN_CHAIN',
      'DEPTH_ZERO_SELF_SIGNED_CERT',
      'ERR_TLS_CERT_ALTNAME_INVALID',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    ].includes(code)
  ) return 'database_tls'
  if (
    [
      'ECONNREFUSED',
      'ENOTFOUND',
      'EAI_AGAIN',
      'ETIMEDOUT',
      'CONNECTION_CLOSED',
      'CONNECT_TIMEOUT',
    ].includes(code)
  ) return 'database_network'
  if (['28P01', '28000'].includes(code)) return 'database_auth'
  if (['42P01', '3F000', '42883'].includes(code)) return 'database_schema'
  if (code === '42501') return 'database_permission'
  if (
    ['ERR_NOT_IMPLEMENTED', 'ERR_UNSUPPORTED_ESM_URL_SCHEME'].includes(code)
  ) return 'database_unsupported'
  return 'database_unknown'
}
/** Only an approved hosted SSL hint is removed; driver TLS policy stays explicit. */
export function postgresConnectionConfig(
  connection: string,
  localTest = false,
) {
  const invalid = (code: DatabaseDiagnostic): never => {
    throw new DatabaseConfigurationError(code)
  }
  if (typeof localTest !== 'boolean') invalid('database_config_local_test_type')
  let url: URL
  try {
    url = new URL(connection)
  } catch {
    return invalid('database_config_url')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    invalid('database_config_scheme')
  }
  // Detect even an empty fragment, which URL.hash represents as an empty string.
  if (url.href.includes('#')) invalid('database_config_fragment')
  if (!url.hostname) invalid('database_config_url')
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(
    url.hostname.toLowerCase(),
  )
  if (localTest && !loopback) invalid('database_config_local_test_nonloopback')
  if (url.href.includes('?')) {
    const params = [...url.searchParams]
    if (params.length !== 1 || params[0][0] !== 'sslmode') {
      invalid('database_config_query')
    }
    if (localTest || loopback) invalid('database_config_loopback_query')
    const mode = params[0][1]
    if (!['require', 'verify-full'].includes(mode)) {
      switch (mode) {
        case 'disable':
          invalid('database_config_ssl_disable')
          break
        case 'allow':
          invalid('database_config_ssl_allow')
          break
        case 'prefer':
          invalid('database_config_ssl_prefer')
          break
        case 'verify-ca':
          invalid('database_config_ssl_verify_ca')
          break
        case 'no-verify':
          invalid('database_config_ssl_no_verify')
          break
        default:
          invalid('database_config_ssl_other')
      }
    }
    url.search = ''
  }
  return {
    connection: url.href,
    ssl: localTest ? false as const : { rejectUnauthorized: true as const },
  }
}
class DatabaseConfigurationError extends Error {
  constructor(readonly diagnostic: DatabaseDiagnostic) {
    super('Invalid database configuration')
  }
}
/** TLS verification is mandatory except for explicitly selected disposable loopback tests. */
export function createPostgresStore(
  connection: string,
  options: {
    localTest?: boolean
    onDiagnostic?: (code: DatabaseDiagnostic) => void
  } = {},
): BuilderStore & {
  ready(): Promise<void>
  take(key: string): Promise<{ allowed: boolean; retryAfter: number }>
  close(): Promise<void>
} {
  const report = (code: DatabaseDiagnostic) => {
    try {
      options.onDiagnostic?.(code)
    } catch { /* Diagnostics cannot alter authorization. */ }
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
    if (error instanceof DatabaseConfigurationError) {
      report(error.diagnostic)
      report('database_config')
    } else {
      report(databaseFailureCategory(error))
    }
    throw new AuthError('INTERNAL')
  }
  async function query(
    statement: string,
    values: Value[] = [],
  ): Promise<Row[]> {
    try {
      const rows = await sql.begin(async (tx) => {
        await tx`set local role service_role`
        return await tx.unsafe(statement, values)
      })
      return Array.from(rows) as Row[]
    } catch (error) {
      report(databaseFailureCategory(error))
      throw new AuthError('INTERNAL')
    }
  }
  async function mapped<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch {
      throw new AuthError('INTERNAL')
    }
  }
  return {
    async put(c) {
      await query(
        'insert into azcade_builder.challenges (nonce,wallet,domain,uri,message,issued_at,expires_at) values ($1,$2,$3,$4,$5,$6,$7)',
        [
          c.nonce,
          c.wallet,
          c.domain,
          c.uri,
          c.message,
          new Date(c.issuedAt),
          new Date(c.expiresAt),
        ],
      )
    },
    get(nonce) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_builder.challenges where nonce=$1',
          [nonce],
        )
        return row ? challenge(row) : null
      })
    },
    consume(c) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_builder.consume_challenge($1,$2,$3,$4,$5,$6,$7)',
          [
            c.nonce,
            c.wallet,
            c.domain,
            c.uri,
            c.message,
            new Date(c.issuedAt),
            new Date(c.expiresAt),
          ],
        )
        return row ? challenge(row) : null
      })
    },
    resolve(wallet) {
      return mapped(async () => {
        // A no-op conflict update returns the stable identity under concurrent first sign-ins.
        const [row] = await query(
          'insert into azcade_builder.identities(wallet) values ($1) on conflict(wallet) do update set wallet=excluded.wallet returning id,wallet',
          [wallet],
        )
        return { id: text(row, 'id'), wallet: text(row, 'wallet') }
      })
    },
    identity(id) {
      return mapped(async () => {
        const [row] = await query(
          'select id,wallet from azcade_builder.identities where id=$1',
          [id],
        )
        return row ? { id: text(row, 'id'), wallet: text(row, 'wallet') } : null
      })
    },
    async save(s) {
      if (s.audience !== 'azcade-builder' || s.revokedAt !== null) {
        throw new AuthError('INTERNAL')
      }
      await query(
        'insert into azcade_builder.sessions(id,builder_id,token_hash,issuer,audience,issued_at,expires_at,revoked_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          s.id,
          s.builderId,
          s.tokenHash,
          s.issuer,
          s.audience,
          new Date(s.issuedAt),
          new Date(s.expiresAt),
          s.revokedAt === null ? null : new Date(s.revokedAt),
        ],
      )
    },
    active(hash, issuer, audience) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_builder.active_session($1,$2,$3)',
          [hash, issuer, audience],
        )
        return row ? session(row) : null
      })
    },
    async revoke(hash) {
      await query(
        'update azcade_builder.sessions set revoked_at=clock_timestamp() where token_hash=$1 and revoked_at is null and audience=$2',
        [hash, 'azcade-builder'],
      )
    },
    async ready() {
      await mapped(async () => {
        const [row] = await query(
          "select has_function_privilege(current_user, 'azcade_builder.consume_auth_limit(text)', 'EXECUTE') as ready",
        )
        if (row?.ready !== true) throw new Error('Missing limiter')
      })
    },
    take(key) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_builder.consume_auth_limit($1)',
          [key],
        )
        if (
          !row || typeof row.allowed !== 'boolean' ||
          !Number.isInteger(row.retry_after) ||
          typeof row.retry_after !== 'number' ||
          (row.allowed
            ? row.retry_after !== 0
            : row.retry_after < 1 || row.retry_after > 60)
        ) {
          throw new Error('Invalid limiter result')
        }
        return { allowed: row.allowed, retryAfter: row.retry_after }
      })
    },
    async close() {
      try {
        await sql.end({ timeout: 5 })
      } catch {
        throw new AuthError('INTERNAL')
      }
    },
  }
}
