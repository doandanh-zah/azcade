import { describe, expect, it, vi } from 'vitest'
import {
  Stage1CatalogError,
  type CatalogDownloadResolution,
  type CatalogGame,
  type Stage1CatalogClient,
} from '../data/stage1-catalog'
import { CATEGORY_IDS, TBD } from '../data/types'
import {
  STAGE1_CATEGORY_LABELS,
  createStage1CatalogController,
  parseStage1CatalogConfig,
  toStage1GameDetail,
  toStage1GameSummary,
} from './stage1-adapter'

const HEX = 'a'.repeat(64)
const OTHER_HEX = 'b'.repeat(64)

const makeGame = (overrides: Partial<CatalogGame> = {}): CatalogGame => ({
  id: 'example-game',
  name: 'Example Game',
  maker: null,
  category: 'action',
  themeKey: 'cometCourier',
  icon: { kind: 'url', url: 'https://cdn.example.invalid/icon.png' },
  keyArt: { kind: 'url', url: 'https://cdn.example.invalid/key-art.png' },
  screenshots: [{ kind: 'url', url: 'https://cdn.example.invalid/shot-1.png' }],
  description: 'Synthetic Stage 1 game description.',
  publishedRevisionId: 'rev-1',
  launch: {
    packageName: 'invalid.example.game',
    versionName: '1.2.0',
    versionCode: 12,
    sha256: HEX,
    signingCertificateSha256: OTHER_HEX,
    destination: { kind: 'azcadeApk', artifactId: 'artifact-1', publishedRevisionId: 'rev-1' },
  },
  rewardEligibility: { eligible: false },
  ...overrides,
})

const makeDownload = (overrides: Partial<CatalogDownloadResolution> = {}): CatalogDownloadResolution => ({
  publishedRevisionId: 'rev-1',
  downloadUrl: 'https://storage.example.invalid/apk?token=secret-download-token',
  expiresAt: '2026-12-20T00:00:00Z',
  sha256: HEX,
  byteLength: 4096,
  ...overrides,
})

const makeClient = (overrides: Partial<Stage1CatalogClient> = {}): Stage1CatalogClient => ({
  isEnabled: vi.fn(() => true),
  listGames: vi.fn(async () => []),
  getGame: vi.fn(async () => makeGame()),
  resolveDownload: vi.fn(async () => makeDownload()),
  ...overrides,
})

describe('parseStage1CatalogConfig', () => {
  it('defaults to disabled when unset, empty, false, or 0', () => {
    for (const raw of [{}, { enabled: '' }, { enabled: 'false' }, { enabled: '0' }, { enabled: ' false ' }]) {
      expect(parseStage1CatalogConfig(raw)).toEqual({ enabled: false, apiBaseUrl: null })
    }
  })

  it('enables for true or 1 with valid HTTPS or localhost HTTP apiBaseUrl', () => {
    expect(parseStage1CatalogConfig({ enabled: 'true', apiBaseUrl: 'https://api.example.invalid/api' })).toEqual({
      enabled: true,
      apiBaseUrl: 'https://api.example.invalid/api',
    })
    expect(parseStage1CatalogConfig({ enabled: '1', apiBaseUrl: 'http://localhost:8787' })).toEqual({
      enabled: true,
      apiBaseUrl: 'http://localhost:8787',
    })
  })
  it('throws on unknown boolean strings or missing/invalid apiBaseUrl when enabled', () => {
    for (const enabled of ['yes', 'on', '2', 'TRUE'])
      expect(() => parseStage1CatalogConfig({ enabled, apiBaseUrl: 'https://api.example.invalid' })).toThrow()
    const badUrls = [
      undefined,
      '',
      'not-a-url',
      'http://api.example.invalid',
      'https://u:p@api.example.invalid',
      'https://api.example.invalid?x=1',
      'https://api.example.invalid#frag',
    ]
    for (const apiBaseUrl of badUrls) expect(() => parseStage1CatalogConfig({ enabled: 'true', apiBaseUrl })).toThrow()
  })
})

describe('Stage 1 view-model mappers', () => {
  it('maps summary and detail with TBD maker, category labels, rewardEligible false, and no fabricated Game fields', () => {
    const summary = toStage1GameSummary(makeGame({ maker: null, category: 'gameFi' }))
    expect(summary).toMatchObject({
      id: 'example-game',
      maker: TBD,
      category: 'gameFi',
      categoryLabel: 'GameFi',
      publishedRevisionId: 'rev-1',
      versionName: '1.2.0',
      versionCode: 12,
      rewardEligible: false,
    })
    const detail = toStage1GameDetail(makeGame({ maker: 'Studio A', category: 'multiplayer' }))
    expect(detail).toMatchObject({
      maker: 'Studio A',
      categoryLabel: 'Multiplayer',
      artifactId: 'artifact-1',
      packageName: 'invalid.example.game',
      sha256: HEX,
      signingCertificateSha256: OTHER_HEX,
      rewardEligible: false,
    })
    for (const key of ['price', 'paintPerRound', 'owned', 'installed']) {
      expect(summary).not.toHaveProperty(key)
      expect(detail).not.toHaveProperty(key)
    }
  })

  it('maps all 12 CategoryId values to display labels', () => {
    const expected = 'GameFi Action Puzzle Adventure Casual Strategy Racing Sports Card Board Multiplayer Retro'.split(
      ' ',
    )
    expect(Object.keys(STAGE1_CATEGORY_LABELS)).toEqual([...CATEGORY_IDS])
    CATEGORY_IDS.forEach((id, i) =>
      expect(toStage1GameSummary(makeGame({ category: id })).categoryLabel).toBe(expected[i]),
    )
  })
})

