import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import Entry from '@/app/index'
import Onboarding from '@/app/onboarding'
import { ONBOARDING_STORAGE_KEY, readOnboarding, saveOnboarding } from './storage'
import { OnboardingScreen } from './screen'

const { replace, session, getPlayer } = vi.hoisted(() => ({
  replace: vi.fn(),
  session: { signedIn: false, enter: vi.fn() },
  getPlayer: vi.fn(),
}))

vi.mock('expo-router', () => ({
  router: { replace },
  Redirect: ({ href }: { href: string }) => {
    replace(href)
    return null
  },
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/features/auth/session', () => ({ useSession: () => session }))
vi.mock('@/features/auth/sign-in-screen', () => ({ SignIn: () => null }))
vi.mock('@/features/data/client', () => ({ getClient: () => ({ getPlayer }) }))

afterEach(async () => {
  await cleanup()
  await AsyncStorage.clear()
  session.signedIn = false
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

const route = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Onboarding />
    </QueryClientProvider>,
  )

it('opens public Lobby without creating a session or checking a guest wallet', async () => {
  const screen = await route()
  await fireEvent.press(await screen.findByRole('button', { name: 'Get Started' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Skip' }))
  expect(screen.getByText('Not verified')).toBeTruthy()
  expect(screen.queryByText('Seeker verified')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Browse as guest' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/home'))
  expect(session.enter).not.toHaveBeenCalled()
  expect(getPlayer).not.toHaveBeenCalled()
  expect((await readOnboarding()).stage).toBe('complete')
})

it('keeps first-open Sign in on the Preferences step before wallet verification', async () => {
  const screen = await route()
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in' }))
  expect(screen.getByRole('header', { name: 'What do you like to play?' })).toBeTruthy()
  expect(session.enter).not.toHaveBeenCalled()
  expect(getPlayer).not.toHaveBeenCalled()
})

it.each([true, false])('uses the real SGT result for completion (verified=%s)', async (seekerVerified) => {
  session.signedIn = true
  await saveOnboarding({ version: 1, stage: 'result', preferences: ['puzzles'] })
  getPlayer.mockResolvedValue({ seekerVerified, wallet: 'Seek11111111test' })
  const screen = await route()
  await screen.findByText(seekerVerified ? 'Seeker verified' : 'Free games')
  expect(screen.queryByText(seekerVerified ? 'Rewards unavailable' : 'Seeker verified')).toBeNull()
  expect(screen.getByText('Seek…test')).toBeTruthy()
  await fireEvent.press(await screen.findByRole('button', { name: 'Go to the Lobby' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/home'))
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  expect(await AsyncStorage.getItem(ONBOARDING_STORAGE_KEY)).not.toContain('Seek')
})

it.each(['pending', 'failed'])('keeps Lobby exit available for an authenticated %s profile', async (state) => {
  session.signedIn = true
  await saveOnboarding({ version: 1, stage: 'result', preferences: [] })
  if (state === 'pending') getPlayer.mockReturnValue(new Promise(() => {}))
  else getPlayer.mockRejectedValue(new Error('Unavailable'))
  const screen = await route()
  await screen.findByRole('header', { name: 'Player profile' })
  expect(screen.queryByRole('button', { name: 'Connect wallet' })).toBeNull()
  expect(screen.queryByText('Seeker verified')).toBeNull()
  expect(screen.queryByText('Free games')).toBeNull()
  await fireEvent.press(await screen.findByRole('button', { name: 'Go to the Lobby' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/home'))
  expect(session.enter).not.toHaveBeenCalled()
  expect((await readOnboarding()).stage).toBe('result')
})

it.each([
  ['welcome', 'Get Started'],
  ['taste', 'Skip'],
  ['pass', 'Connect wallet'],
  ['result', 'Connect wallet'],
] as const)('resumes the %s step after reopening', async (stage, action) => {
  await saveOnboarding({ version: 1, stage, preferences: ['puzzles'] })
  const screen = await route()
  expect(await screen.findByRole('button', { name: action })).toBeTruthy()
  if (stage === 'taste') expect(screen.getByRole('checkbox', { name: 'Puzzles', checked: true })).toBeTruthy()
  if (stage === 'result') {
    expect(screen.queryByText('Seeker verified')).toBeNull()
    expect(getPlayer).not.toHaveBeenCalled()
  }
})

it('persists Taste picks during onboarding and preserves them on completion', async () => {
  const first = await route()
  await fireEvent.press(await first.findByRole('button', { name: 'Get Started' }))
  await fireEvent.press(first.getByRole('checkbox', { name: 'Quick runs' }))
  await first.unmount()
  const resumed = await route()
  expect(await resumed.findByRole('checkbox', { name: 'Quick runs', checked: true })).toBeTruthy()
  await fireEvent.press(resumed.getByRole('button', { name: 'Continue with 1' }))
  await fireEvent.press(resumed.getByRole('button', { name: 'Browse as guest' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/home'))
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: ['quick-runs'] })
})

it.each([false, true])('uses onboarding only when the entry record is incomplete (complete=%s)', async (complete) => {
  if (complete) await saveOnboarding({ version: 1, stage: 'complete', preferences: ['puzzles'] })
  await render(<Entry />)
  await waitFor(() => expect(replace).toHaveBeenCalledWith(complete ? '/home' : '/onboarding'))
})

it('keeps the current stage and lets the guest retry a failed completion save', async () => {
  await saveOnboarding({ version: 1, stage: 'pass', preferences: ['puzzles'] })
  const screen = await route()
  const guest = await screen.findByRole('button', { name: 'Browse as guest' })
  vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Storage unavailable'))
  await fireEvent.press(guest)
  expect(await screen.findByText('Could not save your progress. Try again.')).toBeTruthy()
  expect(replace).not.toHaveBeenCalled()
  expect((await readOnboarding()).stage).toBe('pass')
  await fireEvent.press(screen.getByRole('button', { name: 'Browse as guest' }))
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/home'))
  expect(await readOnboarding()).toEqual({ version: 1, stage: 'complete', preferences: ['puzzles'] })
})

it('keeps Taste selection local to the supplied presentation fixture', async () => {
  const continueWith = vi.fn()
  const skip = vi.fn()
  const screen = await render(
    <OnboardingScreen
      screen={{
        kind: 'taste',
        taste: {
          choices: [
            { id: 'quick', label: 'Quick runs', art: { uri: 'https://cdn.azcade.zahdoan.space/quick.jpg' } },
            { id: 'slow', label: 'Slow and cozy', art: { uri: 'https://cdn.azcade.zahdoan.space/slow.jpg' } },
          ],
          continueWith,
          skip,
        },
      }}
    />,
  )
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Quick runs' }))
  expect(screen.getByRole('checkbox', { name: 'Quick runs', checked: true })).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Continue with 1' }))
  expect(continueWith).toHaveBeenCalledWith(['quick'])
  expect(session.enter).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Skip' }))
  expect(skip).toHaveBeenCalledOnce()
})
