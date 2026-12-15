import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClientError } from '../client-error'
import { CATEGORY_IDS, PIXEL_EMPTY, TBD } from '../types'
import { MOCK_LATENCY_MS, type MockClientOptions, createMockClient } from './mock-client'
import { mockSeedPixel } from './fixtures'

const NOW = new Date('2026-12-29T09:00:00Z')
const mock = (options: MockClientOptions = {}) => createMockClient({ latencyMs: 0, now: () => NOW, ...options })

async function playRound(client: ReturnType<typeof mock>, gameId = 'comet-courier') {
  const { sessionId } = await client.startRound(gameId)
  return client.submitRoundResult(sessionId, { outcome: 'win', score: 1200, durationMs: 95_000 })
}

describe('mock catalog', () => {
  it('is deterministic', async () => {
    const [a, b] = [mock(), mock()]
    expect(await a.getDiscovery()).toEqual(await b.getDiscovery())
    expect(await a.getCanvasChunks()).toEqual(await b.getCanvasChunks())
  })

  it('has the 6 Figma games and 12 categories, GameFi first', async () => {
    const client = mock()
    expect((await client.getGames()).map((game) => game.name)).toEqual([
      'Comet Courier',
      'Block Bloom',
      'Orbit Hop',
      'Ember Run',
      'Tide Tiles',
      'Rune Runner',
    ])
    const categories = await client.getCategories()
    expect(categories.map((category) => category.id)).toEqual([...CATEGORY_IDS])
    expect(categories[0]).toMatchObject({ name: 'GameFi', gameCount: 1 })
  })

  it('searches by text and category', async () => {
    const client = mock()
    expect((await client.searchGames({ text: ' RUN ' })).map((game) => game.id)).toEqual(['ember-run', 'rune-runner'])
    expect((await client.searchGames({ category: 'puzzle' })).map((game) => game.id)).toEqual([
      'block-bloom',
      'tide-tiles',
    ])
    expect(await client.searchGames({ text: 'zzz' })).toEqual([])
  })

  it('fills discovery with paid games only in top paid', async () => {
    const discovery = await mock().getDiscovery()
    expect(discovery.hero[0].games[0].name).toBe('Comet Courier')
    expect(discovery.topPaid.every((game) => game.price.kind === 'paid')).toBe(true)
  })

  it('returns copies, so callers cannot change mock state', async () => {
    const client = mock()
    const game = await client.getGame('comet-courier')
    game.name = 'changed'
    expect((await client.getGame('comet-courier')).name).toBe('Comet Courier')
    await expect(client.getGame('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('mock player and wallet', () => {
  it('matches the Figma mock and keeps unknowns TBD', async () => {
    const client = mock()
    const player = await client.getPlayer()
    expect(player).toMatchObject({ seekerVerified: true, displayName: TBD, rank: 7, pixelsSprayed: 312 })
    expect(player.paint).toEqual({ balance: 240, earnedToday: 40, dailyCap: 100 })
    const wallet = await client.getWalletBalance()
    expect(wallet.paint).toEqual({ amount: 240, transferable: false })
  })
})

describe('mock round', () => {
  it('confirms and adds paint', async () => {
    const client = mock()
    const result = await playRound(client)
    expect(result).toMatchObject({ status: 'confirmed', grant: { requested: 10, awarded: 10, capReached: false } })
    expect((await client.getPlayer()).paint).toEqual({ balance: 250, earnedToday: 50, dailyCap: 100 })
  })

  it('reaches the daily cap, then returns capReached', async () => {
    const client = mock({ paint: { earnedToday: 95 } })
    const last = await playRound(client)
    expect(last).toMatchObject({ status: 'confirmed', grant: { awarded: 5, capReached: true } })
    const capped = await playRound(client)
    expect(capped).toMatchObject({ status: 'capReached', paint: { balance: 245, earnedToday: 100 } })
  })

  it('returns pending (202) without paint, then confirms on poll', async () => {
    const client = mock({ roundResult: 'pending' })
    const pending = await playRound(client)
    expect(pending.status).toBe('pending')
    expect((await client.getPlayer()).paint.balance).toBe(240)
    expect(await client.getRoundResult(pending.sessionId)).toMatchObject({ status: 'confirmed' })
    expect((await client.getPlayer()).paint.balance).toBe(250)
  })

  it('rejects a result and refuses replays', async () => {
    const client = mock({ roundResult: 'rejected' })
    const { sessionId } = await client.startRound('block-bloom')
    const submission = { outcome: 'loss', score: 0, durationMs: 1000 } as const
    expect(await client.submitRoundResult(sessionId, submission)).toEqual({ status: 'rejected', sessionId })
    await expect(client.submitRoundResult(sessionId, submission)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('does not start a round of a paid game that is not owned', async () => {
    await expect(mock().startRound('ember-run')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('mock achievements', () => {
  it('lists unlocked, locked with progress and secret', async () => {
    const list = await mock().getAchievements('comet-courier')
    expect(list.map((achievement) => achievement.state.kind)).toEqual(['unlocked', 'locked', 'locked', 'secret'])
    expect(list[3]).toMatchObject({ title: null, paintReward: TBD, rarity: TBD })
  })

  it('unlocks at the cap with no paint', async () => {
    const client = mock({ paint: { earnedToday: 100 } })
    const event = await client.unlockAchievement('cc-secret')
    expect(event.achievement).toMatchObject({ title: 'Hidden lane', state: { kind: 'unlocked' } })
    expect(event.grant).toMatchObject({ awarded: 0, capReached: true, paint: { balance: 240 } })
    await expect(client.unlockAchievement('cc-secret')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('shares one daily cap with round paint (decision 0007)', async () => {
    const client = mock({ paint: { earnedToday: 92 } })
    const event = await client.unlockAchievement('cc-streak')
    expect(event.grant).toMatchObject({ requested: 5, awarded: 5, capReached: false, paint: { earnedToday: 97 } })
    const clamped = await playRound(client)
    expect(clamped).toMatchObject({ status: 'confirmed', grant: { requested: 10, awarded: 3, capReached: true } })
    const capped = await playRound(client)
    expect(capped).toMatchObject({ status: 'capReached', paint: { balance: 248, earnedToday: 100, dailyCap: 100 } })
  })
})

describe('mock purchase', () => {
  it('quotes, approves and owns the game', async () => {
    const client = mock()
    const quote = await client.quotePurchase('ember-run')
    expect(quote).toMatchObject({ enoughBalance: true, price: { currency: 'USDC', amount: '2990000' } })
    expect(await client.confirmPurchase(quote.quoteId)).toMatchObject({ status: 'success', gameId: 'ember-run' })
    expect((await client.getWalletBalance()).usdc).toBe('9010000')
    expect((await client.getGame('ember-run')).owned).toBe(true)
    expect((await client.getLibrary()).map((game) => game.id)).toContain('ember-run')
    await expect(client.confirmPurchase(quote.quoteId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('reports insufficient balance', async () => {
    const client = mock({ wallet: { usdc: '1000000' } })
    const quote = await client.quotePurchase('ember-run')
    expect(quote.enoughBalance).toBe(false)
    expect(await client.confirmPurchase(quote.quoteId)).toEqual({
      status: 'insufficientBalance',
      currency: 'USDC',
      need: '2990000',
      have: '1000000',
    })
  })

  it('reports a failed payment without charging', async () => {
    const client = mock({ purchaseResult: 'failed' })
    const quote = await client.quotePurchase('rune-runner')
    expect((await client.confirmPurchase(quote.quoteId)).status).toBe('failed')
    expect((await client.getWalletBalance()).usdc).toBe('12000000')
  })
})

describe('mock canvas', () => {
  it('serves opened chunks and pixel info', async () => {
    const client = mock()
    const grid = await client.getCanvasGrid()
    const chunks = await client.getCanvasChunks()
    expect(chunks.map(({ cx, cy }) => [cx, cy])).toEqual([
      [2, 1],
      [2, 2],
      [2, 3],
      [3, 3],
    ])
    expect(chunks[0].pixels).toHaveLength(grid.chunkSize * grid.chunkSize)
    expect(chunks[0].pixels.every((value) => value < 32 || value === PIXEL_EMPTY)).toBe(true)

    const x = 128 + 35
    const y = 64 + 30
    expect(mockSeedPixel(x, y)).not.toBeNull()
    expect(await client.getPixelInfo(x, y)).toMatchObject({
      color: mockSeedPixel(x, y),
      lastSprayedBy: 'mock-wallet-6',
    })
    expect(await client.getPixelInfo(0, 0)).toEqual({ x: 0, y: 0, color: null, lastSprayedBy: null, sprayedAt: null })
    await expect(client.getPixelInfo(grid.width, 0)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('splits a selection that crosses a chunk border into one spray per chunk', async () => {
    const client = mock()
    const result = await client.sprayPixels([
      { x: 191, y: 70, color: 3 },
      { x: 192, y: 70, color: 3 },
      { x: 190, y: 70, color: 4 },
    ])
    expect(result).toMatchObject({ status: 'ok', paintSpent: 3, paint: { balance: 237 } })
    if (result.status === 'insufficientPaint') throw new Error('unexpected')
    expect(result.chunks.map(({ cx, cy, pixels }) => [cx, cy, pixels.length])).toEqual([
      [2, 1, 2],
      [3, 1, 1],
    ])
    expect(await client.getPixelInfo(192, 70)).toMatchObject({ color: 3, lastSprayedBy: 'mock-wallet-you' })
    expect((await client.getPlayer()).pixelsSprayed).toBe(315)
  })

  it('opens a chunk on the first spray and reports partial success', async () => {
    const client = mock({ failSprayChunks: [{ cx: 3, cy: 1 }] })
    const result = await client.sprayPixels([
      { x: 0, y: 0, color: 1 },
      { x: 192, y: 70, color: 1 },
    ])
    expect(result).toMatchObject({ status: 'partial', paintSpent: 1, paint: { balance: 239 } })
    expect((await client.getCanvasChunks()).map(({ cx, cy }) => `${cx},${cy}`)).toContain('0,0')
    expect((await client.getPixelInfo(192, 70)).lastSprayedBy).not.toBe('mock-wallet-you')
  })

  it('refuses sprays it cannot pay for or that are too big', async () => {
    const client = mock({ paint: { balance: 1 } })
    const two = [
      { x: 0, y: 0, color: 1 },
      { x: 1, y: 0, color: 1 },
    ]
    expect(await client.sprayPixels(two)).toEqual({ status: 'insufficientPaint', need: 2, have: 1 })
    const tooMany = Array.from({ length: 33 }, (_, x) => ({ x, y: 0, color: 0 }))
    await expect(client.sprayPixels(tooMany)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(client.sprayPixels([{ x: 0, y: 0, color: 32 }])).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('ranks players by pixels sprayed', async () => {
    const client = mock()
    const ranks = await client.getPlayerRanks()
    expect(ranks.map((row) => row.pixelsSprayed)).toEqual([1240, 980, 865, 702, 540, 418, 312, 276])
    expect(ranks[6]).toMatchObject({ rank: 7, isYou: true, displayName: TBD })
  })
})

describe('mock device games', () => {
  it('is off by default and lists the mock games once on', async () => {
    const client = mock()
    expect(await client.deviceGames.list()).toEqual({ enabled: false, games: [] })
    await client.deviceGames.setEnabled(true)
    const { games } = await client.deviceGames.list()
    expect(games.map((game) => game.name)).toEqual([
      'Paper Sky',
      'Gem Fall',
      'Kart Dash',
      'Toy Tanks',
      'Leaf Grid',
      'Knight Board',
    ])
    expect(games.every((game) => game.earnsPaint === false)).toBe(true)
  })
})

describe('mock modes', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('error mode rejects every call with INTERNAL', async () => {
    const client = mock({ mode: 'error' })
    await expect(client.getCurrentSeason()).rejects.toBeInstanceOf(ClientError)
    await expect(client.getPlayer()).rejects.toMatchObject({ code: 'INTERNAL' })
    await expect(client.deviceGames.list()).rejects.toMatchObject({ code: 'INTERNAL' })
  })

  it('offline mode rejects with NETWORK', async () => {
    await expect(mock({ mode: 'offline' }).getGames()).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('slow mode waits before answering', async () => {
    vi.useFakeTimers()
    const client = createMockClient({ mode: 'slow', now: () => NOW })
    let settled = false
    const season = client.getCurrentSeason().then((value) => {
      settled = true
      return value
    })
    await vi.advanceTimersByTimeAsync(MOCK_LATENCY_MS.slow - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await season).name).toBe('Season 0')
  })
})
