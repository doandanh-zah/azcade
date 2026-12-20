import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CanvasScreen from '@/app/canvas'
import Profile from '@/app/profile'
import Purchase from '@/app/purchase'
import Settings from '@/app/settings'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'

const { redirected, session } = vi.hoisted(() => ({
  redirected: vi.fn(),
  session: { signedIn: true, enter: vi.fn(), disconnect: vi.fn() },
}))
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ slug: 'ember-run' }),
  router: { back: vi.fn(), replace: vi.fn() },
  Redirect: ({ href }: { href: string }) => {
    redirected(href)
    return null
  },
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-constants', () => ({ default: {} }))
vi.mock('@/features/auth/session', () => ({ useSession: () => session }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

const screenFor = (Component: typeof Settings | typeof Purchase | typeof CanvasScreen | typeof Profile) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Component />
    </QueryClientProvider>,
  )

beforeEach(() => {
  session.signedIn = true
  const client = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() })
  vi.spyOn(client, 'getPlayer').mockResolvedValue({
    sgtMint: 'SgtMint1111111111111111111111111111111111111',
    wallet: 'SeekerWa11et11111111111111111111111111111111',
    seekerVerified: true,
    displayName: 'Player',
    paint: { balance: 0, earnedToday: 0, dailyCap: 100 },
    rank: null,
    pixelsSprayed: 0,
    hasSeasonPass: false,
  })
  vi.spyOn(client, 'getWalletBalance').mockResolvedValue({
    solLamports: '1000000000',
    usdc: '0',
    paint: { amount: 0, transferable: false },
  })
  setClient(client)
})

afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
  await AsyncStorage.clear()
  setClient(undefined)
  redirected.mockReset()
})

it('revokes device access while a notification write is still pending', async () => {
  await getClient().deviceGames.setEnabled(true)
  const screen = await screenFor(Settings)
  const pending = Promise.withResolvers<void>()
  const save = vi.spyOn(AsyncStorage, 'setItem').mockReturnValueOnce(pending.promise)
  await fireEvent.press(await screen.findByLabelText('$AZC reminders'))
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

it('redirects hidden Lean v1 routes (/purchase and /canvas) safely back to /home', async () => {
  await screenFor(Purchase)
  expect(redirected).toHaveBeenLastCalledWith('/home')
  await screenFor(CanvasScreen)
  expect(redirected).toHaveBeenLastCalledWith('/home')
})

it('skips player and wallet queries in Settings when signed out', async () => {
  session.signedIn = false
  const client = getClient()
  const playerSpy = vi.mocked(client.getPlayer)
  const walletSpy = vi.mocked(client.getWalletBalance)
  const screen = await screenFor(Settings)
  expect(await screen.findByText('Notifications')).toBeTruthy()
  expect(screen.queryByText('Disconnect')).toBeNull()
  expect(playerSpy).not.toHaveBeenCalled()
  expect(walletSpy).not.toHaveBeenCalled()
})

it('renders Profile cleanly for non-SGT players without claiming Seeker verified', async () => {
  vi.spyOn(getClient(), 'getPlayer').mockResolvedValue({
    sgtMint: null,
    wallet: 'SeekerWa11et11111111111111111111111111111111',
    seekerVerified: false,
    displayName: 'Player',
    paint: { balance: 0, earnedToday: 0, dailyCap: null },
    rank: null,
    pixelsSprayed: 0,
    hasSeasonPass: false,
  })
  const screen = await screenFor(Profile)
  expect(await screen.findByText('Wallet connected')).toBeTruthy()
  expect(await screen.findByText('Seeker not verified')).toBeTruthy()
  expect(screen.queryByText('Seeker verified')).toBeNull()
})
