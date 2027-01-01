import { fromUint8Array } from 'js-base64'
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native'

export const AZCADE_GAME_INTENT_ACTION = 'com.azcade.GAME'

export type PackageInstallerStatus =
  | 'STATUS_SUCCESS'
  | 'STATUS_PENDING_USER_ACTION'
  | 'STATUS_FAILURE_ABORTED'
  | 'STATUS_FAILURE_STORAGE'
  | 'STATUS_FAILURE_INVALID'
  | 'STATUS_FAILURE_CONFLICT'
  | 'STATUS_FAILURE_INCOMPATIBLE'
  | 'STATUS_FAILURE_BLOCKED'
  | 'STATUS_FAILURE_TIMEOUT'
  | 'STATUS_FAILURE'

/** `verify`: the download ended and the file is being checked. `confirm`: the Android prompt was opened. */
export type NativeInstallStage = 'verify' | 'confirm'

export interface PackageInstallerCallbackEvent {
  installedAt?: number
  sessionId?: number
  packageName?: string
  status: PackageInstallerStatus
  message?: string
}

export interface AzcadeGameEntry {
  packageName: string
  name: string
  versionName?: string
  versionCode?: number
}

export interface NativeInstallApkInput {
  gameId: string
  packageName?: string
  bytes: Uint8Array
  sha256: string
  byteLength: number
}

export interface NativeInstallApkFromUrlInput {
  gameId: string
  packageName?: string
  downloadUrl: string
  sha256: string
  byteLength: number
  onStage?: (stage: NativeInstallStage) => void
}

export interface NativeApkInstaller {
  acknowledgeRemovals?(evidence: { packageName: string; removedAt: number }[]): Promise<void>
  getRemovedPackages?(): Promise<{ packageName: string; removedAt: number }[]>
  isSupported(): boolean
  canRequestPackageInstalls?(): Promise<boolean>
  openInstallPermissionSettings?(): Promise<boolean>
  installApkFromUrl?(input: NativeInstallApkFromUrlInput): Promise<PackageInstallerCallbackEvent>
  installApk(input: NativeInstallApkInput): Promise<PackageInstallerCallbackEvent>
  queryAzcadeGames(): Promise<AzcadeGameEntry[]>
  launchPackage(packageName: string): Promise<boolean>
}

export type ApkInstallerErrorCode =
  | 'INVALID_DOWNLOAD'
  | 'CONFLICT'
  | 'DOWNLOAD_FAILED'
  | 'SIZE_MISMATCH'
  | 'HASH_MISMATCH'
  | 'INSTALL_PERMISSION_REQUIRED'
  | 'INSTALL_ABORTED'
  | 'INSTALL_STORAGE_ERROR'
  | 'INSTALL_INVALID_APK'
  | 'INSTALL_CONFLICT'
  | 'INSTALL_INCOMPATIBLE'
  | 'INSTALL_BLOCKED'
  | 'INSTALL_TIMEOUT'
  | 'INSTALL_PENDING_USER_ACTION'
  | 'INSTALL_FAILED'
  | 'UNSUPPORTED_RUNTIME'
  | 'LAUNCH_UNAVAILABLE'

export class ApkInstallerError extends Error {
  constructor(
    readonly code: ApkInstallerErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'ApkInstallerError'
  }
}

export function isApkInstallerError(error: unknown): error is ApkInstallerError {
  return error instanceof ApkInstallerError
}

interface RawAzcadePackageInstallerModule {
  canRequestPackageInstalls?: () => Promise<unknown>
  openInstallPermissionSettings?: () => Promise<unknown>
  installApkFromUrl?: (payload: {
    installId: string
    gameId: string
    packageName?: string
    downloadUrl: string
    sha256: string
    byteLength: number
  }) => Promise<unknown>
  installApk(payload: {
    gameId: string
    packageName?: string
    apkBase64: string
    sha256: string
    byteLength: number
  }): Promise<unknown>
  acknowledgeRemovals?(evidence: { packageName: string; removedAt: number }[]): Promise<unknown>
  getRemovedPackages?(): Promise<unknown>
  queryAzcadeGames(intentAction: string): Promise<unknown>
  launchPackage(packageName: string): Promise<unknown>
}

