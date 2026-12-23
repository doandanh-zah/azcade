import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GameDetail } from '@/app/game'
import { SessionProvider } from '@/features/auth/session'
import { setAuthApiClient, type AuthApiClient } from '@/features/auth/sign-in'
import { setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import type { Player } from '@/features/data/types'
import { BrowseGame } from '@/features/store/browse-ui'
import { ApkInstallerError, getApkInstaller } from './apk-installer'

const { push, walletConnect } = vi.hoisted(() => ({ push: vi.fn(), walletConnect: vi.fn() }))
vi.mock('expo-router', () => ({
  router: { push, replace: vi.fn(), back: vi.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  usePathname: () => '/search',
  useSitemap: () => ({ children: [] }),
}))
vi.mock('@/components/seeker-wallet-provider', () => ({
  useSeekerWallet: () => ({
    connect: walletConnect,
    signMessages: async () => new Uint8Array(64).fill(1),
    disconnect: async () => undefined,
  }),
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))

const selectedWallet = 'TestWa11et11111111111111111111111111111111111'
const gameRow = {
  id: 'exact-game-58f6',
  name: 'Selected Game',
  maker: null,
  description: 'A published game.',
  category: 'adventure',
  themeKey: 'tideTiles',
  icon: { kind: 'url', url: 'https://example.invalid/icon.jpg' },
  keyArt: { kind: 'url', url: 'https://example.invalid/art.jpg' },
  screenshots: [],
  azcPerRound: null,
  price: { kind: 'free' },
  owned: true,
}
const player: Player = {
  wallet: selectedWallet,
  seekerVerified: false,
  sgtMint: null,
  displayName: 'Player',
  paint: { balance: 0, earnedToday: 0, dailyCap: 100 },
  rank: null,
  pixelsSprayed: 0,
  hasSeasonPass: false,
}
let auth: AuthApiClient

beforeEach(async () => {
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: vi.fn<typeof fetch>(async () => new Response(JSON.stringify([gameRow]))),
    }),
  )
  auth = {
    requestChallenge: vi.fn(async (wallet) => ({
      message: `Sign in ${wallet}`,
      nonce: 'a'.repeat(32),
      expiresAt: '2026-12-24T00:05:00.000Z',
    })),
    verifySignature: vi.fn(async ({ wallet }) => ({
      token: 'selected-session',
      player: { wallet, sgtMint: null, hasPlayerAccount: true },
    })),
    getMe: vi.fn(async () => player),
  }
  setAuthApiClient(auth)
  walletConnect.mockResolvedValue({ address: selectedWallet, label: 'Fixture wallet' })
  vi.spyOn(getApkInstaller(), 'queryAzcadeGames').mockResolvedValue([])
})

afterEach(async () => {
  await cleanup()
  await AsyncStorage.clear()
  setClient(undefined)
  setAuthApiClient(undefined)
  setAuthToken(null)
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

async function renderEntry(source: 'detail' | 'search', installed = false) {
  const [game] = await getClient().getGames()
  if (installed) {
    vi.mocked(getApkInstaller().queryAzcadeGames).mockResolvedValue([
      { gameId: game.id, packageName: 'invalid.example.game', source: 'packageInstaller' },
    ])
  }
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>{source === 'detail' ? <GameDetail game={game} /> : <BrowseGame game={game} />}</SessionProvider>
    </QueryClientProvider>,
  )
}

it.each([
  ['detail', 'Install'],
  ['search', 'Install Selected Game'],
] as const)(
  'allows guests to dismiss the %s install sign-in without navigating or downloading',
  async (source, label) => {
    const download = vi.spyOn(getApkInstaller(), 'downloadAndInstall')
    const screen = await renderEntry(source)
    await fireEvent.press(await screen.findByRole('button', { name: label }))
    expect(screen.getByTestId('install-sign-in-modal')).toBeTruthy()
    expect(screen.getByText('Welcome back')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Browse without a wallet' }))
    expect(screen.queryByTestId('install-sign-in-modal')).toBeNull()
    expect(screen.getByRole('button', { name: label })).toBeTruthy()
    expect(push).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  },
)

it.each([
  ['detail', 'Install'],
  ['search', 'Install Selected Game'],
] as const)('returns from %s sign-in without installing and preserves the selected game', async (source, label) => {
  const download = vi
    .spyOn(getApkInstaller(), 'downloadAndInstall')
    .mockRejectedValue(new ApkInstallerError('INSTALL_PERMISSION_REQUIRED', 'Confirm permission'))
  const screen = await renderEntry(source)
  await fireEvent.press(await screen.findByRole('button', { name: label }))
  await fireEvent.press(screen.getByRole('button', { name: 'Connect wallet' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Confirm login' }))
  await waitFor(() => expect(screen.queryByTestId('install-sign-in-modal')).toBeNull())
  expect(auth.requestChallenge).toHaveBeenCalledWith(selectedWallet)
  expect(auth.getMe).toHaveBeenCalledWith('selected-session')
  expect(download).not.toHaveBeenCalled()
  if (source === 'search') {
    expect(push).toHaveBeenCalledExactlyOnceWith({ pathname: '/game', params: { slug: gameRow.id } })
  } else {
    expect(push).not.toHaveBeenCalled()
  }

  const consent = screen.queryByRole('button', { name: 'Not now' })
  if (consent) await fireEvent.press(consent)
  await fireEvent.press(screen.getByRole('button', { name: label }))
  await waitFor(() => expect(download).toHaveBeenCalledTimes(1))
  expect(download).toHaveBeenCalledWith(expect.objectContaining({ slug: gameRow.id }))
  await fireEvent.press(await screen.findByRole('button', { name: 'I enabled it, continue' }))
  expect(download).toHaveBeenCalledTimes(2)
})

it('keeps installed Open available from Search for guests', async () => {
  const open = vi.spyOn(getApkInstaller(), 'launchGame').mockResolvedValue(true)
  const download = vi.spyOn(getApkInstaller(), 'downloadAndInstall')
  const screen = await renderEntry('search', true)
  await fireEvent.press(await screen.findByRole('button', { name: 'Open Selected Game' }))
  expect(open).toHaveBeenCalledWith('invalid.example.game')
  expect(screen.queryByTestId('install-sign-in-modal')).toBeNull()
  expect(download).not.toHaveBeenCalled()
})
