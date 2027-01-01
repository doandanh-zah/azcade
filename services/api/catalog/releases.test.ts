// Repository fixtures implement asynchronous production reads without I/O.
// deno-lint-ignore-file require-await
import { createApp } from '../app.ts'
import { ReleaseReadError, type ReleaseRepository } from './releases.ts'

function assert(value: unknown, message = 'Assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
const ID = '10000000-0000-4000-8000-000000000514'
const REV = '20000000-0000-4000-8000-000000000514'
const ART = '30000000-0000-4000-8000-000000000514'
const AT = '2026-12-30T00:00:00Z'
function release() {
  return {
    publishedRevisionId: REV,
    artifactId: ART,
    apkSha256: 'a'.repeat(64),
    byteLength: null,
    publishedAt: null,
    versionName: null,
    versionCode: null,
    packageName: null,
    signingCertificateSha256: null,
    identityVerification: {
      status: 'unverified',
      verifiedAt: null,
      verificationProfileId: null,
    },
    releaseNotes: null,
  }
}
function item() {
  return {
    gameId: ID,
    slug: 'synthetic-qa',
    publicationVersion: 1,
    state: 'live',
    changedAt: AT,
    release: release(),
    withdrawal: null,
  }
}
function page(items: unknown[] = [item()], nextCursor: string | null = null) {
  return {
    snapshotId: 'synthetic-snapshot',
    asOf: AT,
    items,
    nextCursor,
    complete: nextCursor === null,
  }
}
function fixture(overrides: Partial<ReleaseRepository> = {}, enabled = true) {
  const calls: unknown[][] = []
  const repository: ReleaseRepository = {
    async page(cursor, limit) {
      calls.push(['feed', cursor, limit])
      return page()
    },
    async current(slug) {
      calls.push(['current', slug])
      return item()
    },
    async versions(slug, cursor, limit) {
      calls.push(['versions', slug, cursor, limit])
      return {
        snapshotId: 'history',
        asOf: AT,
        items: [{ ...release(), isCurrent: true }],
        nextCursor: null,
      }
    },
    ...overrides,
  }
  const app = createApp(
    { cluster: 'devnet', programId: null },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { enabled, repository },
  )
  return { app, calls }
}

Deno.test('release provider defaults off and preserves health without touching repository', async () => {
  const { app, calls } = fixture({}, false)
  for (
    const path of [
      '/api/v1/catalog/releases',
      '/api/v1/catalog/games/synthetic-qa/release',
      '/api/v1/catalog/games/synthetic-qa/versions',
    ]
  ) {
    const r = await app.request(path)
    assert(
      r.status === 503 &&
        (await r.json()).error.code === 'LOBBY_DATA_NOT_CONFIGURED',
    )
  }
  assert((await app.request('/api/v1/health')).status === 200)
  assert(calls.length === 0)
  assert(
    (await createApp({ cluster: 'devnet', programId: null }).request(
      '/api/v1/catalog/releases',
    )).status === 503,
  )
})

Deno.test('release feed preserves unknown identity and baseline publication time, IDs remain distinct', async () => {
  const { app, calls } = fixture()
  const r = await app.request('/api/v1/catalog/releases')
  assert(r.status === 200)
  const body = await r.json()
  assert(body.items[0].gameId === ID && body.items[0].slug === 'synthetic-qa')
  assert(
    body.items[0].release.publishedAt === null &&
      body.items[0].release.byteLength === null &&
      body.items[0].release.versionCode === null,
  )
  assert(body.complete === true && body.nextCursor === null)
  assert(JSON.stringify(calls) === JSON.stringify([['feed', null, 20]]))
})

Deno.test('single and empty snapshots complete, nonterminal cursors do not imply complete coverage', async () => {
  const empty = fixture({ page: async () => page([]) }).app
  const r = await empty.request('/api/v1/catalog/releases')
  const body = await r.json()
  assert(r.status === 200 && body.complete === true && body.items.length === 0)
  const { app, calls } = fixture({
    page: async (cursor, limit) => {
      calls.push([cursor, limit])
      return page([item()], 'next-page')
    },
  })
  const next = await app.request(
    '/api/v1/catalog/releases?cursor=page-two&limit=1',
  )
  assert(next.status === 200 && (await next.json()).complete === false)
  assert(JSON.stringify(calls[0]) === JSON.stringify(['page-two', 1]))
})

Deno.test('withdrawal requires an explicit matching tombstone, absence is 404', async () => {
  const withdrawn = {
    ...item(),
    publicationVersion: 2,
    state: 'withdrawn',
    release: null,
    withdrawal: { effectiveAt: AT, reasonCode: 'publisherWithdrawn' },
  }
  const app = fixture({ current: async () => withdrawn }).app
  const r = await app.request('/api/v1/catalog/games/synthetic-qa/release')
  assert(r.status === 200 && (await r.json()).state === 'withdrawn')
  const absent =
    fixture({ current: async () => null, versions: async () => null }).app
  for (const suffix of ['release', 'versions']) {
    const notFound = await absent.request(
      '/api/v1/catalog/games/unknown/' + suffix,
    )
    assert(
      notFound.status === 404 &&
        (await notFound.json()).error.code === 'NOT_FOUND',
    )
    assert(notFound.headers.get('cache-control') === 'no-store')
  }
})

Deno.test('verified release requires measured bytes and complete exact identity proof', async () => {
  const verified = {
    ...release(),
    byteLength: 1024,
    versionName: '1.0',
    versionCode: 1,
    packageName: 'com.example.synthetic',
    signingCertificateSha256: 'c'.repeat(64),
    identityVerification: {
      status: 'verified',
      verifiedAt: AT,
      verificationProfileId: 'synthetic-profile',
    },
  }
  const response = await fixture({
    current: async () => ({ ...item(), release: verified }),
  }).app.request('/api/v1/catalog/games/synthetic-qa/release')
  assert(
    response.status === 200 &&
      (await response.json()).release.byteLength === 1024,
  )
  for (
    const bad of [{ ...verified, byteLength: null }, {
      ...release(),
      byteLength: 1024,
    }]
  ) {
    const rejected = await fixture({
      current: async () => ({ ...item(), release: bad }),
    }).app.request('/api/v1/catalog/games/synthetic-qa/release')
    assert(rejected.status === 500)
  }
})

Deno.test('only matching authoritative successful snapshot can return 304', async () => {
  let current = page()
  let failure = false
  const app = fixture({
    page: async () => {
      if (failure) throw new Error('private DB detail')
      return current
    },
  }).app
  const first = await app.request('/api/v1/catalog/releases')
  const tag = first.headers.get('etag')!
  assert(first.status === 200 && /^"[0-9a-f]{64}"$/.test(tag))
  const cached = await app.request('/api/v1/catalog/releases', {
    headers: { 'If-None-Match': '"other", W/' + tag },
  })
  assert(cached.status === 304 && (await cached.text()) === '')
  current = { ...current, snapshotId: 'changed-snapshot' }
  assert(
    (await app.request('/api/v1/catalog/releases', {
      headers: { 'If-None-Match': tag },
    })).status === 200,
  )
  failure = true
  const failed = await app.request('/api/v1/catalog/releases', {
    headers: { 'If-None-Match': '*' },
  })
  assert(
    failed.status === 500 && failed.headers.get('cache-control') === 'no-store',
  )
  assert(!(await failed.text()).includes('private DB detail'))
})

Deno.test('release query validation rejects inventory, duplicates, invalid bounds and current-page query', async () => {
  const { app, calls } = fixture()
  for (
    const q of [
      'packageName=com.example',
      'cursor=',
      'cursor=a&cursor=b',
      'limit=0',
      'limit=51',
      'limit=1.5',
      'limit=01',
      'limit=1&limit=2',
      'sort=name',
      'cursor=%0A',
    ]
  ) {
    assert(
      (await app.request('/api/v1/catalog/releases?' + q)).status === 400,
      q,
    )
  }
  assert(
    (await app.request('/api/v1/catalog/games/synthetic-qa/release?cursor=a'))
      .status === 400,
  )
  assert(
    (await app.request('/api/v1/catalog/games/Invalid/release')).status === 400,
  )
  assert(calls.length === 0)
  const bodyHeader = await app.request('/api/v1/catalog/releases', {
    headers: { 'Content-Length': '2' },
  })
  assert(bodyHeader.status === 400 && calls.length === 0)
})

Deno.test('ETags distinguish page bodies within one snapshot and HEAD revalidates', async () => {
  const app = fixture({
    page: async (cursor) =>
      cursor
        ? page([{ ...item(), slug: 'other-qa' }])
        : page([item()], 'second-page'),
  }).app
  const first = await app.request('/api/v1/catalog/releases?limit=1')
  const tag = first.headers.get('etag')!
  const second = await app.request(
    '/api/v1/catalog/releases?cursor=second-page&limit=1',
    {
      headers: { 'If-None-Match': tag },
    },
  )
  assert(second.status === 200 && second.headers.get('etag') !== tag)
  const head = await app.request('/api/v1/catalog/releases?limit=1', {
    method: 'HEAD',
    headers: { 'If-None-Match': tag },
  })
  assert(head.status === 304 && (await head.text()) === '')
  const post = await app.request('/api/v1/catalog/releases', { method: 'POST' })
  assert(post.status === 404)
  for (const suffix of ['release', 'versions']) {
    const wrongMethod = await app.request(
      '/api/v1/catalog/games/synthetic-qa/' + suffix,
      { method: 'POST' },
    )
    assert(
      wrongMethod.status === 404 &&
        wrongMethod.headers.get('cache-control') === 'no-store',
    )
  }
  const preflight = await app.request('/api/v1/catalog/releases', {
    method: 'OPTIONS',
    headers: { 'Access-Control-Request-Headers': 'If-None-Match' },
  })
  assert(preflight.status === 204)
  assert(
    preflight.headers.get('access-control-allow-headers') === 'If-None-Match',
  )
  assert(second.headers.get('access-control-expose-headers') === 'ETag')
})

Deno.test('snapshot and DB failures retain errors rather than empty catalog or removal', async () => {
  for (
    const [code, status] of [['SNAPSHOT_EXPIRED', 409], ['BAD_REQUEST', 400], [
      'INTERNAL',
      500,
    ]] as const
  ) {
    const app = fixture({
      page: async () => {
        throw new ReleaseReadError(code)
      },
    }).app
    const r = await app.request('/api/v1/catalog/releases?cursor=expired')
    assert(r.status === status && (await r.json()).error.code === code)
  }
})

Deno.test('malformed, leaked private, incoherent or falsely verified DTOs fail closed', async () => {
  const base = item()
  const invalidItems = [
    { ...base, ownerId: 'must-not-leak' },
    { ...base, gameId: 'not-a-uuid' },
    { ...base, publicationVersion: 0 },
    { ...base, state: 'withdrawn' },
    {
      ...base,
      release: {
        ...release(),
        identityVerification: {
          status: 'verified',
          verifiedAt: AT,
          verificationProfileId: 'qa-profile',
        },
      },
    },
    { ...base, release: { ...release(), byteLength: 0 } },
  ]
  for (const value of invalidItems) {
    const r = await fixture({ page: async () => page([value]) }).app.request(
      '/api/v1/catalog/releases',
    )
    assert(r.status === 500)
    assert(!(await r.text()).includes('must-not-leak'))
  }
  for (
    const p of [null, { ...page(), complete: false }, {
      ...page(),
      snapshotId: '',
    }]
  ) {
    assert(
      (await fixture({ page: async () => p }).app.request(
        '/api/v1/catalog/releases',
      )).status === 500,
    )
  }
  assert(
    (await fixture({ current: async () => ({ ...item(), slug: 'wrong-game' }) })
      .app.request('/api/v1/catalog/games/synthetic-qa/release')).status ===
      500,
  )
})

Deno.test('version history returns only validated release values and preserves pagination binding', async () => {
  const { app, calls } = fixture()
  const r = await app.request(
    '/api/v1/catalog/games/synthetic-qa/versions?limit=1&cursor=history-page',
  )
  const body = await r.json()
  assert(
    r.status === 200 && body.items[0].isCurrent === true &&
      !Object.hasOwn(body, 'complete'),
  )
  assert(
    JSON.stringify(calls) ===
      JSON.stringify([['versions', 'synthetic-qa', 'history-page', 1]]),
  )
  const crossed = fixture({
    versions: async () => {
      throw new ReleaseReadError('BAD_REQUEST')
    },
  }).app
  assert(
    (await crossed.request(
      '/api/v1/catalog/games/other/versions?cursor=feed-cursor',
    )).status === 400,
  )
})
