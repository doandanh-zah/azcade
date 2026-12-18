import { expect, it, vi } from 'vitest'
import type { AzcadeClient, PurchaseQuote, PurchaseResult } from '../data/types'
import { checkout, displayAmount, review } from './purchase'

function makeQuote(usdc: string): PurchaseQuote {
  return {
    quoteId: 'quote-1',
    gameId: 'ember-run',
    price: { kind: 'paid', currency: 'USDC', amount: '2990000' },
    balance: { solLamports: '1000000000', usdc, paint: { amount: 0, transferable: false } },
    enoughBalance: BigInt(usdc) >= 2990000n,
  }
}

it('checks exact base units without floating point rounding', () => {
  expect(displayAmount('1000000000000000001', 'SOL')).toBe('1000000000.000000001 SOL')
  expect(displayAmount('2990000', 'USDC')).toBe('2.99 USDC')
})

it('does not ask the wallet when one unit short', async () => {
  const confirmPurchase = vi.fn()
  const client = { confirmPurchase } as unknown as AzcadeClient
  const quote = makeQuote('2989999')
  expect(review(quote)).toMatchObject({ status: 'insufficientBalance' })
  await checkout(client, quote)(vi.fn())
  expect(confirmPurchase).not.toHaveBeenCalled()
})

it.each(['success', 'failed'] as const)('approves only once at the exact balance: %s', async (status) => {
  const result: PurchaseResult =
    status === 'success'
      ? { status: 'success', gameId: 'ember-run', txSignature: 'sig-1' }
      : { status: 'failed', reason: 'Declined' }
  const confirmPurchase = vi.fn(async () => result)
  const client = { confirmPurchase } as unknown as AzcadeClient
  const quote = makeQuote('2990000')
  expect(review(quote)).toMatchObject({ step: 'review' })
  const approve = checkout(client, quote)
  const update = vi.fn()
  await Promise.all([approve(update), approve(update)])
  expect(confirmPurchase).toHaveBeenCalledTimes(1)
  expect(update.mock.calls).toMatchObject([[{ step: 'approving' }], [{ status }]])
})
