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
  getCheckoutQuote(quoteId: string): Promise<CheckoutQuote>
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

function isValidPct(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
}

export function formatFeeTier(quote: Pick<CheckoutQuote, 'devSharePct' | 'platformFeePct' | 'feeTierLabel'>): string {
  if (isNonEmptyString(quote.feeTierLabel)) return quote.feeTierLabel.trim()
  if (quote.platformFeePct === 0) return '0% Founding Dev'
  return `${quote.devSharePct}% Dev / ${quote.platformFeePct}% AZCADE`
}

function parseCheckoutQuote(payload: unknown): CheckoutQuote {
  if (!isObject(payload)) throw new ClientError('INTERNAL', 'Invalid checkout quote response.')
  const quoteId = validateQuoteId(typeof payload.quoteId === 'string' ? payload.quoteId : undefined)
  const currency = payload.currency
  if (
    !quoteId ||
    !isNonEmptyString(payload.itemTitle) ||
    !isNonEmptyString(payload.gameName) ||
    (currency !== 'USDC' && currency !== 'SOL') ||
    !isNonEmptyString(payload.amount) ||
    !/^\d+$/.test(payload.amount) ||
    !isValidPct(payload.devSharePct) ||
    !isValidPct(payload.platformFeePct) ||
    payload.devSharePct + payload.platformFeePct !== 100 ||
    !isNonEmptyString(payload.recipientSummary) ||
    !isNonEmptyString(payload.serializedTransaction)
  ) {
    throw new ClientError('INTERNAL', 'Invalid checkout quote response.')
  }
  return {
    quoteId,
    itemTitle: payload.itemTitle.trim(),
    gameName: payload.gameName.trim(),
    currency,
    amount: payload.amount,
    devSharePct: payload.devSharePct,
    platformFeePct: payload.platformFeePct,
    ...(isNonEmptyString(payload.feeTierLabel) ? { feeTierLabel: payload.feeTierLabel.trim() } : {}),
    recipientSummary: payload.recipientSummary.trim(),
    serializedTransaction: payload.serializedTransaction.trim(),
    ...(isNonEmptyString(payload.expiresAt) ? { expiresAt: payload.expiresAt } : {}),
  }
}

function parseCheckoutConfirm(
  payload: unknown,
  fallbackQuoteId: string,
  fallbackSignature: string,
): CheckoutConfirmResult {
  if (!isObject(payload)) throw new ClientError('INTERNAL', 'Invalid checkout confirmation response.')
  if (payload.status !== 'confirmed') throw new ClientError('INTERNAL', 'Checkout was not confirmed.')
  const quoteId = isNonEmptyString(payload.quoteId) ? payload.quoteId : fallbackQuoteId
  const txSignature = isNonEmptyString(payload.txSignature) ? payload.txSignature : fallbackSignature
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

  return {
    async getCheckoutQuote(rawQuoteId: string): Promise<CheckoutQuote> {
      const quoteId = validateQuoteId(rawQuoteId)
      if (!quoteId) throw new ClientError('BAD_REQUEST', 'Invalid checkout quote ID.')
      let res: Response
      try {
        res = await fetchFn(new URL(`v1/checkout/quotes/${encodeURIComponent(quoteId)}`, baseUrl).toString(), {
          method: 'GET',
          headers: buildHeaders(false),
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
        })
      } catch {
        throw new ClientError('NETWORK', 'Network error while loading checkout quote.')
      }
      if (!res.ok) {
        throw await mapCheckoutHttpError(
          res,
          'Checkout is not available yet. The checkout service is not live on this environment.',
        )
      }
      let payload: unknown
      try {
        payload = await res.json()
      } catch {
        throw new ClientError('INTERNAL', 'Invalid checkout quote response.')
      }
      return parseCheckoutQuote(payload)
    },

    async submitCheckoutSignature(rawQuoteId: string, rawSignature: string): Promise<CheckoutConfirmResult> {
      const quoteId = validateQuoteId(rawQuoteId)
      if (!quoteId) throw new ClientError('BAD_REQUEST', 'Invalid checkout quote ID.')
      const signature = rawSignature.trim()
      if (!signature) throw new ClientError('BAD_REQUEST', 'Transaction signature is required.')
      let res: Response
      try {
        res = await fetchFn(new URL(`v1/checkout/quotes/${encodeURIComponent(quoteId)}/confirm`, baseUrl).toString(), {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify({ signature }),
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
        })
      } catch {
        throw new ClientError('NETWORK', 'Network error while confirming checkout.')
      }
      if (!res.ok) {
        throw await mapCheckoutHttpError(
          res,
          'Checkout confirmation is not available yet. The checkout service is not live on this environment.',
        )
      }
      let payload: unknown
      try {
        payload = await res.json()
      } catch {
        throw new ClientError('INTERNAL', 'Invalid checkout confirmation response.')
      }
      return parseCheckoutConfirm(payload, quoteId, signature)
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
