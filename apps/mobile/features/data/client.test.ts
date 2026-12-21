import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setAuthToken } from './auth-token'
import {
  createApiClient,
  DEFAULT_API_BASE,
  getClient,
  parseClientConfig,
  parsePlayerResponse,
  setClient,
} from './client'
import { isClientError } from './client-error'
import type { CatalogGame } from './stage1-catalog'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function makeCatalogGame(overrides: Partial<CatalogGame> = {}): CatalogGame {
  return {
    id: 'comet-courier',
    name: 'Comet Courier',
    maker: 'Orbit Studio',
    category: 'action',
    themeKey: 'cometCourier',
    icon: { kind: 'url', url: 'https://cdn.azcade.zahdoan.space/comet/icon.png' },
    keyArt: { kind: 'url', url: 'https://cdn.azcade.zahdoan.space/comet/key.png' },
    screenshots: [{ kind: 'url', url: 'https://cdn.azcade.zahdoan.space/comet/shot1.png' }],
    description: 'Deliver payloads across low orbit.',
    publishedRevisionId: 'rev-1',
    launch: {
      packageName: 'com.azcade.comet',
      versionName: '1.0.0',
      versionCode: 1,
      sha256: HASH_A,
      signingCertificateSha256: HASH_B,
      destination: { kind: 'azcadeApk', artifactId: 'art-1', publishedRevisionId: 'rev-1' },
    },
    rewardEligibility: { eligible: false },
    ...overrides,
  }
}

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  setClient(undefined)
  setAuthToken(null)
})

describe('parseClientConfig', () => {
  it('defaults to the production Supabase Edge Functions API base with no mock fallback', () => {
    expect(parseClientConfig({})).toEqual({ apiBaseUrl: `${DEFAULT_API_BASE}/` })
  })

  it('rejects invalid or insecure API base URLs', () => {
    expect(() => parseClientConfig({ apiBaseUrl: 'http://example.com/api' })).toThrow('EXPO_PUBLIC_API_BASE')
    expect(() => parseClientConfig({ apiBaseUrl: 'not-a-url' })).toThrow('EXPO_PUBLIC_API_BASE')
  })
})

