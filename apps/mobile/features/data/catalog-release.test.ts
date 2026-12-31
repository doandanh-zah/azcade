import { expect, it, vi } from 'vitest'
import { canUpdate, createReleaseClient, parsePublication, ProviderError } from './catalog-release'

const at = '2026-12-31T00:00:00Z'
const release = {
  publishedRevisionId: 'revision',
  artifactId: 'artifact',
  apkSha256: 'a'.repeat(64),
  byteLength: null,
  publishedAt: null,
  versionName: null,
  versionCode: null,
  packageName: null,
  signingCertificateSha256: null,
  releaseNotes: null,
  identityVerification: { status: 'unverified', verifiedAt: null, verificationProfileId: null },
}
const publication = {
  gameId: '09b6123a-9c0e-4798-ba37-da60377de2ad',
  slug: 'catalog-slug',
  publicationVersion: 1,
  state: 'live',
  changedAt: at,
  release,
  withdrawal: null,
}
const page = (items: unknown[], nextCursor: string | null = null, snapshotId = 'snapshot') => ({
  snapshotId,
  asOf: at,
  items,
  nextCursor,
  complete: nextCursor === null,
})
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers })

it('keeps nullable provenance and slug separate from database identity, never enabling Update', () => {
  const item = parsePublication(publication)
  expect(item.gameId).not.toBe(item.slug)
  expect(item.release?.byteLength).toBeNull()
  expect(item.release?.publishedAt).toBeNull()
  expect(
    canUpdate(item, { packageName: 'com.qa.game', signingCertificateSha256: 'b'.repeat(64), versionCode: 1 }),
  ).toBe(false)
  expect(() =>
    parsePublication({
      ...publication,
      release: { ...release, identityVerification: { ...release.identityVerification, status: 'verified' } },
    }),
  ).toThrow(ProviderError)
})
it('requires every verified identity field plus matching native package/certificate and a greater version', () => {
  const item = parsePublication({
    ...publication,
    release: {
      ...release,
      byteLength: 100,
      packageName: 'com.qa.game',
      versionName: '2',
      versionCode: 2,
      signingCertificateSha256: 'b'.repeat(64),
      identityVerification: { status: 'verified', verifiedAt: at, verificationProfileId: 'profile' },
    },
  })
  const local = { packageName: 'com.qa.game', signingCertificateSha256: 'b'.repeat(64), versionCode: 1 }
  expect(canUpdate(item, local)).toBe(true)
  expect(canUpdate(item)).toBe(false)
  expect(canUpdate(item, { ...local, versionCode: 2 })).toBe(false)
  expect(canUpdate(item, { ...local, signingCertificateSha256: 'c'.repeat(64) })).toBe(false)
})
it('accumulates the complete global snapshot with exact URL-only ETag reuse', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(page([publication], 'cursor'), 200, { ETag: 'first' }))
    .mockResolvedValueOnce(json(page([]), 200, { ETag: 'last' }))
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
  const client = createReleaseClient('https://example.invalid/api', request)
  expect((await client.releases()).items).toHaveLength(1)
  expect((await client.releases()).items).toHaveLength(1)
  expect(request.mock.calls[0][0]).toBe('https://example.invalid/api/v1/catalog/releases?limit=50')
  expect(request.mock.calls[1][1]).toEqual({ headers: {} })
  expect(request.mock.calls[2][1]).toEqual({ headers: { 'If-None-Match': 'first' } })
  expect(request.mock.calls[3][1]).toEqual({ headers: { 'If-None-Match': 'last' } })
})
it.each(['mixed', 'cycle', 'incomplete'])(
  'rejects %s snapshot pages without returning partial results',
  async (kind) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(json(page([publication], 'cursor')))
    request.mockResolvedValueOnce(
      json(
        kind === 'mixed'
          ? page([], null, 'different')
          : kind === 'cycle'
            ? page([], 'cursor')
            : { ...page([]), complete: false },
      ),
    )
    await expect(createReleaseClient('https://example.invalid', request).releases()).rejects.toThrow(ProviderError)
  },
)
it('restarts expired snapshots once without mixing items, then preserves 409', async () => {
  const expired = () => json({ error: { code: 'SNAPSHOT_EXPIRED' } }, 409)
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(page([publication], 'expired-cursor'), 200, { ETag: 'expired-first' }))
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(json(page([])))
  expect((await createReleaseClient('https://example.invalid', request).releases()).items).toEqual([])
  expect(request.mock.calls[2][1]).toEqual({ headers: {} })
  const repeated = vi.fn<typeof fetch>().mockImplementation(async () => expired())
  await expect(createReleaseClient('https://example.invalid', repeated).releases()).rejects.toMatchObject({
    status: 409,
  })
  expect(repeated).toHaveBeenCalledTimes(2)
})
it('does not turn 404, malformed body, unrelated 304 or mismatched slug into a tombstone', async () => {
  for (const response of [
    json({ error: { code: 'NOT_FOUND' } }, 404),
    json({}),
    new Response(null, { status: 304 }),
    json({ ...publication, slug: 'other' }),
  ]) {
    await expect(
      createReleaseClient('https://example.invalid', vi.fn<typeof fetch>().mockResolvedValue(response)).release(
        publication.slug,
      ),
    ).rejects.toThrow(ProviderError)
  }
})
it('reads versions without conflating current position with historic publication time', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(json(page([{ ...release, isCurrent: true }])))
  expect((await createReleaseClient('https://example.invalid', request).versions('a/b')).items[0]).toMatchObject({
    publishedAt: null,
    isCurrent: true,
  })
  expect(request.mock.calls[0][0]).toContain('a%2Fb/versions')
})
