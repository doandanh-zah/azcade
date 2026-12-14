import type { AzcadeClient, RoundResult, RoundSession } from '../data/types'

/** Gate 1 only. Poll the same session with backoff, including after the player returns Home. */
export async function finishMockRound(client: AzcadeClient, session: RoundSession, onPending: () => void) {
  let result = await client.submitRoundResult(session.sessionId, {
    outcome: 'complete',
    score: 0,
    durationMs: Math.max(0, Date.now() - Date.parse(session.startedAt)),
  })
  if (result.status === 'pending') {
    onPending()
    let delay = 250
    do {
      result = await client.getRoundResult(session.sessionId)
      if (result.status === 'pending') {
        await new Promise((resolve) => setTimeout(resolve, delay))
        delay = Math.min(4000, delay * 2)
      }
    } while (result.status === 'pending')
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
