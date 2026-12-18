import { createApp } from '../app.ts'
import { APK_CONTENT_TYPE, createR2Signer } from '../builder/r2/signer.ts'
import type { CatalogRepository, PublishedCatalogRow } from './postgres.ts'
import type { CatalogHttpOptions } from './routes.ts'

const ENV = { cluster: 'devnet', programId: null } as const
const GAME_UUID_1 = '10000000-0000-4000-8000-000000000329'
const REV_UUID_1 = '20000000-0000-4000-8000-000000000329'
const ART_UUID_1 = '30000000-0000-4000-8000-000000000329'
const SHA_1 = 'a'.repeat(64)
const KEY_1 = `apks/${GAME_UUID_1}/${REV_UUID_1}/${SHA_1}.apk`

const GAME_UUID_2 = '10000000-0000-4000-8000-000000000330'
const REV_UUID_2 = '20000000-0000-4000-8000-000000000330'
const ART_UUID_2 = '30000000-0000-4000-8000-000000000330'
const SHA_2 = 'b'.repeat(64)
const KEY_2 = `apks/${GAME_UUID_2}/${REV_UUID_2}/${SHA_2}.apk`

const FIXED_NOW = new Date('2026-12-19T12:00:00.000Z')

function assert(
  condition: boolean,
  message = 'assertion failed',
): asserts condition {
  if (!condition) throw new Error(message)
}

function makePublishedRow(
  overrides: Partial<PublishedCatalogRow> = {},
): PublishedCatalogRow {
  return {
    slug: 'example-puzzle',
    publishedRevisionId: REV_UUID_1,
    metadata: {
      name: 'Example Puzzle',
      maker: 'Studio Synthetic',
      category: 'puzzle',
      themeKey: 'cometCourier',
      icon: { kind: 'url', url: 'https://cdn.example.invalid/icon.png' },
      keyArt: { kind: 'url', url: 'https://cdn.example.invalid/key-art.png' },
      screenshots: [
        { kind: 'url', url: 'https://cdn.example.invalid/shot-1.png' },
      ],
      description: 'Synthetic puzzle game fixture',
    },
    artifact: {
      id: ART_UUID_1,
      objectKey: KEY_1,
      byteLength: 4_194_304,
      sha256: SHA_1,
      contentType: APK_CONTENT_TYPE,
    },
    updatedAt: '2026-12-19T11:00:00.000Z',
    ...overrides,
  }
}

function makeMemoryRepository(
  rows: PublishedCatalogRow[],
): CatalogRepository {
  return {
    listPublished(): Promise<PublishedCatalogRow[]> {
      return Promise.resolve(structuredClone(rows))
    },
    getPublishedBySlug(slug: string): Promise<PublishedCatalogRow | null> {
      const found = rows.find((row) => row.slug === slug) ?? null
      return Promise.resolve(structuredClone(found))
    },
  }
}

function makeTestSigner() {
  return createR2Signer({
    accountId: '0123456789abcdef0123456789abcdef',
    accessKeyId: 'test-access-key-id',
    secretAccessKey: 'test-secret-access-key',
    bucketName: 'azcade-apks-dev',
    publicBaseUrl: null,
  })
}

function makeCatalogApp(options?: CatalogHttpOptions) {
  return createApp(ENV, undefined, undefined, undefined, undefined, options)
}

Deno.test('catalog routes fail closed with 503 when disabled or unconfigured', async () => {
  const defaultApp = createApp(ENV)
  for (
    const [method, path] of [
      ['GET', '/api/v1/catalog/games'],
      ['GET', '/api/v1/catalog/games/example-puzzle'],
      ['POST', '/api/v1/catalog/games/example-puzzle/downloads'],
    ] as const
  ) {
    const res = await defaultApp.request(path, { method })
    assert(
      res.status === 503,
      `expected 503 for ${method} ${path}, got ${res.status}`,
    )
    const body = await res.json()
    assert(body.error.code === 'PILOT_NOT_ACTIVE', 'expected PILOT_NOT_ACTIVE')
  }

  // Enabled without signer or publicBaseUrl also fails closed
  const missingDownloadConfig = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository([]),
  })
  const res = await missingDownloadConfig.request('/api/v1/catalog/games')
  assert(res.status === 503, 'expected 503 without signer or publicBaseUrl')
})

