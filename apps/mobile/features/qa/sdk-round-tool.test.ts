import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAuthSessionId, getAuthToken, setAuthToken } from '@/features/data/auth-token'
import { createApiClient, DEFAULT_API_BASE } from '@/features/data/client'
import { createGameHandoff } from '@/features/install/handoff'
import { createSdkRoundTool } from './sdk-round-tool'

const NOW = Date.parse('2027-01-01T10:00:00.000Z')
const EXPIRES_AT = '2027-01-01T10:02:00.000Z'
const CODE = 'c0de'.repeat(16)
const BEARER = 'bearer-fixture'
const WALLET = 'WalletFixture'
const SGT = 'SgtFixture'
const REQUEST_ID = '0b0e7c1e-5f0a-4a57-9a0e-0123456789ab'
const PLAYER = {
  sgtMint: SGT,
  wallet: WALLET,
  seekerVerified: true,
  displayName: null,
  azc: { balance: 40, earnedToday: 10, dailyCap: 100 },
  rank: null,
  pixelsSprayed: 0,
  hasSeasonPass: false,
}

const json = (body: unknown, status: number, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers })
const handoffBody = (code = CODE, expiresAt = EXPIRES_AT) => ({
  code,
  deepLinkUri: `azcade://x?code=${code}`,
  expiresAt,
})

const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => [level] as const)

function setup(respond: typeof fetch) {
  const fetchFn = vi.fn<typeof fetch>(respond)
  const show = vi.fn<(title: string, message: string) => void>()
  const clip = { text: '', focused: true, writes: [] as string[] }
  let focus = () => undefined as void
  const client = createApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchFn })
  const tool = createSdkRoundTool({
    createHandoff: (slug) => createGameHandoff(slug, 'auth', undefined, fetchFn),
    getPlayer: client.getPlayer,
    isSignedIn: () => getAuthToken() !== null,
    getSessionId: getAuthSessionId,
    clipboard: {
      getString: async () => (clip.focused ? clip.text : ''),
      setString: (text) => {
        clip.writes.push(text)
        clip.text = text
      },
    },
    onFocus: (listener) => {
      focus = listener
    },
    schedule: (callback, delayMs) => void setTimeout(callback, delayMs),
    now: Date.now,
    show,
  })
  return {
    tool,
    fetchFn,
    show,
    clip,
    focus: async () => {
      focus()
      await vi.advanceTimersByTimeAsync(0)
    },
    message: () => show.mock.calls.at(-1)?.[1] ?? '',
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  for (const [level] of logs) vi.spyOn(console, level)
  setAuthToken(BEARER)
})

