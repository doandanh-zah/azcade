import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'

export type HandoffPurpose = 'auth' | 'checkout'
export type RoundOutcome = 'win' | 'loss' | 'complete'
export type RoundStatus = 'open' | 'confirmed' | 'rejected' | 'capReached'

export interface HandoffRecord {
  registrationVersion?: number
  code: string
  purpose: HandoffPurpose
  gameId: string
  wallet: string
  sgtMint: string | null
  payload: Record<string, unknown>
  createdAt: string
  expiresAt: string
  consumedAt: string | null
}

export interface StartedRound {
  roundId: string
  gameId: string
  startedAt: string
  expiresAt: string
  nonce: string
}

export interface SubmittedRoundResult {
  status: Exclude<RoundStatus, 'open'>
  roundId: string
  azcRequested: number
  azcAwarded: number
  capReached: boolean
  balance: number
  earnedToday: number
  dailyCap: number
  seekerVerified: boolean
}

export interface PlayerAzcSummary {
  balance: number
  earnedToday: number
  dailyCap: number
}

export interface SdkGameInfo {
  id: string
  slug: string
  minDurationMs: number
  azcPerRound: number
  dailyCap: number
  maxRoundsPerHour: number
}

export interface CreateHandoffInput {
  registrationVersion?: number
  code: string
  purpose: HandoffPurpose
  gameId: string
  wallet: string
  sgtMint: string | null
  payload: Record<string, unknown>
  ttlSeconds: number
}

export interface StartRoundInput {
  registrationVersion?: number
  gameId: string
  wallet: string
  sgtMint: string | null
  nonce: string
  maxPerHour: number
}

export interface SubmitRoundInput {
  registrationVersion?: number
  roundId: string
  gameId: string
  wallet: string
  nonce: string
  outcome: RoundOutcome
  score: number
  durationMs: number
  evidence: unknown
  minDurationMs: number
  azcReward: number
  dailyCap: number
}

export type SdkRepositoryErrorCode =
  | 'RATE_LIMITED'
  | 'ROUND_NOT_FOUND'
  | 'CONFLICT'
  | 'EVIDENCE_TOO_LARGE'
  | 'FORBIDDEN'
  | 'LOGIN_REGISTRATION_CHANGED'
  | 'SDK_NOT_CONFIGURED'
  | 'INTERNAL'

export class SdkRepositoryError extends Error {
  constructor(
    readonly code: SdkRepositoryErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'SdkRepositoryError'
  }
}

export interface SdkRepository {
  resolveExchangeGameByKey?(gameKey: string): Promise<SdkGameInfo | null>
  getAndroidRegistration?(
    gameId: string,
    version?: number,
  ): Promise<Record<string, unknown> | null>
  resolveGameByIdOrSlug(
    input: { gameId?: string; gameSlug?: string },
  ): Promise<SdkGameInfo | null>
  resolveGameByKey(gameKey: string): Promise<SdkGameInfo | null>
  createHandoff(input: CreateHandoffInput): Promise<HandoffRecord>
  exchangeHandoff(
    code: string,
    gameId: string,
    nativeEnabled?: boolean,
  ): Promise<HandoffRecord | null>
  startRound(input: StartRoundInput): Promise<StartedRound>
  submitRound(input: SubmitRoundInput): Promise<SubmittedRoundResult>
  getPlayerAzcSummary(
    sgtMint: string | null,
    dailyCap?: number,
  ): Promise<PlayerAzcSummary>
}

export interface SdkPostgresOptions {
  localTest?: boolean
  gameKeys?: Readonly<Record<string, string>>
  defaultMinDurationMs?: number
  defaultAzcPerRound?: number
  defaultDailyCap?: number
  defaultMaxRoundsPerHour?: number
}

export const DEFAULT_MIN_DURATION_MS = 5_000
export const DEFAULT_AZC_PER_ROUND = 10
export const DEFAULT_DAILY_CAP = 500
export const DEFAULT_MAX_ROUNDS_PER_HOUR = 30

type Row = Record<string, unknown>
type QueryParam = string | number | boolean | null

