/**
 * Internal QA only: gives a tester a one-use SDK code and the player's AZC summary around a manual round.
 * This is not the player login flow. Messages are fixed text plus safe numbers. They never include an error
 * message, the code, the bearer, the wallet or the SGT.
 */
import { isClientError } from '@/features/data/client-error'
import type { Player } from '@/features/data/types'
import type { GameHandoff } from '@/features/install/handoff'

export const SDK_TEST_GAME_SLUG = 'sdk-target-verification'
export const COPY_CODE_TITLE = 'Copy SDK test code'
export const AZC_SUMMARY_TITLE = 'Show AZC summary'

/** The timer runs slightly late so the code is already expired when it fires. */
const CLEAR_DELAY_MARGIN_MS = 500

export interface SdkRoundToolDependencies {
  createHandoff: (gameSlug: string) => Promise<GameHandoff>
  getPlayer: () => Promise<Player>
  isSignedIn: () => boolean
  getSessionId: () => number
  clipboard: { getString: () => Promise<string>; setString: (text: string) => void }
  /** Calls back each time the app window gains focus, the only time Android lets it read the clipboard. */
  onFocus: (listener: () => void) => void
  schedule: (callback: () => void, delayMs: number) => void
  now: () => number
  show: (title: string, message: string) => void
}

const SIGNED_OUT = 'Signed out. Sign in, then try again.'
const SESSION_CHANGED = 'The session changed during the request. The result was discarded. Try again.'

function describeError(error: unknown): string {
  if (!isClientError(error)) return 'Unexpected error. No details are shown.'
  const { code, http } = error
  if (!http) {
    if (code === 'UNAUTHORIZED') return SIGNED_OUT
    if (code === 'NETWORK') return 'Network error. No response from the API. Check the connection.'
    return 'Unexpected API response. HTTP status: not reported.'
  }
  let reason = 'API error.'
  if (http.status === 401) reason = 'Session expired or rejected. Sign in again.'
  else if (http.status < 400) reason = 'Unexpected API response. Check that the device clock is correct.'
  return `${reason}\nHTTP status: ${http.status}\nRequest ID: ${http.requestId ?? 'missing'}`
}

export function createSdkRoundTool(deps: SdkRoundToolDependencies) {
  let copied: { code: string; expiresAt: number } | null = null
  let copying = false

  async function clearExpiredCode(): Promise<void> {
    const target = copied
    if (!target || deps.now() < target.expiresAt) return
    let held: string
    try {
      held = await deps.clipboard.getString()
    } catch {
      return
    }
    // Android returns an empty string when the app is not focused. Keep waiting for the next focus.
    if (copied !== target || held === '') return
    copied = null
    if (held === target.code) deps.clipboard.setString('')
  }

  deps.onFocus(() => void clearExpiredCode())

  async function requestAndCopy(): Promise<string> {
    if (!deps.isSignedIn()) return SIGNED_OUT
    const sessionId = deps.getSessionId()
    const handoff = await deps.createHandoff(SDK_TEST_GAME_SLUG)
    if (deps.getSessionId() !== sessionId) return SESSION_CHANGED
    const expiresAt = Date.parse(handoff.expiresAt)
    const remainingMs = Math.max(0, expiresAt - deps.now())
    copied = { code: handoff.code, expiresAt }
    deps.schedule(() => void clearExpiredCode(), remainingMs + CLEAR_DELAY_MARGIN_MS)
    try {
      deps.clipboard.setString(handoff.code)
      // The native module hides write failures, so read the value back.
      if ((await deps.clipboard.getString()) !== handoff.code) throw new Error('not copied')
    } catch {
      return 'Could not confirm the copy. Keep the Lobby open and try again.'
    }
    return `Code copied. Paste it in the game now.\nExpires: ${new Date(expiresAt).toISOString()} (in about ${Math.floor(remainingMs / 1000)} s)`
  }

  async function copyTestCode(): Promise<void> {
    if (copying) return
    copying = true
    try {
      deps.show(COPY_CODE_TITLE, await requestAndCopy().catch(describeError))
    } finally {
      copying = false
    }
  }

  async function readSummary(): Promise<string> {
    if (!deps.isSignedIn()) return SIGNED_OUT
    const sessionId = deps.getSessionId()
    const { seekerVerified, azc, paint } = await deps.getPlayer()
    if (deps.getSessionId() !== sessionId) return SESSION_CHANGED
    const { balance, earnedToday, dailyCap } = azc ?? paint
    return [
      `seekerVerified: ${seekerVerified}`,
      `balance: ${balance}`,
      `earnedToday: ${earnedToday}`,
      `dailyCap: ${dailyCap ?? 'not set'}`,
      `Device time: ${new Date(deps.now()).toISOString()}`,
    ].join('\n')
  }

  async function showSummary(): Promise<void> {
    deps.show(AZC_SUMMARY_TITLE, await readSummary().catch(describeError))
  }

  return { copyTestCode, showSummary }
}
