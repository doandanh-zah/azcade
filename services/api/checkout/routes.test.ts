import { createApp } from '../app.ts'
import {
  type CheckoutQuote,
  type CheckoutReceipt,
  type CheckoutRepository,
  CheckoutRepositoryError,
  type GameRevenueSummary,
} from './postgres.ts'
import {
  computeTierSplit,
  DEVNET_USDC_MINT,
  encodeBase58,
  type FeeBps,
  MEMO_PROGRAM_ID,
  type PublishingTier,
} from './solana-tx.ts'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const BUYER_WALLET = encodeBase58(new Uint8Array(32).fill(1))
const DEV_WALLET = encodeBase58(new Uint8Array(32).fill(2))
const TREASURY_WALLET = encodeBase58(new Uint8Array(32).fill(3))
const BLOCKHASH = encodeBase58(new Uint8Array(32).fill(9))
const TX_SIG_1 = encodeBase58(new Uint8Array(64).fill(5))
const TX_SIG_2 = encodeBase58(new Uint8Array(64).fill(6))

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OTHER_OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const GAME_FOUNDING_ID = '11111111-1111-4111-8111-111111111111'
const GAME_STANDARD_ID = '22222222-2222-4222-8222-222222222222'
const GAME_FULL_ID = '33333333-3333-4333-8333-333333333333'

interface MockGame {
  id: string
  ownerId: string
  slug: string
  tier: PublishingTier
  feeBps: FeeBps
  payoutWallet: string
  currency: 'USDC' | 'SOL'
  priceBaseUnits: bigint
}

