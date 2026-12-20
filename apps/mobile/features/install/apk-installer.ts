import AsyncStorage from '@react-native-async-storage/async-storage'
import { getApiBaseUrl } from '@/features/data/client'
import {
  createStage1CatalogClient,
  isStage1CatalogError,
  MAX_APK_BYTE_LENGTH,
  type CatalogDownloadResolution,
} from '@/features/data/stage1-catalog'
import {
  ApkInstallerError,
  AZCADE_GAME_INTENT_ACTION,
  createNativeApkInstaller,
  isApkInstallerError,
  type ApkInstallerErrorCode,
  type AzcadeGameEntry,
  type NativeApkInstaller,
  type PackageInstallerCallbackEvent,
  type PackageInstallerStatus,
} from './native-installer'

export {
  ApkInstallerError,
  AZCADE_GAME_INTENT_ACTION,
  isApkInstallerError,
  MAX_APK_BYTE_LENGTH,
  type ApkInstallerErrorCode,
  type AzcadeGameEntry,
  type NativeApkInstaller,
  type PackageInstallerCallbackEvent,
  type PackageInstallerStatus,
}

export const INSTALLED_GAMES_STORAGE_KEY = 'azcade.installedGames.v1'

export type InstallStage =
  'idle' | 'permissionRequired' | 'downloading' | 'verifying' | 'installing' | 'installed' | 'error'

export interface TrackedInstalledGame {
  gameId: string
  packageName?: string
  publishedRevisionId: string
  sha256: string
  byteLength: number
  installedAt: string
}

export interface DiscoveredAzcadeGame {
  gameId?: string
  packageName?: string
  name?: string
  publishedRevisionId?: string
  source: 'packageInstaller' | 'intentQuery' | 'both'
}

export interface InstallStorage {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}

export type Sha256Hasher = (bytes: Uint8Array) => Promise<string>

export interface ApkInstallerOptions {
  apiBaseUrl?: string
  fetch?: typeof fetch
  nativeInstaller?: NativeApkInstaller
  storage?: InstallStorage
  hasher?: Sha256Hasher
  now?: () => Date
}

export interface DownloadAndInstallInput {
  slug: string
  packageName?: string
  publishedRevisionId?: string
  onStage?: (stage: InstallStage) => void
}

export interface ApkInstaller {
  canRequestPackageInstalls(): Promise<boolean>
  openInstallPermissionSettings(): Promise<boolean>
  requestDownload(slug: string, publishedRevisionId?: string): Promise<CatalogDownloadResolution>
  downloadAndInstall(input: DownloadAndInstallInput): Promise<TrackedInstalledGame>
  getTrackedInstalls(): Promise<TrackedInstalledGame[]>
  queryAzcadeGames(): Promise<DiscoveredAzcadeGame[]>
  isGameInstalled(slug: string, packageName?: string): Promise<boolean>
  launchGame(packageName: string): Promise<boolean>
}

const SHA256_RE = /^[0-9a-f]{64}$/
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

export async function defaultSha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (subtle && typeof subtle.digest === 'function') {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const digest = await subtle.digest('SHA-256', copy.buffer)
    return bytesToHex(new Uint8Array(digest))
  }
  const quickCrypto = await import('react-native-quick-crypto')
  return quickCrypto.createHash('sha256').update(bytes).digest('hex').toLowerCase()
}

function validateDownloadUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new ApkInstallerError('INVALID_DOWNLOAD', 'Download URL is invalid.')
  }
  const ok = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname))
  if (!ok || parsed.username || parsed.password) {
    throw new ApkInstallerError('INVALID_DOWNLOAD', 'Download URL must use HTTPS or localhost.')
  }
  return raw
}

