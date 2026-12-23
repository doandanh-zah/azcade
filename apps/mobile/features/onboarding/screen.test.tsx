import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import Onboarding from '@/app/onboarding'
import { OnboardingScreen } from './screen'

const { replace, session, getPlayer } = vi.hoisted(() => ({
  replace: vi.fn(),
  session: { signedIn: false, enter: vi.fn() },
  getPlayer: vi.fn(),
}))

vi.mock('expo-router', () => ({ router: { replace } }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/features/auth/session', () => ({ useSession: () => session }))
vi.mock('@/features/auth/sign-in-screen', () => ({ SignIn: () => null }))
vi.mock('@/features/data/client', () => ({ getClient: () => ({ getPlayer }) }))

afterEach(async () => {
  await cleanup()
  session.signedIn = false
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
  await fireEvent.press(screen.getByRole('button', { name: 'Get Started' }))
  expect(screen.getByText('Not verified')).toBeTruthy()
  expect(screen.queryByText('Seeker verified')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Browse as guest' }))
  expect(replace).toHaveBeenCalledWith('/home')
  expect(session.enter).not.toHaveBeenCalled()
  expect(getPlayer).not.toHaveBeenCalled()
})

it.each([true, false])('uses the real SGT result for completion (verified=%s)', async (seekerVerified) => {
  session.signedIn = true
  getPlayer.mockResolvedValue({ seekerVerified, wallet: 'Seek11111111test' })
  const screen = await route()
  await screen.findByText(seekerVerified ? 'Seeker verified' : 'Free games')
  expect(screen.queryByText(seekerVerified ? 'Rewards unavailable' : 'Seeker verified')).toBeNull()
  expect(screen.getByText('Seek…test')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Go to the Lobby' }))
  expect(replace).toHaveBeenCalledWith('/home')
})

it.each(['pending', 'failed'])('keeps Lobby exit available for an authenticated %s profile', async (state) => {
  session.signedIn = true
  if (state === 'pending') getPlayer.mockReturnValue(new Promise(() => {}))
  else getPlayer.mockRejectedValue(new Error('Unavailable'))
  const screen = await route()
  expect(screen.queryByRole('button', { name: 'Connect wallet' })).toBeNull()
  expect(screen.queryByText('Seeker verified')).toBeNull()
  expect(screen.queryByText('Free games')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Go to the Lobby' }))
  expect(replace).toHaveBeenCalledWith('/home')
  expect(session.enter).not.toHaveBeenCalled()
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
