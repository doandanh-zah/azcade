import { fromUint8Array } from 'js-base64'
import { NativeModules, Platform } from 'react-native'

export const AZCADE_GAME_INTENT_ACTION = 'com.azcade.GAME'

export type PackageInstallerStatus =
  | 'STATUS_SUCCESS'
  | 'STATUS_PENDING_USER_ACTION'
  | 'STATUS_FAILURE_ABORTED'
  | 'STATUS_FAILURE_STORAGE'
  | 'STATUS_FAILURE_INVALID'
  | 'STATUS_FAILURE'

export interface PackageInstallerCallbackEvent {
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

export interface NativeApkInstaller {
  isSupported(): boolean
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
  | 'INSTALL_ABORTED'
  | 'INSTALL_STORAGE_ERROR'
  | 'INSTALL_INVALID_APK'
  | 'INSTALL_PENDING_USER_ACTION'
  | 'INSTALL_FAILED'
  | 'UNSUPPORTED_RUNTIME'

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
  installApk(payload: {
    gameId: string
    packageName?: string
    apkBase64: string
    sha256: string
    byteLength: number
  }): Promise<unknown>
  queryAzcadeGames(intentAction: string): Promise<unknown>
  launchPackage(packageName: string): Promise<unknown>
}

const VALID_STATUSES = new Set<string>([
  'STATUS_SUCCESS',
  'STATUS_PENDING_USER_ACTION',
  'STATUS_FAILURE_ABORTED',
  'STATUS_FAILURE_STORAGE',
  'STATUS_FAILURE_INVALID',
  'STATUS_FAILURE',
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

function normalizeCallbackEvent(raw: unknown): PackageInstallerCallbackEvent {
  if (!isRecord(raw) || typeof raw.status !== 'string' || !VALID_STATUSES.has(raw.status)) {
    return { status: 'STATUS_FAILURE', message: 'Invalid PackageInstaller callback payload.' }
  }
  const event: PackageInstallerCallbackEvent = {
    status: raw.status as PackageInstallerStatus,
  }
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

function resolveDefaultNativeModule(): unknown {
  if (Platform.OS !== 'android') return undefined
  if (!NativeModules || !Object.hasOwn(NativeModules, 'AzcadePackageInstaller')) return undefined
  return NativeModules.AzcadePackageInstaller
}

export function createNativeApkInstaller(...args: [nativeModule?: unknown]): NativeApkInstaller {
  const nativeModule = args.length > 0 ? args[0] : resolveDefaultNativeModule()
  const mod = Platform.OS === 'android' && isNativeInstallerModule(nativeModule) ? nativeModule : null

  return {
    isSupported: () => mod !== null,

    async installApk(input) {
      if (!mod) {
        throw new ApkInstallerError(
          'UNSUPPORTED_RUNTIME',
          'APK install requires the Seeker Android build with AzcadePackageInstaller.',
        )
      }
      const raw = await mod.installApk({
        gameId: input.gameId,
        packageName: input.packageName,
        apkBase64: fromUint8Array(input.bytes),
        sha256: input.sha256,
        byteLength: input.byteLength,
      })
      return normalizeCallbackEvent(raw)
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

    async launchPackage(packageName) {
      if (!mod || !isNonEmptyString(packageName)) return false
      try {
        const launched = await mod.launchPackage(packageName.trim())
        return launched === true
      } catch {
        return false
      }
    },
  }
}
