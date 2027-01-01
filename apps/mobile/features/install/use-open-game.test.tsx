import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, within, type RenderResult } from '@testing-library/react-native'
import { useEffect } from 'react'
import { AccessibilityInfo } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GameScreen from '@/app/game'
import Search from '@/app/search'
import { setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, getClient, setClient } from '@/features/data/client'
import type { Player } from '@/features/data/types'
import { INSTALLED_GAMES_QUERY_KEY } from './use-apk-install'
import { ApkInstallerError, getApkInstaller, type DiscoveredAzcadeGame } from './apk-installer'

const params = vi.hoisted(() => ({ slug: undefined as string | undefined }))
// Runs focus effects on mount. blurScreen() runs their cleanups while the screen stays mounted, and
// focusScreen() runs the effects again.
const focusCleanups = vi.hoisted(() => new Set<() => void>())
const focusEffects = vi.hoisted(() => new Set<() => void | (() => void)>())
function blurScreen() {
  for (const cleanup of focusCleanups) cleanup()
  focusCleanups.clear()
}
function focusScreen() {
  for (const effect of focusEffects) {
    const cleanup = effect()
    if (cleanup) focusCleanups.add(cleanup)
  }
}
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), setParams: vi.fn(), canGoBack: () => true },
  useFocusEffect: (effect: () => void | (() => void)) =>
    useEffect(() => {
      const cleanup = effect()
      if (!cleanup) return
      focusCleanups.add(cleanup)
      focusEffects.add(effect)
      return () => {
        focusEffects.delete(effect)
        if (focusCleanups.delete(cleanup)) cleanup()
      }
    }, [effect]),
  useLocalSearchParams: () => params,
}))
vi.mock('@/features/data/game-providers', () => ({
  getGameProviders: () => ({
    details: async () => Promise.reject(new Error('Not provided')),
    release: async () => Promise.reject(new Error('Not provided')),
  }),
}))
vi.mock('@/features/auth/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/auth/session')>()),
  useSignedIn: () => true,
  useSessionInvalidation: () => () => undefined,
}))
vi.mock('@/components/seeker-wallet-provider', () => ({ useSeekerWallet: () => ({}) }))
vi.mock('@/features/install/install-sign-in', () => ({ InstallSignIn: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))

const OPEN_ERROR = 'Could not open this game.'
const INSTALL_ERROR = 'Could not install this game. Try again.'

function makeGame(id: string, name: string) {
  return {
    id,
    name,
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
}
const first = makeGame('first-game', 'First game')
const second = makeGame('second-game', 'Second game')
const installed: DiscoveredAzcadeGame[] = [
  { gameId: first.id, packageName: 'com.azcade.first', source: 'packageInstaller' },
  { gameId: second.id, packageName: 'com.azcade.second', source: 'packageInstaller' },
]

// Opens settle only when the test says so, in press order.
let pending: ((result: boolean | Error) => void)[] = []
const settle = (attempt: number, result: boolean | Error) => act(async () => pending[attempt](result))

beforeEach(() => {
  pending = []
  params.slug = undefined
  vi.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined)
  vi.spyOn(getApkInstaller(), 'queryAzcadeGames').mockResolvedValue(installed)
  vi.spyOn(getApkInstaller(), 'launchGame').mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        pending.push((result) => (result instanceof Error ? reject(result) : resolve(result)))
      }),
  )
  setClient(
    createApiClient({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: async (input) =>
        new Response(JSON.stringify(String(input).endsWith(`/${first.id}`) ? first : [first, second])),
    }),
  )
})

afterEach(async () => {
  await cleanup()
  setClient(undefined)
  setAuthToken(null)
  vi.restoreAllMocks()
})

function announcements(message = OPEN_ERROR) {
  return vi.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.filter(([text]) => text === message).length
}

/** Install failures are announced directly, so the visible text must not announce itself as well. */
function expectInstallError(message: ReturnType<RenderResult['getByText']>, count: number) {
  expect(announcements(INSTALL_ERROR)).toBe(count)
  expect(message.props.accessibilityRole).toBeUndefined()
  expect(message.props.accessibilityLiveRegion).toBeUndefined()
}

async function renderScreen(source: 'Detail' | 'Search') {
  if (source === 'Detail') params.slug = first.id
  const cache = new QueryClient()
  const screen = await render(
    <QueryClientProvider client={cache}>{source === 'Detail' ? <GameScreen /> : <Search />}</QueryClientProvider>,
  )
  const name = source === 'Detail' ? 'Open game' : 'Open First game'
  await screen.findByRole('button', { name })
  return { screen, cache, open: () => fireEvent.press(screen.getByRole('button', { name })) }
}

