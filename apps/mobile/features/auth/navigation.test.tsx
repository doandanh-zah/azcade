import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Home from '@/app/home'
import Library from '@/app/library'
import Entry from '@/app/index'
import Profile from '@/app/profile'
import { getAuthToken, setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import { ClientError } from '@/features/data/client-error'
import type { Player } from '@/features/data/types'
import { setDeviceGamesEnabled } from './device-games'
import { SessionProvider } from './session'
import { type AuthApiClient, setAuthApiClient } from './sign-in'

const WALLET_OK = 'SeekerWa11et11111111111111111111111111111111'
const WALLET_NO_SGT = 'NoSgtWa11et111111111111111111111111111111111'

const { replace, push, walletConnect, walletSignMessages, walletDisconnect, pathname } = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  walletConnect: vi.fn(),
  walletSignMessages: vi.fn(),
  walletDisconnect: vi.fn(),
  pathname: { current: '/home' },
}))

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
  usePathname: () => pathname.current,
  useSitemap: () => ({
    children: [
      { href: '/home' },
      { href: '/rewards' },
      { href: '/library' },
      { href: '/profile' },
      { href: '/search' },
    ],
  }),
  router: { replace, push },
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

let fetchSpy: ReturnType<typeof vi.fn<typeof fetch>>

beforeEach(() => {
  pathname.current = '/home'
  walletConnect.mockResolvedValue({ address: WALLET_OK, label: 'Seeker' })
  walletSignMessages.mockResolvedValue(new Uint8Array(64).fill(1))
  walletDisconnect.mockResolvedValue(undefined)
  fetchSpy = vi.fn<typeof fetch>(async (url) => {
    const target = String(url)
    if (target.endsWith('/v1/me')) return new Response(JSON.stringify(makePlayer(WALLET_OK)), { status: 200 })
    if (target.endsWith('/v1/me/wallet')) {
      return new Response(
        JSON.stringify({ solLamports: '1000000000', usdc: '0', paint: { amount: 0, transferable: false } }),
        { status: 200 },
      )
    }
    return new Response('[]', { status: 200 })
  })
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchSpy }))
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

async function renderProfile() {
  pathname.current = '/profile'
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Profile />
      </SessionProvider>
    </QueryClientProvider>,
  )
  expect(screen.getAllByRole('tab')).toHaveLength(4)
  await fireEvent.press(screen.getByRole('button', { name: 'Connect wallet' }))
  expect(screen.getByRole('button', { name: 'Login' })).toBeTruthy()
  return screen
}

it('opens Lobby directly with prototype navigation and never calls /v1/me for a signed-out guest', async () => {
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Entry />
      </SessionProvider>
    </QueryClientProvider>,
  )
  await screen.findByText('No games published yet')
  expect(screen.queryByRole('button', { name: 'Login' })).toBeNull()
  expect(screen.queryByText('Canvas')).toBeNull()
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  expect(screen.getByRole('tab', { name: 'Lobby', selected: true })).toBeTruthy()
  const calledUrls = fetchSpy.mock.calls.map(([url]) => String(url))
  expect(calledUrls.some((url) => url.includes('/v1/me'))).toBe(false)
  await fireEvent.press(screen.getByRole('tab', { name: 'Discover' }))
  expect(replace).toHaveBeenLastCalledWith('/categories')
  await fireEvent.press(screen.getByRole('tab', { name: 'Library' }))
  expect(replace).toHaveBeenLastCalledWith('/library')
  expect(push).not.toHaveBeenCalledWith('/library')
  expect(screen.queryByRole('button', { name: 'Rewards' })).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Rewards' })).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Profile' }))
  expect(push).toHaveBeenLastCalledWith('/profile')
})

it('uses only the revised navigation on Library while keeping its own source selector', async () => {
  pathname.current = '/library'
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Library />
      </SessionProvider>
    </QueryClientProvider>,
  )
  expect(screen.getAllByRole('tab')).toHaveLength(5)
  expect(screen.getByRole('tab', { name: 'From AZCADE', selected: true })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Library', selected: true })).toBeTruthy()
  expect(screen.queryByRole('tab', { name: 'Rewards' })).toBeNull()
  await fireEvent.press(screen.getByRole('tab', { name: 'Discover' }))
  expect(replace).toHaveBeenLastCalledWith('/categories')
})

it.each(['Allow', 'Not now'])(
  'completes optional SIWS + SGT sign-in in Profile after %s and unlocks player profile',
  async (choice) => {
    const screen = await renderProfile()
    expect(screen.getByTestId('azcade-logo')).toBeTruthy()
    expect(screen.queryByTestId('signin-map')).toBeNull()
    expect(screen.getByText('Seeker Game Hub')).toBeTruthy()
    const calledBeforeSignIn = fetchSpy.mock.calls.map(([url]) => String(url))
    expect(calledBeforeSignIn.some((url) => url.includes('/v1/me'))).toBe(false)

    await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue to lobby' }))
    expect(screen.getByTestId('device-games-phone').props.resizeMode).toBe('contain')
    await fireEvent.press(screen.getByRole('button', { name: choice }))

    expect(await screen.findByText('Seeker verified')).toBeTruthy()
    expect(screen.queryByText('Canvas')).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(4)
    expect((await getClient().deviceGames.list()).enabled).toBe(choice === 'Allow')
  },
)

