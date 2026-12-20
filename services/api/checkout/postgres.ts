import postgres from 'postgres'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
import type { CheckoutCurrency, FeeBps, PublishingTier } from './solana-tx.ts'

export interface GamePricingRecord {
  gameId: string
  publishingTier: PublishingTier
  feeBps: FeeBps
  payoutWallet: string | null
  priceCurrency: CheckoutCurrency | null
  priceBaseUnits: string | null
}

export interface CheckoutQuote {
  id: string
  gameId: string
  buyerWallet: string
  publishingTier: PublishingTier
  currency: CheckoutCurrency
  mint: string | null
  decimals: 6 | 9
  totalBaseUnits: string
  feeBps: FeeBps
  platformBaseUnits: string
  devBaseUnits: string
  devWallet: string
  treasuryWallet: string
  status: 'open' | 'confirmed' | 'expired'
  createdAt: string
  expiresAt: string
}

export interface CheckoutReceipt {
  id: string
  quoteId: string
  gameId: string
  buyerWallet: string
  txSignature: string
  currency: CheckoutCurrency
  totalBaseUnits: string
  devBaseUnits: string
  platformBaseUnits: string
  feeBps: FeeBps
  slot: number
  confirmedAt: string
}

export interface CurrencyRevenueTotals {
  salesCount: number
  totalBaseUnits: string
  devBaseUnits: string
  platformBaseUnits: string
}

export interface RevenueReceiptItem {
  receiptId: string
  quoteId: string
  buyerWallet: string
  txSignature: string
  currency: CheckoutCurrency
  totalBaseUnits: string
  devBaseUnits: string
  platformBaseUnits: string
  feeBps: FeeBps
  slot: number
  confirmedAt: string
}

export interface GameRevenueSummary {
  gameId: string
  publishingTier: PublishingTier
  feeBps: FeeBps
  payoutWallet: string | null
  totals: {
    salesCount: number
    byCurrency: Partial<Record<CheckoutCurrency, CurrencyRevenueTotals>>
  }
  receipts: RevenueReceiptItem[]
}

export type CheckoutRepoErrorCode =
  | 'GAME_NOT_FOUND'
  | 'GAME_NOT_PRICED'
  | 'MISSING_PAYOUT_WALLET'
  | 'INVALID_PUBLISHING_TIER'
  | 'INVALID_USDC_MINT'
  | 'INVALID_TTL_SECONDS'
  | 'QUOTE_NOT_FOUND'
  | 'QUOTE_EXPIRED'
  | 'QUOTE_NOT_OPEN'
  | 'QUOTE_ALREADY_CONFIRMED'
  | 'TX_SIGNATURE_ALREADY_USED'
  | 'FORBIDDEN'
  | 'INTERNAL'

const KNOWN_PG_ERRORS = new Set<CheckoutRepoErrorCode>([
  'GAME_NOT_FOUND',
  'GAME_NOT_PRICED',
  'MISSING_PAYOUT_WALLET',
  'INVALID_PUBLISHING_TIER',
  'INVALID_USDC_MINT',
  'INVALID_TTL_SECONDS',
  'QUOTE_NOT_FOUND',
  'QUOTE_EXPIRED',
  'QUOTE_NOT_OPEN',
  'QUOTE_ALREADY_CONFIRMED',
  'TX_SIGNATURE_ALREADY_USED',
  'FORBIDDEN',
])

export class CheckoutRepositoryError extends Error {
  constructor(
    readonly code: CheckoutRepoErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'CheckoutRepositoryError'
  }
}

export interface CheckoutRepository {
  resolveGameIdBySlug(slug: string): Promise<string | null>
  setGamePricing(input: {
    ownerId: string
    gameId: string
    tier: PublishingTier
    payoutWallet: string | null
    currency: CheckoutCurrency | null
    priceBaseUnits: bigint | null
  }): Promise<GamePricingRecord>
  createQuote(input: {
    gameId: string
    buyerWallet: string
    treasuryWallet: string
    usdcMint: string | null
    ttlSeconds?: number
  }): Promise<CheckoutQuote>
  getQuote(quoteId: string, buyerWallet: string): Promise<CheckoutQuote | null>
  recordReceipt(input: {
    quoteId: string
    buyerWallet: string
    txSignature: string
    slot: number
  }): Promise<CheckoutReceipt>
  getGameRevenue(ownerId: string, gameId: string): Promise<GameRevenueSummary>
}

