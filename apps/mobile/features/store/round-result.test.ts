import { expect, it, vi } from 'vitest'
import type { Achievement, AzcadeClient, PaintStatus, RoundResult } from '../data/types'
import { finishMockRound, unlockMockAchievement } from './round-result'

const gameId = 'block-bloom'

function makeClient(
  options: { roundResult?: 'confirmed' | 'pending' | 'capReached' | 'rejected'; earnedToday?: number } = {},
) {
  const paint: PaintStatus = { balance: 240, earnedToday: options.earnedToday ?? 40, dailyCap: 100 }
  let unlocked = false
  let polled = false
  const makeAchievement = (): Achievement => ({
    id: 'ach-1',
    gameId,
    title: 'First clear',
    description: 'Finish a round',
    state: unlocked ? { kind: 'unlocked', unlockedAt: '2026-12-19T00:00:00.000Z' } : { kind: 'locked', progress: null },
    paintReward: 5,
    rarity: 'common',
  })

  const confirm = (sessionId: string): RoundResult => {
    if (paint.earnedToday >= paint.dailyCap) return { status: 'capReached', sessionId, paint: { ...paint } }
    paint.balance += 10
    paint.earnedToday += 10
    return {
      status: 'confirmed',
      sessionId,
      grant: { requested: 10, awarded: 10, capReached: paint.earnedToday >= paint.dailyCap, paint: { ...paint } },
      txSignature: 'tx-1',
    }
  }

  return {
    startRound: vi.fn(async (id: string) => ({
      sessionId: 'sess-1',
      gameId: id,
      startedAt: '2026-12-19T00:00:00.000Z',
    })),
    submitRoundResult: vi.fn(async (sessionId: string): Promise<RoundResult> => {
      if (options.roundResult === 'pending') return { status: 'pending', sessionId }
      if (options.roundResult === 'rejected') return { status: 'rejected', sessionId }
      return confirm(sessionId)
    }),
    getRoundResult: vi.fn(async (sessionId: string): Promise<RoundResult> => {
      polled = true
      return confirm(sessionId)
    }),
    getPlayer: vi.fn(async () => ({
      sgtMint: 'sgt',
      wallet: 'wallet',
      seekerVerified: true,
      displayName: 'Player',
      paint: { ...paint },
      rank: null,
      pixelsSprayed: 0,
      hasSeasonPass: false,
    })),
    getAchievements: vi.fn(async () => [makeAchievement()]),
    unlockAchievement: vi.fn(async () => {
      unlocked = true
      const awarded = paint.earnedToday >= paint.dailyCap ? 0 : 5
      paint.balance += awarded
      paint.earnedToday += awarded
      return {
        achievement: makeAchievement(),
        grant: { requested: 5, awarded, capReached: paint.earnedToday >= paint.dailyCap, paint: { ...paint } },
      }
    }),
    get polled() {
      return polled
    },
  } as unknown as AzcadeClient
}

it('uses confirmed grants for the round and achievement, without unlocking twice', async () => {
  const client = makeClient()
  const pending = vi.fn()
  const result = await finishMockRound(client, await client.startRound(gameId), pending)
  expect(pending).not.toHaveBeenCalled()
  expect(result).toMatchObject({ status: 'confirmed', grant: { paint: { balance: 250, earnedToday: 50 } } })
  const event = await unlockMockAchievement(client, gameId, result)
  expect(event?.grant.paint).toEqual((await client.getPlayer()).paint)
  expect(event?.grant.awarded).toBe(5)
  expect(await unlockMockAchievement(client, gameId, result)).toBeUndefined()
})

it('reports pending before polling and never resubmits or credits paint early', async () => {
  const client = makeClient({ roundResult: 'pending' })
  const submit = vi.spyOn(client, 'submitRoundResult')
  const poll = vi.spyOn(client, 'getRoundResult')
  const session = await client.startRound(gameId)
  const pending = vi.fn(() => {
    expect(poll).not.toHaveBeenCalled()
    return client.getPlayer()
  })
  const result = await finishMockRound(client, session, pending)
  expect((await pending.mock.results[0].value).paint.balance).toBe(240)
  expect(poll).toHaveBeenCalledWith(session.sessionId)
  expect(submit).toHaveBeenCalledOnce()
  expect(result).toMatchObject({ status: 'confirmed', grant: { paint: { balance: 250 } } })
})

it('allows a capped achievement with no paint', async () => {
  const client = makeClient({ earnedToday: 100 })
  const result = await finishMockRound(client, await client.startRound(gameId), vi.fn())
  expect(result.status).toBe('capReached')
  expect(await unlockMockAchievement(client, gameId, result)).toMatchObject({
    achievement: { state: { kind: 'unlocked' } },
    grant: { awarded: 0, capReached: true, paint: { balance: 240, earnedToday: 100 } },
  })
})

it('never unlocks an achievement on a rejected round', async () => {
  const client = makeClient({ roundResult: 'rejected' })
  const result = await finishMockRound(client, await client.startRound(gameId), vi.fn())
  expect(result.status).toBe('rejected')
  expect(await unlockMockAchievement(client, gameId, result)).toBeUndefined()
})
