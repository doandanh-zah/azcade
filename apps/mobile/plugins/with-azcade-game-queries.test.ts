import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('./with-azcade-game-queries') as {
  AZCADE_GAME_INTENT_ACTION: string
  FORBIDDEN_PERMISSION: string
  applyAzcadeGameQueries: (manifest: Record<string, unknown>) => {
    manifest: {
      'uses-permission'?: { $: { 'android:name': string } }[]
      queries?: { intent?: { action?: { $: { 'android:name': string } }[] }[] }[]
    }
  }
}

describe('with-azcade-game-queries config plugin', () => {
  it('injects com.azcade.GAME intent query idempotently', () => {
    const initial = { manifest: {} }
    const once = plugin.applyAzcadeGameQueries(initial)
    const twice = plugin.applyAzcadeGameQueries(once)

    const intents = twice.manifest.queries?.[0]?.intent ?? []
    const matching = intents.filter((intent) =>
      intent.action?.some((action) => action.$['android:name'] === 'com.azcade.GAME'),
    )
    expect(matching).toHaveLength(1)
  })

  it('strips android.permission.QUERY_ALL_PACKAGES while preserving other permissions', () => {
    const manifest = {
      manifest: {
        'uses-permission': [
          { $: { 'android:name': 'android.permission.INTERNET' } },
          { $: { 'android:name': 'android.permission.QUERY_ALL_PACKAGES' } },
        ],
      },
    }
    const result = plugin.applyAzcadeGameQueries(manifest)
    const names = (result.manifest['uses-permission'] ?? []).map((p) => p.$['android:name'])

    expect(names).toEqual(['android.permission.INTERNET'])
    expect(names).not.toContain(plugin.FORBIDDEN_PERMISSION)
  })

  it('registers blockedPermissions and config plugin in app.json', () => {
    const appJsonPath = resolve(__dirname, '../app.json')
    const parsed = JSON.parse(readFileSync(appJsonPath, 'utf8')) as {
      expo: {
        android?: { blockedPermissions?: string[] }
        plugins?: unknown[]
      }
    }

    expect(parsed.expo.android?.blockedPermissions).toContain('android.permission.QUERY_ALL_PACKAGES')
    expect(parsed.expo.plugins).toContain('./plugins/with-azcade-game-queries')
  })
})
