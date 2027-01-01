import { createHash } from 'node:crypto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render } from '@testing-library/react-native'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GameRoute from '@/app/game'
import Library from '@/app/library'
import { setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE, setClient } from '@/features/data/client'
import type { CatalogGame } from '@/features/data/stage1-catalog'
import { publicCatalogFetch } from '@/test/public-catalog'
import {
  AZCADE_GAME_INTENT_ACTION,
  createApkInstaller,
  INSTALLED_GAMES_STORAGE_KEY,
  MAX_APK_BYTE_LENGTH,
  setApkInstaller,
  verifyApkSha256,
  type ApkInstallerError,
  type InstallStage,
  type InstallStorage,
  type NativeApkInstaller,
  type PackageInstallerStatus,
} from './apk-installer'
import { createNativeApkInstaller } from './native-installer'

const API_BASE = 'https://api.example.invalid/functions/v1/api'
const APK_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])
const APK_SHA256 = createHash('sha256').update(APK_BYTES).digest('hex')
const WRONG_SHA256 = 'f'.repeat(64)

function createMemoryStorage(): InstallStorage & { dump(): Record<string, string> } {
  const map = new Map<string, string>()
  return {
    async getItem(key) {
      return map.get(key) ?? null
    },
    async setItem(key, value) {
      map.set(key, value)
    },
    dump() {
      return Object.fromEntries(map.entries())
    },
  }
}