Deno.test('GET /v1/catalog/games returns empty array when no games are published', async () => {
  const app = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository([]),
    publicBaseUrl: 'https://downloads.example.invalid',
  })
  const res = await app.request('/api/v1/catalog/games')
  assert(res.status === 200, `expected 200, got ${res.status}`)
  const body = await res.json()
  assert(Array.isArray(body) && body.length === 0, 'expected empty JSON array')
})

Deno.test('GET /v1/catalog/games supports category and text filters and rejects invalid filters with 400', async () => {
  const rows: PublishedCatalogRow[] = [
    makePublishedRow(),
    makePublishedRow({
      slug: 'ember-sprint',
      publishedRevisionId: REV_UUID_2,
      metadata: {
        name: 'Ember Sprint',
        maker: null,
        category: 'action',
        themeKey: 'emberRun',
        icon: { kind: 'url', url: 'https://cdn.example.invalid/e-icon.png' },
        keyArt: { kind: 'url', url: 'https://cdn.example.invalid/e-art.png' },
        screenshots: [
          { kind: 'url', url: 'https://cdn.example.invalid/e-shot.png' },
        ],
        description: 'Synthetic action runner',
      },
      artifact: {
        id: ART_UUID_2,
        objectKey: KEY_2,
        byteLength: 8_388_608,
        sha256: SHA_2,
        contentType: APK_CONTENT_TYPE,
      },
    }),
  ]
  const app = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository(rows),
    publicBaseUrl: 'https://downloads.example.invalid',
  })

  // Unfiltered returns both published games as GameDto[]
  const allRes = await app.request('/api/v1/catalog/games')
  assert(allRes.status === 200)
  const all = await allRes.json()
  assert(Array.isArray(all) && all.length === 2, 'expected 2 games')
  assert(all[0].id === 'example-puzzle' && all[0].owned === true)
  assert(all[0].price.kind === 'free' && all[0].paintPerRound === null)
  assert(!Object.hasOwn(all[0], 'installed'), 'installed must be absent')

  // Category filter
  const catRes = await app.request('/api/v1/catalog/games?category=action')
  assert(catRes.status === 200)
  const cat = await catRes.json()
  assert(cat.length === 1 && cat[0].id === 'ember-sprint')

  // Trimmed case-insensitive text filter
  const textRes = await app.request(
    '/api/v1/catalog/games?text=%20%20PUZZLE%20&category=puzzle',
  )
  assert(textRes.status === 200)
  const filtered = await textRes.json()
  assert(filtered.length === 1 && filtered[0].id === 'example-puzzle')

  // Invalid category returns 400 BAD_REQUEST
  const badCat = await app.request('/api/v1/catalog/games?category=nonexistent')
  assert(badCat.status === 400, `expected 400, got ${badCat.status}`)
  assert((await badCat.json()).error.code === 'BAD_REQUEST')

  // Unknown query parameter returns 400 BAD_REQUEST
  const badParam = await app.request('/api/v1/catalog/games?installed=true')
  assert(badParam.status === 400)
  assert((await badParam.json()).error.code === 'BAD_REQUEST')
})