describe('createStage1CatalogController', () => {
  it('returns disabled with zero client calls when disabled', async () => {
    const client = makeClient({ isEnabled: vi.fn(() => false) })
    const controller = createStage1CatalogController({ client })
    expect(await controller.loadCatalog()).toEqual({ status: 'disabled', games: [], error: null })
    expect(await controller.loadGame('example-game')).toEqual({ status: 'disabled', game: null, error: null })
    expect(await controller.requestDownload('example-game', 'rev-1')).toEqual({
      status: 'disabled',
      download: null,
      error: null,
    })
    expect(client.listGames).not.toHaveBeenCalled()
    expect(client.getGame).not.toHaveBeenCalled()
    expect(client.resolveDownload).not.toHaveBeenCalled()
  })

  it('handles empty list, ready list, and ready detail', async () => {
    const empty = createStage1CatalogController({ client: makeClient() })
    expect(await empty.loadCatalog()).toEqual({ status: 'empty', games: [], error: null })
    const game = makeGame({ maker: 'Maker One' })
    const ready = createStage1CatalogController({
      client: makeClient({ listGames: vi.fn(async () => [game]), getGame: vi.fn(async () => game) }),
    })
    expect(await ready.loadCatalog()).toEqual({ status: 'ready', games: [toStage1GameSummary(game)], error: null })
    expect(await ready.loadGame('example-game')).toEqual({
      status: 'ready',
      game: toStage1GameDetail(game),
      error: null,
    })
  })
  it('maps NOT_FOUND, CONFLICT, PILOT_NOT_ACTIVE, RATE_LIMITED, and NETWORK errors cleanly', async () => {
    const listGames = vi
      .fn<Stage1CatalogClient['listGames']>()
      .mockRejectedValueOnce(new Stage1CatalogError('PILOT_NOT_ACTIVE', 'raw https://secret.invalid', 503, '120'))
      .mockRejectedValueOnce(new Stage1CatalogError('RATE_LIMITED', 'raw token=xyz', 429, '30'))
      .mockRejectedValueOnce(new Stage1CatalogError('NETWORK', 'offline', null, null))
    const getGame = vi
      .fn<Stage1CatalogClient['getGame']>()
      .mockRejectedValueOnce(new Stage1CatalogError('NOT_FOUND', 'missing', 404, null))
    const resolveDownload = vi
      .fn<Stage1CatalogClient['resolveDownload']>()
      .mockRejectedValueOnce(new Stage1CatalogError('CONFLICT', 'stale', 409, null))
      .mockRejectedValueOnce(new Stage1CatalogError('NOT_FOUND', 'missing', 404, null))
    const controller = createStage1CatalogController({ client: makeClient({ listGames, getGame, resolveDownload }) })
    const pilot = await controller.loadCatalog()
    expect(pilot).toMatchObject({ status: 'error', games: [], error: { code: 'PILOT_NOT_ACTIVE', retryAfter: '120' } })
    expect(pilot.error?.message).not.toContain('secret.invalid')
    const rate = await controller.loadCatalog()
    expect(rate).toMatchObject({ status: 'error', games: [], error: { code: 'RATE_LIMITED', retryAfter: '30' } })
    expect(rate.error?.message).not.toContain('token=xyz')
    expect(await controller.loadCatalog()).toMatchObject({ status: 'error', error: { code: 'NETWORK' } })
    expect(await controller.loadGame('missing')).toMatchObject({ status: 'notFound', game: null })
    expect(await controller.requestDownload('example-game', 'rev-old')).toMatchObject({
      status: 'staleRevision',
      download: null,
      error: { code: 'CONFLICT' },
    })
    expect(await controller.requestDownload('missing', 'rev-1')).toMatchObject({ status: 'notFound', download: null })
    expect(resolveDownload).toHaveBeenCalledTimes(2)
  })
  it('accepts matching sha256 and rejects mismatched sha256 without leaking downloadUrl', async () => {
    const dl = makeDownload({ sha256: HEX })
    const controller = createStage1CatalogController({ client: makeClient({ resolveDownload: vi.fn(async () => dl) }) })
    expect(await controller.requestDownload('example-game', 'rev-1', HEX)).toEqual({
      status: 'ready',
      download: dl,
      error: null,
    })
    const mismatch = await controller.requestDownload('example-game', 'rev-1', OTHER_HEX)
    expect(mismatch).toMatchObject({ status: 'error', download: null, error: { code: 'INVALID_RESPONSE' } })
    expect(JSON.stringify(mismatch)).not.toContain('secret-download-token')
    expect(JSON.stringify(mismatch)).not.toContain('storage.example.invalid')
  })
})