/** Changes what the phone reports as installed, which switches the same button between Open and Install. */
async function setInstalled(cache: QueryClient, games: DiscoveredAzcadeGame[]) {
  vi.mocked(getApkInstaller().queryAzcadeGames).mockResolvedValue(games)
  await act(() => cache.invalidateQueries({ queryKey: INSTALLED_GAMES_QUERY_KEY }))
}

const sources = ['Detail', 'Search'] as const
const failures = [false, new Error('Unavailable')]
const failureCases = sources.flatMap((source) => failures.map((failure) => [source, failure] as const))

it.each(failureCases)('%s ignores a late failure of an earlier Open (%s)', async (source, failure) => {
  const { screen, open } = await renderScreen(source)
  await open()
  await open()
  await settle(1, true)
  await settle(0, failure)
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  expect(announcements()).toBe(0)
})

it.each(sources)('%s keeps the latest Open failure when an earlier Open succeeds late', async (source) => {
  const { screen, open } = await renderScreen(source)
  await open()
  await open()
  await settle(1, false)
  await settle(0, true)
  expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  await open()
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
})

it.each(failureCases)('%s announces each Open failure once (%s)', async (source, failure) => {
  const { screen, open } = await renderScreen(source)
  await open()
  await settle(0, failure)
  const message = screen.getByText(OPEN_ERROR)
  // Announced directly, so the visible text must not announce itself as well.
  expect(message.props.accessibilityRole).not.toBe('alert')
  expect(message.props.accessibilityLiveRegion).toBeUndefined()
  expect(announcements()).toBe(1)
  await open()
  await settle(1, failure)
  expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  expect(announcements()).toBe(2)
})

it.each(sources)('%s ignores an Open failure after losing focus and reports the next one', async (source) => {
  const { screen, open } = await renderScreen(source)
  await open()
  blurScreen()
  await settle(0, false)
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  expect(announcements()).toBe(0)
  await open()
  await settle(1, false)
  expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  expect(announcements()).toBe(1)
})

it('keeps Open results of Search rows apart', async () => {
  const { screen, open } = await renderScreen('Search')
  const row = (name: string) => within(screen.getByLabelText(`${name}, A published game.`))
  await open()
  await fireEvent.press(screen.getByRole('button', { name: 'Open Second game' }))
  await settle(1, false)
  expect(row('First game').queryByText(OPEN_ERROR)).toBeNull()
  expect(row('Second game').getByText(OPEN_ERROR)).toBeTruthy()
  await settle(0, false)
  expect(row('First game').getByText(OPEN_ERROR)).toBeTruthy()
  expect(row('Second game').getByText(OPEN_ERROR)).toBeTruthy()
  expect(announcements()).toBe(2)
  await open()
  expect(row('First game').queryByText(OPEN_ERROR)).toBeNull()
  expect(row('Second game').getByText(OPEN_ERROR)).toBeTruthy()
})

it('drops only the pending Open of a Search row that unmounts', async () => {
  const { screen, open } = await renderScreen('Search')
  const search = screen.getByLabelText('Search games')
  await fireEvent.changeText(search, 'game')
  await open()
  await fireEvent.press(screen.getByRole('button', { name: 'Open Second game' }))
  await fireEvent.changeText(search, 'second')
  expect(screen.queryByText('First game')).toBeNull()
  await settle(0, false)
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  expect(announcements()).toBe(0)
  await settle(1, false)
  expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  expect(announcements()).toBe(1)
  // A row that mounts again starts clean and still reports its own failures.
  await fireEvent.changeText(search, 'first')
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  await open()
  await settle(2, false)
  expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  expect(announcements()).toBe(2)
})

it.each(sources)('%s announces each install failure once, not on rerender or return', async (source) => {
  vi.mocked(getApkInstaller().queryAzcadeGames).mockResolvedValue([])
  setAuthToken('session')
  if (source === 'Detail') params.slug = first.id
  const cache = new QueryClient()
  const ui = () => (
    <QueryClientProvider client={cache}>{source === 'Detail' ? <GameScreen /> : <Search />}</QueryClientProvider>
  )
  const screen = await render(ui())
  const name = source === 'Detail' ? 'Install' : 'Install First game'
  await fireEvent.press(await screen.findByRole('button', { name }))
  expectInstallError(await screen.findByText(INSTALL_ERROR), 1)
  await screen.rerender(ui())
  blurScreen()
  await act(async () => focusScreen())
  await setInstalled(cache, [])
  expectInstallError(screen.getByText(INSTALL_ERROR), 1)
  // An identical second failure is a new one.
  const retry = source === 'Detail' ? within(screen.getByTestId('game-action-region')) : screen
  await fireEvent.press(retry.getByRole('button', { name: source === 'Detail' ? 'Try again' : name }))
  await vi.waitFor(() => expect(announcements(INSTALL_ERROR)).toBe(2))
  expectInstallError(await screen.findByText(INSTALL_ERROR), 2)
  expect(announcements()).toBe(0)
})

