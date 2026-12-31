import { afterEach, expect, it, vi } from 'vitest'
import { createApiClient, DEFAULT_API_BASE } from './client'
import { parseCuratedDiscovery, readCuratedDiscovery } from './discovery'
import { discoverySections } from '../store/discovery-presentation'
import { preferenceIds } from '../onboarding/storage'

const absent = {
  snapshotId: '551a8caa-c2d5-0ddd-2fb9-70f8119d543d',
  asOf: '2026-12-31T06:03:48.51314+00:00',
  availability: 'notProvided',
  collections: null,
  stories: null,
  preferenceVocabulary: { version: 1, ids: [...preferenceIds] },
}
const collection = {
  id: 'weekend',
  kind: 'weekendPicks',
  title: 'Approved picks',
  summary: null,
  artwork: null,
  gameSlugs: ['live-game', 'withdrawn-game'],
  startsAt: null,
  endsAt: null,
  updatedAt: null,
}
const available = { ...absent, availability: 'available', collections: [collection], stories: [] }
afterEach(() => vi.unstubAllGlobals())

it('reads the actual live notProvided shape as success with null sources and no private request data', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(absent)))
  vi.stubGlobal('fetch', request)
  expect(await readCuratedDiscovery()).toEqual(absent)
  expect(request).toHaveBeenCalledWith(`${DEFAULT_API_BASE}/v1/catalog/discovery`, { credentials: 'omit' })
  expect(parseCuratedDiscovery({ ...absent, availability: 'available', collections: [], stories: [] })).not.toEqual(
    absent,
  )
})

it.each([
  { ...absent, collections: [] },
  { ...absent, availability: 'available' },
  { ...absent, preferenceVocabulary: { version: 1, ids: [...preferenceIds].reverse() } },
  { ...absent, preferenceVocabulary: { version: 2, ids: preferenceIds } },
  { ...available, collections: [{ ...collection, artwork: 'https://media.example/image.png' }] },
  { ...available, collections: [{ ...collection, artwork: { kind: 'url', url: 'http://media.example/image.png' } }] },
  {
    ...available,
    collections: [{ ...collection, artwork: { kind: 'url', url: 'https://user:pass@media.example/image.png' } }],
  },
  { ...available, stories: [{ ...collection, studioId: 'wallet', body: 'Approved body', publishedAt: null }] },
])('rejects malformed or misleading discovery sources', (payload) => {
  expect(() => parseCuratedDiscovery(payload)).toThrow('Could not load curated games.')
})

it.each([304, 404, 503])('does not convert HTTP %s to absent or configured-empty data', async (status) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))
  await expect(readCuratedDiscovery()).rejects.toThrow('Could not load curated games.')
})

it('joins only known live slugs without catalog fallback, fake quotes or substituting missing story artwork', async () => {
  const wire = [
    {
      id: 'live-game',
      name: 'Actual game',
      maker: null,
      category: 'action',
      themeKey: 'cometCourier',
      icon: { kind: 'url', url: 'https://media.example/icon.png' },
      keyArt: { kind: 'url', url: 'https://media.example/key.png' },
      screenshots: [],
      description: 'Actual description',
      azcPerRound: null,
      price: { kind: 'free' },
      owned: true,
    },
  ]
  const client = createApiClient({
    apiBaseUrl: DEFAULT_API_BASE,
    fetch: vi.fn().mockResolvedValue(new Response(JSON.stringify(wire))),
  })
  const games = await client.getGames()
  const payload = parseCuratedDiscovery({
    ...available,
    stories: [
      {
        id: 'studio-story',
        title: 'Approved story',
        summary: null,
        artwork: null,
        gameSlugs: ['live-game'],
        studioId: '22222222-2222-4222-8222-222222222222',
        body: 'Approved body',
        publishedAt: null,
      },
    ],
  })
  const sections = discoverySections(payload, games)
  expect(sections.collections[0].games).toEqual(games)
  expect(sections.weekendPicks).toEqual([{ game: games[0] }])
  expect(sections.story).toBeUndefined()
  expect(discoverySections(parseCuratedDiscovery(absent), games).collections).toEqual([])
  expect(discoverySections(undefined, games).weekendPicks).toEqual([])
  expect(discoverySections(payload, []).collections).toEqual([])
  expect(
    discoverySections(
      parseCuratedDiscovery({ ...available, collections: [{ ...collection, kind: 'editorial' }] }),
      games,
    ).weekendPicks,
  ).toEqual([])
})
