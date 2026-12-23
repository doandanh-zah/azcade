import { describe, expect, it, vi } from 'vitest'
import { ApkInstallerError, createApkInstaller, type NativeApkInstaller } from './apk-installer'
const stamp = Date.parse('2026-12-20T00:00:00Z')
const record = (gameId: string) => ({
  gameId,
  packageName: `com.example.${gameId}`,
  publishedRevisionId: 'rev1',
  sha256: 'a'.repeat(64),
  byteLength: 8,
  installedAt: new Date(stamp).toISOString(),
})
function setup(nativeOverrides: Partial<NativeApkInstaller> = {}) {
  let records = JSON.stringify([record('one'), record('two')])
  const storage = {
    getItem: async () => records,
    setItem: async (_key: string, value: string) => {
      records = value
    },
  }
  const native: NativeApkInstaller = {
    isSupported: () => true,
    installApk: vi.fn(),
    queryAzcadeGames: async () => [],
    launchPackage: async () => true,
    ...nativeOverrides,
  }
  const installer = createApkInstaller({
    apiBaseUrl: 'https://example.invalid/api',
    storage,
    nativeInstaller: native,
    fetch: async () =>
      new Response(
        JSON.stringify({
          publishedRevisionId: 'rev2',
          downloadUrl: 'https://example.invalid/game.apk',
          sha256: 'a'.repeat(64),
          byteLength: 8,
        }),
      ),
    now: () => new Date(stamp + 5000),
  })
  return { installer, storage, native }
}
describe('trusted removal evidence', () => {
  it('removes exactly the confirmed removed record; invisible non-SDK titles survive', async () => {
    const { installer } = setup({
      getRemovedPackages: async () => [
        { packageName: 'com.example.one', removedAt: stamp + 1 },
        { packageName: 'unrelated', removedAt: stamp + 1 },
      ],
    })
    expect((await installer.queryAzcadeGames()).map((game) => game.gameId)).toEqual(['two'])
    expect((await installer.getTrackedInstalls()).map((game) => game.gameId)).toEqual(['two'])
  })
  it('preserves invisible packages without trusted removal evidence, including Android updates', async () => {
    const { installer } = setup({ getRemovedPackages: async () => [] })
    expect(await installer.queryAzcadeGames()).toHaveLength(2)
  })
  it('repairs classified no-target records without deleting history or treating generic errors as uninstall', async () => {
    const { installer, native } = setup({
      launchPackage: async () => {
        throw new Error('temporary service failure')
      },
    })
    await installer.launchGame('com.example.one')
    expect(await installer.queryAzcadeGames()).toHaveLength(2)
    native.launchPackage = async () => {
      throw new ApkInstallerError('LAUNCH_UNAVAILABLE', 'no target')
    }
    expect(await installer.launchGame('com.example.one')).toBe(false)
    expect((await installer.queryAzcadeGames()).map((game) => game.gameId)).toEqual(['two'])
    expect(await installer.getTrackedInstalls()).toHaveLength(2)
    native.queryAzcadeGames = async () => [{ packageName: 'com.example.one', name: 'One' }]
    expect(await installer.queryAzcadeGames()).toHaveLength(2)
  })
  it('keeps a fresh reinstall when old removal reconciliation completes later', async () => {
    let deliver!: (value: { packageName: string; removedAt: number }[]) => void
    const { installer } = setup({
      getRemovedPackages: () =>
        new Promise((resolve) => {
          deliver = resolve
        }),
      installApkFromUrl: async () => ({
        status: 'STATUS_SUCCESS',
        packageName: 'com.example.one',
        installedAt: stamp + 4000,
      }),
    })
    const pending = installer.queryAzcadeGames()
    await installer.downloadAndInstall({ slug: 'one', packageName: 'com.example.one' })
    deliver([{ packageName: 'com.example.one', removedAt: stamp + 1 }])
    expect(await pending).toHaveLength(2)
    expect((await installer.getTrackedInstalls()).find((row) => row.gameId === 'one')?.publishedRevisionId).toBe('rev2')
  })
  it('uses native callback time so an uninstall before delayed JS persistence is not lost', async () => {
    const { installer } = setup({
      getRemovedPackages: async () => [{ packageName: 'com.example.one', removedAt: stamp + 2000 }],
      installApkFromUrl: async () => ({
        status: 'STATUS_SUCCESS',
        packageName: 'com.example.one',
        installedAt: stamp + 1000,
      }),
    })
    await installer.downloadAndInstall({ slug: 'one', packageName: 'com.example.one' })
    expect((await installer.queryAzcadeGames()).map((game) => game.gameId)).toEqual(['two'])
  })
})

it('preserves the typed no-target classification across the native bridge only', async () => {
  const { createNativeApkInstaller } = await import('./native-installer')
  const bridge = {
    installApk: vi.fn(),
    queryAzcadeGames: async () => [],
    launchPackage: vi.fn().mockRejectedValue({ code: 'LAUNCH_UNAVAILABLE' }),
  }
  const native = createNativeApkInstaller(bridge)
  await expect(native.launchPackage('com.example.one')).rejects.toMatchObject({ code: 'LAUNCH_UNAVAILABLE' })
  bridge.launchPackage.mockRejectedValue(new Error('binder temporary'))
  expect(await native.launchPackage('com.example.one')).toBe(false)
})

it('does not acknowledge removal while a fresh native callback is waiting to be persisted', async () => {
  let complete!: (value: { status: 'STATUS_SUCCESS'; packageName: string; installedAt: number }) => void
  const acknowledge = vi.fn().mockResolvedValue(undefined)
  const { installer } = setup({
    getRemovedPackages: async () => [{ packageName: 'com.example.one', removedAt: stamp + 2000 }],
    acknowledgeRemovals: acknowledge,
    installApkFromUrl: () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  })
  const installing = installer.downloadAndInstall({ slug: 'one', packageName: 'com.example.one' })
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
  await installer.queryAzcadeGames()
  expect(acknowledge).not.toHaveBeenCalled()
  complete({ status: 'STATUS_SUCCESS', packageName: 'com.example.one', installedAt: stamp + 1000 })
  await installing
  expect((await installer.queryAzcadeGames()).map((game) => game.gameId)).toEqual(['two'])
  expect(acknowledge).toHaveBeenCalledOnce()
})