type Row = Record<string, unknown>

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && value.length > 0) return value
  throw new CheckoutRepositoryError('INTERNAL', 'Unexpected timestamp value')
}

function toBaseUnitsString(value: unknown): string {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value)
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) return value
  throw new CheckoutRepositoryError('INTERNAL', 'Unexpected base units value')
}

function toFeeBps(value: unknown): FeeBps {
  const num = Number(value)
  if (num === 0 || num === 1500 || num === 3000) return num
  throw new CheckoutRepositoryError('INTERNAL', 'Unexpected fee_bps value')
}

function toTier(value: unknown): PublishingTier {
  if (
    value === 'founding_0' ||
    value === 'standard_15' ||
    value === 'full_service_30'
  ) {
    return value
  }
  throw new CheckoutRepositoryError('INTERNAL', 'Unexpected publishing_tier')
}

function toCurrency(value: unknown): CheckoutCurrency {
  if (value === 'USDC' || value === 'SOL') return value
  throw new CheckoutRepositoryError('INTERNAL', 'Unexpected currency')
}

function mapQuoteRow(row: Row): CheckoutQuote {
  const decimals = Number(row.decimals)
  if (decimals !== 6 && decimals !== 9) {
    throw new CheckoutRepositoryError('INTERNAL', 'Unexpected decimals')
  }
  const status = row.status
  if (status !== 'open' && status !== 'confirmed' && status !== 'expired') {
    throw new CheckoutRepositoryError('INTERNAL', 'Unexpected quote status')
  }
  return {
    id: row.id as string,
    gameId: row.game_id as string,
    buyerWallet: row.buyer_wallet as string,
    publishingTier: toTier(row.publishing_tier),
    currency: toCurrency(row.currency),
    mint: (row.mint as string | null) ?? null,
    decimals,
    totalBaseUnits: toBaseUnitsString(row.total_base_units),
    feeBps: toFeeBps(row.fee_bps),
    platformBaseUnits: toBaseUnitsString(row.platform_base_units),
    devBaseUnits: toBaseUnitsString(row.dev_base_units),
    devWallet: row.dev_wallet as string,
    treasuryWallet: row.treasury_wallet as string,
    status,
    createdAt: toIso(row.created_at),
    expiresAt: toIso(row.expires_at),
  }
}

function mapReceiptRow(row: Row): CheckoutReceipt {
  return {
    id: row.id as string,
    quoteId: row.quote_id as string,
    gameId: row.game_id as string,
    buyerWallet: row.buyer_wallet as string,
    txSignature: row.tx_signature as string,
    currency: toCurrency(row.currency),
    totalBaseUnits: toBaseUnitsString(row.total_base_units),
    devBaseUnits: toBaseUnitsString(row.dev_base_units),
    platformBaseUnits: toBaseUnitsString(row.platform_base_units),
    feeBps: toFeeBps(row.fee_bps),
    slot: Number(row.slot),
    confirmedAt: toIso(row.confirmed_at),
  }
}

function translatePgError(error: unknown): never {
  if (error instanceof CheckoutRepositoryError) throw error
  if (error && typeof error === 'object') {
    const code = 'code' in error ? error.code : undefined
    const message = 'message' in error ? error.message : undefined
    if (
      code === 'P0001' &&
      typeof message === 'string' &&
      KNOWN_PG_ERRORS.has(message as CheckoutRepoErrorCode)
    ) {
      throw new CheckoutRepositoryError(message as CheckoutRepoErrorCode)
    }
    if (code === '23505') {
      throw new CheckoutRepositoryError('TX_SIGNATURE_ALREADY_USED')
    }
  }
  throw new CheckoutRepositoryError('INTERNAL', 'Database error')
}