Deno.test('GET /v1/catalog/games/:slug returns 200 for published game and 404 for missing or draft', async () => {
  const app = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository([makePublishedRow()]),
    publicBaseUrl: 'https://downloads.example.invalid',
  })

  const okRes = await app.request('/api/v1/catalog/games/example-puzzle')
  assert(okRes.status === 200)
  const game = await okRes.json()
  assert(game.id === 'example-puzzle' && game.name === 'Example Puzzle')
  assert(game.maker === 'Studio Synthetic' && game.owned === true)

  // Missing or draft-only slug returns 404 NOT_FOUND
  const missingRes = await app.request('/api/v1/catalog/games/draft-game')
  assert(missingRes.status === 404)
  assert((await missingRes.json()).error.code === 'NOT_FOUND')

  // Malformed slug returns 400 BAD_REQUEST
  const badSlugRes = await app.request('/api/v1/catalog/games/INVALID_SLUG!')
  assert(badSlugRes.status === 400)
  assert((await badSlugRes.json()).error.code === 'BAD_REQUEST')
})

Deno.test('POST /v1/catalog/games/:slug/downloads returns public R2 URL + exact sha256 and byteLength', async () => {
  const app = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository([makePublishedRow()]),
    publicBaseUrl: 'https://downloads.example.invalid/',
  })

  const res = await app.request(
    '/api/v1/catalog/games/example-puzzle/downloads',
    { method: 'POST' },
  )
  assert(res.status === 200, `expected 200, got ${res.status}`)
  const body = await res.json()
  assert(body.gameId === 'example-puzzle')
  assert(body.publishedRevisionId === REV_UUID_1)
  assert(body.downloadUrl === `https://downloads.example.invalid/${KEY_1}`)
  assert(body.sha256 === SHA_1)
  assert(body.byteLength === 4_194_304)
  assert(body.contentType === APK_CONTENT_TYPE)
  assert(
    body.expiresAt === undefined,
    'public URL should not include expiresAt',
  )
})

Deno.test('POST /v1/catalog/games/:slug/downloads signs short-lived presigned GET when publicBaseUrl is absent', async () => {
  const app = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository([makePublishedRow()]),
    signer: makeTestSigner(),
    downloadExpiresInSeconds: 60,
    now: () => FIXED_NOW,
  })

  const res = await app.request(
    '/api/v1/catalog/games/example-puzzle/downloads',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishedRevisionId: REV_UUID_1 }),
    },
  )
  assert(res.status === 200, `expected 200, got ${res.status}`)
  const body = await res.json()
  assert(body.gameId === 'example-puzzle')
  assert(body.publishedRevisionId === REV_UUID_1)
  assert(body.sha256 === SHA_1)
  assert(body.byteLength === 4_194_304)
  assert(body.contentType === APK_CONTENT_TYPE)
  assert(body.expiresAt === '2026-12-19T12:01:00.000Z')
  const parsedUrl = new URL(body.downloadUrl)
  assert(parsedUrl.protocol === 'https:')
  assert(parsedUrl.pathname.endsWith(`/${KEY_1}`))
  assert(parsedUrl.searchParams.get('X-Amz-Expires') === '60')
  assert(parsedUrl.searchParams.has('X-Amz-Signature'))
})

Deno.test('POST /v1/catalog/games/:slug/downloads rejects stale publishedRevisionId with 409 and unknown slug with 404', async () => {
  const app = makeCatalogApp({
    enabled: true,
    repository: makeMemoryRepository([makePublishedRow()]),
    signer: makeTestSigner(),
    now: () => FIXED_NOW,
  })

  const staleRes = await app.request(
    '/api/v1/catalog/games/example-puzzle/downloads',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        publishedRevisionId: '20000000-0000-4000-8000-000000000000',
      }),
    },
  )
  assert(staleRes.status === 409, `expected 409, got ${staleRes.status}`)
  assert((await staleRes.json()).error.code === 'CONFLICT')

  const missingRes = await app.request(
    '/api/v1/catalog/games/nonexistent/downloads',
    { method: 'POST' },
  )
  assert(missingRes.status === 404)
  assert((await missingRes.json()).error.code === 'NOT_FOUND')

  const badBodyRes = await app.request(
    '/api/v1/catalog/games/example-puzzle/downloads',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unexpected: true }),
    },
  )
  assert(badBodyRes.status === 400)
  assert((await badBodyRes.json()).error.code === 'BAD_REQUEST')
})
