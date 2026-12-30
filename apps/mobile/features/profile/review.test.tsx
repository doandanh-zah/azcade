import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Alert } from 'react-native'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { type OnboardingRecord, readOnboarding, saveOnboarding } from '@/features/onboarding/storage'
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
  session.disconnect.mockReset()
})

it('revokes device access from the redesigned Profile settings', async () => {
  await getClient().deviceGames.setEnabled(true)
  const screen = await screenFor(Profile)
  await fireEvent.press(await screen.findByLabelText('Show games on this device'))
  await waitFor(async () => expect(await getClient().deviceGames.list()).toEqual({ enabled: false, games: [] }))
})

it('does not show Off after a failed initial preference read', async () => {
  vi.spyOn(getClient().deviceGames, 'list').mockRejectedValueOnce(new Error('Failed'))
  const screen = await screenFor(Profile)
  expect(await screen.findByText('Could not load or save your device preference.')).toBeTruthy()
  expect(screen.queryByLabelText('Show games on this device')).toBeNull()
})

it('redirects hidden Lean v1 routes (/purchase and /canvas) safely back to /home', async () => {
  await screenFor(Purchase)
  expect(redirected).toHaveBeenLastCalledWith('/home')
  await screenFor(CanvasScreen)
  expect(redirected).toHaveBeenLastCalledWith('/home')
})

it('lets a guest disable opted-in device access from the Library Manage target', async () => {
  session.signedIn = false
  const client = getClient()
  await client.deviceGames.setEnabled(true)
  const screen = await screenFor(Settings)
  expect(await screen.findByText('Settings')).toBeTruthy()
  expect(screen.queryByText('Connect wallet')).toBeNull()
  expect(screen.queryByText('Disconnect')).toBeNull()
  await fireEvent.press(await screen.findByLabelText('Show games on this device'))
  await waitFor(async () => expect(await client.deviceGames.list()).toEqual({ enabled: false, games: [] }))
  expect(client.getPlayer).not.toHaveBeenCalled()
  expect(client.getWalletBalance).not.toHaveBeenCalled()
})

it('preserves device preference when the wallet profile cannot be read', async () => {
  const client = getClient()
  await client.deviceGames.setEnabled(true)
  vi.mocked(client.getPlayer).mockRejectedValueOnce(new Error('Failed'))
  const screen = await screenFor(Profile)
  expect(await screen.findByText('Could not load your profile.')).toBeTruthy()
  await fireEvent.press(await screen.findByLabelText('Show games on this device'))
  await waitFor(async () => expect(await client.deviceGames.list()).toEqual({ enabled: false, games: [] }))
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
  expect(await screen.findByText('Seeker wallet')).toBeTruthy()
  expect(await screen.findByText('Seeker not verified')).toBeTruthy()
  expect(screen.queryByText('Seeker verified')).toBeNull()
})

it.each([Profile, Settings])('edits local preferences from %s without reopening onboarding', async (Component) => {
  session.signedIn = Component === Profile
  await saveOnboarding({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  const screen = await screenFor(Component)
  const edit = async () => {
    await fireEvent.press(await screen.findByText('Game Preferences'))
    return screen.findByRole('checkbox', { name: 'Puzzles' })
  }
  expect((await edit()).props.accessibilityState.checked).toBe(true)
  await fireEvent.press(screen.getByText('Racing'))
  await fireEvent.press(screen.getByText('Skip'))
  await waitFor(() => expect(screen.queryByTestId('game-preferences')).toBeNull())
  expect((await readOnboarding()).preferences).toEqual(['puzzles'])
  await fireEvent.press(await edit())
  await fireEvent.press(screen.getByText('Continue with 0'))
  await waitFor(() => expect(screen.queryByTestId('game-preferences')).toBeNull())
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: [] })
  await edit()
  await fireEvent.press(screen.getByText('Racing'))
  await fireEvent.press(screen.getByText('Continue with 1'))
  await waitFor(() => expect(screen.queryByTestId('game-preferences')).toBeNull())
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: ['racing'] })
  expect(session.enter).not.toHaveBeenCalled()
})

it('preserves the completed stage on read and write errors and retries the same draft', async () => {
  await saveOnboarding({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  const screen = await screenFor(Settings)
  vi.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('read'))
  await fireEvent.press(screen.getByText('Game Preferences'))
  await screen.findByText('Could not load your preferences. Try again.')
  expect(screen.queryByTestId('game-preferences')).toBeNull()
  await fireEvent.press(screen.getByText('Game Preferences'))
  await fireEvent.press(await screen.findByText('Racing'))
  vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('write'))
  await fireEvent.press(screen.getByText('Continue with 2'))
  await screen.findByText('Could not save your preferences. Try again.')
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  await fireEvent.press(screen.getByText('Continue with 2'))
  await waitFor(() => expect(screen.queryByTestId('game-preferences')).toBeNull())
  expect((await readOnboarding()).preferences).toEqual(['puzzles', 'racing'])
})

it('keeps Cancel on Profile and exits to guest Lobby on confirmed disconnect without prompting again', async () => {
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {})
  const record: OnboardingRecord = { version: 1, stage: 'complete', preferences: ['racing'] }
  await saveOnboarding(record)
  const screen = await screenFor(Profile)
  const open = async () => {
    await fireEvent.press(await screen.findByText('Disconnect Wallet'))
    return alert.mock.lastCall?.[2]
  }
  const cancel = (await open())?.find((button) => button.text === 'Cancel')
  expect(cancel?.style).toBe('cancel')
  cancel?.onPress?.()
  expect(session.disconnect).not.toHaveBeenCalled()
  expect(redirected).not.toHaveBeenCalled()
  const confirm = (await open())?.find((button) => button.text === 'Disconnect')
  session.disconnect.mockImplementationOnce(() => {
    session.signedIn = false
  })
  await act(async () => {
    confirm?.onPress?.()
  })
  expect(session.disconnect).toHaveBeenCalledOnce()
  expect(redirected).toHaveBeenLastCalledWith('/home')
  expect(screen.queryByTestId('profile-sign-in-modal')).toBeNull()
  expect(await readOnboarding()).toEqual(record)
})