afterEach(() => {
  for (const [level] of logs) expect(console[level]).not.toHaveBeenCalled()
  setAuthToken(null)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function expectRedacted(show: ReturnType<typeof setup>['show']) {
  const shown = JSON.stringify(show.mock.calls)
  for (const secret of [CODE, BEARER, WALLET, SGT]) expect(shown).not.toContain(secret)
}

describe('Copy SDK test code', () => {
  it('copies an auth code for the fixed game and shows only success and the expiry', async () => {
    const t = setup(async () => json(handoffBody(), 201))
    await t.tool.copyTestCode()
    expect(JSON.parse(String(t.fetchFn.mock.calls[0]?.[1]?.body))).toEqual({
      gameSlug: 'sdk-target-verification',
      purpose: 'auth',
    })
    expect(t.clip.text).toBe(CODE)
    expect(t.message()).toContain('Code copied')
    expect(t.message()).toContain(`${EXPIRES_AT} (in about 120 s)`)
    expectRedacted(t.show)
  })

  it('creates one code when the entry is pressed twice', async () => {
    const t = setup(async () => json(handoffBody(), 201))
    await Promise.all([t.tool.copyTestCode(), t.tool.copyTestCode()])
    expect(t.fetchFn).toHaveBeenCalledTimes(1)
    await t.tool.copyTestCode()
    expect(t.fetchFn).toHaveBeenCalledTimes(2)
  })

  it('discards the code when the session changes during the request', async () => {
    const t = setup(async () => {
      setAuthToken('another-session')
      return json(handoffBody(), 201)
    })
    await t.tool.copyTestCode()
    expect(t.clip.writes).toEqual([])
    expect(t.message()).toContain('session changed')
  })

  it('does not claim success when the clipboard did not take the code', async () => {
    const t = setup(async () => json(handoffBody(), 201))
    t.clip.focused = false
    await t.tool.copyTestCode()
    expect(t.message()).toContain('Could not confirm the copy')
  })

  it('clears the code after expiry, not before', async () => {
    const t = setup(async () => json(handoffBody(), 201))
    await t.tool.copyTestCode()
    await vi.advanceTimersByTimeAsync(119_000)
    await t.focus()
    expect(t.clip.text).toBe(CODE)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(t.clip.text).toBe('')
  })

  it('leaves other clipboard content alone', async () => {
    const t = setup(async () => json(handoffBody(), 201))
    await t.tool.copyTestCode()
    t.clip.text = 'copied by the user'
    await vi.advanceTimersByTimeAsync(121_000)
    await t.focus()
    expect(t.clip.writes).toEqual([CODE])
  })

  it('clears on the next focus when the clipboard was unreadable at expiry', async () => {
    const t = setup(async () => json(handoffBody(), 201))
    await t.tool.copyTestCode()
    t.clip.focused = false
    await vi.advanceTimersByTimeAsync(300_000)
    expect(t.clip.text).toBe(CODE)
    t.clip.focused = true
    await t.focus()
    expect(t.clip.text).toBe('')
  })

  it('keeps a newer code when the timer of an older one fires', async () => {
    const newer = 'b'.repeat(64)
    const bodies = [handoffBody(), handoffBody(newer, '2027-01-01T10:03:00.000Z')]
    const t = setup(async () => json(bodies.shift(), 201))
    await t.tool.copyTestCode()
    await vi.advanceTimersByTimeAsync(60_000)
    await t.tool.copyTestCode()
    await vi.advanceTimersByTimeAsync(61_000)
    expect(t.clip.text).toBe(newer)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.clip.text).toBe('')
  })
})

describe('Show AZC summary', () => {
  it('reads /v1/me each time and shows no identity', async () => {
    const t = setup(async () => json(PLAYER, 200))
    await t.tool.showSummary()
    await t.tool.showSummary()
    expect(t.fetchFn).toHaveBeenCalledTimes(2)
    expect(String(t.fetchFn.mock.calls[0]?.[0])).toMatch(/\/v1\/me$/)
    expect(t.message().split('\n')).toEqual([
      'seekerVerified: true',
      'balance: 40',
      'earnedToday: 10',
      'dailyCap: 100',
      'Device time: 2027-01-01T10:00:00.000Z',
    ])
    expectRedacted(t.show)
  })

  it('shows a missing daily cap as not set', async () => {
    const t = setup(async () => json({ ...PLAYER, azc: { ...PLAYER.azc, dailyCap: null } }, 200))
    await t.tool.showSummary()
    expect(t.message()).toContain('dailyCap: not set')
  })

  it('discards the summary when the session changes during the request', async () => {
    const t = setup(async () => {
      setAuthToken('another-session')
      return json(PLAYER, 200)
    })
    await t.tool.showSummary()
    expect(t.message()).toContain('session changed')
    expect(t.message()).not.toContain('balance')
  })
})

describe.each(['copyTestCode', 'showSummary'] as const)('%s errors', (action) => {
  // The server text repeats every secret, so these also prove that no server message is shown.
  const leaky = { error: { code: 'INTERNAL', message: `${CODE} ${BEARER} ${WALLET} ${SGT}` } }

  it('asks a signed-out player to sign in without calling the API', async () => {
    setAuthToken(null)
    const t = setup(async () => json({}, 200))
    await t.tool[action]()
    expect(t.fetchFn).not.toHaveBeenCalled()
    expect(t.message()).toContain('Signed out')
  })

  it('reports an expired session with its status and a missing request ID', async () => {
    const t = setup(async () => json(leaky, 401))
    await t.tool[action]()
    expect(t.message()).toBe('Session expired or rejected. Sign in again.\nHTTP status: 401\nRequest ID: missing')
  })

  it('reports an API error with its status and request ID', async () => {
    const t = setup(async () => json(leaky, 503, { 'sb-request-id': REQUEST_ID }))
    await t.tool[action]()
    expect(t.message()).toBe(`API error.\nHTTP status: 503\nRequest ID: ${REQUEST_ID}`)
    expectRedacted(t.show)
  })

  it('does not show a request ID header that is not a UUID', async () => {
    const t = setup(async () => json(leaky, 500, { 'x-request-id': CODE }))
    await t.tool[action]()
    expect(t.message()).toContain('Request ID: missing')
    expectRedacted(t.show)
  })

  it('reports a network failure without an invented status', async () => {
    const t = setup(async () => {
      throw new Error(`failed for ${BEARER}`)
    })
    await t.tool[action]()
    expect(t.message()).toContain('Network error')
    expect(t.message()).not.toContain('HTTP status')
    expectRedacted(t.show)
  })

  it('reports an unusable success body without quoting it', async () => {
    const t = setup(async () => new Response(`${CODE} ${WALLET}`, { status: 200 }))
    await t.tool[action]()
    expect(t.message()).toContain('Unexpected API response')
    expect(t.clip.writes).toEqual([])
    expectRedacted(t.show)
  })
})
