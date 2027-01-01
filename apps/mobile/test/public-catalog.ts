import { blockedFetch } from './network-guard'

// Synthetic responses in the shapes of docs/API.md, for screens that read public routes with the global fetch.
const GAME_ID = '00000000-0000-4000-8000-000000000001'
const snapshot = { snapshotId: 'test-snapshot', asOf: '2026-12-31T00:00:00Z' }

const discovery = {
  ...snapshot,
  availability: 'notProvided',
  collections: null,
  stories: null,
  preferenceVocabulary: { version: 1, ids: ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics'] },
}

const releases = { ...snapshot, complete: true, items: [], nextCursor: null }

const details = (slug: string) => ({
  ...snapshot,
  gameId: GAME_ID,
  slug,
  availability: 'notProvided',
  deliveryFormat: 'androidApk',
  descriptionLong: null,
  copyright: null,
  supportUrl: null,
  trailer: null,
  relatedGameSlugs: null,
  awards: null,
  capabilities: {
    orientation: null,
    offlineSupported: null,
    oneHandedSupported: null,
    sessionMinutes: null,
    playModes: null,
    preferenceTags: null,
  },
  capabilitiesProvenance: null,
})

const release = (slug: string) => ({
  gameId: GAME_ID,
  slug,
  publicationVersion: 1,
  state: 'live',
  changedAt: '2026-12-31T00:00:00Z',
  release: {
    publishedRevisionId: 'rev-1',
    artifactId: `art-${slug}`,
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
  withdrawal: null,
})

function responseFor(path: string): unknown {
  if (path.endsWith('/v1/catalog/discovery')) return discovery
  if (path.endsWith('/v1/catalog/releases')) return releases
  const [, slug, route] = /\/v1\/catalog\/games\/([^/]+)\/(details|release)$/.exec(path) ?? []
  if (!slug) return undefined
  return route === 'details' ? details(slug) : release(slug)
}

/**
 * Stub with `vi.stubGlobal('fetch', publicCatalogFetch)`. Any other request still fails the test.
 * It is one stable function because the app keeps the first `fetch` it sees for these routes.
 */
export const publicCatalogFetch: typeof fetch = async (input, init) => {
  const isGet = !(input instanceof Request) && (init?.method ?? 'GET') === 'GET'
  const body = isGet ? responseFor(new URL(String(input)).pathname) : undefined
  return body === undefined ? blockedFetch(input, init) : Response.json(body)
}
