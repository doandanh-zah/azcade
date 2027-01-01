import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render } from '@testing-library/react-native'
import { AccessibilityInfo, DeviceEventEmitter } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GameDetail } from '@/app/game'
import { setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, setClient } from '@/features/data/client'
import type { Game, Player } from '@/features/data/types'
import { BrowseGame } from '@/features/store/browse-ui'
import { createApkInstaller, setApkInstaller, type InstallStage } from './apk-installer'
import { createNativeApkInstaller } from './native-installer'

vi.mock('@/features/auth/session', () => ({ useSignedIn: () => true, useSessionInvalidation: () => undefined }))
vi.mock('@/components/seeker-wallet-provider', () => ({ useSeekerWallet: () => ({ account: undefined }) }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => true },
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => ({}),
  usePathname: () => '/search',
  useSitemap: () => ({ children: [] }),
}))

const EVENT = 'AzcadeInstallStage'
const SUCCESS = { status: 'STATUS_SUCCESS' }

interface NativeCall {
  installId: string
  gameId: string
  resolve(value: unknown): void
  reject(error: unknown): void
}

/** Real installer and native wrapper. Only the native module, storage and catalog answer are faked. */
function setup() {
  const calls: NativeCall[] = []
  const stored = new Map<string, string>()
  const installer = createApkInstaller({
    apiBaseUrl: 'https://api.example.invalid',
    fetch: vi.fn<typeof fetch>(async (url) => {
      const gameId = String(url).split('/').at(-2)
      return new Response(
        JSON.stringify({
          gameId,
          publishedRevisionId: 'rev-1',
          downloadUrl: 'https://r2.example.invalid/game.apk',
          sha256: 'a'.repeat(64),
          byteLength: 8,
        }),
      )
    }),
    storage: {
      getItem: async (key) => stored.get(key) ?? null,
      setItem: async (key, value) => void stored.set(key, value),
    },
    nativeInstaller: createNativeApkInstaller({
      installApk: vi.fn(),
      queryAzcadeGames: async () => [],
      launchPackage: async () => false,
      installApkFromUrl: ({ installId, gameId }: NativeCall) =>
        new Promise((resolve, reject) => calls.push({ installId, gameId, resolve, reject })),
    }),
  })
  async function start(slug: string) {
    const stages: InstallStage[] = []
    const count = calls.length
    const result = installer.downloadAndInstall({ slug, onStage: (stage) => stages.push(stage) })
    result.catch(() => undefined)
    await vi.waitFor(() => expect(calls).toHaveLength(count + 1))
    return { stages, result, call: calls[count] }
  }
  return { calls, installer, start }
}

const emit = (installId: unknown, stage: unknown) => DeviceEventEmitter.emit(EVENT, { installId, stage })
const listeners = () => DeviceEventEmitter.listenerCount(EVENT)

beforeEach(() => expect(listeners()).toBe(0))

afterEach(async () => {
  await cleanup()
  setApkInstaller(undefined)
  setClient(undefined)
  setAuthToken(null)
  DeviceEventEmitter.removeAllListeners(EVENT)
  vi.restoreAllMocks()
})

it('reports verify then confirm once, and ignores repeated, older, unknown and malformed events', async () => {
  const { start } = setup()
  const { stages, result, call } = await start('game-a')
  emit(call.installId, 'verify')
  emit(call.installId, 'verify')
  emit(call.installId, 'something-new')
  emit(call.installId, undefined)
  emit(undefined, 'confirm')
  DeviceEventEmitter.emit(EVENT, null)
  expect(stages).toEqual(['downloading', 'verifying'])
  emit(call.installId, 'confirm')
  emit(call.installId, 'verify')
  call.resolve(SUCCESS)
  await result
  expect(stages).toEqual(['downloading', 'verifying', 'installing', 'installed'])
})