function makeCatalogGame(id = 'comet-courier', name = 'Comet Courier'): CatalogGame {
  return {
    id,
    name,
    maker: 'Orbit Studio',
    category: 'action',
    themeKey: 'cometCourier',
    icon: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/icon.png` },
    keyArt: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/key.png` },
    screenshots: [{ kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/shot1.png` }],
    description: 'Deliver payloads across low orbit.',
    publishedRevisionId: 'rev-1',
    launch: {
      packageName: `com.azcade.${id.replace(/-/g, '')}`,
      versionName: '1.0.0',
      versionCode: 1,
      sha256: APK_SHA256,
      signingCertificateSha256: 'b'.repeat(64),
      destination: { kind: 'azcadeApk', artifactId: `art-${id}`, publishedRevisionId: 'rev-1' },
    },
    rewardEligibility: { eligible: false },
  }
}

/** The install path verifies this already authenticated player before reaching APK delivery. */
function authenticatedApi(fetchMock: typeof fetch) {
  return {
    ...createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }),
    getPlayer: async () => ({
      wallet: 'InstalledFixtureWa11et111111111111111111111',
      sgtMint: null,
      seekerVerified: false,
      displayName: 'Player',
      paint: { balance: 0, earnedToday: 0, dailyCap: 100 },
      rank: null,
      pixelsSprayed: 0,
      hasSeasonPass: false,
    }),
  }
}

const routeParams = vi.hoisted(() => ({ slug: 'comet-courier' }))
vi.mock('@/features/auth/session', () => ({ useSignedIn: () => true, useSessionInvalidation: () => undefined }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-router', () => ({
  router: { push: vi.fn(), back: vi.fn(), canGoBack: () => true, replace: vi.fn() },
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => routeParams,
  useSitemap: () => ({ children: [{ href: '/search' }, { href: '/categories' }, { href: '/library' }] }),
}))

afterEach(async () => {
  await cleanup()
  setApkInstaller(undefined)
  setClient(undefined)
  setAuthToken(null)
  routeParams.slug = 'comet-courier'
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('verifyApkSha256', () => {
  it('verifies exact byteLength and lowercase 64-hex SHA-256', async () => {
    await expect(verifyApkSha256(APK_BYTES, APK_SHA256, APK_BYTES.byteLength)).resolves.toEqual({
      sha256: APK_SHA256,
      byteLength: APK_BYTES.byteLength,
    })
  })

  it('fails closed on size mismatch and hash mismatch', async () => {
    await expect(verifyApkSha256(APK_BYTES, APK_SHA256, APK_BYTES.byteLength + 1)).rejects.toMatchObject({
      code: 'SIZE_MISMATCH',
    })
    await expect(verifyApkSha256(APK_BYTES, WRONG_SHA256, APK_BYTES.byteLength)).rejects.toMatchObject({
      code: 'HASH_MISMATCH',
    })
  })
})

describe('createApkInstaller', () => {
  it('completes happy path: R2 download -> SHA-256 verify -> PackageInstaller STATUS_SUCCESS -> persisted', async () => {
    const storage = createMemoryStorage()
    const stages: InstallStage[] = []
    const installApk = vi.fn<NativeApkInstaller['installApk']>().mockResolvedValueOnce({
      sessionId: 42,
      packageName: 'com.azcade.cometcourier',
      status: 'STATUS_SUCCESS',
    })
    const queryAzcadeGames = vi.fn<NativeApkInstaller['queryAzcadeGames']>().mockResolvedValue([])
    const launchPackage = vi.fn<NativeApkInstaller['launchPackage']>().mockResolvedValue(true)

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-1',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk?sig=abc',
            sha256: APK_SHA256,
            byteLength: APK_BYTES.byteLength,
            contentType: 'application/vnd.android.package-archive',
            expiresAt: '2026-12-20T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response(APK_BYTES, { status: 200 }))

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: {
        isSupported: () => true,
        installApk,
        queryAzcadeGames,
        launchPackage,
      },
      now: () => new Date('2026-12-19T12:00:00Z'),
    })

    const tracked = await installer.downloadAndInstall({
      slug: 'comet-courier',
      packageName: 'com.azcade.cometcourier',
      publishedRevisionId: 'rev-1',
      onStage: (stage) => stages.push(stage),
    })

    expect(stages).toEqual(['downloading', 'verifying', 'installing', 'installed'])
    expect(installApk).toHaveBeenCalledTimes(1)
    expect(tracked).toEqual({
      gameId: 'comet-courier',
      packageName: 'com.azcade.cometcourier',
      publishedRevisionId: 'rev-1',
      sha256: APK_SHA256,
      byteLength: APK_BYTES.byteLength,
      installedAt: '2026-12-19T12:00:00.000Z',
    })
    expect(await installer.getTrackedInstalls()).toEqual([tracked])
    expect(await installer.isGameInstalled('comet-courier', 'com.azcade.cometcourier')).toBe(true)
    expect(JSON.parse(storage.dump()[INSTALLED_GAMES_STORAGE_KEY])).toHaveLength(1)
  })

  it('fails closed on SHA-256 mismatch and never invokes installApk', async () => {
    const storage = createMemoryStorage()
    const installApk = vi.fn<NativeApkInstaller['installApk']>()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-1',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
            sha256: WRONG_SHA256,
            byteLength: APK_BYTES.byteLength,
            contentType: 'application/vnd.android.package-archive',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(APK_BYTES, { status: 200 }))

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: {
        isSupported: () => true,
        installApk,
        queryAzcadeGames: async () => [],
        launchPackage: async () => false,
      },
    })

    await expect(installer.downloadAndInstall({ slug: 'comet-courier' })).rejects.toMatchObject({
      code: 'HASH_MISMATCH',
    })
    expect(installApk).not.toHaveBeenCalled()
    expect(await installer.getTrackedInstalls()).toEqual([])
  })

  it('fails closed on byteLength mismatch and never invokes installApk', async () => {
    const storage = createMemoryStorage()
    const installApk = vi.fn<NativeApkInstaller['installApk']>()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-1',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
            sha256: APK_SHA256,
            byteLength: APK_BYTES.byteLength + 10,
            contentType: 'application/vnd.android.package-archive',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(APK_BYTES, { status: 200 }))

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: {
        isSupported: () => true,
        installApk,
        queryAzcadeGames: async () => [],
        launchPackage: async () => false,
      },
    })

    await expect(installer.downloadAndInstall({ slug: 'comet-courier' })).rejects.toMatchObject({
      code: 'SIZE_MISMATCH',
    })
    expect(installApk).not.toHaveBeenCalled()
    expect(await installer.getTrackedInstalls()).toEqual([])
  })

  it('handles 409 CONFLICT stale revision cleanly and rejects oversized byteLength', async () => {
    const installApk = vi.fn<NativeApkInstaller['installApk']>()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'Published revision has changed' } }), {
          status: 409,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-2',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
            sha256: APK_SHA256,
            byteLength: MAX_APK_BYTE_LENGTH + 1,
            contentType: 'application/vnd.android.package-archive',
          }),
          { status: 200 },
        ),
      )

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      fetch: fetchMock,
      storage: createMemoryStorage(),
      nativeInstaller: {
        isSupported: () => true,
        installApk,
        queryAzcadeGames: async () => [],
        launchPackage: async () => false,
      },
    })

    await expect(installer.requestDownload('comet-courier', 'rev-old')).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(installer.requestDownload('comet-courier', 'rev-2')).rejects.toMatchObject({
      code: 'INVALID_DOWNLOAD',
    })
    expect(installApk).not.toHaveBeenCalled()
  })

  it.each<[PackageInstallerStatus, string]>([
    ['STATUS_PENDING_USER_ACTION', 'INSTALL_PENDING_USER_ACTION'],
    ['STATUS_FAILURE_ABORTED', 'INSTALL_ABORTED'],
    ['STATUS_FAILURE_STORAGE', 'INSTALL_STORAGE_ERROR'],
    ['STATUS_FAILURE_INVALID', 'INSTALL_INVALID_APK'],
    ['STATUS_FAILURE_CONFLICT', 'INSTALL_CONFLICT'],
    ['STATUS_FAILURE_INCOMPATIBLE', 'INSTALL_INCOMPATIBLE'],
    ['STATUS_FAILURE_BLOCKED', 'INSTALL_BLOCKED'],
    ['STATUS_FAILURE_TIMEOUT', 'INSTALL_TIMEOUT'],
    ['STATUS_FAILURE', 'INSTALL_FAILED'],
  ])('does not mark game installed when PackageInstaller returns %s', async (status, expectedCode) => {
    const storage = createMemoryStorage()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-1',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
            sha256: APK_SHA256,
            byteLength: APK_BYTES.byteLength,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(APK_BYTES, { status: 200 }))

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: {
        isSupported: () => true,
        installApk: async () => ({ status }),
        queryAzcadeGames: async () => [],
        launchPackage: async () => false,
      },
    })

    await expect(installer.downloadAndInstall({ slug: 'comet-courier' })).rejects.toMatchObject({
      code: expectedCode,
    })
    expect(await installer.getTrackedInstalls()).toEqual([])
  })

  describe('native install failure copy', () => {
    const RAW = 'INSTALL_FAILED_X: /data/app/vmdl42.tmp/base.apk com.azcade.cometcourier'
    const GENERIC = 'Could not install this game. Try again.'

    /** Runs the real native wrapper, as on a device, with only the native module faked. */
    async function installError(route: 'installApkFromUrl' | 'installApk', native: () => Promise<unknown>) {
      const resolution = {
        gameId: 'comet-courier',
        publishedRevisionId: 'rev-1',
        downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
        sha256: APK_SHA256,
        byteLength: APK_BYTES.byteLength,
      }
      const installer = createApkInstaller({
        apiBaseUrl: API_BASE,
        fetch: vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(new Response(JSON.stringify(resolution), { status: 200 }))
          .mockResolvedValueOnce(new Response(APK_BYTES, { status: 200 })),
        storage: createMemoryStorage(),
        nativeInstaller: createNativeApkInstaller({
          installApk: vi.fn(),
          queryAzcadeGames: async () => [],
          launchPackage: async () => false,
          [route]: native,
        }),
      })
      return installer.downloadAndInstall({ slug: 'comet-courier' }).then(
        () => {
          throw new Error('Expected the install to fail')
        },
        (error: unknown) => error as ApkInstallerError,
      )
    }

    const statuses: [string, string, string][] = [
      [
        'STATUS_PENDING_USER_ACTION',
        'INSTALL_PENDING_USER_ACTION',
        'Confirm the Android install prompt to finish installing.',
      ],
      ['STATUS_FAILURE_ABORTED', 'INSTALL_ABORTED', 'Install was cancelled.'],
      ['STATUS_FAILURE_STORAGE', 'INSTALL_STORAGE_ERROR', 'Not enough storage to install this game.'],
      ['STATUS_FAILURE_INVALID', 'INSTALL_INVALID_APK', 'This game file is not valid.'],
      ['STATUS_FAILURE_CONFLICT', 'INSTALL_CONFLICT', 'This game conflicts with an app already on this phone.'],
      ['STATUS_FAILURE_INCOMPATIBLE', 'INSTALL_INCOMPATIBLE', 'This game is not compatible with this phone.'],
      ['STATUS_FAILURE_BLOCKED', 'INSTALL_BLOCKED', 'This install was blocked on this phone.'],
      ['STATUS_FAILURE_TIMEOUT', 'INSTALL_TIMEOUT', 'The install took too long. Try again.'],
      ['STATUS_FAILURE', 'INSTALL_FAILED', GENERIC],
    ]

    for (const route of ['installApkFromUrl', 'installApk'] as const) {
      it.each(statuses)(`${route}: %s shows fixed copy and keeps the raw text as cause`, async (status, code, copy) => {
        const error = await installError(route, async () => ({ status, message: RAW }))
        expect(error).toMatchObject({ code, message: copy, cause: RAW })
      })

      it.each([
        ['unknown', { status: 'STATUS_FAILURE_SOMETHING_NEW', message: RAW }],
        ['missing', { message: RAW }],
        ['non-string', { status: 4, message: RAW }],
        ['absent payload', null],
      ])(`${route}: %s status shows the generic sentence`, async (_name, payload) => {
        const error = await installError(route, async () => payload)
        expect(error).toMatchObject({ code: 'INSTALL_FAILED', message: GENERIC })
      })

      it.each([
        ['INSTALL_FAILED', 'INSTALL_FAILED', GENERIC],
        ['DOWNLOAD_FAILED', 'DOWNLOAD_FAILED', 'Could not download this game. Try again.'],
        ['EUNSPECIFIED', 'INSTALL_FAILED', GENERIC],
      ])(`${route}: native rejection %s hides the exception text`, async (nativeCode, code, copy) => {
        const raw = Object.assign(new Error(RAW), { code: nativeCode })
        const error = await installError(route, () => Promise.reject(raw))
        expect(error).toMatchObject({ code, message: copy, cause: { message: RAW, cause: raw } })
      })

      it.each(['HASH_MISMATCH', 'INSTALL_PERMISSION_REQUIRED'])(
        `${route}: native rejection %s is unchanged`,
        async (code) => {
          const raw = Object.assign(new Error('Fixed app message.'), { code })
          const error = await installError(route, () => Promise.reject(raw))
          expect(error).toMatchObject({ code, message: 'Fixed app message.', cause: raw })
        },
      )
    }
  })

  it('opens a known Lobby-tracked non-SDK package even when scoped SDK discovery is empty', async () => {
    const storage = createMemoryStorage()
    await storage.setItem(
      INSTALLED_GAMES_STORAGE_KEY,
      JSON.stringify([
        {
          gameId: 'known-game',
          packageName: 'com.example.knowngame',
          publishedRevisionId: 'rev-1',
          sha256: APK_SHA256,
          byteLength: APK_BYTES.byteLength,
          installedAt: '2026-12-19T12:00:00.000Z',
        },
      ]),
    )
    const launchPackage = vi.fn().mockResolvedValue(true)
    const queryAzcadeGames = vi.fn().mockResolvedValue([])
    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      storage,
      nativeInstaller: createNativeApkInstaller({
        installApk: vi.fn(),
        queryAzcadeGames,
        launchPackage,
      }),
    })
    const games = await installer.queryAzcadeGames()
    expect(games).toHaveLength(1)
    expect(games[0]?.packageName).toBe('com.example.knowngame')
    expect(await installer.launchGame(games[0]!.packageName!)).toBe(true)
    expect(launchPackage).toHaveBeenCalledExactlyOnceWith('com.example.knowngame')
    expect(queryAzcadeGames).toHaveBeenCalledExactlyOnceWith(AZCADE_GAME_INTENT_ACTION)
  })

  it('merges com.azcade.GAME intent queries with Lobby-tracked PackageInstaller installs', async () => {
    const storage = createMemoryStorage()
    await storage.setItem(
      INSTALLED_GAMES_STORAGE_KEY,
      JSON.stringify([
        {
          gameId: 'comet-courier',
          packageName: 'com.azcade.cometcourier',
          publishedRevisionId: 'rev-1',
          sha256: APK_SHA256,
          byteLength: APK_BYTES.byteLength,
          installedAt: '2026-12-19T12:00:00.000Z',
        },
        {
          gameId: 'ember-run',
          packageName: 'com.azcade.emberrun',
          publishedRevisionId: 'rev-1',
          sha256: APK_SHA256,
          byteLength: APK_BYTES.byteLength,
          installedAt: '2026-12-19T12:05:00.000Z',
        },
      ]),
    )

    const nativeQuery = vi.fn().mockResolvedValue([
      { packageName: 'com.azcade.cometcourier', name: 'Comet Courier' },
      { packageName: 'com.azcade.orbit', name: 'Orbit Hop' },
    ])
    const native = createNativeApkInstaller({
      installApk: vi.fn(),
      queryAzcadeGames: nativeQuery,
      launchPackage: vi.fn().mockResolvedValue(true),
    })

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      storage,
      nativeInstaller: native,
    })

    const discovered = await installer.queryAzcadeGames()
    expect(nativeQuery).toHaveBeenCalledWith(AZCADE_GAME_INTENT_ACTION)
    expect(discovered).toEqual([
      {
        gameId: 'comet-courier',
        packageName: 'com.azcade.cometcourier',
        name: 'Comet Courier',
        publishedRevisionId: 'rev-1',
        source: 'both',
      },
      {
        gameId: 'ember-run',
        packageName: 'com.azcade.emberrun',
        publishedRevisionId: 'rev-1',
        source: 'packageInstaller',
      },
      {
        packageName: 'com.azcade.orbit',
        name: 'Orbit Hop',
        source: 'intentQuery',
      },
    ])
  })

  it('fails honestly on unsupported runtime without crashing', async () => {
    const native = createNativeApkInstaller(undefined)
    expect(native.isSupported()).toBe(false)
    expect(await native.queryAzcadeGames()).toEqual([])
    expect(await native.launchPackage('com.azcade.cometcourier')).toBe(false)
    await expect(
      native.installApk({
        gameId: 'comet-courier',
        bytes: APK_BYTES,
        sha256: APK_SHA256,
        byteLength: APK_BYTES.byteLength,
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_RUNTIME' })
  })

  it('wires GameRoute and Library to show Install -> Open game after PackageInstaller STATUS_SUCCESS', async () => {
    vi.stubGlobal('fetch', publicCatalogFetch)
    const storage = createMemoryStorage()
    const game = makeCatalogGame('comet-courier', 'Comet Courier')
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url)
      if (target.endsWith('/v1/catalog/games/comet-courier/downloads') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-1',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
            sha256: APK_SHA256,
            byteLength: APK_BYTES.byteLength,
            contentType: 'application/vnd.android.package-archive',
          }),
          { status: 200 },
        )
      }
      if (target === 'https://r2.azcade.invalid/apks/comet-courier.apk') {
        return new Response(APK_BYTES, { status: 200 })
      }
      if (target.endsWith('/v1/catalog/games/comet-courier')) {
        return new Response(JSON.stringify(game), { status: 200 })
      }
      if (target.endsWith('/v1/catalog/games')) {
        return new Response(JSON.stringify([game]), { status: 200 })
      }
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 })
    })

    const installer = createApkInstaller({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: {
        isSupported: () => true,
        installApk: async () => ({ status: 'STATUS_SUCCESS', packageName: 'com.azcade.cometcourier' }),
        queryAzcadeGames: async () => [],
        launchPackage: async () => true,
      },
    })
    setApkInstaller(installer)
    setClient(authenticatedApi(fetchMock))

    const cache = new QueryClient()
    const gameScreen = await render(createElement(QueryClientProvider, { client: cache }, createElement(GameRoute)))

    setAuthToken('signed-in-fixture')
    const installBtn = await gameScreen.findByText('Install')
    await fireEvent.press(installBtn)
    expect(await gameScreen.findByRole('button', { name: 'Open game' })).toBeTruthy()

    const libScreen = await render(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Library)),
    )
    expect(await libScreen.findByText('Comet Courier')).toBeTruthy()
    expect(libScreen.getByText('Open')).toBeTruthy()
  })

  it('streams APK via native installApkFromUrl when supported and propagates SIZE_MISMATCH / HASH_MISMATCH', async () => {
    const storage = createMemoryStorage()
    const stages: InstallStage[] = []
    const nativeInstallFromUrl = vi
      .fn()
      .mockResolvedValueOnce({
        sessionId: 7,
        packageName: 'com.azcade.cometcourier',
        status: 'STATUS_SUCCESS',
      })
      .mockRejectedValueOnce(
        Object.assign(new Error('Downloaded APK failed SHA-256 verification.'), { code: 'HASH_MISMATCH' }),
      )
      .mockRejectedValueOnce(Object.assign(new Error('Downloaded APK size mismatch.'), { code: 'SIZE_MISMATCH' }))

    const native = createNativeApkInstaller({
      canRequestPackageInstalls: vi.fn().mockResolvedValue(true),
      openInstallPermissionSettings: vi.fn().mockResolvedValue(true),
      installApkFromUrl: nativeInstallFromUrl,
      installApk: vi.fn(),
      queryAzcadeGames: vi.fn().mockResolvedValue([]),
      launchPackage: vi.fn().mockResolvedValue(true),
    })

    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          gameId: 'comet-courier',
          publishedRevisionId: 'rev-1',
          downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
          sha256: APK_SHA256,
          byteLength: APK_BYTES.byteLength,
          contentType: 'application/vnd.android.package-archive',
        }),
        { status: 200 },
      )
    })

    const installer = createApkInstaller({
      apiBaseUrl: API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: native,
      now: () => new Date('2026-12-20T12:00:00Z'),
    })

    const tracked = await installer.downloadAndInstall({
      slug: 'comet-courier',
      packageName: 'com.azcade.cometcourier',
      publishedRevisionId: 'rev-1',
      onStage: (stage) => stages.push(stage),
    })

    expect(stages).toEqual(['downloading', 'installed'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(nativeInstallFromUrl).toHaveBeenCalledWith({
      installId: expect.any(String),
      gameId: 'comet-courier',
      packageName: 'com.azcade.cometcourier',
      downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
      sha256: APK_SHA256,
      byteLength: APK_BYTES.byteLength,
    })
    expect(tracked.packageName).toBe('com.azcade.cometcourier')

    await expect(installer.downloadAndInstall({ slug: 'comet-courier' })).rejects.toMatchObject({
      code: 'HASH_MISMATCH',
    })
    await expect(installer.downloadAndInstall({ slug: 'comet-courier' })).rejects.toMatchObject({
      code: 'SIZE_MISMATCH',
    })
  })

  it('shows InstallPermissionSheet when permission is missing, opens Settings, and resumes install after enabling', async () => {
    vi.stubGlobal('fetch', publicCatalogFetch)
    const storage = createMemoryStorage()
    const game = makeCatalogGame('comet-courier', 'Comet Courier')
    let permissionGranted = false
    const openSettings = vi.fn(async () => {
      permissionGranted = true
      return true
    })
    const installFromUrl = vi.fn().mockResolvedValue({
      sessionId: 99,
      packageName: 'com.azcade.cometcourier',
      status: 'STATUS_SUCCESS',
    })

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url)
      if (target.endsWith('/v1/catalog/games/comet-courier/downloads') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            gameId: 'comet-courier',
            publishedRevisionId: 'rev-1',
            downloadUrl: 'https://r2.azcade.invalid/apks/comet-courier.apk',
            sha256: APK_SHA256,
            byteLength: APK_BYTES.byteLength,
            contentType: 'application/vnd.android.package-archive',
          }),
          { status: 200 },
        )
      }
      if (target.endsWith('/v1/catalog/games/comet-courier')) {
        return new Response(JSON.stringify(game), { status: 200 })
      }
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 })
    })

    const installer = createApkInstaller({
      apiBaseUrl: DEFAULT_API_BASE,
      fetch: fetchMock,
      storage,
      nativeInstaller: {
        isSupported: () => true,
        canRequestPackageInstalls: async () => permissionGranted,
        openInstallPermissionSettings: openSettings,
        installApkFromUrl: installFromUrl,
        installApk: vi.fn(),
        queryAzcadeGames: async () => [],
        launchPackage: async () => true,
      },
    })
    setApkInstaller(installer)
    setClient(authenticatedApi(fetchMock))

    const cache = new QueryClient()
    const gameScreen = await render(createElement(QueryClientProvider, { client: cache }, createElement(GameRoute)))

    setAuthToken('signed-in-fixture')
    const installBtn = await gameScreen.findByText('Install')
    await fireEvent.press(installBtn)

    expect(await gameScreen.findByText('Allow app installs')).toBeTruthy()
    expect(installFromUrl).not.toHaveBeenCalled()

    await fireEvent.press(gameScreen.getByText('Open Settings'))
    expect(openSettings).toHaveBeenCalledTimes(1)

    await fireEvent.press(gameScreen.getByText('I enabled it, continue'))
    expect(await gameScreen.findByRole('button', { name: 'Open game' })).toBeTruthy()
    expect(installFromUrl).toHaveBeenCalledTimes(1)
  })
})

it('keeps only successful recent packages, ordered, de-duplicated and intersected with current installs', async () => {
  const storage = createMemoryStorage()
  let packages = ['one', 'two', 'three', 'four', 'five'].map((name) => 'com.example.' + name)
  const create = () =>
    createApkInstaller({
      storage,
      nativeInstaller: {
        isSupported: () => true,
        installApk: vi.fn(),
        queryAzcadeGames: async () => packages.map((packageName) => ({ packageName, name: packageName })),
        launchPackage: async (name) => name !== 'com.example.five',
      },
    })
  const installer = create()
  for (const name of [...packages, packages[1]]) await installer.launchGame(name)
  const recent = async () =>
    (await create().queryAzcadeGames()).filter((entry) => entry.recentlyPlayed).map((entry) => entry.packageName)
  expect(await recent()).toEqual([packages[1], packages[3], packages[2]])
  packages = packages.filter((name) => name !== 'com.example.four')
  expect(await recent()).toEqual([packages[1], packages[2]])
  storage.setItem = vi.fn().mockRejectedValue(new Error('storage unavailable'))
  expect(await installer.launchGame(packages[0])).toBe(true)
})
