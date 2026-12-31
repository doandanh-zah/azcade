import { createApp } from '../app.ts'
import { createBuilderRuntime } from '../builder/auth/bootstrap.ts'
import type { DetailsHttpOptions } from './details.ts'
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
const ID = '10000000-0000-4000-8000-000000000530'
function fixture() {
  return {
    gameId: ID,
    slug: 'synthetic-details',
    snapshotId: ID,
    asOf: '2026-12-31T00:00:00Z',
    availability: 'notProvided',
    descriptionLong: null,
    trailer: null,
    supportUrl: null,
    relatedGameSlugs: null,
    awards: null,
    copyright: null,
    deliveryFormat: 'androidApk',
    capabilities: {
      orientation: null,
      offlineSupported: null,
      oneHandedSupported: null,
      sessionMinutes: null,
      playModes: null,
      preferenceTags: null,
    },
    capabilitiesProvenance: null,
  }
}
function app(options?: DetailsHttpOptions) {
  return createApp(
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
    undefined,
    options,
  )
}
const path = '/api/v1/catalog/games/synthetic-details/details'
Deno.test('details configuration requires exact opt-in and usable DB', async () => {
  assert((await app().request(path)).status === 503)
  for (const flag of [undefined, 'false', 'TRUE', 'true']) {
    const env: Record<string, string | undefined> = {
      SOLANA_CLUSTER: 'devnet',
      LOBBY_DETAILS_ENABLED: flag,
    }
    const runtime = await createBuilderRuntime((k) => env[k])
    try {
      assert(
        (await runtime.fetch(new Request('http://localhost' + path))).status ===
          503,
      )
    } finally {
      await runtime.close()
    }
  }
  assert((await app().request('/api/v1/health')).status === 200)
  assert((await app().request('/api/v1/catalog/games')).status === 503)
})
Deno.test('details unknown, available empty, absent and source errors remain distinct with full-body ETag', async () => {
  let body: unknown = fixture(), failure = false
  const instance = app({
    enabled: true,
    repository: {
      read: () =>
        failure
          ? Promise.reject(new Error('private DB detail'))
          : Promise.resolve(body),
    },
  })
  const first = await instance.request(path), tag = first.headers.get('etag')!
  assert(
    first.status === 200 && (await first.json()).availability === 'notProvided',
  )
  assert(
    (await instance.request(path, {
      method: 'HEAD',
      headers: { 'If-None-Match': 'W/' + tag },
    })).status === 304,
  )
  body = {
    ...fixture(),
    availability: 'available',
    relatedGameSlugs: [],
    awards: [],
  }
  const available = await instance.request(path, {
    headers: { 'If-None-Match': tag },
  })
  assert(available.status === 200 && available.headers.get('etag') !== tag)
  assert((await available.json()).awards.length === 0)
  failure = true
  const failed = await instance.request(path, {
    headers: { 'If-None-Match': '*' },
  })
  assert(
    failed.status === 500 &&
      failed.headers.get('cache-control') === 'no-store' &&
      !(await failed.text()).includes('private DB detail'),
  )
  body = null
  failure = false
  assert((await instance.request(path)).status === 404)
})
Deno.test('details rejects query, body headers and bad methods before reads', async () => {
  let calls = 0
  const instance = app({
    enabled: true,
    repository: {
      read: () => {
        calls++
        return Promise.resolve(fixture())
      },
    },
  })
  for (const query of ['?package=a', '?limit=1&limit=2', '?text=a']) {
    assert((await instance.request(path + query)).status === 400)
  }
  assert(
    (await instance.request(path, { headers: { 'Content-Length': '3' } }))
      .status === 400,
  )
  assert((await instance.request(path, { method: 'POST' })).status === 404)
  const preflight = await instance.request(path, { method: 'OPTIONS' })
  assert(
    preflight.status === 204 &&
      preflight.headers.get('access-control-allow-headers') === 'If-None-Match',
  )
  assert(calls === 0)
})
Deno.test('details rejects private data, malformed dates/media/identity and invented unknown defaults', async () => {
  for (
    const bad of [
      { ...fixture(), owner: 'private' },
      { ...fixture(), gameId: 'slug-not-uuid' },
      { ...fixture(), slug: 'different' },
      { ...fixture(), deliveryFormat: 'inApp' },
      { ...fixture(), availability: 'notProvided', awards: [] },
      {
        ...fixture(),
        availability: 'available',
        supportUrl: 'https://example.invalid/video?token=secret',
      },
      {
        ...fixture(),
        availability: 'available',
        descriptionLong: '<script>bad</script>',
      },
      {
        ...fixture(),
        capabilities: { ...fixture().capabilities, offlineSupported: false },
      },
      { ...fixture(), asOf: '2026-02-31T00:00:00Z' },
    ]
  ) {
    const response = await app({
      enabled: true,
      repository: { read: () => Promise.resolve(bad) },
    }).request(path)
    assert(
      response.status === 500 && !(await response.text()).includes('private'),
    )
  }
})
