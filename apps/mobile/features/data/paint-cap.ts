/**
 * Daily paint cap, mirroring `grant_paint` in `docs/ONCHAIN.md`: reset the daily counter when the unix day
 * changed, then clamp the amount to what is left under the cap. The program enforces this onchain; the mock
 * uses the same rule so screens see the same results.
 */

export interface DailyPaintState {
  balance: number
  earnedToday: number
  /** Unix day of the last grant. */
  dayIndex: number
}

export interface GrantOutcome {
  state: DailyPaintState
  awarded: number
  /** True when the player is at the cap after this grant. */
  capReached: boolean
}

const MS_PER_DAY = 86_400_000

export function unixDayIndex(now: Date): number {
  return Math.floor(now.getTime() / MS_PER_DAY)
}

function assertPaintAmount(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`)
  }
}

/** Paint earned today, after the day reset. */
export function earnedToday(state: DailyPaintState, now: Date): number {
  return unixDayIndex(now) === state.dayIndex ? state.earnedToday : 0
}

export function remainingToday(state: DailyPaintState, dailyCap: number, now: Date): number {
  return Math.max(0, dailyCap - earnedToday(state, now))
}

export function applyPaintGrant(state: DailyPaintState, requested: number, dailyCap: number, now: Date): GrantOutcome {
  assertPaintAmount('requested', requested)
  assertPaintAmount('dailyCap', dailyCap)
  const earned = earnedToday(state, now)
  const awarded = Math.min(requested, Math.max(0, dailyCap - earned))
  return {
    state: { balance: state.balance + awarded, earnedToday: earned + awarded, dayIndex: unixDayIndex(now) },
    awarded,
    capReached: earned + awarded >= dailyCap,
  }
}