function requiredText(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || !value) {
    throw new SdkRepositoryError('INTERNAL', `Missing ${key}`)
  }
  return value
}

function optionalText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') {
    throw new SdkRepositoryError('INTERNAL', `Invalid ${key}`)
  }
  return value
}

function safeInt(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  throw new SdkRepositoryError('INTERNAL', `Invalid integer ${key}`)
}

function requiredBool(row: Row, key: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw new SdkRepositoryError('INTERNAL', `Invalid boolean ${key}`)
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
  throw new SdkRepositoryError('INTERNAL', `Invalid timestamp ${key}`)
}

function optionalIsoTime(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return isoTime(row, key)
}

function toRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  throw new SdkRepositoryError('INTERNAL', 'Invalid JSON object')
}

function toHandoff(row: Row): HandoffRecord {
  const purpose = requiredText(row, 'purpose')
  if (purpose !== 'auth' && purpose !== 'checkout') {
    throw new SdkRepositoryError('INTERNAL', 'Invalid handoff purpose')
  }
  return {
    ...(row.registration_version == null
      ? {}
      : { registrationVersion: safeInt(row, 'registration_version') }),
    code: requiredText(row, 'code'),
    purpose,
    gameId: requiredText(row, 'game_id'),
    wallet: requiredText(row, 'wallet'),
    sgtMint: optionalText(row, 'sgt_mint'),
    payload: toRecord(row.payload),
    createdAt: isoTime(row, 'created_at'),
    expiresAt: isoTime(row, 'expires_at'),
    consumedAt: optionalIsoTime(row, 'consumed_at'),
  }
}

function toStartedRound(row: Row): StartedRound {
  return {
    roundId: requiredText(row, 'round_id'),
    gameId: requiredText(row, 'game_id'),
    startedAt: isoTime(row, 'started_at'),
    expiresAt: isoTime(row, 'expires_at'),
    nonce: requiredText(row, 'nonce'),
  }
}

function toSubmittedRound(row: Row): SubmittedRoundResult {
  const status = requiredText(row, 'status')
  if (
    status !== 'confirmed' && status !== 'rejected' && status !== 'capReached'
  ) {
    throw new SdkRepositoryError('INTERNAL', 'Invalid round status')
  }
  return {
    status,
    roundId: requiredText(row, 'round_id'),
    azcRequested: safeInt(row, 'azc_requested'),
    azcAwarded: safeInt(row, 'azc_awarded'),
    capReached: requiredBool(row, 'cap_reached'),
    balance: safeInt(row, 'balance'),
    earnedToday: safeInt(row, 'earned_today'),
    dailyCap: safeInt(row, 'daily_cap'),
    seekerVerified: requiredBool(row, 'seeker_verified'),
  }
}

function readConfiguredReward(
  metadata: Record<string, unknown>,
  fallback: number,
): number {
  const raw = metadata.azcPerRound ?? metadata.paintPerRound
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
    return raw
  }
  return fallback
}

function mapPgError(error: unknown): SdkRepositoryError {
  if (error instanceof SdkRepositoryError) return error
  if (error && typeof error === 'object') {
    const code = 'code' in error ? error.code : undefined
    const message = 'message' in error && typeof error.message === 'string'
      ? error.message
      : ''
    if (code === 'P0001') {
      for (
        const nativeCode of [
          'LOGIN_REGISTRATION_CHANGED',
          'SDK_NOT_CONFIGURED',
          'FORBIDDEN',
        ] as const
      ) {
        if (message.includes(nativeCode)) {
          return new SdkRepositoryError(nativeCode)
        }
      }
      if (message.includes('RATE_LIMITED')) {
        return new SdkRepositoryError(
          'RATE_LIMITED',
          'Too many rounds started',
        )
      }
      if (message.includes('ROUND_NOT_FOUND')) {
        return new SdkRepositoryError('ROUND_NOT_FOUND', 'Round not found')
      }
      if (message.includes('CONFLICT')) {
        return new SdkRepositoryError('CONFLICT', 'Conflicting round replay')
      }
    }
    if (code === '22023' && message.includes('EVIDENCE_TOO_LARGE')) {
      return new SdkRepositoryError(
        'EVIDENCE_TOO_LARGE',
        'Evidence exceeds 4096 bytes',
      )
    }
  }
  return new SdkRepositoryError('INTERNAL', 'Database error')
}

