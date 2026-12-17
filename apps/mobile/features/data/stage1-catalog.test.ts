import { describe, expect, it, vi } from 'vitest'
import { createStage1CatalogClient, isStage1CatalogError } from './stage1-catalog'

const HEX = '0'.repeat(64)
const BASE = 'https://api.example.invalid/api'
const img = (url: string) => ({ kind: 'url', url })
const dest = (o: Record<string, unknown> = {}) => ({
  kind: 'azcadeApk',
  artifactId: 'a1',
  publishedRevisionId: 'rev-1',
  ...o,
})
const LAUNCH = {
  packageName: 'invalid.ex',
  versionName: '1.0',
  versionCode: 1,
  sha256: HEX,
  signingCertificateSha256: HEX,
  destination: dest(),
}
const makeGame = (o: Record<string, unknown> = {}) => ({
  id: 'example-game',
  name: 'Example Game',
  maker: null,
  category: 'action',
  themeKey: 'cometCourier',
  icon: img('https://cdn.example.invalid/icon.png'),
  keyArt: img('https://cdn.example.invalid/art.png'),
  screenshots: [img('https://cdn.example.invalid/shot-1.png')],
  description: 'Synthetic contract example',
  publishedRevisionId: 'rev-1',
  launch: LAUNCH,
  rewardEligibility: { eligible: false },
  ...o,
})
const withLaunch = (patch: Record<string, unknown>) => makeGame({ launch: { ...LAUNCH, ...patch } })
const makeDl = (over: Record<string, unknown> = {}) => ({
  publishedRevisionId: 'rev-1',
  downloadUrl: 'https://storage.example.invalid/signed?token=secret',
  expiresAt: '2026-12-20T00:00:00Z',
  sha256: HEX,
  byteLength: 1024,
  ...over,
})
const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
const oneShot = (res: Response) =>
  createStage1CatalogClient({ baseUrl: BASE, fetch: vi.fn<typeof fetch>().mockResolvedValueOnce(res), enabled: true })

