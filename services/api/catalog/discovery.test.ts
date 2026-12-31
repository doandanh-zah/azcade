import { Hono } from 'hono'
import type { BuilderRuntime } from '../builder/auth/routes.ts'
import { installDiscoveryRoutes, parseDiscovery } from './discovery.ts'

export function discoveryFixture() {
  return {
    snapshotId: '11111111-1111-4111-8111-111111111111',
    asOf: '2026-12-31T00:00:00.123456+00:00',
    availability: 'available',
    collections: [{
      id: 'picks',
      kind: 'weekendPicks',
      title: 'Synthetic editorial',
      summary: null,
      artwork: { kind: 'url', url: 'https://media.example/synthetic.png' },
      gameSlugs: ['synthetic-game'],
      startsAt: null,
      endsAt: null,
      updatedAt: '2024-02-29T00:00:00Z',
    }],
    stories: [{
      id: 'story',
      studioId: '22222222-2222-4222-8222-222222222222',
      title: 'Synthetic story',
      summary: null,
      body: 'Synthetic text',
      artwork: null,
      gameSlugs: [],
      publishedAt: null,
    }],
    preferenceVocabulary: {
      version: 1,
      ids: ['quick-runs', 'slow-cozy', 'puzzles', 'racing', 'tactics'],
    },
  }
}
function assert(value: unknown, message = 'assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
function router(read: () => Promise<unknown>, enabled = true) {
  const app = new Hono<BuilderRuntime>()
  installDiscoveryRoutes(app, { enabled, repository: { read } })
  return app
}
Deno.test('Discovery validates exact source and rejects privacy/type/date/URL/duplicate violations', () => {
  assert(parseDiscovery(discoveryFixture()))
  const unknown = {
    ...discoveryFixture(),
    availability: 'notProvided',
    collections: null,
    stories: null,
  }
  assert(parseDiscovery(unknown))
  assert(
    parseDiscovery({ ...discoveryFixture(), collections: [], stories: [] }),
  )
  const bad: unknown[] = [
    null,
    { ...discoveryFixture(), owner_id: 'private' },
    { ...unknown, collections: [] },
    { ...discoveryFixture(), availability: 'missing' },
    { ...discoveryFixture(), asOf: '2026-02-31T00:00:00Z' },
    {
      ...discoveryFixture(),
      preferenceVocabulary: { version: 1, ids: ['racing'] },
    },
  ]
  for (
    const change of [
      { kind: ['weekendPicks'] },
      { title: ' ' },
      { artwork: 'https://media.example/a' },
      {
        artwork: { kind: 'url', url: 'https://media.example/a?token=private' },
      },
      { owner_id: 'private' },
      { gameSlugs: ['x', 'x'] },
      { updatedAt: '2026-02-31T00:00:00Z' },
      { endsAt: '2024-01-01T00:00:00Z', startsAt: '2025-01-01T00:00:00Z' },
    ]
  ) {
    bad.push({
      ...discoveryFixture(),
      collections: [{ ...discoveryFixture().collections[0], ...change }],
    })
  }
  bad.push({
    ...discoveryFixture(),
    stories: [{
      ...discoveryFixture().stories[0],
      studioId: '22222222222242228222222222222222',
    }],
  })
  bad.push({
    ...discoveryFixture(),
    collections: Array(101).fill(discoveryFixture().collections[0]),
  })
  for (const data of bad) {
    let rejected = false
    try {
      parseDiscovery(data)
    } catch {
      rejected = true
    }
    assert(rejected, 'invalid source accepted')
  }
})
Deno.test('Discovery re-reads before 304 and invalidates full-body ETag', async () => {
  let body: unknown = discoveryFixture(), reads = 0
  const app = router(() => {
    reads++
    if (body instanceof Error) throw body
    return Promise.resolve(body)
  })
  const first = await app.request('/v1/catalog/discovery')
  assert(first.status === 200)
  const tag = first.headers.get('ETag')
  assert(tag)
  const cached = await app.request('/v1/catalog/discovery', {
    headers: { 'If-None-Match': 'W/' + tag },
  })
  assert(cached.status === 304)
  assert(reads === 2)
  body = { ...discoveryFixture(), collections: [] }
  const changed = await app.request('/v1/catalog/discovery', {
    headers: { 'If-None-Match': tag },
  })
  assert(changed.status === 200 && changed.headers.get('ETag') !== tag)
  body = new Error('private provider credentials')
  const failed = await app.request('/v1/catalog/discovery', {
    headers: { 'If-None-Match': '*' },
  })
  assert(failed.status === 500)
  assert(failed.headers.get('Cache-Control') === 'no-store')
  assert(!failed.headers.has('ETag'))
  assert(!(await failed.text()).includes('credentials'))
  body = { ...discoveryFixture(), private: 'secret' }
  assert((await app.request('/v1/catalog/discovery')).status === 500)
})
Deno.test('Discovery is independently gated with strict input, public CORS and HEAD', async () => {
  const app = router(() => Promise.resolve(discoveryFixture()))
  for (const query of ['?limit=1', '?wallet=secret', '?x=1&x=2']) {
    assert((await app.request('/v1/catalog/discovery' + query)).status === 400)
  }
  assert(
    (await app.request('/v1/catalog/discovery', {
      headers: { 'Content-Length': '0' },
    })).status === 400,
  )
  const head = await app.request('/v1/catalog/discovery', { method: 'HEAD' })
  assert(head.status === 200 && await head.text() === '')
  assert(head.headers.get('Access-Control-Allow-Origin') === '*')
  assert(
    (await app.request('/v1/catalog/discovery', { method: 'OPTIONS' }))
      .status === 204,
  )
  assert(
    (await app.request('/v1/catalog/discovery', { method: 'POST', body: '{}' }))
      .status === 404,
  )
  assert(
    (await router(() => Promise.resolve(discoveryFixture()), false).request(
      '/v1/catalog/discovery',
    )).status === 503,
  )
  const missing = new Hono<BuilderRuntime>()
  installDiscoveryRoutes(missing, { enabled: true })
  assert((await missing.request('/v1/catalog/discovery')).status === 503)
})
