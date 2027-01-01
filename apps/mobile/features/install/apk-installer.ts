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

const installChangeListeners = new Set<() => void>()
export function subscribeInstallChanges(listener: () => void): () => void {
  installChangeListeners.add(listener)
  return () => {
    installChangeListeners.delete(listener)
  }
}
function notifyInstallChanges() {
  for (const listener of installChangeListeners) listener()
}

const RECENT_PACKAGES_KEY = 'azcade.recentPackages.v1'
const RECENT_LIMIT = 3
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
  launchUnavailable?: boolean
}

export interface DiscoveredAzcadeGame {
  gameId?: string
  packageName?: string
  name?: string
  publishedRevisionId?: string
  recentlyPlayed?: boolean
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
  if (value.launchUnavailable === true) record.launchUnavailable = true
  return record
}

// Player copy for native install failures. Android documents EXTRA_STATUS_MESSAGE as raw debugging detail,
// so native text only travels in `cause`. Each status covers several causes, so a sentence must not guess one.
const INSTALL_FAILED_MESSAGE = 'Could not install this game. Try again.'
const NATIVE_FAILURE_MESSAGES: Partial<Record<ApkInstallerErrorCode, string>> = {
  DOWNLOAD_FAILED: 'Could not download this game. Try again.',
  INSTALL_PENDING_USER_ACTION: 'Confirm the Android install prompt to finish installing.',
  INSTALL_ABORTED: 'Install was cancelled.',
  INSTALL_STORAGE_ERROR: 'Not enough storage to install this game.',
  INSTALL_INVALID_APK: 'This game file is not valid.',
  INSTALL_CONFLICT: 'This game conflicts with an app already on this phone.',
  INSTALL_INCOMPATIBLE: 'This game is not compatible with this phone.',
  INSTALL_BLOCKED: 'This install was blocked on this phone.',
  INSTALL_TIMEOUT: 'The install took too long. Try again.',
  INSTALL_FAILED: INSTALL_FAILED_MESSAGE,
}

function installStatusCode(status: PackageInstallerStatus): ApkInstallerErrorCode {
  switch (status) {
    case 'STATUS_PENDING_USER_ACTION':
      return 'INSTALL_PENDING_USER_ACTION'
    case 'STATUS_FAILURE_ABORTED':
      return 'INSTALL_ABORTED'
    case 'STATUS_FAILURE_STORAGE':
      return 'INSTALL_STORAGE_ERROR'
    case 'STATUS_FAILURE_INVALID':
      return 'INSTALL_INVALID_APK'
    case 'STATUS_FAILURE_CONFLICT':
      return 'INSTALL_CONFLICT'
    case 'STATUS_FAILURE_INCOMPATIBLE':
      return 'INSTALL_INCOMPATIBLE'
    case 'STATUS_FAILURE_BLOCKED':
      return 'INSTALL_BLOCKED'
    case 'STATUS_FAILURE_TIMEOUT':
      return 'INSTALL_TIMEOUT'
    default:
      return 'INSTALL_FAILED'
  }
}

function mapPackageInstallerFailure(event: PackageInstallerCallbackEvent): ApkInstallerError {
  const code = installStatusCode(event.status)
  return new ApkInstallerError(code, NATIVE_FAILURE_MESSAGES[code] ?? INSTALL_FAILED_MESSAGE, event.message)
}

/** Native rejections can carry exception text. Codes without an entry keep their existing fixed message. */
function rethrowNativeRejection(error: unknown): never {
  const message = isApkInstallerError(error) ? NATIVE_FAILURE_MESSAGES[error.code] : undefined
  if (isApkInstallerError(error) && message) throw new ApkInstallerError(error.code, message, error)
  throw error
}