const installCases = sources.flatMap((source) =>
  (['shown', 'pending'] as const).map((state) => [source, state] as const),
)

it.each(installCases)('%s replaces a %s Open failure when it installs instead', async (source, state) => {
  const { screen, cache, open } = await renderScreen(source)
  await open()
  if (state === 'shown') {
    await settle(0, false)
    expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  }
  await setInstalled(cache, [])
  setAuthToken('session')
  const name = source === 'Detail' ? 'Install' : 'Install First game'
  await fireEvent.press(await screen.findByRole('button', { name }))
  if (state === 'pending') await settle(0, false)
  expectInstallError(await screen.findByText(INSTALL_ERROR), 1)
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  expect(announcements()).toBe(state === 'shown' ? 1 : 0)
})

it('replaces an Open failure when Detail retries a failed install', async () => {
  const { screen, cache, open } = await renderScreen('Detail')
  await setInstalled(cache, [])
  setAuthToken('session')
  await fireEvent.press(await screen.findByRole('button', { name: 'Install' }))
  await screen.findByText(INSTALL_ERROR)
  await setInstalled(cache, installed)
  await screen.findByRole('button', { name: 'Open game' })
  await open()
  await settle(0, false)
  expect(screen.getByText(OPEN_ERROR)).toBeTruthy()
  await setInstalled(cache, [])
  // The information section has its own "Try again".
  const actions = within(screen.getByTestId('game-action-region'))
  await fireEvent.press(await actions.findByRole('button', { name: 'Try again' }))
  expectInstallError(await screen.findByText(INSTALL_ERROR), 2)
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  expect(announcements()).toBe(1)
})

it.each(sources)('%s keeps a pending Open stale when install continues after the permission sheet', async (source) => {
  const { screen, cache, open } = await renderScreen(source)
  await open()
  await setInstalled(cache, [])
  setAuthToken('session')
  vi.spyOn(getClient(), 'getPlayer').mockResolvedValue({} as Player)
  const download = vi
    .spyOn(getApkInstaller(), 'downloadAndInstall')
    .mockRejectedValueOnce(new ApkInstallerError('INSTALL_PERMISSION_REQUIRED', 'Permission required.'))
    .mockRejectedValueOnce(new Error('Unavailable'))
  const name = source === 'Detail' ? 'Install' : 'Install First game'
  await fireEvent.press(await screen.findByRole('button', { name }))
  const proceed = await screen.findByRole('button', { name: 'I enabled it, continue' })
  await settle(0, false)
  // Asking for the permission shows no error, so nothing is announced yet.
  expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled()
  await fireEvent.press(proceed)
  expectInstallError(await screen.findByText(INSTALL_ERROR), 1)
  expect(download).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(OPEN_ERROR)).toBeNull()
  expect(announcements()).toBe(0)
})

it.each(sources)('%s announces nothing for a guest, progress or a successful install', async (source) => {
  const { screen, cache } = await renderScreen(source)
  await setInstalled(cache, [])
  const name = source === 'Detail' ? 'Install' : 'Install First game'
  await fireEvent.press(await screen.findByRole('button', { name }))
  setAuthToken('session')
  vi.spyOn(getClient(), 'getPlayer').mockResolvedValue({} as Player)
  const download = vi.spyOn(getApkInstaller(), 'downloadAndInstall').mockImplementation(async ({ onStage }) => {
    for (const stage of ['downloading', 'verifying', 'installing', 'installed'] as const) onStage?.(stage)
    vi.mocked(getApkInstaller().queryAzcadeGames).mockResolvedValue(installed)
    return {} as Awaited<ReturnType<ReturnType<typeof getApkInstaller>['downloadAndInstall']>>
  })
  await fireEvent.press(screen.getByRole('button', { name }))
  await vi.waitFor(() => expect(download).toHaveBeenCalledOnce())
  await screen.findByRole('button', { name: source === 'Detail' ? 'Open game' : 'Open First game' })
  expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled()
})