function createInMemoryCheckoutRepo(): CheckoutRepository {
  const games = new Map<string, MockGame>([
    [
      GAME_FOUNDING_ID,
      {
        id: GAME_FOUNDING_ID,
        ownerId: OWNER_ID,
        slug: 'founding-zero',
        tier: 'founding_0',
        feeBps: 0,
        payoutWallet: DEV_WALLET,
        currency: 'USDC',
        priceBaseUnits: 10_000_000n,
      },
    ],
    [
      GAME_STANDARD_ID,
      {
        id: GAME_STANDARD_ID,
        ownerId: OWNER_ID,
        slug: 'standard-fifteen',
        tier: 'standard_15',
        feeBps: 1500,
        payoutWallet: DEV_WALLET,
        currency: 'USDC',
        priceBaseUnits: 10_000_000n,
      },
    ],
    [
      GAME_FULL_ID,
      {
        id: GAME_FULL_ID,
        ownerId: OWNER_ID,
        slug: 'full-service-thirty',
        tier: 'full_service_30',
        feeBps: 3000,
        payoutWallet: DEV_WALLET,
        currency: 'SOL',
        priceBaseUnits: 1_000_000_000n,
      },
    ],
  ])

  const quotes = new Map<string, CheckoutQuote>()
  const receiptsByQuote = new Map<string, CheckoutReceipt>()
  const usedSignatures = new Set<string>()
  let seq = 1

  return {
    resolveGameIdBySlug(slug: string): Promise<string | null> {
      for (const game of games.values()) {
        if (game.slug === slug) return Promise.resolve(game.id)
      }
      return Promise.resolve(null)
    },

    setGamePricing(): Promise<never> {
      throw new Error('not needed in route unit test')
    },

    createQuote(input): Promise<CheckoutQuote> {
      const game = games.get(input.gameId)
      if (!game) throw new CheckoutRepositoryError('GAME_NOT_FOUND')
      const split = computeTierSplit(game.priceBaseUnits, game.feeBps)
      const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`
      const now = Date.now()
      const quote: CheckoutQuote = {
        id,
        gameId: game.id,
        buyerWallet: input.buyerWallet,
        publishingTier: game.tier,
        currency: game.currency,
        mint: game.currency === 'USDC' ? input.usdcMint : null,
        decimals: game.currency === 'USDC' ? 6 : 9,
        totalBaseUnits: game.priceBaseUnits.toString(),
        feeBps: game.feeBps,
        platformBaseUnits: split.platformBaseUnits.toString(),
        devBaseUnits: split.devBaseUnits.toString(),
        devWallet: game.payoutWallet,
        treasuryWallet: input.treasuryWallet,
        status: 'open',
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + (input.ttlSeconds ?? 300) * 1000)
          .toISOString(),
      }
      quotes.set(id, quote)
      return Promise.resolve(quote)
    },

    getQuote(
      quoteId: string,
      buyerWallet: string,
    ): Promise<CheckoutQuote | null> {
      const quote = quotes.get(quoteId)
      if (!quote || quote.buyerWallet !== buyerWallet) {
        return Promise.resolve(null)
      }
      return Promise.resolve(quote)
    },

    recordReceipt(input): Promise<CheckoutReceipt> {
      const quote = quotes.get(input.quoteId)
      if (!quote) throw new CheckoutRepositoryError('QUOTE_NOT_FOUND')
      if (quote.buyerWallet !== input.buyerWallet) {
        throw new CheckoutRepositoryError('FORBIDDEN')
      }
      const existing = receiptsByQuote.get(quote.id)
      if (existing) {
        if (existing.txSignature === input.txSignature) {
          return Promise.resolve(existing)
        }
        throw new CheckoutRepositoryError('QUOTE_ALREADY_CONFIRMED')
      }
      if (usedSignatures.has(input.txSignature)) {
        throw new CheckoutRepositoryError('TX_SIGNATURE_ALREADY_USED')
      }
      const receipt: CheckoutReceipt = {
        id: `99999999-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
        quoteId: quote.id,
        gameId: quote.gameId,
        buyerWallet: quote.buyerWallet,
        txSignature: input.txSignature,
        currency: quote.currency,
        totalBaseUnits: quote.totalBaseUnits,
        devBaseUnits: quote.devBaseUnits,
        platformBaseUnits: quote.platformBaseUnits,
        feeBps: quote.feeBps,
        slot: input.slot,
        confirmedAt: new Date().toISOString(),
      }
      quote.status = 'confirmed'
      receiptsByQuote.set(quote.id, receipt)
      usedSignatures.add(input.txSignature)
      return Promise.resolve(receipt)
    },

    getGameRevenue(
      ownerId: string,
      gameId: string,
    ): Promise<GameRevenueSummary> {
      const game = games.get(gameId)
      if (!game) throw new CheckoutRepositoryError('GAME_NOT_FOUND')
      if (game.ownerId !== ownerId) {
        throw new CheckoutRepositoryError('FORBIDDEN')
      }
      const gameReceipts = Array.from(receiptsByQuote.values()).filter(
        (r) => r.gameId === gameId,
      )
      const byCurrency: GameRevenueSummary['totals']['byCurrency'] = {}
      for (const r of gameReceipts) {
        const prev = byCurrency[r.currency] ?? {
          salesCount: 0,
          totalBaseUnits: '0',
          devBaseUnits: '0',
          platformBaseUnits: '0',
        }
        byCurrency[r.currency] = {
          salesCount: prev.salesCount + 1,
          totalBaseUnits: (BigInt(prev.totalBaseUnits) +
            BigInt(r.totalBaseUnits)).toString(),
          devBaseUnits: (BigInt(prev.devBaseUnits) + BigInt(r.devBaseUnits))
            .toString(),
          platformBaseUnits: (BigInt(prev.platformBaseUnits) +
            BigInt(r.platformBaseUnits)).toString(),
        }
      }
      return Promise.resolve({
        gameId: game.id,
        publishingTier: game.tier,
        feeBps: game.feeBps,
        payoutWallet: game.payoutWallet,
        totals: {
          salesCount: gameReceipts.length,
          byCurrency,
        },
        receipts: gameReceipts.map((r) => ({
          receiptId: r.id,
          quoteId: r.quoteId,
          buyerWallet: r.buyerWallet,
          txSignature: r.txSignature,
          currency: r.currency,
          totalBaseUnits: r.totalBaseUnits,
          devBaseUnits: r.devBaseUnits,
          platformBaseUnits: r.platformBaseUnits,
          feeBps: r.feeBps,
          slot: r.slot,
          confirmedAt: r.confirmedAt,
        })),
      })
    },
  }
}

