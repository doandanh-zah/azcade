import type { Context, Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'
import { type CheckoutRepository, CheckoutRepositoryError } from './postgres.ts'
import {
  buildAtomicCheckoutTransaction,
  buildSolscanTxUrl,
  DEVNET_USDC_MINT,
  fetchLatestBlockhash,
  isValidPublicKey,
  isValidTxSignature,
  verifyOnChainCheckoutReceipt,
} from './solana-tx.ts'

export interface CheckoutHttpOptions {
  enabled: boolean
  repository?: CheckoutRepository
  authenticatePlayer?: (token: string) => Promise<{ wallet: string } | null>
  authenticateBuilder?: (
    request: Request,
  ) => Promise<{ builderId: string } | null>
  solanaRpcUrl?: string
  treasuryWallet?: string
  usdcMint?: string
  quoteTtlSeconds?: number
  fetchImpl?: typeof fetch
  now?: () => number
}

interface ActiveCheckoutOptions {
  enabled: true
  repository: CheckoutRepository
  authenticatePlayer: (token: string) => Promise<{ wallet: string } | null>
  authenticateBuilder?: (
    request: Request,
  ) => Promise<{ builderId: string } | null>
  solanaRpcUrl: string
  treasuryWallet: string
  usdcMint: string
  quoteTtlSeconds: number
  fetchImpl: typeof fetch
  now: () => number
}

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 500 | 503

const MAX_BODY_BYTES = 8192
const BEARER_PATTERN = /^Bearer ([^\s]+)$/
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function failure(
  c: Context<BuilderRuntime>,
  code: string,
  message: string,
  status: ErrorStatus,
) {
  return c.json({ error: { code, message } }, status)
}

function resolveActiveOptions(
  options?: CheckoutHttpOptions,
): ActiveCheckoutOptions | null {
  if (
    options?.enabled !== true ||
    !options.repository ||
    typeof options.authenticatePlayer !== 'function' ||
    typeof options.solanaRpcUrl !== 'string' ||
    !options.solanaRpcUrl.trim() ||
    typeof options.treasuryWallet !== 'string' ||
    !isValidPublicKey(options.treasuryWallet)
  ) {
    return null
  }
  const usdcMint = options.usdcMint ?? DEVNET_USDC_MINT
  if (!isValidPublicKey(usdcMint)) return null
  const quoteTtlSeconds = options.quoteTtlSeconds ?? 300
  if (
    !Number.isInteger(quoteTtlSeconds) ||
    quoteTtlSeconds < 30 ||
    quoteTtlSeconds > 3600
  ) {
    return null
  }
  return {
    enabled: true,
    repository: options.repository,
    authenticatePlayer: options.authenticatePlayer,
    authenticateBuilder: options.authenticateBuilder,
    solanaRpcUrl: options.solanaRpcUrl.trim(),
    treasuryWallet: options.treasuryWallet,
    usdcMint,
    quoteTtlSeconds,
    fetchImpl: options.fetchImpl ?? fetch,
    now: options.now ?? (() => Date.now()),
  }
}

async function readJsonObject(
  request: Request,
): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type')?.split(';')[0]
    .trim().toLowerCase()
  if (contentType !== 'application/json') {
    throw new Error('Invalid content type')
  }
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  if (reader) {
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        total += chunk.value.byteLength
        if (total > MAX_BODY_BYTES) {
          await reader.cancel()
          throw new Error('Body too large')
        }
        chunks.push(chunk.value)
      }
    } finally {
      reader.releaseLock()
    }
  }
  const data = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.byteLength
  }
  const parsed: unknown = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(data),
  )
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected JSON object')
  }
  return parsed as Record<string, unknown>
}

async function requirePlayer(
  c: Context<BuilderRuntime>,
  active: ActiveCheckoutOptions,
): Promise<{ wallet: string } | null> {
  const auth = c.req.header('Authorization')
  const match = auth ? BEARER_PATTERN.exec(auth) : null
  if (!match) return null
  try {
    const player = await active.authenticatePlayer(match[1])
    if (!player || !isValidPublicKey(player.wallet)) return null
    return player
  } catch {
    return null
  }
}

