import { afterEach, describe, expect, it, vi } from 'vitest'
import { setAuthToken } from '@/features/data/auth-token'
import { createGameHandoff } from './handoff'

afterEach(() => setAuthToken(null))
describe('SDK game handoff', () => {
  it('sends the player bearer only to API and creates a game-bound single-use code', async () => {
    setAuthToken('test-session')
    const handoff = { code: 'a'.repeat(64), deepLinkUri: 'azcade://sdk/handoff', expiresAt: '2099-01-01T00:00:00Z' }
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(handoff), { status: 201 }))
    expect(await createGameHandoff('game', 'auth', undefined, fetchFn)).toEqual(handoff)
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain('/v1/handoff/create')
    expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body))).toEqual({ gameSlug: 'game', purpose: 'auth' })
  })
  it('does not contact API without player authentication', async () => {
    const fetchFn = vi.fn<typeof fetch>()
    await expect(createGameHandoff('game', 'auth', undefined, fetchFn)).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(fetchFn).not.toHaveBeenCalled()
  })
  it('keeps the error code and message and adds the HTTP status', async () => {
    setAuthToken('test-session')
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 503 }))
    await expect(createGameHandoff('game', 'auth', undefined, fetchFn)).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'Game handoff unavailable (503).',
      http: { status: 503, requestId: null },
    })
  })
  it('does not quote an unreadable body, which may hold the code', async () => {
    setAuthToken('test-session')
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response('a'.repeat(64), { status: 201 }))
    await expect(createGameHandoff('game', 'auth', undefined, fetchFn)).rejects.toMatchObject({
      message: 'Invalid game handoff response.',
    })
  })
})
