import type { AzcadeClient, RoundResult, RoundSession } from '../data/types'

/** Gate 1 only. The mock confirms a pending result on its next read. Never submit the same session twice. */
export async function finishMockRound(client: AzcadeClient, session: RoundSession, onPending: () => void) {
  let result = await client.submitRoundResult(session.sessionId, {
    outcome: 'complete',
    score: 0,
    durationMs: Math.max(0, Date.now() - Date.parse(session.startedAt)),
  })
  if (result.status === 'pending') {
    onPending()
    result = await client.getRoundResult(session.sessionId)
  }
  return result
}

/** MOCK achievement trigger for the demo. The client owns both the reward and the shared daily cap. */
export async function unlockMockAchievement(client: AzcadeClient, gameId: string, result: RoundResult) {
  if (result.status !== 'confirmed' && result.status !== 'capReached') return
  const achievements = await client.getAchievements(gameId)
  const next = achievements.find(({ state }) => state.kind === 'locked')
  if (next) return client.unlockAchievement(next.id)
}