it('keeps concurrent games and attempts of the same game apart', async () => {
  const { start } = setup()
  const a = await start('game-a')
  const b = await start('game-b')
  const retry = await start('game-a')
  expect(new Set([a, b, retry].map((item) => item.call.installId)).size).toBe(3)
  emit(b.call.installId, 'verify')
  emit(b.call.installId, 'confirm')
  emit(retry.call.installId, 'verify')
  expect(a.stages).toEqual(['downloading'])
  expect(b.stages).toEqual(['downloading', 'verifying', 'installing'])
  expect(retry.stages).toEqual(['downloading', 'verifying'])
  b.call.resolve(SUCCESS)
  await b.result
  expect(listeners()).toBe(2)
  emit(a.call.installId, 'verify')
  expect(a.stages).toEqual(['downloading', 'verifying'])
  a.call.resolve(SUCCESS)
  retry.call.resolve(SUCCESS)
  await Promise.all([a.result, retry.result])
  expect(listeners()).toBe(0)
})

it('installs with a native module that sends no stage events', async () => {
  const { start } = setup()
  const { stages, result, call } = await start('game-a')
  call.resolve(SUCCESS)
  await expect(result).resolves.toMatchObject({ gameId: 'game-a' })
  expect(stages).toEqual(['downloading', 'installed'])
})

it.each([
  ['success', (call: NativeCall) => call.resolve(SUCCESS), 'installed'],
  ['cancel', (call: NativeCall) => call.resolve({ status: 'STATUS_FAILURE_ABORTED' }), 'error'],
  ['rejection', (call: NativeCall) => call.reject(new Error('native')), 'error'],
] as const)('removes its listener and ignores late events after %s', async (_name, settle, last) => {
  const { start } = setup()
  const { stages, result, call } = await start('game-a')
  expect(listeners()).toBe(1)
  settle(call)
  await result.catch(() => undefined)
  expect(listeners()).toBe(0)
  emit(call.installId, 'confirm')
  expect(stages).toEqual(['downloading', last])
})

const game: Game = {
  id: 'game-a',
  name: 'Game A',
  maker: 'Fixture Studio',
  category: 'adventure',
  themeKey: 'tideTiles',
  icon: { kind: 'url', url: 'https://example.invalid/icon.png' },
  keyArt: { kind: 'url', url: 'https://example.invalid/art.png' },
  screenshots: [],
  description: 'A published game.',
  paintPerRound: 0,
  price: { kind: 'free' },
  installed: false,
  owned: true,
}

async function renderInstall(source: 'detail' | 'search') {
  const native = setup()
  setApkInstaller(native.installer)
  setClient({
    ...createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: async () => new Response('[]') }),
    getPlayer: async () => ({}) as Player,
  })
  setAuthToken('fixture-session')
  const screen = await render(
    <QueryClientProvider client={new QueryClient()}>
      {source === 'detail' ? <GameDetail game={game} /> : <BrowseGame game={game} />}
    </QueryClientProvider>,
  )
  await fireEvent.press(
    await screen.findByRole('button', { name: source === 'detail' ? 'Install' : `Install ${game.name}` }),
  )
  await vi.waitFor(() => expect(native.calls).toHaveLength(1))
  return { screen, call: native.calls[0] }
}

it.each([
  ['detail', 'Downloading…', 'Verifying APK…', 'Confirm in Android'],
  ['search', 'Downloading', 'Verifying', 'Installing'],
] as const)('shows native stages in the existing %s labels', async (source, downloading, verifying, confirming) => {
  const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
  const { screen, call } = await renderInstall(source)
  expect(await screen.findByText(downloading)).toBeTruthy()
  await act(async () => emit(call.installId, 'verify'))
  expect(screen.getByText(verifying)).toBeTruthy()
  await act(async () => emit(call.installId, 'confirm'))
  expect(screen.getByText(confirming)).toBeTruthy()
  expect(announce).not.toHaveBeenCalled()
  await act(async () => call.resolve({ status: 'STATUS_FAILURE_BLOCKED', message: 'raw text' }))
  expect(await screen.findByText('This install was blocked on this phone.')).toBeTruthy()
  expect(announce).toHaveBeenCalledExactlyOnceWith('This install was blocked on this phone.')
})

it('ignores stages after unmount and removes the listener when Android finishes', async () => {
  const errors = vi.spyOn(console, 'error')
  const { screen, call } = await renderInstall('detail')
  await screen.unmount()
  await act(async () => emit(call.installId, 'confirm'))
  await act(async () => call.resolve({ status: 'STATUS_FAILURE_ABORTED' }))
  expect(listeners()).toBe(0)
  expect(errors).not.toHaveBeenCalled()
})