Deno.test('checkout routes fail closed with 503 CHECKOUT_NOT_CONFIGURED when disabled', async () => {
  const app = createApp({ cluster: 'devnet', programId: null })
  for (
    const [method, path] of [
      ['POST', '/api/v1/checkout/quote'],
      ['POST', '/api/v1/checkout/build-tx'],
      ['POST', '/api/v1/checkout/confirm'],
      ['GET', `/api/v1/builder/games/${GAME_STANDARD_ID}/revenue`],
    ]
  ) {
    const res = await app.request(path, { method })
    assert(res.status === 503, `Expected 503 for ${method} ${path}`)
    const body = await res.json()
    assert(
      body.error.code === 'CHECKOUT_NOT_CONFIGURED',
      `Expected CHECKOUT_NOT_CONFIGURED for ${path}`,
    )
  }
})

Deno.test('checkout end-to-end flow: quote -> build-tx -> confirm -> builder revenue (all tiers)', async () => {
  const repo = createInMemoryCheckoutRepo()
  let activeQuoteIdForRpc = ''
  let rpcTxMode:
    | 'valid_standard'
    | 'valid_founding'
    | 'not_found'
    | 'bad_memo' = 'valid_standard'

  const mockFetch: typeof fetch = (_input, init) => {
    const req = JSON.parse(String(init?.body ?? '{}')) as { method?: string }
    if (req.method === 'getLatestBlockhash') {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              value: { blockhash: BLOCKHASH, lastValidBlockHeight: 555_000 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    }
    if (req.method === 'getTransaction') {
      if (rpcTxMode === 'not_found') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ jsonrpc: '2.0', id: 1, result: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      const memo = rpcTxMode === 'bad_memo'
        ? 'azcade:quote:wrong'
        : `azcade:quote:${activeQuoteIdForRpc}`
      const postTokenBalances = rpcTxMode === 'valid_founding'
        ? [
          {
            mint: DEVNET_USDC_MINT,
            owner: DEV_WALLET,
            uiTokenAmount: { amount: '10000000' },
          },
        ]
        : [
          {
            mint: DEVNET_USDC_MINT,
            owner: DEV_WALLET,
            uiTokenAmount: { amount: '8500000' },
          },
          {
            mint: DEVNET_USDC_MINT,
            owner: TREASURY_WALLET,
            uiTokenAmount: { amount: '1500000' },
          },
        ]
      return Promise.resolve(
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              slot: 123456,
              meta: {
                err: null,
                preTokenBalances: [],
                postTokenBalances,
              },
              transaction: {
                message: {
                  accountKeys: [{ pubkey: BUYER_WALLET, signer: true }],
                  instructions: [{ programId: MEMO_PROGRAM_ID, parsed: memo }],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    }
    return Promise.reject(new Error(`Unexpected RPC method: ${req.method}`))
  }

  const app = createApp(
    { cluster: 'devnet', programId: null },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      enabled: true,
      repository: repo,
      authenticatePlayer: (token) =>
        Promise.resolve(
          token === 'player-token' ? { wallet: BUYER_WALLET } : null,
        ),
      authenticateBuilder: (request) => {
        const auth = request.headers.get('Authorization')
        if (auth === 'Bearer owner-token') {
          return Promise.resolve({ builderId: OWNER_ID })
        }
        if (auth === 'Bearer other-token') {
          return Promise.resolve({ builderId: OTHER_OWNER_ID })
        }
        return Promise.resolve(null)
      },
      solanaRpcUrl: 'https://api.devnet.solana.com',
      treasuryWallet: TREASURY_WALLET,
      usdcMint: DEVNET_USDC_MINT,
      fetchImpl: mockFetch,
    },
  )

  // 1. Unauthenticated quote request -> 401
  const unauthRes = await app.request('/api/v1/checkout/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gameSlug: 'standard-fifteen' }),
  })
  assert(unauthRes.status === 401, 'Quote requires player auth')

  // 2. Quote standard_15 by slug
  const q15Res = await app.request('/api/v1/checkout/quote', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ gameSlug: 'standard-fifteen' }),
  })
  assert(q15Res.status === 200, 'standard_15 quote 200')
  const q15 = await q15Res.json()
  assert(
    q15.publishingTier === 'standard_15' &&
      q15.feeBps === 1500 &&
      q15.devBaseUnits === '8500000' &&
      q15.platformBaseUnits === '1500000',
    'standard_15 quote payload',
  )

  // 3. Build-tx for standard_15 -> 5 instructions
  const tx15Res = await app.request('/api/v1/checkout/build-tx', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ quoteId: q15.quoteId }),
  })
  assert(tx15Res.status === 200, 'build-tx 200')
  const tx15 = await tx15Res.json()
  assert(
    tx15.instructionsCount === 5 &&
      tx15.recentBlockhash === BLOCKHASH &&
      tx15.lastValidBlockHeight === 555_000 &&
      typeof tx15.transaction === 'string' &&
      tx15.transaction.length > 0,
    'build-tx standard_15 shape',
  )

  // 4. Confirm fails with 409 when not yet confirmed on RPC
  activeQuoteIdForRpc = q15.quoteId
  rpcTxMode = 'not_found'
  const pendingRes = await app.request('/api/v1/checkout/confirm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ quoteId: q15.quoteId, txSignature: TX_SIG_1 }),
  })
  assert(pendingRes.status === 409, 'TX_NOT_CONFIRMED -> 409')

  // 5. Confirm fails with 422 on memo mismatch
  rpcTxMode = 'bad_memo'
  const badMemoRes = await app.request('/api/v1/checkout/confirm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ quoteId: q15.quoteId, txSignature: TX_SIG_1 }),
  })
  assert(badMemoRes.status === 422, 'MEMO_MISMATCH -> 422')

  // 6. Confirm succeeds and returns Solscan devnet URL
  rpcTxMode = 'valid_standard'
  const confirmRes = await app.request('/api/v1/checkout/confirm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ quoteId: q15.quoteId, txSignature: TX_SIG_1 }),
  })
  assert(confirmRes.status === 200, 'confirm 200')
  const confirmed = await confirmRes.json()
  assert(
    confirmed.status === 'confirmed' &&
      confirmed.quoteId === q15.quoteId &&
      confirmed.gameId === GAME_STANDARD_ID &&
      confirmed.txSignature === TX_SIG_1 &&
      confirmed.solscanUrl ===
        `https://solscan.io/tx/${TX_SIG_1}?cluster=devnet`,
    'confirm response shape and solscanUrl',
  )

  // 7. Founding_0 (0% fee) quote + build-tx (3 ixs, 1 transfer) + confirm
  const q0Res = await app.request('/api/v1/checkout/quote', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ gameId: GAME_FOUNDING_ID }),
  })
  const q0 = await q0Res.json()
  assert(
    q0.publishingTier === 'founding_0' &&
      q0.feeBps === 0 &&
      q0.platformBaseUnits === '0' &&
      q0.devBaseUnits === '10000000',
    'founding_0 quote',
  )
  const tx0Res = await app.request('/api/v1/checkout/build-tx', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ quoteId: q0.quoteId }),
  })
  const tx0 = await tx0Res.json()
  assert(tx0.instructionsCount === 3, 'founding_0 USDC has 3 instructions')

  activeQuoteIdForRpc = q0.quoteId
  rpcTxMode = 'valid_founding'
  const confirm0Res = await app.request('/api/v1/checkout/confirm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer player-token',
    },
    body: JSON.stringify({ quoteId: q0.quoteId, txSignature: TX_SIG_2 }),
  })
  assert(confirm0Res.status === 200, 'founding_0 confirm 200')

  // 8. Builder revenue endpoint: owner gets 200 with solscanUrl, non-owner gets 403
  const forbiddenRev = await app.request(
    `/api/v1/builder/games/${GAME_STANDARD_ID}/revenue`,
    {
      headers: { Authorization: 'Bearer other-token' },
    },
  )
  assert(forbiddenRev.status === 403, 'non-owner revenue -> 403')

  const revRes = await app.request(
    `/api/v1/builder/games/${GAME_STANDARD_ID}/revenue`,
    {
      headers: { Authorization: 'Bearer owner-token' },
    },
  )
  assert(revRes.status === 200, 'owner revenue -> 200')
  const rev = await revRes.json()
  assert(
    rev.gameId === GAME_STANDARD_ID &&
      rev.publishingTier === 'standard_15' &&
      rev.feeBps === 1500 &&
      rev.payoutWallet === DEV_WALLET &&
      rev.totals.salesCount === 1 &&
      rev.receipts.length === 1 &&
      rev.receipts[0].solscanUrl ===
        `https://solscan.io/tx/${TX_SIG_1}?cluster=devnet`,
    'owner revenue response shape',
  )
})