const VALID_STATUSES = new Set<string>([
  'STATUS_SUCCESS',
  'STATUS_PENDING_USER_ACTION',
  'STATUS_FAILURE_ABORTED',
  'STATUS_FAILURE_STORAGE',
  'STATUS_FAILURE_INVALID',
  'STATUS_FAILURE_CONFLICT',
  'STATUS_FAILURE_INCOMPATIBLE',
  'STATUS_FAILURE_BLOCKED',
  'STATUS_FAILURE_TIMEOUT',
  'STATUS_FAILURE',
])

const NATIVE_ERROR_CODES = new Set<ApkInstallerErrorCode>([
  'INVALID_DOWNLOAD',
  'DOWNLOAD_FAILED',
  'SIZE_MISMATCH',
  'HASH_MISMATCH',
  'INSTALL_PERMISSION_REQUIRED',
  'INSTALL_ABORTED',
  'INSTALL_STORAGE_ERROR',
  'INSTALL_INVALID_APK',
  'INSTALL_PENDING_USER_ACTION',
  'INSTALL_FAILED',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNativeInstallerModule(value: unknown): value is RawAzcadePackageInstallerModule {
  return (
    isRecord(value) &&
    typeof value.installApk === 'function' &&
    typeof value.queryAzcadeGames === 'function' &&
    typeof value.launchPackage === 'function'
  )
}

function mapNativeModuleError(error: unknown, fallbackMessage: string): ApkInstallerError {
  if (isApkInstallerError(error)) return error
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: unknown }).code : undefined
  const code =
    typeof rawCode === 'string' && NATIVE_ERROR_CODES.has(rawCode as ApkInstallerErrorCode)
      ? (rawCode as ApkInstallerErrorCode)
      : 'INSTALL_FAILED'
  const message = error instanceof Error && error.message.trim().length > 0 ? error.message.trim() : fallbackMessage
  return new ApkInstallerError(code, message, error)
}

function normalizeCallbackEvent(raw: unknown): PackageInstallerCallbackEvent {
  if (!isRecord(raw) || typeof raw.status !== 'string' || !VALID_STATUSES.has(raw.status)) {
    return { status: 'STATUS_FAILURE', message: 'Invalid PackageInstaller callback payload.' }
  }
  const event: PackageInstallerCallbackEvent = {
    status: raw.status as PackageInstallerStatus,
  }
  if (typeof raw.installedAt === 'number' && Number.isSafeInteger(raw.installedAt) && raw.installedAt > 0)
    event.installedAt = raw.installedAt
  if (typeof raw.sessionId === 'number' && Number.isSafeInteger(raw.sessionId)) {
    event.sessionId = raw.sessionId
  }
  if (isNonEmptyString(raw.packageName)) {
    event.packageName = raw.packageName.trim()
  }
  if (isNonEmptyString(raw.message)) {
    event.message = raw.message.trim()
  }
  return event
}

function normalizeGameEntry(raw: unknown): AzcadeGameEntry | null {
  if (!isRecord(raw) || !isNonEmptyString(raw.packageName) || !isNonEmptyString(raw.name)) {
    return null
  }
  const entry: AzcadeGameEntry = {
    packageName: raw.packageName.trim(),
    name: raw.name.trim(),
  }
  if (isNonEmptyString(raw.versionName)) {
    entry.versionName = raw.versionName.trim()
  }
  if (typeof raw.versionCode === 'number' && Number.isSafeInteger(raw.versionCode) && raw.versionCode > 0) {
    entry.versionCode = raw.versionCode
  }
  return entry
}

const INSTALL_STAGE_EVENT = 'AzcadeInstallStage'
const NATIVE_STAGES: readonly unknown[] = ['verify', 'confirm'] satisfies NativeInstallStage[]
let installCount = 0

/** Reports each stage of one install attempt once and in order. Events of any other attempt are ignored. */
function listenForStages(installId: string, onStage: (stage: NativeInstallStage) => void) {
  let reached = -1
  return DeviceEventEmitter.addListener(INSTALL_STAGE_EVENT, (event: unknown) => {
    if (!isRecord(event) || event.installId !== installId) return
    const index = NATIVE_STAGES.indexOf(event.stage)
    if (index <= reached) return
    reached = index
    onStage(event.stage as NativeInstallStage)
  })
}