export function createCheckoutRepository(
  connection: string,
  options: { localTest?: boolean } = {},
): CheckoutRepository & { close(): Promise<void> } {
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
    async resolveGameIdBySlug(slug: string): Promise<string | null> {
      try {
        const rows = await sql<Row[]>`
          select azcade_checkout.resolve_game_id(${slug}::text) as game_id
        `
        const gameId = rows[0]?.game_id
        return typeof gameId === 'string' ? gameId : null
      } catch (error) {
        translatePgError(error)
      }
    },

    async setGamePricing(input): Promise<GamePricingRecord> {
      try {
        const rows = await sql<Row[]>`
          select
            game_id,
            publishing_tier,
            fee_bps,
            payout_wallet,
            price_currency,
            price_base_units
          from azcade_checkout.set_game_pricing(
            ${input.ownerId}::uuid,
            ${input.gameId}::uuid,
            ${input.tier}::text,
            ${input.payoutWallet}::text,
            ${input.currency}::text,
            ${
          input.priceBaseUnits !== null ? input.priceBaseUnits.toString() : null
        }::bigint
          )
        `
        const row = rows[0]
        if (!row) throw new CheckoutRepositoryError('GAME_NOT_FOUND')
        return {
          gameId: row.game_id as string,
          publishingTier: toTier(row.publishing_tier),
          feeBps: toFeeBps(row.fee_bps),
          payoutWallet: (row.payout_wallet as string | null) ?? null,
          priceCurrency: row.price_currency
            ? toCurrency(row.price_currency)
            : null,
          priceBaseUnits: row.price_base_units !== null &&
              row.price_base_units !== undefined
            ? toBaseUnitsString(row.price_base_units)
            : null,
        }
      } catch (error) {
        translatePgError(error)
      }
    },

    async createQuote(input): Promise<CheckoutQuote> {
      try {
        const ttl = input.ttlSeconds ?? 300
        const rows = await sql<Row[]>`
          select
            id,
            game_id,
            buyer_wallet,
            publishing_tier,
            currency,
            mint,
            decimals,
            total_base_units,
            fee_bps,
            platform_base_units,
            dev_base_units,
            dev_wallet,
            treasury_wallet,
            status,
            created_at,
            expires_at
          from azcade_checkout.create_quote(
            ${input.gameId}::uuid,
            ${input.buyerWallet}::text,
            ${input.treasuryWallet}::text,
            ${input.usdcMint}::text,
            ${ttl}::integer
          )
        `
        const row = rows[0]
        if (!row) throw new CheckoutRepositoryError('INTERNAL')
        return mapQuoteRow(row)
      } catch (error) {
        translatePgError(error)
      }
    },

    async getQuote(
      quoteId: string,
      buyerWallet: string,
    ): Promise<CheckoutQuote | null> {
      try {
        const rows = await sql<Row[]>`
          select
            id,
            game_id,
            buyer_wallet,
            publishing_tier,
            currency,
            mint,
            decimals,
            total_base_units,
            fee_bps,
            platform_base_units,
            dev_base_units,
            dev_wallet,
            treasury_wallet,
            status,
            created_at,
            expires_at
          from azcade_checkout.get_quote(
            ${quoteId}::uuid,
            ${buyerWallet}::text
          )
        `
        return rows[0] ? mapQuoteRow(rows[0]) : null
      } catch (error) {
        translatePgError(error)
      }
    },

    async recordReceipt(input): Promise<CheckoutReceipt> {
      try {
        const rows = await sql<Row[]>`
          select
            id,
            quote_id,
            game_id,
            buyer_wallet,
            tx_signature,
            currency,
            total_base_units,
            dev_base_units,
            platform_base_units,
            fee_bps,
            slot,
            confirmed_at
          from azcade_checkout.record_receipt(
            ${input.quoteId}::uuid,
            ${input.buyerWallet}::text,
            ${input.txSignature}::text,
            ${input.slot}::bigint
          )
        `
        const row = rows[0]
        if (!row) throw new CheckoutRepositoryError('INTERNAL')
        return mapReceiptRow(row)
      } catch (error) {
        translatePgError(error)
      }
    },

    async getGameRevenue(
      ownerId: string,
      gameId: string,
    ): Promise<GameRevenueSummary> {
      try {
        const rows = await sql<Row[]>`
          select azcade_checkout.get_game_revenue(
            ${ownerId}::uuid,
            ${gameId}::uuid
          ) as summary
        `
        const raw = rows[0]?.summary
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new CheckoutRepositoryError('INTERNAL', 'Invalid revenue JSON')
        }
        return parsed as GameRevenueSummary
      } catch (error) {
        translatePgError(error)
      }
    },

    async close(): Promise<void> {
      await sql.end()
    },
  }
}
