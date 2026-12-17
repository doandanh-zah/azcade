import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Entry from '@/app/index'
import Home from '@/app/home'
import { getClient, setClient } from '@/features/data/client'
import { ClientError } from '@/features/data/client-error'
import { createMockClient } from '@/features/data/mock/mock-client'
import { SessionProvider } from './session'
import { mockPlayerCreated } from './sign-in'
import { setDeviceGamesEnabled } from './device-games'

const { replace, params } = vi.hoisted(() => ({ replace: vi.fn(), params: { wallet: 'normal' } }))
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => params,
  useFocusEffect: () => undefined,
  usePathname: () => '/home',
  useSitemap: () => ({ children: [{ href: '/home' }, { href: '/library' }] }),
  router: { replace },
  Redirect: ({ href }: { href: string }) => (href === '/home' ? <Home /> : null),
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@react-native-clipboard/clipboard', () => ({ default: {} }))

beforeEach(() => setClient(createMockClient({ latencyMs: 0 })))
afterEach(async () => {
  await cleanup()
  await AsyncStorage.clear()
  setClient(undefined)
  params.wallet = 'normal'
  vi.clearAllMocks()
})

async function launch() {
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Entry />
      </SessionProvider>
    </QueryClientProvider>,
  )
  expect(screen.queryByText('Library')).toBeNull()
  expect(screen.getByRole('button', { name: 'Login' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Connect wallet' })).toBeNull()
  async function press(name: string) {
    await fireEvent.press(screen.getByRole('button', { name }))
    if (['Login', 'Try another wallet', 'Confirm login'].includes(name)) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 800))
      })
    }
  }
  return { screen, press }
}

it.each(['Allow', 'Not now'])(
  'opens first-visit Home after %s, then switches tabs',
  async (choice) => {
    const { screen, press } = await launch()
    expect(screen.getByTestId('signin-map').props.resizeMode).toBe('contain')
    for (const name of ['Login', 'Confirm login', 'Create my player']) await press(name)
    expect(screen.queryByTestId('signin-map')).toBeNull()
    expect(screen.getByTestId('device-games-phone').props.resizeMode).toBe('contain')
    await press(choice)
    expect(screen.queryByTestId('device-games-phone')).toBeNull()
    await screen.findByText('Built for Seeker')
    expect(screen.queryByText('Continue playing')).toBeNull()
    expect((await getClient().deviceGames.list()).enabled).toBe(choice === 'Allow')
    await fireEvent.press(screen.getByText('Library'))
    expect(replace).toHaveBeenLastCalledWith('/library')
  },
  10000,
)

it('blocks the ineligible wallet until the player signs with a different eligible wallet', async () => {
  params.wallet = 'noSeeker'
  const { screen, press } = await launch()
  await press('Login')
  expect(screen.getByText('mock...-sgt')).toBeTruthy()
  await press('Confirm login')
  expect(screen.getByText('Seeker required')).toBeTruthy()
  expect(screen.queryByText('Create my player')).toBeNull()
  expect(screen.queryByText('Library')).toBeNull()
  await press('Try another wallet')
  expect(screen.getByText('mock...-you')).toBeTruthy()
  await press('Confirm login')
  expect(screen.getByText('Create my player')).toBeTruthy()
}, 10000)

it('handles NO_SGT on connect before allowing a verified returning player into Home', async () => {
  await AsyncStorage.setItem(mockPlayerCreated, 'true')
  await setDeviceGamesEnabled(false)
  vi.spyOn(getClient(), 'getPlayer').mockRejectedValueOnce(new ClientError('NO_SGT', 'No Seeker'))
  const { screen, press } = await launch()
  await press('Login')
  expect(screen.getByText('Seeker required')).toBeTruthy()
  expect(screen.queryByText('Library')).toBeNull()
  await press('Try another wallet')
  await press('Confirm login')
  await screen.findByText('Continue playing')
  expect(screen.queryByText('Allow')).toBeNull()
}, 10000)
