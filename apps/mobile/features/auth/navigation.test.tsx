import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Home from '@/app/home'
import Entry from '@/app/index'
import { setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import { ClientError } from '@/features/data/client-error'
import type { Player } from '@/features/data/types'
import { setDeviceGamesEnabled } from './device-games'
import { SessionProvider } from './session'
import { type AuthApiClient, setAuthApiClient } from './sign-in'

const WALLET_OK = 'SeekerWa11et11111111111111111111111111111111'
const WALLET_NO_SGT = 'NoSgtWa11et111111111111111111111111111111111'

const { replace, walletConnect, walletSignMessages, walletDisconnect } = vi.hoisted(() => ({
  replace: vi.fn(),
  walletConnect: vi.fn(),
  walletSignMessages: vi.fn(),
  walletDisconnect: vi.fn(),
}))

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
  usePathname: () => '/home',
  useSitemap: () => ({
    children: [{ href: '/home' }, { href: '/library' }, { href: '/profile' }, { href: '/search' }],
  }),
  router: { replace, push: vi.fn() },
  Redirect: ({ href }: { href: string }) => (href === '/home' ? <Home /> : null),
}))
vi.mock('@/components/seeker-wallet-provider', () => ({
  useSeekerWallet: () => ({
    connect: walletConnect,
    signMessages: walletSignMessages,
    disconnect: walletDisconnect,
  }),
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@react-native-clipboard/clipboard', () => ({ default: {} }))

function makePlayer(wallet: string): Player {
  return {
    sgtMint: 'SgtMint1111111111111111111111111111111111111',
    wallet,
    seekerVerified: true,
    displayName: 'Player',
    paint: { balance: 0, earnedToday: 0, dailyCap: 100 },
    rank: null,
    pixelsSprayed: 0,
    hasSeasonPass: false,
  }
}

function makeAuthClient(hasPlayerAccount: boolean): AuthApiClient {
  return {
    requestChallenge: vi.fn(async (wallet: string) => ({
      message: `Sign in ${wallet}`,
      nonce: 'a'.repeat(32),
      expiresAt: '2026-12-20T00:05:00.000Z',
    })),
    verifySignature: vi.fn(async ({ wallet }) => {
      if (wallet === WALLET_NO_SGT) throw new ClientError('NO_SGT', 'Seeker Genesis Token required')
      return {
        token: 'session-token',
        player: { sgtMint: 'SgtMint1111111111111111111111111111111111111', wallet, hasPlayerAccount },
      }
    }),
    getMe: vi.fn(async () => makePlayer(WALLET_OK)),
  }
}

beforeEach(() => {
  walletConnect.mockResolvedValue({ address: WALLET_OK, label: 'Seeker' })
  walletSignMessages.mockResolvedValue(new Uint8Array(64).fill(1))
  walletDisconnect.mockResolvedValue(undefined)
  const emptyCatalogFetch = vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 }))
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: emptyCatalogFetch }))
  setAuthApiClient(makeAuthClient(false))
})

afterEach(async () => {
  await cleanup()
  await AsyncStorage.clear()
  setClient(undefined)
  setAuthApiClient(undefined)
  setAuthToken(null)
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
  return screen
}

it.each(['Allow', 'Not now'])(
  'completes SIWS + SGT sign-in, opens Home after %s, and renders Lean v1 tabs',
  async (choice) => {
    const screen = await launch()
    expect(screen.getByTestId('signin-map').props.resizeMode).toBe('contain')
    await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue to lobby' }))
    expect(screen.getByTestId('device-games-phone').props.resizeMode).toBe('contain')
    await fireEvent.press(screen.getByRole('button', { name: choice }))
    await screen.findByText('No games yet')
    expect(screen.queryByText('Canvas')).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(screen.getByText('Library')).toBeTruthy()
    expect(screen.getByText('Profile')).toBeTruthy()
    expect((await getClient().deviceGames.list()).enabled).toBe(choice === 'Allow')
    await fireEvent.press(screen.getByText('Library'))
    expect(replace).toHaveBeenLastCalledWith('/library')
  },
)

it('blocks a wallet without SGT until an eligible Seeker wallet signs in', async () => {
  walletConnect
    .mockResolvedValueOnce({ address: WALLET_NO_SGT, label: 'Other' })
    .mockResolvedValueOnce({ address: WALLET_OK, label: 'Seeker' })

  const screen = await launch()
  await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
  expect(await screen.findByText('NoSg...1111')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm login' }))
  expect(await screen.findByText('Seeker required')).toBeTruthy()
  expect(screen.queryByText('Library')).toBeNull()

  await fireEvent.press(screen.getByRole('button', { name: 'Try another wallet' }))
  expect(await screen.findByText('Seek...1111')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm login' }))
  expect(await screen.findByRole('button', { name: 'Continue to lobby' })).toBeTruthy()
})

it('fails closed when the auth API is unavailable instead of falling back to mock sign-in', async () => {
  setAuthApiClient({
    requestChallenge: vi.fn(async () => {
      throw new ClientError('NOT_FOUND', 'Auth route not mounted.')
    }),
    verifySignature: vi.fn(),
    getMe: vi.fn(),
  })
  await setDeviceGamesEnabled(false)
  const screen = await launch()
  await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
  expect(await screen.findByText('Could not sign in')).toBeTruthy()
  expect(screen.queryByText('Library')).toBeNull()
})