export function createSdkPostgresRepository(
  connection: string,
  options: SdkPostgresOptions = {},
): SdkRepository & { close(): Promise<void> } {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    connect_timeout: 5,
    onnotice: () => {},
    debug: false,
  })

  const defaultMinDurationMs = options.defaultMinDurationMs ??
    DEFAULT_MIN_DURATION_MS
  const defaultAzcPerRound = options.defaultAzcPerRound ??
    DEFAULT_AZC_PER_ROUND
  const defaultDailyCap = options.defaultDailyCap ?? DEFAULT_DAILY_CAP
  const defaultMaxRoundsPerHour = options.defaultMaxRoundsPerHour ??
    DEFAULT_MAX_ROUNDS_PER_HOUR

  async function query(
    statement: string,
    values: QueryParam[] = [],
  ): Promise<Row[]> {
    try {
      const rows = await sql.begin(async (tx) => {
        await tx`set local role service_role`
        return await tx.unsafe(statement, values)
      })
      return Array.from(rows) as Row[]
    } catch (error) {
      throw mapPgError(error)
    }
  }

  async function resolveIdentifier(
    identifier: string,
  ): Promise<SdkGameInfo | null> {
    const [row] = await query(
      'select game_id, slug, metadata from azcade_sdk.resolve_published_game($1)',
      [identifier],
    )
    if (!row) return null
    const metadata = toRecord(row.metadata)
    return {
      id: requiredText(row, 'game_id'),
      slug: requiredText(row, 'slug'),
      minDurationMs: defaultMinDurationMs,
      azcPerRound: readConfiguredReward(metadata, defaultAzcPerRound),
      dailyCap: defaultDailyCap,
      maxRoundsPerHour: defaultMaxRoundsPerHour,
    }
  }

  async function jsonQuery(
    statement: string,
    values: QueryParam[],
  ): Promise<Row | null> {
    const [row] = await query(statement, values)
    return row?.result == null ? null : toRecord(row.result)
  }
  return {
    async resolveExchangeGameByKey(gameKey: string) {
      const mapped = options.gameKeys?.[gameKey]
      if (options.gameKeys && !mapped) return null
      const [row] = await query(
        'select * from azcade_sdk.resolve_sdk_exchange_game($1)',
        [mapped ?? gameKey],
      )
      return row
        ? {
          id: requiredText(row, 'game_id'),
          slug: requiredText(row, 'slug'),
          minDurationMs: defaultMinDurationMs,
          azcPerRound: defaultAzcPerRound,
          dailyCap: defaultDailyCap,
          maxRoundsPerHour: defaultMaxRoundsPerHour,
        }
        : null
    },
    async getAndroidRegistration(gameId: string, version?: number) {
      return await jsonQuery(
        'select azcade_sdk.read_android_registration($1::uuid,$2::bigint) as result',
        [gameId, version ?? null],
      )
    },
    async resolveGameByIdOrSlug(
      input: { gameId?: string; gameSlug?: string },
    ): Promise<SdkGameInfo | null> {
      const identifier = input.gameId ?? input.gameSlug
      if (!identifier) return null
      return await resolveIdentifier(identifier)
    },

    async resolveGameByKey(gameKey: string): Promise<SdkGameInfo | null> {
      const mapped = options.gameKeys?.[gameKey]
      if (options.gameKeys && !mapped) return null
      return await resolveIdentifier(mapped ?? gameKey)
    },

    async createHandoff(input: CreateHandoffInput): Promise<HandoffRecord> {
      if (input.registrationVersion !== undefined) {
        const row = await jsonQuery(
          'select azcade_sdk.create_native_handoff($1,$2::uuid,$3,$4,$5::text::jsonb,$6::bigint,$7) as result',
          [
            input.code,
            input.gameId,
            input.wallet,
            input.sgtMint,
            JSON.stringify(input.payload),
            input.registrationVersion,
            input.ttlSeconds,
          ],
        )
        if (!row) throw new SdkRepositoryError('INTERNAL')
        return toHandoff(row)
      }
      const [row] = await query(
        'select * from azcade_sdk.create_handoff($1, $2, $3::uuid, $4, $5, $6::text::jsonb, $7)',
        [
          input.code,
          input.purpose,
          input.gameId,
          input.wallet,
          input.sgtMint,
          JSON.stringify(input.payload),
          input.ttlSeconds,
        ],
      )
      if (!row) throw new SdkRepositoryError('INTERNAL', 'Missing handoff row')
      return toHandoff(row)
    },

    async exchangeHandoff(
      code: string,
      gameId: string,
      nativeEnabled = false,
    ): Promise<HandoffRecord | null> {
      const row = await jsonQuery(
        'select azcade_sdk.exchange_handoff_for_sdk($1,$2::uuid,$3) as result',
        [code, gameId, nativeEnabled],
      )
      return row ? toHandoff(row) : null
    },

    async startRound(input: StartRoundInput): Promise<StartedRound> {
      if (input.registrationVersion !== undefined) {
        const row = await jsonQuery(
          'select azcade_sdk.start_native_round($1::uuid,$2,$3,$4,$5::bigint,$6) as result',
          [
            input.gameId,
            input.wallet,
            input.sgtMint,
            input.nonce,
            input.registrationVersion,
            input.maxPerHour,
          ],
        )
        if (!row) throw new SdkRepositoryError('INTERNAL')
        return toStartedRound(row)
      }
      const [row] = await query(
        'select * from azcade_sdk.start_round($1::uuid, $2, $3, $4, $5)',
        [
          input.gameId,
          input.wallet,
          input.sgtMint,
          input.nonce,
          input.maxPerHour,
        ],
      )
      if (!row) throw new SdkRepositoryError('INTERNAL', 'Missing round row')
      return toStartedRound(row)
    },

    async submitRound(input: SubmitRoundInput): Promise<SubmittedRoundResult> {
      const serializedEvidence = input.evidence === null ||
          input.evidence === undefined
        ? null
        : JSON.stringify(input.evidence)
      if (input.registrationVersion !== undefined) {
        const row = await jsonQuery(
          'select azcade_sdk.submit_native_round($1::uuid,$2::uuid,$3,$4,$5,$6::bigint,$7,$8::text::jsonb,$9,$10,$11,$12::bigint) as result',
          [
            input.roundId,
            input.gameId,
            input.wallet,
            input.nonce,
            input.outcome,
            input.score,
            input.durationMs,
            serializedEvidence,
            input.minDurationMs,
            input.azcReward,
            input.dailyCap,
            input.registrationVersion,
          ],
        )
        if (!row) throw new SdkRepositoryError('INTERNAL')
        return toSubmittedRound(row)
      }
      const [row] = await query(
        'select * from azcade_sdk.submit_round($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, $7, $8::text::jsonb, $9, $10, $11)',
        [
          input.roundId,
          input.gameId,
          input.wallet,
          input.nonce,
          input.outcome,
          input.score,
          input.durationMs,
          serializedEvidence,
          input.minDurationMs,
          input.azcReward,
          input.dailyCap,
        ],
      )
      if (!row) throw new SdkRepositoryError('INTERNAL', 'Missing submit row')
      return toSubmittedRound(row)
    },

    async getPlayerAzcSummary(
      sgtMint: string | null,
      dailyCap = defaultDailyCap,
    ): Promise<PlayerAzcSummary> {
      const [row] = await query(
        'select balance, earned_today, daily_cap from azcade_sdk.get_player_azc_summary($1, $2)',
        [sgtMint, dailyCap],
      )
      if (!row) {
        throw new SdkRepositoryError('INTERNAL', 'Missing AZC summary row')
      }
      return {
        balance: safeInt(row, 'balance'),
        earnedToday: safeInt(row, 'earned_today'),
        dailyCap: safeInt(row, 'daily_cap'),
      }
    },

    async close(): Promise<void> {
      await sql.end({ timeout: 5 })
    },
  }
}
