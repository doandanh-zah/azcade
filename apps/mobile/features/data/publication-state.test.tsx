import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, act, waitFor } from '@testing-library/react-native'
import type { Publication } from './catalog-release'
import {
  observePublication,
  getObservedPublication,
  publicationRemoved,
  useGlobalPublications,
} from './publication-state'

const slug = '22222222-2222-4222-8222-222222222222'
const live = (publicationVersion: number): Publication => ({
  slug,
  gameId: '11111111-1111-4111-8111-111111111111',
  publicationVersion,
  state: 'live',
  changedAt: '2026-12-31T00:00:00Z',
  withdrawal: null,
  release: {
    publishedRevisionId: 'revision',
    artifactId: 'artifact',
    apkSha256: 'a'.repeat(64),
    byteLength: null,
    publishedAt: null,
    versionName: null,
    versionCode: null,
    packageName: null,
    signingCertificateSha256: null,
    identityVerification: { status: 'unverified', verifiedAt: null, verificationProfileId: null },
    releaseNotes: null,
  },
})
const tombstone = (version: number): Publication => ({
  ...live(version),
  state: 'withdrawn',
  release: null,
  withdrawal: { effectiveAt: '2026-12-31T00:00:00Z', reasonCode: 'publisherWithdrawn' },
})

it('treats an inherited object key as an absent publication', () => {
  const cache = new QueryClient()
  cache.setQueryData(['publication-state'], {})
  expect(publicationRemoved(cache, 'constructor')).toBe(false)
  const item = { ...live(1), slug: 'constructor' }
  expect(observePublication(cache, item)).toEqual(item)
  expect(getObservedPublication(cache, 'constructor')).toEqual(item)
})

it('compares explicit tombstones monotonically without a UUID-looking slug guess', () => {
  const cache = new QueryClient()
  observePublication(cache, live(1))
  expect(publicationRemoved(cache, slug)).toBe(false)
  expect(publicationRemoved(cache, live(1).gameId)).toBe(false)
  observePublication(cache, tombstone(2))
  expect(publicationRemoved(cache, slug)).toBe(true)
  expect(getObservedPublication(cache, slug)).toEqual(tombstone(2))
  observePublication(cache, live(3))
  expect(publicationRemoved(cache, slug)).toBe(false)
  expect(observePublication(cache, tombstone(2))).toEqual(live(3))
  expect(publicationRemoved(cache, slug)).toBe(false)
})

it('accepts an explicit cold-start tombstone but never derives one from missing data', () => {
  const cache = new QueryClient()
  expect(publicationRemoved(cache, slug)).toBe(false)
  observePublication(cache, tombstone(3))
  expect(publicationRemoved(cache, slug)).toBe(true)
  observePublication(cache, live(2))
  expect(publicationRemoved(cache, slug)).toBe(true)
  expect(getObservedPublication(cache, slug)).toEqual(tombstone(3))
})

it('shares newer direct-detail and global observations, retaining a cached live baseline', () => {
  const cache = new QueryClient()
  cache.setQueryData(['game-release', slug], live(4))
  observePublication(cache, tombstone(5))
  expect(publicationRemoved(cache, slug)).toBe(true)
  cache.setQueryData(['game-release', slug], live(7))
  expect(observePublication(cache, tombstone(6))).toEqual(live(7))
  expect(publicationRemoved(cache, slug)).toBe(false)
  expect(observePublication(cache, { ...tombstone(8), gameId: '33333333-3333-4333-8333-333333333333' })).toEqual(
    live(7),
  )
  expect(publicationRemoved(cache, slug)).toBe(false)
})

let current: ReturnType<typeof useGlobalPublications>
function Probe() {
  const value = useGlobalPublications()
  useEffect(() => {
    current = value
  }, [value])
  return null
}
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
})
it('refreshes only the complete global feed and preserves observed state after an HTTP failure', async () => {
  const feed = (items: Publication[]) => ({
    snapshotId: 'snapshot',
    asOf: '2026-12-31T00:00:00Z',
    items,
    nextCursor: null,
    complete: true,
  })
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(feed([live(1)]))))
    .mockResolvedValueOnce(new Response(JSON.stringify(feed([tombstone(2)]))))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 }))
  vi.stubGlobal('fetch', request)
  const cache = new QueryClient()
  await render(
    <QueryClientProvider client={cache}>
      <Probe />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(current.observations[slug]?.publication.state).toBe('live'))
  await act(async () => {
    await current.refetch()
  })
  await waitFor(() => expect(publicationRemoved(cache, slug)).toBe(true))
  await act(async () => {
    await current.refetch()
  })
  expect(publicationRemoved(cache, slug)).toBe(true)
  expect(request).toHaveBeenCalledTimes(3)
  for (const [url] of request.mock.calls) expect(String(url)).toMatch(/\/v1\/catalog\/releases\?limit=50$/)
})
