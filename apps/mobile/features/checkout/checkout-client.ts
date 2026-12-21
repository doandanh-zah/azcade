import { getAuthToken } from '@/features/data/auth-token'
import { getApiBaseUrl, normalizeApiBaseUrl } from '@/features/data/client'
import { ClientError } from '@/features/data/client-error'
import type { BaseUnits, Iso8601, PriceCurrency } from '@/features/data/types'
import { validateQuoteId } from './checkout-validation'

export interface CheckoutQuote {
  quoteId: string
  itemTitle: string
  gameName: string
  currency: PriceCurrency
  amount: BaseUnits
  devSharePct: number
  platformFeePct: number
  feeTierLabel?: string
  recipientSummary: string
  serializedTransaction: string
  expiresAt?: Iso8601
}

export interface CheckoutConfirmResult {
  status: 'confirmed'
  quoteId: string
  txSignature: string
}

export interface CheckoutApiClient {
  getCheckoutQuote(gameSlug: string): Promise<CheckoutQuote>
  buildCheckoutTransaction(quoteId: string): Promise<string>
  submitCheckoutSignature(quoteId: string, signature: string): Promise<CheckoutConfirmResult>
}

export interface CheckoutClientOptions {
  apiBaseUrl?: string
  fetch?: typeof fetch
  getToken?: () => string | null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function formatFeeTier(quote: Pick<CheckoutQuote, 'devSharePct' | 'platformFeePct' | 'feeTierLabel'>): string {
  if (isNonEmptyString(quote.feeTierLabel)) return quote.feeTierLabel.trim()
  if (quote.platformFeePct === 0) return '0% Founding Dev'
  return `${quote.devSharePct}% Dev / ${quote.platformFeePct}% AZCADE`
}

function parseCheckoutQuote(payload: unknown): CheckoutQuote {
  if (!isObject(payload)) throw new ClientError('INTERNAL', 'Invalid checkout quote response.')
  const quoteId = validateQuoteId(typeof payload.quoteId === 'string' ? payload.quoteId : undefined)
  const units = [payload.totalBaseUnits, payload.devBaseUnits, payload.platformBaseUnits]
  if (
    !quoteId ||
    !isNonEmptyString(payload.gameId) ||
    (payload.currency !== 'USDC' && payload.currency !== 'SOL') ||
    !units.every((v) => typeof v === 'string' && /^\d+$/.test(v)) ||
    typeof payload.feeBps !== 'number' ||
    !Number.isInteger(payload.feeBps) ||
    payload.feeBps < 0 ||
    payload.feeBps > 10000 ||
    !['founding_0', 'standard_15', 'full_service_30'].includes(String(payload.publishingTier)) ||
    !isNonEmptyString(payload.devWallet) ||
    !isNonEmptyString(payload.treasuryWallet) ||
    !isNonEmptyString(payload.expiresAt) ||
    !Number.isFinite(Date.parse(payload.expiresAt)) ||
    Date.parse(payload.expiresAt) <= Date.now() ||
    BigInt(payload.totalBaseUnits as string) !==
      BigInt(payload.devBaseUnits as string) + BigInt(payload.platformBaseUnits as string)
  ) {
    throw new ClientError('INTERNAL', 'Invalid checkout quote response.')
  }
  return {
    quoteId,
    itemTitle: 'Game purchase',
    gameName: payload.gameId,
    currency: payload.currency,
    amount: payload.totalBaseUnits as string,
    platformFeePct: payload.feeBps / 100,
    devSharePct: 100 - payload.feeBps / 100,
    recipientSummary: payload.devWallet,
    serializedTransaction: '',
    expiresAt: payload.expiresAt,
  }
}

function parseCheckoutConfirm(payload: unknown, quoteId: string, txSignature: string): CheckoutConfirmResult {
  if (
    !isObject(payload) ||
    payload.status !== 'confirmed' ||
    payload.quoteId !== quoteId ||
    payload.txSignature !== txSignature
  ) {
    throw new ClientError('INTERNAL', 'Invalid checkout confirmation response.')
  }
  return { status: 'confirmed', quoteId, txSignature }
}

async function mapCheckoutHttpError(res: Response, unavailableMessage: string): Promise<ClientError> {
  if (res.status === 404) {
    return new ClientError('NOT_FOUND', unavailableMessage)
  }
  let message = `Checkout request failed (${res.status}).`
  try {
    const body: unknown = await res.json()
    if (isObject(body) && isObject(body.error) && isNonEmptyString(body.error.message)) {
      message = body.error.message
    }
  } catch {}
  if (res.status === 503)
    return new ClientError('INTERNAL', 'Checkout service unavailable. Any submitted payment still needs confirmation.')
  if (res.status === 400) return new ClientError('BAD_REQUEST', message)
  if (res.status === 401) return new ClientError('UNAUTHORIZED', message)
  if (res.status === 403) return new ClientError('FORBIDDEN', message)
  if (res.status === 429) return new ClientError('RATE_LIMITED', message)
  return new ClientError('INTERNAL', message)
}

export function createCheckoutApiClient(options: CheckoutClientOptions = {}): CheckoutApiClient {
  const baseUrl = normalizeApiBaseUrl(options.apiBaseUrl ?? getApiBaseUrl())
  const fetchFn = options.fetch ?? globalThis.fetch
  const getToken = options.getToken ?? getAuthToken

  function buildHeaders(hasBody: boolean): Record<string, string> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (hasBody) headers['Content-Type'] = 'application/json'
    const token = getToken()
    if (token) headers.Authorization = `Bearer ${token}`
    return headers
  }

