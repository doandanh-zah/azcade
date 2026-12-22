import { describe, expect, it, vi } from 'vitest'
import { getApiBaseUrl } from '@/features/data/client'
import { createAndroidLoginClient } from './android-login-client'

const gameId = 'b1219549-9ef9-4735-9182-48d6ccb80f8d'
const revisionId = 'aff30561-00bf-46cd-8062-f47d9f03ad30'
const request = { gameId, playerBearer: 'test-player-session' }
const nativeRequest = { ...request, registrationVersion: 3, loginState: 'a'.repeat(64) }

const registration = {
  gameId,
  registrationVersion: 3,
  status: 'active',
  displayName: 'Sample Game',
  androidPackageName: 'com.example.game',
  androidSigningCertificateSha256: 'b'.repeat(64),
  callerActivityClass: 'com.azcade.sdk.LoginBridgeActivity',
  callbackTransport: 'activity-result-v1',
  callbackDataUri: 'azcade-game://sample-game/login-result',
  publishedRevisionId: revisionId,
  evidenceRevisionId: revisionId,
  evidenceApkSha256: 'c'.repeat(64),
  verifiedAt: '2026-12-22T11:50:00+00:00',
}
const response = {
  code: 'd'.repeat(64),
  deepLinkUri: 'azcade://handoff?ignored=true',
  expiresAt: '2099-01-01T00:00:00Z',
}

function fixture(status: number, payload: unknown) {
  const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload, { status }))
  return { fetchFn, client: createAndroidLoginClient(fetchFn) }
}

describe('Android login Lobby transport', () => {
  it('reads only the selected registration with a Player bearer and no cache or redirect', async () => {
    const { fetchFn, client } = fixture(200, registration)
    const { signal } = new AbortController()
    await expect(client.readRegistration({ ...request, signal })).resolves.toEqual(registration)
    expect(fetchFn).toHaveBeenCalledExactlyOnceWith(
      new URL(`v1/sdk/android-registration/${gameId}`, getApiBaseUrl()).toString(),
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer test-player-session' },
        body: undefined,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal,
      }),
    )
  })

  it.each([
    { gameId: revisionId },
    { status: 'revoked' },
    { registrationVersion: Number.MAX_SAFE_INTEGER + 1 },
    { callerActivityClass: 'com.example.NotTheBridge' },
    { callbackTransport: 'deep-link' },
    { callbackDataUri: 'azcade-game://sample-game/login-result?next=x' },
    { androidSigningCertificateSha256: 'B'.repeat(64) },
    { evidenceRevisionId: gameId },
  ])('rejects registration that violates the contract: %j', async (patch) => {
    const { client } = fixture(200, { ...registration, ...patch })
    await expect(client.readRegistration(request)).rejects.toMatchObject({ code: 'INTERNAL' })
  })

  it('creates a version-bound auth handoff and discards legacy deepLinkUri', async () => {
    const { fetchFn, client } = fixture(201, response)
    await expect(client.createHandoff(nativeRequest)).resolves.toEqual({
      code: response.code,
      expiresAt: response.expiresAt,
    })
    expect(fetchFn).toHaveBeenCalledOnce()
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe(new URL('v1/handoff/create', getApiBaseUrl()).toString())
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      gameId,
      purpose: 'auth',
      payload: { loginState: nativeRequest.loginState },
      androidLogin: { protocolVersion: 1, registrationVersion: 3 },
    })
  })

  it.each([
    [409, 'LOGIN_REGISTRATION_CHANGED'],
    [503, 'SDK_NOT_CONFIGURED'],
  ])('surfaces HTTP %i and never retries with a legacy handoff', async (status, code) => {
    const { fetchFn, client } = fixture(status, { error: { code, message: 'untrusted error detail' } })
    await expect(client.createHandoff(nativeRequest)).rejects.toMatchObject({ code, status })
    expect(fetchFn).toHaveBeenCalledOnce()
  })

  it.each([{ code: 'short' }, { expiresAt: '2000-01-01T00:00:00Z' }])('rejects invalid handoff: %j', async (patch) => {
    const { client } = fixture(201, { ...response, ...patch })
    await expect(client.createHandoff(nativeRequest)).rejects.toMatchObject({ code: 'INTERNAL' })
  })

  it('never makes a request with an invalid game, bearer, version or state', async () => {
    const { fetchFn, client } = fixture(201, response)
    await expect(client.readRegistration({ ...request, gameId: '../path' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    await expect(client.createHandoff({ ...nativeRequest, playerBearer: '' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    await expect(client.createHandoff({ ...nativeRequest, registrationVersion: 0 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    await expect(client.createHandoff({ ...nativeRequest, loginState: 'A'.repeat(64) })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })
})
