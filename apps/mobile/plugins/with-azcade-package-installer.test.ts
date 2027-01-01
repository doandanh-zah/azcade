import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('./with-azcade-package-installer') as {
  REQUEST_INSTALL_PACKAGES_PERMISSION: string
  FORBIDDEN_PERMISSION: string
  AZCADE_GAME_INTENT_ACTION: string
  FILE_PROVIDER_NAME: string
  FILE_PROVIDER_AUTHORITY: string
  INSTALL_RESULT_RECEIVER_NAME: string
  INSTALLER_PACKAGE_IMPORT: string
  INSTALLER_PACKAGE_REGISTRATION: string
  applyPackageInstallerManifest: (manifest: Record<string, unknown>) => {
    manifest: {
      'uses-permission'?: { $: { 'android:name': string } }[]
      queries?: { intent?: { action?: { $: { 'android:name': string } }[] }[] }[]
      application?: {
        provider?: {
          $: Record<string, string>
          'meta-data'?: { $: Record<string, string> }[]
        }[]
        receiver?: { $: Record<string, string> }[]
      }[]
    }
  }
  registerInstallerInMainApplication: (contents: string) => string
  writeNativeInstallerFiles: (platformProjectRoot: string) => string[]
}

describe('with-azcade-package-installer config plugin', () => {
  it('injects REQUEST_INSTALL_PACKAGES, FileProvider, receiver, and com.azcade.GAME query idempotently while stripping QUERY_ALL_PACKAGES', () => {
    const initial = {
      manifest: {
        'uses-permission': [
          { $: { 'android:name': 'android.permission.INTERNET' } },
          { $: { 'android:name': 'android.permission.QUERY_ALL_PACKAGES' } },
        ],
        application: [{ $: { 'android:name': '.MainApplication' } }],
      },
    }

    const once = plugin.applyPackageInstallerManifest(initial)
    const twice = plugin.applyPackageInstallerManifest(once)

    const permissionNames = (twice.manifest['uses-permission'] ?? []).map((p) => p.$['android:name'])
    expect(permissionNames).toContain(plugin.REQUEST_INSTALL_PACKAGES_PERMISSION)
    expect(permissionNames.filter((p) => p === plugin.REQUEST_INSTALL_PACKAGES_PERMISSION)).toHaveLength(1)
    expect(permissionNames).not.toContain(plugin.FORBIDDEN_PERMISSION)

    const intents = twice.manifest.queries?.[0]?.intent ?? []
    const gameIntents = intents.filter((intent) =>
      intent.action?.some((action) => action.$['android:name'] === plugin.AZCADE_GAME_INTENT_ACTION),
    )
    expect(gameIntents).toHaveLength(1)

    const app = twice.manifest.application?.[0]
    const providers = (app?.provider ?? []).filter(
      (provider) => provider.$['android:authorities'] === plugin.FILE_PROVIDER_AUTHORITY,
    )
    expect(providers).toHaveLength(1)
    expect(providers[0].$['android:name']).toBe(plugin.FILE_PROVIDER_NAME)
    expect(providers[0].$['android:exported']).toBe('false')
    expect(providers[0].$['android:grantUriPermissions']).toBe('true')
    expect(providers[0]['meta-data']?.[0]?.$['android:resource']).toBe('@xml/azcade_file_paths')

    const receivers = (app?.receiver ?? []).filter(
      (receiver) => receiver.$['android:name'] === plugin.INSTALL_RESULT_RECEIVER_NAME,
    )
    expect(receivers).toHaveLength(1)
    expect(receivers[0].$['android:exported']).toBe('false')
  })

  it('registers AzcadePackageInstallerPackage in MainApplication.kt idempotently', () => {
    const sampleMainApplication = `package com.azcade.lobby

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost

class MainApplication : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here
        },
    )
  }
}
`
    const once = plugin.registerInstallerInMainApplication(sampleMainApplication)
    const twice = plugin.registerInstallerInMainApplication(once)

    expect(twice).toBe(once)
    expect(twice.split(plugin.INSTALLER_PACKAGE_IMPORT).length - 1).toBe(1)
    expect(twice.split(plugin.INSTALLER_PACKAGE_REGISTRATION).length - 1).toBe(1)
  })

  it('writes Kotlin module, receiver, package, and FileProvider XML templates into platform project root', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'azcade-installer-plugin-'))
    try {
      const written = plugin.writeNativeInstallerFiles(tempRoot)
      expect(written).toHaveLength(4)

      const xml = readFileSync(join(tempRoot, 'app/src/main/res/xml/azcade_file_paths.xml'), 'utf8')
      expect(xml).toContain('azcade-apks/')

      const moduleKt = readFileSync(
        join(tempRoot, 'app/src/main/java/com/azcade/lobby/installer/AzcadePackageInstallerModule.kt'),
        'utf8',
      )
      expect(moduleKt).toContain('const val NAME = "AzcadePackageInstaller"')
      expect(moduleKt).toContain('fun canRequestPackageInstalls(')
      expect(moduleKt).toContain('fun openInstallPermissionSettings(')
      expect(moduleKt).toContain('fun installApkFromUrl(')
      expect(moduleKt).toContain('fun installApk(')
      expect(moduleKt).toContain('fun queryAzcadeGames(')
      expect(moduleKt).toContain('fun launchPackage(')
      // Names that features/install/native-installer.ts reads. This checks the text, not the Kotlin behavior.
      for (const status of ['CONFLICT', 'INCOMPATIBLE', 'BLOCKED', 'TIMEOUT'])
        expect(moduleKt).toContain(`PackageInstaller.STATUS_FAILURE_${status} -> "STATUS_FAILURE_${status}"`)
      for (const name of ['AzcadeInstallStage', 'installId', 'verify', 'confirm'])
        expect(moduleKt).toContain(`"${name}"`)

      const receiverKt = readFileSync(
        join(tempRoot, 'app/src/main/java/com/azcade/lobby/installer/AzcadeInstallResultReceiver.kt'),
        'utf8',
      )
      expect(receiverKt).toContain('STATUS_PENDING_USER_ACTION')
      expect(receiverKt).toContain('FLAG_ACTIVITY_NEW_TASK')
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it('registers with-azcade-package-installer in app.json alongside with-azcade-game-queries', () => {
    const appJsonPath = resolve(__dirname, '../app.json')
    const parsed = JSON.parse(readFileSync(appJsonPath, 'utf8')) as {
      expo: {
        android?: { blockedPermissions?: string[] }
        plugins?: unknown[]
      }
    }

    expect(parsed.expo.android?.blockedPermissions).toContain('android.permission.QUERY_ALL_PACKAGES')
    expect(parsed.expo.plugins).toContain('./plugins/with-azcade-game-queries')
    expect(parsed.expo.plugins).toContain('./plugins/with-azcade-package-installer')
  })
})