describe('createApiClient', () => {
  it('wires getGames, getGame, getDiscovery and searchGames through stage1-catalog', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes([makeCatalogGame()]))
      .mockResolvedValueOnce(jsonRes(makeCatalogGame()))
      .mockResolvedValueOnce(jsonRes([makeCatalogGame()]))
      .mockResolvedValueOnce(jsonRes([makeCatalogGame()]))

    const api = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
    const games = await api.getGames()
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({
      id: 'comet-courier',
      name: 'Comet Courier',
      maker: 'Orbit Studio',
      price: { kind: 'free' },
      installed: false,
      owned: true,
    })

    const single = await api.getGame('comet-courier')
    expect(single.id).toBe('comet-courier')

    const discovery = await api.getDiscovery()
    expect(discovery.topCharts).toHaveLength(1)
    expect(discovery.topPaid).toEqual([])

    const matches = await api.searchGames({ text: 'comet', category: 'action' })
    expect(matches).toHaveLength(1)

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${DEFAULT_API_BASE}/v1/catalog/games`)
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`${DEFAULT_API_BASE}/v1/catalog/games/comet-courier`)
  })

  it('fails honestly on 404 or network error and never falls back to mock data', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ error: { code: 'NOT_FOUND', message: 'Not mounted' } }, 404))
      .mockRejectedValueOnce(new TypeError('offline'))

    const api = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
    await expect(api.getGames()).rejects.toSatisfy((err: unknown) => isClientError(err) && err.code === 'NOT_FOUND')
    await expect(api.getDiscovery()).rejects.toSatisfy((err: unknown) => isClientError(err) && err.code === 'NETWORK')
  })

  it('returns an empty device games list cleanly without mock titles', async () => {
    const api = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() })
    expect(await api.deviceGames.list()).toEqual({ enabled: false, games: [] })
    await api.deviceGames.setEnabled(true)
    expect(await api.deviceGames.list()).toEqual({ enabled: true, games: [] })
  })

  it('fails closed for /v1/me when unauthenticated and hides Canvas/Purchase endpoints', async () => {
    const api = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() })
    await expect(api.getPlayer()).rejects.toSatisfy((err: unknown) => isClientError(err) && err.code === 'UNAUTHORIZED')
    await expect(api.quotePurchase('comet-courier')).rejects.toSatisfy(
      (err: unknown) => isClientError(err) && err.code === 'NOT_FOUND',
    )
    await expect(api.getCanvasGrid()).rejects.toSatisfy(
      (err: unknown) => isClientError(err) && err.code === 'NOT_FOUND',
    )
  })

  it('parses M1-BE-04 GameDto catalog responses and M1-BE-03 /v1/me azc responses with nullable dailyCap', async () => {
    const gameDto = {
      id: 'ember-run',
      name: 'Ember Run',
      maker: null,
      category: 'action',
      themeKey: 'emberRun',
      icon: { kind: 'url', url: 'https://cdn.azcade.zahdoan.space/ember/icon.png' },
      keyArt: { kind: 'url', url: 'https://cdn.azcade.zahdoan.space/ember/key.png' },
      screenshots: [{ kind: 'url', url: 'https://cdn.azcade.zahdoan.space/ember/shot1.png' }],
      description: 'Fast runner on Seeker.',
      paintPerRound: null,
      price: { kind: 'free' },
      owned: true,
    }
    const meDto = {
      sgtMint: '22222222222222222222222222222222',
      wallet: '11111111111111111111111111111111',
      seekerVerified: true,
      displayName: null,
      azc: { balance: 0, earnedToday: 0, dailyCap: null },
      rank: null,
      pixelsSprayed: 0,
      hasSeasonPass: false,
    }
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes([gameDto]))
      .mockResolvedValueOnce(jsonRes(gameDto))
      .mockResolvedValueOnce(jsonRes(meDto))

    setAuthToken('jwt-token')
    const api = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
    expect(await api.getGames()).toMatchObject([{ id: 'ember-run', maker: '[TBD]', paintPerRound: '[TBD]' }])
    expect(await api.getGame('ember-run')).toMatchObject({ id: 'ember-run', price: { kind: 'free' }, owned: true })
    expect(await api.getPlayer()).toMatchObject({
      displayName: '[TBD]',
      azc: { balance: 0, earnedToday: 0, dailyCap: null },
      paint: { balance: 0, earnedToday: 0, dailyCap: null },
    })
  })

  it('getClient returns a shared real API client that tests can swap', () => {
    expect(getClient()).toBe(getClient())
    const custom = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: vi.fn() })
    setClient(custom)
    expect(getClient()).toBe(custom)
  })
})

describe('parsePlayerResponse', () => {
  const basePlayer = {
    sgtMint: null as string | null,
    wallet: '11111111111111111111111111111111',
    seekerVerified: false,
    displayName: null,
    azc: { balance: 0, earnedToday: 0, dailyCap: null },
    rank: null,
    pixelsSprayed: 0,
    hasSeasonPass: false,
  }

  it('accepts sgtMint null when seekerVerified is false', () => {
    expect(parsePlayerResponse(basePlayer)).toMatchObject({
      sgtMint: null,
      wallet: basePlayer.wallet,
      seekerVerified: false,
      displayName: '[TBD]',
    })
  })

  it('rejects seekerVerified true when sgtMint is null or empty, and rejects invalid sgtMint values', () => {
    expect(() => parsePlayerResponse({ ...basePlayer, seekerVerified: true, sgtMint: null })).toThrow(
      'Invalid player profile response.',
    )
    expect(() => parsePlayerResponse({ ...basePlayer, seekerVerified: true, sgtMint: '   ' })).toThrow(
      'Invalid player profile response.',
    )
    expect(() => parsePlayerResponse({ ...basePlayer, seekerVerified: false, sgtMint: '' })).toThrow(
      'Invalid player profile response.',
    )
    expect(() => parsePlayerResponse({ ...basePlayer, seekerVerified: false, sgtMint: 123 })).toThrow(
      'Invalid player profile response.',
    )
  })
})

describe('Lean v1 mock removal invariants', () => {
  const mobileRoot = join(__dirname, '..', '..')

  it('has removed app/dev, features/data/mock, features/store/mock-art.ts, and assets/store', () => {
    expect(existsSync(join(mobileRoot, 'app', 'dev'))).toBe(false)
    expect(existsSync(join(mobileRoot, 'features', 'data', 'mock'))).toBe(false)
    expect(existsSync(join(mobileRoot, 'features', 'store', 'mock-art.ts'))).toBe(false)
    expect(existsSync(join(mobileRoot, 'assets', 'store'))).toBe(false)
  })
})

describe('api v18 reward names', () => {
  it.each([
    [{ azcPerRound: 7 }, 7],
    [{ paintPerRound: 4 }, 4],
    [{ azcPerRound: null, paintPerRound: 4 }, '[TBD]'],
  ])('maps reward metadata %j', async (metadata, expected) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonRes([{ ...makeCatalogGame(), ...metadata }]))
    const api = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock })
    expect((await api.getGames())[0]?.paintPerRound).toBe(expected)
  })
})
