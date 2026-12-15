import { describe, expect, it } from 'vitest'
import { applyPaintGrant, remainingToday, unixDayIndex } from './paint-cap'

const CAP = 100
const day1 = new Date('2026-12-29T09:00:00Z')
const day1Late = new Date('2026-12-29T23:59:59Z')
const day2 = new Date('2026-12-30T00:00:00Z')
const state = (balance: number, earnedToday: number, at = day1) => ({
  balance,
  earnedToday,
  dayIndex: unixDayIndex(at),
})

describe('applyPaintGrant', () => {
  it('grants the full amount under the cap', () => {
    const result = applyPaintGrant(state(240, 40), 10, CAP, day1)
    expect(result).toEqual({ state: state(250, 50), awarded: 10, capReached: false })
  })

  it('clamps to what is left and reports the cap', () => {
    const result = applyPaintGrant(state(240, 95), 10, CAP, day1Late)
    expect(result.awarded).toBe(5)
    expect(result.capReached).toBe(true)
    expect(result.state).toEqual(state(245, 100))
  })

  it('grants nothing at the cap', () => {
    const result = applyPaintGrant(state(300, 100), 10, CAP, day1)
    expect(result.awarded).toBe(0)
    expect(result.capReached).toBe(true)
    expect(result.state.balance).toBe(300)
  })

  it('reaching the cap exactly counts as capped', () => {
    expect(applyPaintGrant(state(0, 90), 10, CAP, day1)).toMatchObject({ awarded: 10, capReached: true })
  })

  it('resets the daily counter on a new unix day', () => {
    const result = applyPaintGrant(state(300, 100), 10, CAP, day2)
    expect(result).toEqual({ state: state(310, 10, day2), awarded: 10, capReached: false })
    expect(remainingToday(state(300, 100), CAP, day2)).toBe(CAP)
  })

  it('rejects negative or fractional amounts', () => {
    expect(() => applyPaintGrant(state(0, 0), -1, CAP, day1)).toThrow(RangeError)
    expect(() => applyPaintGrant(state(0, 0), 1.5, CAP, day1)).toThrow(RangeError)
  })
})
