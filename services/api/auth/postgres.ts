import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
import { AuthError, type Challenge, type ChallengeStore } from './core.ts'

export interface PlayerProfile {
  sgtMint: string | null
  wallet: string
  displayName: string | null
  createdAt: string
  updatedAt: string
}

export class PlayerBindingConflictError extends Error {
  constructor() {
    super('WALLET_BINDING_CONFLICT')
  }
}

export interface PlayerProfileStore {
  upsert(sgtMint: string | null, wallet: string): Promise<PlayerProfile>
  get(sgtMint: string): Promise<PlayerProfile | null>
  getByWallet(wallet: string): Promise<PlayerProfile | null>
}

type Row = Record<string, unknown>
type Value = string | number | null

function requiredText(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || !value) {
    throw new Error('Invalid stored row')
  }
  return value
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error('Invalid stored text')
  return value
}

function safeInt(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  throw new Error('Invalid stored integer')
}

function isoTime(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && Number.isSafeInteger(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === 'string' && value) {
    const parsed = new Date(value)
    if (Number.isSafeInteger(parsed.getTime())) return parsed.toISOString()
  }
  throw new Error('Invalid stored timestamp')
}

function toChallenge(row: Row): Challenge {
  return {
    nonce: requiredText(row, 'nonce'),
    wallet: requiredText(row, 'wallet'),
    message: requiredText(row, 'message'),
    issuedAt: safeInt(row, 'issued_at_ms'),
    expiresAt: safeInt(row, 'expires_at_ms'),
  }
}

function toProfile(row: Row): PlayerProfile {
  return {
    sgtMint: optionalText(row, 'sgt_mint'),
    wallet: requiredText(row, 'wallet'),
    displayName: optionalText(row, 'display_name'),
    createdAt: isoTime(row, 'created_at'),
    updatedAt: isoTime(row, 'updated_at'),
  }
}

function isBindingConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = 'code' in error ? error.code : undefined
  const message = 'message' in error ? error.message : undefined
  return code === 'P0001' && typeof message === 'string' &&
    message.includes('WALLET_BINDING_CONFLICT')
}

/**
 * Postgres-backed ChallengeStore + PlayerProfileStore calling `azcade_player.*`
 * functions under `service_role`. TLS verification is mandatory except for
 * explicitly selected disposable loopback tests.
 */
export function createPlayerPostgresStore(
  connection: string,
  options: { localTest?: boolean } = {},
): ChallengeStore & {
  profiles: PlayerProfileStore
  close(): Promise<void>
} {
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
  } catch {
    throw new AuthError('INTERNAL')
  }

  async function query(
    statement: string,
    values: Value[] = [],
  ): Promise<Row[]> {
    const rows = await sql.begin(async (tx) => {
      await tx`set local role service_role`
      return await tx.unsafe(statement, values)
    })
    return Array.from(rows) as Row[]
  }

  async function mapped<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (error instanceof PlayerBindingConflictError) throw error
      if (isBindingConflict(error)) throw new PlayerBindingConflictError()
      throw new AuthError('INTERNAL')
    }
  }

  const profiles: PlayerProfileStore = {
    upsert(sgtMint: string | null, wallet: string) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_player.upsert_player_profile($1, $2)',
          [sgtMint, wallet],
        )
        if (!row) throw new Error('Missing profile row')
        return toProfile(row)
      })
    },
    get(sgtMint: string) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_player.get_player_profile($1)',
          [sgtMint],
        )
        return row ? toProfile(row) : null
      })
    },
    getByWallet(wallet: string) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_player.get_player_profile_by_wallet($1)',
          [wallet],
        )
        return row ? toProfile(row) : null
      })
    },
  }

  return {
    async put(challenge: Challenge) {
      await mapped(async () => {
        await query(
          'select azcade_player.put_challenge($1, $2, $3, $4, $5)',
          [
            challenge.nonce,
            challenge.wallet,
            challenge.message,
            challenge.issuedAt,
            challenge.expiresAt,
          ],
        )
      })
    },
    get(nonce: string) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_player.get_challenge($1)',
          [nonce],
        )
        return row ? toChallenge(row) : null
      })
    },
    consume(expected: Challenge) {
      return mapped(async () => {
        const [row] = await query(
          'select * from azcade_player.consume_challenge($1, $2, $3, $4, $5)',
          [
            expected.nonce,
            expected.wallet,
            expected.message,
            expected.issuedAt,
            expected.expiresAt,
          ],
        )
        return row ? toChallenge(row) : null
      })
    },
    profiles,
    async close() {
      try {
        await sql.end({ timeout: 5 })
      } catch {
        throw new AuthError('INTERNAL')
      }
    },
  }
}