export function installCheckoutRoutes(
  app: Hono<BuilderRuntime>,
  options?: CheckoutHttpOptions,
) {
  app.post('/v1/checkout/quote', async (c) => {
    c.header('Cache-Control', 'no-store')
    const active = resolveActiveOptions(options)
    if (!active) {
      return failure(
        c,
        'CHECKOUT_NOT_CONFIGURED',
        'Checkout is not configured',
        503,
      )
    }
    const player = await requirePlayer(c, active)
    if (!player) {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw)
    } catch {
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    const keys = Object.keys(body)
    if (keys.length !== 1 || (keys[0] !== 'gameSlug' && keys[0] !== 'gameId')) {
      return failure(
        c,
        'BAD_REQUEST',
        'Provide exactly one of gameSlug or gameId',
        400,
      )
    }

    let gameId: string
    if (keys[0] === 'gameId') {
      if (typeof body.gameId !== 'string' || !UUID_PATTERN.test(body.gameId)) {
        return failure(c, 'BAD_REQUEST', 'Invalid gameId', 400)
      }
      gameId = body.gameId
    } else {
      if (
        typeof body.gameSlug !== 'string' ||
        !SLUG_PATTERN.test(body.gameSlug)
      ) {
        return failure(c, 'BAD_REQUEST', 'Invalid gameSlug', 400)
      }
      try {
        const resolved = await active.repository.resolveGameIdBySlug(
          body.gameSlug,
        )
        if (!resolved) {
          return failure(c, 'NOT_FOUND', 'Game not found', 404)
        }
        gameId = resolved
      } catch {
        return failure(c, 'INTERNAL', 'Unexpected error', 500)
      }
    }

    try {
      const quote = await active.repository.createQuote({
        gameId,
        buyerWallet: player.wallet,
        treasuryWallet: active.treasuryWallet,
        usdcMint: active.usdcMint,
        ttlSeconds: active.quoteTtlSeconds,
      })
      return c.json(
        {
          quoteId: quote.id,
          gameId: quote.gameId,
          currency: quote.currency,
          totalBaseUnits: quote.totalBaseUnits,
          devBaseUnits: quote.devBaseUnits,
          platformBaseUnits: quote.platformBaseUnits,
          feeBps: quote.feeBps,
          publishingTier: quote.publishingTier,
          devWallet: quote.devWallet,
          treasuryWallet: quote.treasuryWallet,
          expiresAt: quote.expiresAt,
        },
        200,
      )
    } catch (error) {
      if (error instanceof CheckoutRepositoryError) {
        if (error.code === 'GAME_NOT_FOUND') {
          return failure(c, 'NOT_FOUND', 'Game not found', 404)
        }
        if (
          error.code === 'GAME_NOT_PRICED' ||
          error.code === 'MISSING_PAYOUT_WALLET'
        ) {
          return failure(
            c,
            error.code,
            'Game is not available for purchase',
            409,
          )
        }
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.post('/v1/checkout/build-tx', async (c) => {
    c.header('Cache-Control', 'no-store')
    const active = resolveActiveOptions(options)
    if (!active) {
      return failure(
        c,
        'CHECKOUT_NOT_CONFIGURED',
        'Checkout is not configured',
        503,
      )
    }
    const player = await requirePlayer(c, active)
    if (!player) {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw)
    } catch {
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    const keys = Object.keys(body)
    if (
      keys.length !== 1 ||
      typeof body.quoteId !== 'string' ||
      !UUID_PATTERN.test(body.quoteId)
    ) {
      return failure(c, 'BAD_REQUEST', 'Invalid quoteId', 400)
    }

    let quote
    try {
      quote = await active.repository.getQuote(body.quoteId, player.wallet)
    } catch {
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
    if (!quote) {
      return failure(c, 'NOT_FOUND', 'Quote not found', 404)
    }
    if (quote.status === 'confirmed') {
      return failure(
        c,
        'QUOTE_ALREADY_CONFIRMED',
        'Quote has already been confirmed',
        409,
      )
    }
    if (
      quote.status === 'expired' ||
      Date.parse(quote.expiresAt) <= active.now()
    ) {
      return failure(c, 'QUOTE_EXPIRED', 'Quote has expired', 409)
    }

    let latest
    try {
      latest = await fetchLatestBlockhash(active.solanaRpcUrl, active.fetchImpl)
    } catch {
      return failure(
        c,
        'RPC_UNAVAILABLE',
        'Unable to fetch recent blockhash',
        503,
      )
    }

    try {
      const built = await buildAtomicCheckoutTransaction({
        quoteId: quote.id,
        currency: quote.currency,
        mint: quote.mint,
        decimals: quote.decimals,
        buyerWallet: quote.buyerWallet,
        devWallet: quote.devWallet,
        treasuryWallet: quote.treasuryWallet,
        devBaseUnits: BigInt(quote.devBaseUnits),
        platformBaseUnits: BigInt(quote.platformBaseUnits),
        recentBlockhash: latest.blockhash,
      })
      return c.json(
        {
          quoteId: quote.id,
          transaction: built.transaction,
          recentBlockhash: latest.blockhash,
          lastValidBlockHeight: latest.lastValidBlockHeight,
          instructionsCount: built.instructionsCount,
        },
        200,
      )
    } catch {
      return failure(c, 'INTERNAL', 'Failed to build checkout transaction', 500)
    }
  })

  app.post('/v1/checkout/confirm', async (c) => {
    c.header('Cache-Control', 'no-store')
    const active = resolveActiveOptions(options)
    if (!active) {
      return failure(
        c,
        'CHECKOUT_NOT_CONFIGURED',
        'Checkout is not configured',
        503,
      )
    }
    const player = await requirePlayer(c, active)
    if (!player) {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonObject(c.req.raw)
    } catch {
      return failure(c, 'BAD_REQUEST', 'Invalid request body', 400)
    }

    const keys = Object.keys(body)
    if (
      keys.length !== 2 ||
      typeof body.quoteId !== 'string' ||
      !UUID_PATTERN.test(body.quoteId) ||
      typeof body.txSignature !== 'string' ||
      !isValidTxSignature(body.txSignature)
    ) {
      return failure(
        c,
        'BAD_REQUEST',
        'Valid quoteId and txSignature are required',
        400,
      )
    }

    let quote
    try {
      quote = await active.repository.getQuote(body.quoteId, player.wallet)
    } catch {
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
    if (!quote) {
      return failure(c, 'NOT_FOUND', 'Quote not found', 404)
    }

    const verification = await verifyOnChainCheckoutReceipt(
      active.solanaRpcUrl,
      body.txSignature,
      {
        id: quote.id,
        currency: quote.currency,
        mint: quote.mint,
        buyerWallet: quote.buyerWallet,
        devWallet: quote.devWallet,
        treasuryWallet: quote.treasuryWallet,
        devBaseUnits: BigInt(quote.devBaseUnits),
        platformBaseUnits: BigInt(quote.platformBaseUnits),
      },
      active.fetchImpl,
    )

    if (!verification.ok) {
      if (verification.reason === 'RPC_ERROR') {
        return failure(
          c,
          'RPC_UNAVAILABLE',
          'Unable to verify transaction on Solana RPC',
          503,
        )
      }
      if (verification.reason === 'TX_NOT_FOUND') {
        return failure(
          c,
          'TX_NOT_CONFIRMED',
          'Transaction not confirmed on devnet yet',
          409,
        )
      }
      return failure(
        c,
        'RECEIPT_VERIFICATION_FAILED',
        `Transaction verification failed: ${verification.reason}`,
        422,
      )
    }

    try {
      const receipt = await active.repository.recordReceipt({
        quoteId: quote.id,
        buyerWallet: player.wallet,
        txSignature: body.txSignature,
        slot: verification.slot,
      })
      return c.json(
        {
          status: 'confirmed',
          quoteId: receipt.quoteId,
          gameId: receipt.gameId,
          txSignature: receipt.txSignature,
          solscanUrl: buildSolscanTxUrl(receipt.txSignature, 'devnet'),
        },
        200,
      )
    } catch (error) {
      if (error instanceof CheckoutRepositoryError) {
        if (error.code === 'QUOTE_NOT_FOUND') {
          return failure(c, 'NOT_FOUND', 'Quote not found', 404)
        }
        if (error.code === 'FORBIDDEN') {
          return failure(c, 'FORBIDDEN', 'Forbidden', 403)
        }
        if (
          error.code === 'QUOTE_EXPIRED' ||
          error.code === 'QUOTE_ALREADY_CONFIRMED' ||
          error.code === 'TX_SIGNATURE_ALREADY_USED'
        ) {
          return failure(c, error.code, 'Checkout confirmation conflict', 409)
        }
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })

  app.get('/v1/builder/games/:id/revenue', async (c) => {
    c.header('Cache-Control', 'no-store')
    const active = resolveActiveOptions(options)
    if (!active || typeof active.authenticateBuilder !== 'function') {
      return failure(
        c,
        'CHECKOUT_NOT_CONFIGURED',
        'Checkout is not configured',
        503,
      )
    }

    let builder: { builderId: string } | null
    try {
      builder = await active.authenticateBuilder(c.req.raw)
    } catch {
      builder = null
    }
    if (!builder || !UUID_PATTERN.test(builder.builderId)) {
      return failure(c, 'UNAUTHORIZED', 'Unauthorized', 401)
    }

    const gameId = c.req.param('id')
    if (!UUID_PATTERN.test(gameId)) {
      return failure(c, 'BAD_REQUEST', 'Invalid game id', 400)
    }

    try {
      const revenue = await active.repository.getGameRevenue(
        builder.builderId,
        gameId,
      )
      return c.json(
        {
          gameId: revenue.gameId,
          publishingTier: revenue.publishingTier,
          feeBps: revenue.feeBps,
          payoutWallet: revenue.payoutWallet,
          totals: revenue.totals,
          receipts: revenue.receipts.map((item) => ({
            receiptId: item.receiptId,
            quoteId: item.quoteId,
            txSignature: item.txSignature,
            solscanUrl: buildSolscanTxUrl(item.txSignature, 'devnet'),
            currency: item.currency,
            totalBaseUnits: item.totalBaseUnits,
            devBaseUnits: item.devBaseUnits,
            platformBaseUnits: item.platformBaseUnits,
            feeBps: item.feeBps,
            confirmedAt: item.confirmedAt,
          })),
        },
        200,
      )
    } catch (error) {
      if (error instanceof CheckoutRepositoryError) {
        if (error.code === 'GAME_NOT_FOUND') {
          return failure(c, 'NOT_FOUND', 'Game not found', 404)
        }
        if (error.code === 'FORBIDDEN') {
          return failure(c, 'FORBIDDEN', 'Forbidden', 403)
        }
      }
      return failure(c, 'INTERNAL', 'Unexpected error', 500)
    }
  })
}
