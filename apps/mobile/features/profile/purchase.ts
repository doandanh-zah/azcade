import type { AzcadeClient, PriceCurrency, PurchaseQuote, PurchaseState } from '../data/types'

export function displayAmount(units: string, currency: PriceCurrency) {
  const places = currency === 'SOL' ? 9 : 6
  const digits = units.padStart(places + 1, '0')
  const fraction = digits.slice(-places).replace(/0+$/, '')
  return digits.slice(0, -places) + (fraction ? '.' + fraction : '') + ' ' + currency
}

export function review(quote: PurchaseQuote): PurchaseState {
  const { currency, amount } = quote.price
  const have = currency === 'SOL' ? quote.balance.solLamports : quote.balance.usdc
  if (!quote.enoughBalance || BigInt(have) < BigInt(amount))
    return { status: 'insufficientBalance', currency, have, need: amount }
  return { step: 'review', quote }
}

/** Each attempt consumes a fresh mock quote, including retries. */
export function checkout(client: AzcadeClient, quote: PurchaseQuote) {
  let state = review(quote)
  return async (update: (value: PurchaseState) => void) => {
    if (!('step' in state) || state.step !== 'review') return
    state = { step: 'approving', quote }
    update(state)
    try {
      state = await client.confirmPurchase(quote.quoteId)
    } catch {
      state = { status: 'failed', reason: 'Could not confirm payment.' }
    }
    update(state)
  }
}
