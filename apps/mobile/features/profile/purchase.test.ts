import { expect, it, vi } from 'vitest'
import { createMockClient } from '../data/mock/mock-client'
import { checkout, displayAmount, review } from './purchase'

it('checks exact base units without floating point rounding', () => {
  expect(displayAmount('1000000000000000001', 'SOL')).toBe('1000000000.000000001 SOL')
  expect(displayAmount('2990000', 'USDC')).toBe('2.99 USDC')
})

it('does not ask the wallet when one unit short', async () => {
  const client = createMockClient({ latencyMs: 0, wallet: { usdc: '2989999' } })
  const quote = await client.quotePurchase('ember-run')
  expect(review(quote)).toMatchObject({ status: 'insufficientBalance' })
  const confirm = vi.spyOn(client, 'confirmPurchase')
  await checkout(client, quote)(vi.fn())
  expect(confirm).not.toHaveBeenCalled()
})

it.each(['success', 'failed'] as const)('approves only once at the exact balance: %s', async (purchaseResult) => {
  const client = createMockClient({ latencyMs: 0, wallet: { usdc: '2990000' }, purchaseResult })
  const quote = await client.quotePurchase('ember-run')
  expect(review(quote)).toMatchObject({ step: 'review' })
  const approve = checkout(client, quote)
  const update = vi.fn()
  await Promise.all([approve(update), approve(update)])
  expect(update.mock.calls).toMatchObject([[{ step: 'approving' }], [{ status: purchaseResult }]])
  expect((await client.getGame('ember-run')).owned).toBe(purchaseResult === 'success')
  expect((await client.getWalletBalance()).usdc).toBe(purchaseResult === 'success' ? '0' : '2990000')
})
