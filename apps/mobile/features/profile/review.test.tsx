import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Purchase from '@/app/purchase'
import Settings from '@/app/settings'
import { getClient, setClient } from '@/features/data/client'
import { createMockClient } from '@/features/data/mock/mock-client'
import type { PurchaseResult } from '@/features/data/types'

const { prevent, back } = vi.hoisted(() => ({ prevent: vi.fn(), back: vi.fn() }))
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ slug: 'ember-run' }),
  router: { back },
  usePreventRemove: prevent,
}))
vi.mock('expo-constants', () => ({ default: {} }))
vi.mock('@/features/auth/session', () => ({ useSession: () => ({ disconnect: vi.fn() }) }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

const screenFor = (Component: typeof Settings | typeof Purchase) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Component />
    </QueryClientProvider>,
  )
beforeEach(() => setClient(createMockClient({ latencyMs: 0 })))
afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
  await AsyncStorage.clear()
  setClient(undefined)
})

it('revokes device access while a notification write is still pending', async () => {
  await getClient().deviceGames.setEnabled(true)
  const screen = await screenFor(Settings)
  const pending = Promise.withResolvers<void>()
  const save = vi.spyOn(AsyncStorage, 'setItem').mockReturnValueOnce(pending.promise)
  await fireEvent.press(await screen.findByLabelText('Paint reminders'))
  await waitFor(() => expect(save).toHaveBeenCalled())
  await fireEvent.press(await screen.findByLabelText('Show games on this device'))
  await waitFor(async () => expect(await getClient().deviceGames.list()).toEqual({ enabled: false, games: [] }))
  await act(async () => pending.resolve())
})

it('requires a retry instead of showing Off after a failed initial read', async () => {
  vi.spyOn(getClient().deviceGames, 'list').mockRejectedValueOnce(new Error('Failed'))
  const screen = await screenFor(Settings)
  const retry = await screen.findByText('Retry')
  expect(screen.queryByLabelText('Show games on this device')).toBeNull()
  await fireEvent.press(retry)
  expect(await screen.findByLabelText('Show games on this device')).toBeTruthy()
})

it('locks route removal and Close during approval and shows the new balance after rejection', async () => {
  const pending = Promise.withResolvers<PurchaseResult>()
  vi.spyOn(getClient(), 'confirmPurchase').mockReturnValueOnce(pending.promise)
  const screen = await screenFor(Purchase)
  await fireEvent.press(await screen.findByText('Approve'))
  expect(prevent).toHaveBeenLastCalledWith(true)
  await fireEvent.press(screen.getByLabelText('Close'))
  expect(back).not.toHaveBeenCalled()
  await act(async () =>
    pending.resolve({ status: 'insufficientBalance', currency: 'USDC', need: '2990000', have: '1000000' }),
  )
  expect(prevent).toHaveBeenLastCalledWith(false)
  expect(screen.getByText('1 USDC')).toBeTruthy()
  expect(screen.queryByText('12 USDC')).toBeNull()
})