export function createApkInstaller(options: ApkInstallerOptions = {}): ApkInstaller {
  const fetchFn = options.fetch ?? globalThis.fetch
  const nativeInstaller = options.nativeInstaller ?? createNativeApkInstaller()
  const storage = options.storage ?? AsyncStorage
  const hasher = options.hasher ?? defaultSha256Hex
  const now = options.now ?? (() => new Date())
  const resolveBaseUrl = () => options.apiBaseUrl ?? getApiBaseUrl()

  // Device-only ordering. Never use launch history to infer installation or ownership.
  async function recentPackages(): Promise<string[]> {
    const raw = await storage.getItem(RECENT_PACKAGES_KEY)
    if (!raw) return []
    const packages: unknown = JSON.parse(raw)
    return Array.isArray(packages)
      ? packages.filter((entry): entry is string => typeof entry === 'string').slice(0, RECENT_LIMIT)
      : []
  }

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

  let writes: Promise<unknown> = Promise.resolve()
  let version = 0
  let installsInFlight = 0
  function mutate<T>(operation: () => Promise<T>): Promise<T> {
    const next = writes.then(operation)
    writes = next.catch(() => undefined)
    return next
  }
  async function saveTracked(record: TrackedInstalledGame): Promise<void> {
    await mutate(async () => {
      const existing = await readTracked()
      const next = existing.filter((item) => {
        if (item.gameId === record.gameId) return false
        if (record.packageName && item.packageName === record.packageName) return false
        return true
      })
      next.push(record)
      await storage.setItem(INSTALLED_GAMES_STORAGE_KEY, JSON.stringify(next))
      version++
    })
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
    installsInFlight++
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
        callback = await nativeInstaller
          .installApkFromUrl({
            gameId: input.slug,
            packageName: input.packageName,
            downloadUrl: resolution.downloadUrl,
            sha256: resolution.sha256,
            byteLength: resolution.byteLength,
            onStage: (stage) => notify(stage === 'verify' ? 'verifying' : 'installing'),
          })
          .catch(rethrowNativeRejection)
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
        callback = await nativeInstaller
          .installApk({
            gameId: input.slug,
            packageName: input.packageName,
            bytes,
            sha256: resolution.sha256,
            byteLength: resolution.byteLength,
          })
          .catch(rethrowNativeRejection)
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
        installedAt: callback.installedAt ? new Date(callback.installedAt).toISOString() : now().toISOString(),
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
      throw new ApkInstallerError('INSTALL_FAILED', INSTALL_FAILED_MESSAGE, error)
    } finally {
      installsInFlight--
      notifyInstallChanges()
    }
  }

  async function queryAzcadeGames(): Promise<DiscoveredAzcadeGame[]> {
    const observedVersion = version
    const removed = (await nativeInstaller.getRemovedPackages?.().catch(() => [])) ?? []
    const queriedList = await nativeInstaller.queryAzcadeGames()
    const trackedList = await mutate(async () => {
      const records = await readTracked()
      if (observedVersion !== version) return records
      const next = records.filter(
        (record) =>
          !removed.some(
            (event) => event.packageName === record.packageName && event.removedAt >= Date.parse(record.installedAt),
          ),
      )
      const previous = JSON.stringify(records)
      for (const record of next) {
        if (record.launchUnavailable && queriedList.some((item) => item.packageName === record.packageName))
          record.launchUnavailable = false
      }
      if (JSON.stringify(next) !== previous || next.length !== records.length) {
        await storage.setItem(INSTALLED_GAMES_STORAGE_KEY, JSON.stringify(next))
        version++
      }
      // Clear only the exact native evidence after its effect is durably stored.
      const consumed = removed.filter(
        (event) =>
          records.some((record) => record.packageName === event.packageName) &&
          !next.some((record) => record.packageName === event.packageName),
      )
      if (!installsInFlight) await nativeInstaller.acknowledgeRemovals?.(consumed).catch(() => undefined)
      return next
    })
    const byPackage = new Map<string, DiscoveredAzcadeGame>()
    const result: DiscoveredAzcadeGame[] = []

    for (const tracked of trackedList) {
      if (tracked.launchUnavailable && !queriedList.some((item) => item.packageName === tracked.packageName)) continue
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

    const recent: string[] = await recentPackages().catch(() => [])
    const rank = (game: DiscoveredAzcadeGame) => {
      const position = game.packageName ? recent.indexOf(game.packageName) : -1
      return position < 0 ? RECENT_LIMIT : position
    }
    for (const game of result) {
      if (rank(game) < RECENT_LIMIT) game.recentlyPlayed = true
    }
    return result.sort((a, b) => rank(a) - rank(b))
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
    async launchGame(packageName) {
      const observedVersion = version
      try {
        const opened = await nativeInstaller.launchPackage(packageName)
        if (opened) {
          // A storage fault must not turn a successful Android launch into an error.
          await mutate(async () => {
            const previous = await recentPackages().catch(() => [])
            const next = [packageName, ...previous.filter((name) => name !== packageName)].slice(0, RECENT_LIMIT)
            await storage.setItem(RECENT_PACKAGES_KEY, JSON.stringify(next))
          }).catch(() => undefined)
        }
        return opened
      } catch (error) {
        if (isApkInstallerError(error) && error.code === 'LAUNCH_UNAVAILABLE') {
          await mutate(async () => {
            if (observedVersion !== version) return
            const records = await readTracked()
            await storage.setItem(
              INSTALLED_GAMES_STORAGE_KEY,
              JSON.stringify(
                records.map((record) =>
                  record.packageName === packageName ? { ...record, launchUnavailable: true } : record,
                ),
              ),
            )
            version++
          })
          notifyInstallChanges()
          return false
        }
        return false
      }
    },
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