describe('createStage1CatalogClient', () => {
  it('stays disabled by default and makes zero fetch calls', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    const client = createStage1CatalogClient({ baseUrl: BASE, fetch: fetchMock })
    expect(client.isEnabled()).toBe(false)
    await expect(client.listGames()).rejects.toMatchObject({ code: 'DISABLED', status: null })
    await expect(client.getGame('example-game')).rejects.toMatchObject({ code: 'DISABLED', status: null })
    await expect(client.resolveDownload('example-game', 'rev-1')).rejects.toMatchObject({ code: 'DISABLED' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('validates baseUrl and slug inputs before fetching', async () => {
    const f = vi.fn<typeof fetch>()
    for (const bad of ['http://example.invalid', 'https://u:p@example.invalid', 'https://example.invalid?x=1']) {
      expect(() => createStage1CatalogClient({ baseUrl: bad, fetch: f })).toThrow()
    }
    for (const ok of ['http://localhost:8787', 'http://[::1]:8787']) {
      expect(() => createStage1CatalogClient({ baseUrl: ok, fetch: f })).not.toThrow()
    }
    await expect(
      createStage1CatalogClient({ baseUrl: BASE, fetch: f, enabled: true }).getGame('..'),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    expect(f).not.toHaveBeenCalled()
  })
  it('handles listGames, getGame, and resolveDownload anonymously', async () => {
    const dl = makeDl()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes([makeGame()]))
      .mockResolvedValueOnce(jsonRes(makeGame({ maker: 'Studio A' })))
      .mockResolvedValueOnce(jsonRes(dl))
    const client = createStage1CatalogClient({ baseUrl: BASE, fetch: fetchMock, enabled: true })
    expect(client.isEnabled()).toBe(true)
    expect((await client.listGames())[0].maker).toBeNull()
    expect((await client.getGame('example-game')).maker).toBe('Studio A')
    expect(await client.resolveDownload('example-game', 'rev-1')).toEqual(dl)
    const anon = (method: string, body?: string) =>
      expect.objectContaining({
        method,
        ...(body ? { body } : {}),
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${BASE}/v1/catalog/games`, anon('GET'))
    expect(fetchMock).toHaveBeenNthCalledWith(2, `${BASE}/v1/catalog/games/example-game`, anon('GET'))
    const dlBody = JSON.stringify({ publishedRevisionId: 'rev-1' })
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      `${BASE}/v1/catalog/games/example-game/downloads`,
      anon('POST', dlBody),
    )
    for (const [, init] of fetchMock.mock.calls) expect(new Headers(init?.headers).has('authorization')).toBe(false)
  })
  it.each([
    ['wrong themeKey', makeGame({ themeKey: 'unknownTheme' })],
    ['wrong category', makeGame({ category: 'unknownCat' })],
    ['non-HTTPS image', makeGame({ icon: img('http://cdn.example.invalid/i.png') })],
    ['empty screenshots', makeGame({ screenshots: [] })],
    ['duplicate screenshots', makeGame({ screenshots: [img('https://a.invalid/1'), img('https://a.invalid/1')] })],
    ['mismatched dest rev', withLaunch({ destination: dest({ publishedRevisionId: 'rev-2' }) })],
    ['non-azcadeApk dest', withLaunch({ destination: dest({ kind: 'other' }) })],
    ['versionCode 0', withLaunch({ versionCode: 0 })],
    ['uppercase sha256', withLaunch({ sha256: 'A'.repeat(64) })],
    ['short sha256', withLaunch({ sha256: 'abc123' })],
    ['eligible true', makeGame({ rewardEligibility: { eligible: true } })],
    ['extra field', makeGame({ price: { kind: 'free' } })],
  ])('rejects invalid CatalogGame: %s', async (_label, badPayload) => {
    await expect(oneShot(jsonRes(badPayload)).getGame('g')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
  it.each([
    ['mismatched rev', makeDl({ publishedRevisionId: 'rev-2' })],
    ['non-HTTPS url', makeDl({ downloadUrl: 'http://storage.example.invalid/secret-token-xyz' })],
    ['byteLength 0', makeDl({ byteLength: 0 })],
    ['byteLength null', makeDl({ byteLength: null })],
    ['bad sha256', makeDl({ sha256: 'not-hex' })],
    ['bad expiresAt', makeDl({ expiresAt: 'not-a-date' })],
  ])('rejects invalid CatalogDownloadResolution: %s', async (_label, badPayload) => {
    const err = await oneShot(jsonRes(badPayload))
      .resolveDownload('g', 'rev-1')
      .catch((e: unknown) => e)
    expect(isStage1CatalogError(err)).toBe(true)
    expect(err).toMatchObject({ code: 'INVALID_RESPONSE' })
    expect((err as Error).message).not.toContain('secret-token-xyz')
  })
  it('maps 404, 409, 429, 503, and network errors without retrying POST', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonRes({ error: { code: 'NOT_FOUND' } }, 404))
      .mockResolvedValueOnce(jsonRes({ error: { code: 'CONFLICT' } }, 409))
      .mockResolvedValueOnce(jsonRes({ error: { code: 'RATE_LIMITED' } }, 429, { 'Retry-After': '30' }))
      .mockResolvedValueOnce(jsonRes({ error: { code: 'PILOT_NOT_ACTIVE' } }, 503, { 'Retry-After': '120' }))
      .mockResolvedValueOnce(jsonRes({ error: { code: 'OTHER' } }, 503))
      .mockRejectedValueOnce(new TypeError('offline'))
    const client = createStage1CatalogClient({ baseUrl: BASE, fetch: fetchMock, enabled: true })
    await expect(client.getGame('missing')).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404, retryAfter: null })
    await expect(client.resolveDownload('g', 'rev-old')).rejects.toMatchObject({ code: 'CONFLICT', status: 409 })
    await expect(client.listGames()).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429, retryAfter: '30' })
    await expect(client.listGames()).rejects.toMatchObject({ code: 'PILOT_NOT_ACTIVE', status: 503, retryAfter: '120' })
    await expect(client.listGames()).rejects.toMatchObject({ code: 'INTERNAL', status: 503 })
    await expect(client.resolveDownload('g', 'rev-1')).rejects.toMatchObject({ code: 'NETWORK', status: null })
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })
})