  async function post(path: string, body: object): Promise<unknown> {
    let res: Response
    try {
      res = await fetchFn(new URL(`v1/${path}`, baseUrl).toString(), {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify(body),
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
    } catch {
      throw new ClientError('NETWORK', 'Network error during checkout. Status may be pending.')
    }
    if (!res.ok)
      throw await mapCheckoutHttpError(
        res,
        'Checkout is not available yet. The checkout service is not live on this environment.',
      )
    try {
      return await res.json()
    } catch {
      throw new ClientError('INTERNAL', 'Invalid checkout response.')
    }
  }
  return {
    async getCheckoutQuote(gameSlug: string): Promise<CheckoutQuote> {
      if (!gameSlug.trim()) throw new ClientError('BAD_REQUEST', 'Game slug is required.')
      return parseCheckoutQuote(await post('checkout/quote', { gameSlug }))
    },
    async buildCheckoutTransaction(quoteId: string): Promise<string> {
      if (!validateQuoteId(quoteId)) throw new ClientError('BAD_REQUEST', 'Invalid checkout quote ID.')
      const result = await post('checkout/build-tx', { quoteId })
      if (!isObject(result) || result.quoteId !== quoteId || !isNonEmptyString(result.transaction)) {
        throw new ClientError('INTERNAL', 'Invalid checkout transaction response.')
      }
      return result.transaction
    },
    async submitCheckoutSignature(quoteId: string, txSignature: string): Promise<CheckoutConfirmResult> {
      if (!validateQuoteId(quoteId) || !txSignature.trim())
        throw new ClientError('BAD_REQUEST', 'Invalid checkout confirmation.')
      return parseCheckoutConfirm(await post('checkout/confirm', { quoteId, txSignature }), quoteId, txSignature)
    },
  }
}

let checkoutClient: CheckoutApiClient | undefined

export function getCheckoutApiClient(): CheckoutApiClient {
  checkoutClient ??= createCheckoutApiClient()
  return checkoutClient
}

export function setCheckoutApiClient(next: CheckoutApiClient | undefined): void {
  checkoutClient = next
}

export function getCheckoutQuote(quoteId: string): Promise<CheckoutQuote> {
  return getCheckoutApiClient().getCheckoutQuote(quoteId)
}

export function submitCheckoutSignature(quoteId: string, signature: string): Promise<CheckoutConfirmResult> {
  return getCheckoutApiClient().submitCheckoutSignature(quoteId, signature)
}

export function buildCheckoutTransaction(quoteId: string): Promise<string> {
  return getCheckoutApiClient().buildCheckoutTransaction(quoteId)
}