function resolveDefaultNativeModule(): unknown {
  if (Platform.OS !== 'android') return undefined
  if (!NativeModules || !Object.hasOwn(NativeModules, 'AzcadePackageInstaller')) return undefined
  return NativeModules.AzcadePackageInstaller
}

export function createNativeApkInstaller(...args: [nativeModule?: unknown]): NativeApkInstaller {
  const nativeModule = args.length > 0 ? args[0] : resolveDefaultNativeModule()
  const mod = Platform.OS === 'android' && isNativeInstallerModule(nativeModule) ? nativeModule : null

  const installer: NativeApkInstaller = {
    isSupported: () => mod !== null,

    async canRequestPackageInstalls() {
      if (!mod) return false
      if (typeof mod.canRequestPackageInstalls !== 'function') return true
      try {
        return (await mod.canRequestPackageInstalls()) === true
      } catch {
        return false
      }
    },

    async openInstallPermissionSettings() {
      if (!mod || typeof mod.openInstallPermissionSettings !== 'function') return false
      try {
        return (await mod.openInstallPermissionSettings()) === true
      } catch {
        return false
      }
    },

    async installApk(input) {
      if (!mod) {
        throw new ApkInstallerError(
          'UNSUPPORTED_RUNTIME',
          'APK install requires the Seeker Android build with AzcadePackageInstaller.',
        )
      }
      try {
        const raw = await mod.installApk({
          gameId: input.gameId,
          packageName: input.packageName,
          apkBase64: fromUint8Array(input.bytes),
          sha256: input.sha256,
          byteLength: input.byteLength,
        })
        return normalizeCallbackEvent(raw)
      } catch (error) {
        throw mapNativeModuleError(error, 'Could not install APK.')
      }
    },

    async queryAzcadeGames() {
      if (!mod) return []
      try {
        const raw = await mod.queryAzcadeGames(AZCADE_GAME_INTENT_ACTION)
        if (!Array.isArray(raw)) return []
        return raw.map(normalizeGameEntry).filter((entry): entry is AzcadeGameEntry => entry !== null)
      } catch {
        return []
      }
    },

    async acknowledgeRemovals(evidence) {
      await mod?.acknowledgeRemovals?.(evidence)
    },
    async getRemovedPackages() {
      if (!mod?.getRemovedPackages) return []
      const raw = await mod.getRemovedPackages()
      return Array.isArray(raw)
        ? raw.filter(
            (item): item is { packageName: string; removedAt: number } =>
              typeof item?.packageName === 'string' && Number.isSafeInteger(item.removedAt) && item.removedAt > 0,
          )
        : []
    },
    async launchPackage(packageName) {
      if (!mod || !isNonEmptyString(packageName)) return false
      try {
        const launched = await mod.launchPackage(packageName.trim())
        return launched === true
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'LAUNCH_UNAVAILABLE')
          throw new ApkInstallerError('LAUNCH_UNAVAILABLE', 'Android could not find a launch target.', error)
        return false
      }
    },
  }

  if (mod && typeof mod.installApkFromUrl === 'function') {
    const installFromUrl = mod.installApkFromUrl.bind(mod)
    installer.installApkFromUrl = async (input) => {
      // The time keeps ids unique after a JavaScript reload, when an older install may still be running.
      const installId = `${input.gameId}:${Date.now()}:${++installCount}`
      const subscription = input.onStage && listenForStages(installId, input.onStage)
      try {
        const raw = await installFromUrl({
          installId,
          gameId: input.gameId,
          packageName: input.packageName,
          downloadUrl: input.downloadUrl,
          sha256: input.sha256,
          byteLength: input.byteLength,
        })
        return normalizeCallbackEvent(raw)
      } catch (error) {
        throw mapNativeModuleError(error, 'Could not download and install APK.')
      } finally {
        subscription?.remove()
      }
    }
  }

  return installer
}
