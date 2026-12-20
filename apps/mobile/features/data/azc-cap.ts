/**
 * Daily $AZC cap rule: reset the daily counter when the unix day changes, then clamp the amount
 * to what is left under the cap. Off-chain in Season 0 Postgres, on-chain in Phase 3 (Decision 0011).
 */

export interface DailyAzcState {
  balance: number
  earnedToday: number
  /** Unix day of the last grant. */
  dayIndex: number
}

export interface AzcGrantOutcome {
  state: DailyAzcState
  awarded: number
  /** True when the player is at the cap after this grant. */
  capReached: boolean
}

const MS_PER_DAY = 86_400_000

export function unixDayIndex(now: Date): number {
  return Math.floor(now.getTime() / MS_PER_DAY)
}

function assertAzcAmount(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`)
  }
}

/** $AZC earned today, after the day reset. */
export function earnedToday(state: DailyAzcState, now: Date): number {
  return unixDayIndex(now) === state.dayIndex ? state.earnedToday : 0
}

export function remainingToday(state: DailyAzcState, dailyCap: number, now: Date): number {
  return Math.max(0, dailyCap - earnedToday(state, now))
}

export function applyAzcGrant(state: DailyAzcState, requested: number, dailyCap: number, now: Date): AzcGrantOutcome {
  assertAzcAmount('requested', requested)
  assertAzcAmount('dailyCap', dailyCap)
  const earned = earnedToday(state, now)
  const awarded = Math.min(requested, Math.max(0, dailyCap - earned))
  return {
    state: { balance: state.balance + awarded, earnedToday: earned + awarded, dayIndex: unixDayIndex(now) },
    awarded,
    capReached: earned + awarded >= dailyCap,
  }
}