export async function verifyApkSha256(
  bytes: Uint8Array,
  expectedSha256: string,
  expectedByteLength: number,
  hasher: Sha256Hasher = defaultSha256Hex,
): Promise<{ sha256: string; byteLength: number }> {
  if (!SHA256_RE.test(expectedSha256)) {
    throw new ApkInstallerError('INVALID_DOWNLOAD', 'Expected SHA-256 digest is invalid.')
  }
  if (
    !Number.isSafeInteger(expectedByteLength) ||
    expectedByteLength <= 0 ||
    expectedByteLength > MAX_APK_BYTE_LENGTH
  ) {
    throw new ApkInstallerError('INVALID_DOWNLOAD', 'Expected APK size is out of bounds.')
  }
  if (bytes.byteLength !== expectedByteLength) {
    throw new ApkInstallerError(
      'SIZE_MISMATCH',
      `Downloaded APK size (${bytes.byteLength} bytes) does not match expected size (${expectedByteLength} bytes).`,
    )
  }
  const actualSha256 = (await hasher(bytes)).trim().toLowerCase()
  if (!SHA256_RE.test(actualSha256) || actualSha256 !== expectedSha256) {
    throw new ApkInstallerError('HASH_MISMATCH', 'Downloaded APK failed SHA-256 verification.')
  }
  return { sha256: actualSha256, byteLength: bytes.byteLength }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTrackedRecord(value: unknown): TrackedInstalledGame | null {
  if (!isRecord(value)) return null
  if (
    typeof value.gameId !== 'string' ||
    !value.gameId.trim() ||
    typeof value.publishedRevisionId !== 'string' ||
    !value.publishedRevisionId.trim() ||
    typeof value.sha256 !== 'string' ||
    !SHA256_RE.test(value.sha256) ||
    typeof value.byteLength !== 'number' ||
    !Number.isSafeInteger(value.byteLength) ||
    value.byteLength <= 0 ||
    typeof value.installedAt !== 'string' ||
    !value.installedAt.trim()
  ) {
    return null
  }
  const record: TrackedInstalledGame = {
    gameId: value.gameId,
    publishedRevisionId: value.publishedRevisionId,
    sha256: value.sha256,
    byteLength: value.byteLength,
    installedAt: value.installedAt,
  }
  if (typeof value.packageName === 'string' && value.packageName.trim()) {
    record.packageName = value.packageName.trim()
  }
  return record
}

function mapPackageInstallerFailure(event: PackageInstallerCallbackEvent): ApkInstallerError {
  switch (event.status) {
    case 'STATUS_PENDING_USER_ACTION':
      return new ApkInstallerError(
        'INSTALL_PENDING_USER_ACTION',
        event.message ?? 'Confirm the Android install prompt to finish installing.',
      )
    case 'STATUS_FAILURE_ABORTED':
      return new ApkInstallerError('INSTALL_ABORTED', event.message ?? 'Install was cancelled.')
    case 'STATUS_FAILURE_STORAGE':
      return new ApkInstallerError('INSTALL_STORAGE_ERROR', event.message ?? 'Not enough storage to install this APK.')
    case 'STATUS_FAILURE_INVALID':
      return new ApkInstallerError('INSTALL_INVALID_APK', event.message ?? 'The APK package is invalid.')
    default:
      return new ApkInstallerError('INSTALL_FAILED', event.message ?? 'Android could not install this APK.')
  }
}

export function createApkInstaller(options: ApkInstallerOptions = {}): ApkInstaller {
  const fetchFn = options.fetch ?? globalThis.fetch
  const nativeInstaller = options.nativeInstaller ?? createNativeApkInstaller()
  const storage = options.storage ?? AsyncStorage
  const hasher = options.hasher ?? defaultSha256Hex
  const now = options.now ?? (() => new Date())
  const resolveBaseUrl = () => options.apiBaseUrl ?? getApiBaseUrl()

  async function readTracked(): Promise<TrackedInstalledGame[]> {
    try {
      const raw = await storage.getItem(INSTALLED_GAMES_STORAGE_KEY)
      if (!raw) return []
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.map(parseTrackedRecord).filter((item): item is TrackedInstalledGame => item !== null)
    } catch {
      return []
    }
  }

  async function saveTracked(record: TrackedInstalledGame): Promise<void> {
    const existing = await readTracked()
    const next = existing.filter((item) => {
      if (item.gameId === record.gameId) return false
      if (record.packageName && item.packageName === record.packageName) return false
      return true
    })
    next.push(record)
    await storage.setItem(INSTALLED_GAMES_STORAGE_KEY, JSON.stringify(next))
  }

  async function requestDownload(slug: string, publishedRevisionId?: string): Promise<CatalogDownloadResolution> {
    const catalogClient = createStage1CatalogClient({
      baseUrl: resolveBaseUrl(),
      fetch: fetchFn,
      enabled: true,
    })
    try {
      const resolution = await catalogClient.resolveDownload(slug, publishedRevisionId)
      validateDownloadUrl(resolution.downloadUrl)
      if (!SHA256_RE.test(resolution.sha256)) {
        throw new ApkInstallerError('INVALID_DOWNLOAD', 'Download SHA-256 digest is invalid.')
      }
      if (
        !Number.isSafeInteger(resolution.byteLength) ||
        resolution.byteLength <= 0 ||
        resolution.byteLength > MAX_APK_BYTE_LENGTH
      ) {
        throw new ApkInstallerError('INVALID_DOWNLOAD', 'Download APK size exceeds allowed limit.')
      }
      return resolution
    } catch (error) {
      if (isApkInstallerError(error)) throw error
      if (isStage1CatalogError(error)) {
        if (error.code === 'CONFLICT') {
          throw new ApkInstallerError(
            'CONFLICT',
            'A newer version of this game is available. Refresh and try again.',
            error,
          )
        }
        if (error.code === 'INVALID_RESPONSE' || error.code === 'BAD_REQUEST') {
          throw new ApkInstallerError('INVALID_DOWNLOAD', error.message, error)
        }
        throw new ApkInstallerError('DOWNLOAD_FAILED', error.message, error)
      }
      throw new ApkInstallerError('DOWNLOAD_FAILED', 'Could not resolve APK download.', error)
    }
  }

  async function canRequestPackageInstalls(): Promise<boolean> {
    if (!nativeInstaller.isSupported()) return false
    if (typeof nativeInstaller.canRequestPackageInstalls !== 'function') return true
    return nativeInstaller.canRequestPackageInstalls()
  }

  async function openInstallPermissionSettings(): Promise<boolean> {
    if (typeof nativeInstaller.openInstallPermissionSettings !== 'function') return false
    return nativeInstaller.openInstallPermissionSettings()
  }

  async function downloadAndInstall(input: DownloadAndInstallInput): Promise<TrackedInstalledGame> {
    const notify = (stage: InstallStage) => {
      input.onStage?.(stage)
    }

    try {
      if (nativeInstaller.isSupported() && typeof nativeInstaller.canRequestPackageInstalls === 'function') {
        const allowed = await nativeInstaller.canRequestPackageInstalls()
        if (!allowed) {
          notify('permissionRequired')
          throw new ApkInstallerError(
            'INSTALL_PERMISSION_REQUIRED',
            'Allow AZCADE to install apps in Android Settings to continue.',
          )
        }
      }

      notify('downloading')
      const resolution = await requestDownload(input.slug, input.publishedRevisionId)

      let callback: PackageInstallerCallbackEvent
      if (typeof nativeInstaller.installApkFromUrl === 'function') {
        callback = await nativeInstaller.installApkFromUrl({
          gameId: input.slug,
          packageName: input.packageName,
          downloadUrl: resolution.downloadUrl,
          sha256: resolution.sha256,
          byteLength: resolution.byteLength,
        })
      } else {
        let response: Response
        try {
          response = await fetchFn(resolution.downloadUrl, {
            method: 'GET',
            credentials: 'omit',
            cache: 'no-store',
          })
        } catch (error) {
          throw new ApkInstallerError('DOWNLOAD_FAILED', 'Could not download APK from storage.', error)
        }
        if (!response.ok) {
          throw new ApkInstallerError('DOWNLOAD_FAILED', `APK download failed (${response.status}).`)
        }

        let bytes: Uint8Array
        try {
          bytes = new Uint8Array(await response.arrayBuffer())
        } catch (error) {
          throw new ApkInstallerError('DOWNLOAD_FAILED', 'Could not read downloaded APK bytes.', error)
        }

        notify('verifying')
        await verifyApkSha256(bytes, resolution.sha256, resolution.byteLength, hasher)

        notify('installing')
        callback = await nativeInstaller.installApk({
          gameId: input.slug,
          packageName: input.packageName,
          bytes,
          sha256: resolution.sha256,
          byteLength: resolution.byteLength,
        })
      }

      if (callback.status !== 'STATUS_SUCCESS') {
        throw mapPackageInstallerFailure(callback)
      }

      const tracked: TrackedInstalledGame = {
        gameId: input.slug,
        ...((callback.packageName ?? input.packageName)
          ? { packageName: callback.packageName ?? input.packageName }
          : {}),
        publishedRevisionId: resolution.publishedRevisionId,
        sha256: resolution.sha256,
        byteLength: resolution.byteLength,
        installedAt: now().toISOString(),
      }
      await saveTracked(tracked)
      notify('installed')
      return tracked
    } catch (error) {
      if (isApkInstallerError(error) && error.code === 'INSTALL_PERMISSION_REQUIRED') {
        notify('permissionRequired')
        throw error
      }
      notify('error')
      if (isApkInstallerError(error)) throw error
      throw new ApkInstallerError('INSTALL_FAILED', 'Could not install APK.', error)
    }
  }

  async function queryAzcadeGames(): Promise<DiscoveredAzcadeGame[]> {
    const [trackedList, queriedList] = await Promise.all([readTracked(), nativeInstaller.queryAzcadeGames()])
    const byPackage = new Map<string, DiscoveredAzcadeGame>()
    const result: DiscoveredAzcadeGame[] = []

    for (const tracked of trackedList) {
      const entry: DiscoveredAzcadeGame = {
        gameId: tracked.gameId,
        ...(tracked.packageName ? { packageName: tracked.packageName } : {}),
        publishedRevisionId: tracked.publishedRevisionId,
        source: 'packageInstaller',
      }
      if (tracked.packageName) {
        byPackage.set(tracked.packageName, entry)
      }
      result.push(entry)
    }

    for (const queried of queriedList) {
      const existing = byPackage.get(queried.packageName)
      if (existing) {
        existing.name = queried.name
        existing.source = 'both'
      } else {
        const entry: DiscoveredAzcadeGame = {
          packageName: queried.packageName,
          name: queried.name,
          source: 'intentQuery',
        }
        byPackage.set(queried.packageName, entry)
        result.push(entry)
      }
    }

    return result
  }

  async function isGameInstalled(slug: string, packageName?: string): Promise<boolean> {
    const games = await queryAzcadeGames()
    return games.some(
      (game) =>
        (game.gameId !== undefined && game.gameId === slug) ||
        (packageName !== undefined && game.packageName === packageName),
    )
  }

  return {
    canRequestPackageInstalls,
    openInstallPermissionSettings,
    requestDownload,
    downloadAndInstall,
    getTrackedInstalls: readTracked,
    queryAzcadeGames,
    isGameInstalled,
    launchGame: (packageName) => nativeInstaller.launchPackage(packageName),
  }
}

let installerInstance: ApkInstaller | undefined

export function getApkInstaller(): ApkInstaller {
  installerInstance ??= createApkInstaller()
  return installerInstance
}

/** Tests can swap the installer; pass undefined to restore the default installer. */
export function setApkInstaller(next: ApkInstaller | undefined): void {
  installerInstance = next
}