it('fails closed on 403 NO_SGT while keeping tabs and Browse games available', async () => {
  walletConnect
    .mockResolvedValueOnce({ address: WALLET_NO_SGT, label: 'Other' })
    .mockResolvedValueOnce({ address: WALLET_OK, label: 'Seeker' })

  const screen = await renderProfile()
  await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
  expect(await screen.findByText('NoSg...1111')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm login' }))
  expect(await screen.findByText('Seeker required')).toBeTruthy()
  expect(
    screen.getByText(
      'This wallet does not hold a Seeker Genesis Token. You can still browse and install games; SGT is only needed for $AZC rewards.',
    ),
  ).toBeTruthy()
  expect(getAuthToken()).toBeNull()
  expect(screen.getAllByRole('tab')).toHaveLength(4)

  expect(screen.getByRole('button', { name: 'Browse games' })).toBeTruthy()

  await fireEvent.press(screen.getByRole('button', { name: 'Try another wallet' }))
  expect(await screen.findByText('Seek...1111')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm login' }))
  expect(await screen.findByRole('button', { name: 'Continue to lobby' })).toBeTruthy()
})

it('fails closed when the auth API is unavailable and still allows browsing games', async () => {
  setAuthApiClient({
    requestChallenge: vi.fn(async () => {
      throw new ClientError('NOT_FOUND', 'Auth route not mounted.')
    }),
    verifySignature: vi.fn(),
    getMe: vi.fn(),
  })
  await setDeviceGamesEnabled(false)
  const screen = await renderProfile()
  await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
  expect(await screen.findByText('Could not sign in')).toBeTruthy()
  expect(getAuthToken()).toBeNull()
  expect(screen.getAllByRole('tab')).toHaveLength(4)
  await fireEvent.press(screen.getByRole('button', { name: 'Browse games' }))
  expect(replace).toHaveBeenLastCalledWith('/home')
  expect(screen.queryByTestId('wallet-sign-in')).toBeNull()
})

it('keeps wallet sign-in open during MWA, SIWS signing, and provisional session confirmation', async () => {
  await setDeviceGamesEnabled(false)
  const connection = Promise.withResolvers<{ address: string; label: string }>()
  const signature = Promise.withResolvers<Uint8Array>()
  walletConnect.mockReturnValueOnce(connection.promise)
  walletSignMessages.mockReturnValueOnce(signature.promise)

  const screen = await renderProfile()
  const dismissWhileBlocked = async () => {
    const closeButton = screen.getByRole('button', { name: 'Close' })
    expect(closeButton.props.accessibilityState.disabled).toBe(true)
    await fireEvent.press(closeButton)
    await fireEvent(screen.getByTestId('wallet-sign-in'), 'requestClose')
    expect(screen.getByTestId('wallet-sign-in')).toBeTruthy()
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
  await dismissWhileBlocked()
  await act(async () => connection.resolve({ address: WALLET_OK, label: 'Seeker' }))

  await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
  await dismissWhileBlocked()
  await act(async () => signature.resolve(new Uint8Array(64).fill(1)))

  await screen.findByRole('button', { name: 'Continue to lobby' })
  await dismissWhileBlocked()
  await fireEvent.press(screen.getByRole('button', { name: 'Continue to lobby' }))
  expect(await screen.findByText('Seeker verified')).toBeTruthy()
  expect(screen.queryByTestId('wallet-sign-in')).toBeNull()
})

it('allows idle wallet sign-in to close from the button and Android Back', async () => {
  const screen = await renderProfile()
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByTestId('wallet-sign-in')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Connect wallet' }))
  await fireEvent(screen.getByTestId('wallet-sign-in'), 'requestClose')
  expect(screen.queryByTestId('wallet-sign-in')).toBeNull()
  expect(getAuthToken()).toBeNull()
})

it('completes non-SGT SIWS sign-in in Profile and shows neutral Wallet connected status', async () => {
  const nonSgtPlayer: Player = {
    sgtMint: null,
    wallet: WALLET_OK,
    seekerVerified: false,
    displayName: 'Player',
    paint: { balance: 0, earnedToday: 0, dailyCap: null },
    rank: null,
    pixelsSprayed: 0,
    hasSeasonPass: false,
  }
  setAuthApiClient({
    requestChallenge: vi.fn(async (wallet: string) => ({
      message: `Sign in ${wallet}`,
      nonce: 'a'.repeat(32),
      expiresAt: '2026-12-20T00:05:00.000Z',
    })),
    verifySignature: vi.fn(async ({ wallet }) => ({
      token: 'non-sgt-token',
      player: { sgtMint: null, wallet, seekerVerified: false, hasPlayerAccount: false },
    })),
    getMe: vi.fn(async () => nonSgtPlayer),
  })
  fetchSpy = vi.fn<typeof fetch>(async (url) => {
    const target = String(url)
    if (target.endsWith('/v1/me')) return new Response(JSON.stringify(nonSgtPlayer), { status: 200 })
    if (target.endsWith('/v1/me/wallet')) {
      return new Response(
        JSON.stringify({ solLamports: '1000000000', usdc: '0', paint: { amount: 0, transferable: false } }),
        { status: 200 },
      )
    }
    return new Response('[]', { status: 200 })
  })
  setClient(createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchSpy }))

  const screen = await renderProfile()
  await fireEvent.press(screen.getByRole('button', { name: 'Login' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
  expect(await screen.findAllByText('Wallet connected')).toHaveLength(2)
  expect(
    screen.getAllByText('Signed in without SGT. SGT is only needed for Phase 2 $AZC rewards.').length,
  ).toBeGreaterThanOrEqual(1)
  expect(screen.queryByText('Seeker verified')).toBeNull()

  await fireEvent.press(screen.getByRole('button', { name: 'Continue to lobby' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }))

  expect(await screen.findByText('Wallet connected')).toBeTruthy()
  expect(screen.getByText('Seeker not verified')).toBeTruthy()
  expect(screen.queryByText('Seeker verified')).toBeNull()
})
