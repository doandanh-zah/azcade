import { expect, it, vi } from 'vitest'
import { createApiClient, DEFAULT_API_BASE } from '@/features/data/client'
import type { CatalogGame } from '@/features/data/stage1-catalog'
import { searchFilters, visibleGames } from './catalog'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function makeCatalogGame(id: string, name: string, category: CatalogGame['category']): CatalogGame {
  return {
    id,
    name,
    maker: 'Studio',
    category,
    themeKey: 'blockBloom',
    icon: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/icon.png` },
    keyArt: { kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/key.png` },
    screenshots: [{ kind: 'url', url: `https://cdn.azcade.zahdoan.space/${id}/shot1.png` }],
    description: `Play ${name}.`,
    publishedRevisionId: 'rev-1',
    launch: {
      packageName: `com.azcade.${id.replace(/-/g, '')}`,
      versionName: '1.0.0',
      versionCode: 1,
      sha256: HASH_A,
      signingCertificateSha256: HASH_B,
      destination: { kind: 'azcadeApk', artifactId: `art-${id}`, publishedRevisionId: 'rev-1' },
    },
    rewardEligibility: { eligible: false },
  }
}

it('combines a category link and a case-insensitive name, then clears filters', async () => {
  const games = [
    makeCatalogGame('block-bloom', 'Block Bloom', 'puzzle'),
    makeCatalogGame('tide-tiles', 'Tide Tiles', 'puzzle'),
    makeCatalogGame('ember-run', 'Ember Run', 'action'),
  ]
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(games), { status: 200 }))
  const client = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
  const search = (name: string, slug?: string) => client.searchGames(searchFilters(name, slug))
  expect(await search(' BLOOM ', 'puzzle')).toMatchObject([{ id: 'block-bloom' }])
  expect(await search('bloom', 'action')).toEqual([])
  expect(await search(' ', 'puzzle')).toHaveLength(2)
  expect(await search('', 'all')).toEqual(await client.getGames())
  expect(searchFilters('', 'invalid').category).toBeUndefined()
})

it('hides cached titles when consent is missing or revoked', () => {
  const sample = {
    enabled: true,
    games: [
      {
        packageName: 'com.example.game',
        name: 'Example',
        icon: { kind: 'url' as const, url: 'https://cdn.azcade.zahdoan.space/icon.png' },
        earnsPaint: false as const,
      },
    ],
  }
  expect(visibleGames()).toEqual([])
  expect(visibleGames(sample)).toHaveLength(1)
  expect(visibleGames({ ...sample, enabled: false })).toEqual([])
})
