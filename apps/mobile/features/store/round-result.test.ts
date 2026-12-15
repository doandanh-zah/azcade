import { expect, it, vi } from 'vitest'
import { createMockClient } from '../data/mock/mock-client'
import { finishMockRound, unlockMockAchievement } from './round-result'

const gameId = 'block-bloom'

it('uses confirmed grants for the round and achievement, without unlocking twice', async () => {
  const client = createMockClient({ latencyMs: 0 })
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
  const client = createMockClient({ latencyMs: 0, roundResult: 'pending' })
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
  const client = createMockClient({ latencyMs: 0, paint: { earnedToday: 100 } })
  const result = await finishMockRound(client, await client.startRound(gameId), vi.fn())
  expect(result.status).toBe('capReached')
  expect(await unlockMockAchievement(client, gameId, result)).toMatchObject({
    achievement: { state: { kind: 'unlocked' } },
    grant: { awarded: 0, capReached: true, paint: { balance: 240, earnedToday: 100 } },
  })
})

it('never unlocks an achievement on a rejected round', async () => {
  const client = createMockClient({ latencyMs: 0, roundResult: 'rejected' })
  const result = await finishMockRound(client, await client.startRound(gameId), vi.fn())
  expect(result.status).toBe('rejected')
  expect(await unlockMockAchievement(client, gameId, result)).toBeUndefined()
})
