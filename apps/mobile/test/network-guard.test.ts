import http from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blockedFetch, expectNoBlockedRequests } from './network-guard'

const URL_WITH_PRIVATE_PARTS = 'https://user:pass@api.example.invalid/v1/games?token=private#private'

describe('network guard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fails the test even when the app catches the rejected request', async () => {
    await fetch(URL_WITH_PRIVATE_PARTS, { method: 'post', body: 'private', headers: { 'X-Key': 'private' } }).catch(
      () => undefined,
    )
    let message = ''
    try {
      expectNoBlockedRequests()
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain('Unmocked network request: POST https://api.example.invalid/v1/games\n')
    expect(message).toContain('fails the test even when the app catches the rejected request')
    expect(message).not.toMatch(/private|user|pass@/)
    expect(expectNoBlockedRequests).not.toThrow()
  })

  it('reads the method and URL of a Request object', async () => {
    const request = new Request('https://api.example.invalid/v1/me', { method: 'DELETE' })
    await expect(fetch(request)).rejects.toThrow('DELETE https://api.example.invalid/v1/me')
    expect(expectNoBlockedRequests).toThrow()
  })

  it('stays active after mocks and stubbed globals are restored', async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response('mocked'))
    vi.stubGlobal('fetch', mock)
    expect(await (await fetch('https://api.example.invalid/')).text()).toBe('mocked')
    expect(expectNoBlockedRequests).not.toThrow()

    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    expect(globalThis.fetch).toBe(blockedFetch)
  })

  it('blocks requests that skip the global fetch', async () => {
    await new Promise((resolve) => http.get('http://api.example.invalid/v1/games').on('error', resolve))
    expect(expectNoBlockedRequests).toThrow('Unmocked network request: CONNECT api.example.invalid:80\n')
  })
})
