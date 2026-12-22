import { createApp } from '../../app.ts'
import {
  type CreateR2UploadInput,
  type R2ArtifactRecord,
  R2RepositoryError,
  type R2UploadCreated,
  type R2UploadRepository,
} from './postgres.ts'
import { createR2HeadVerifier, type R2HttpOptions } from './routes.ts'
import { APK_CONTENT_TYPE, createR2Signer } from './signer.ts'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const PORTAL_ORIGIN = 'https://builder.azcade.invalid'
const BUILDER_ID = '00000000-0000-4000-8000-000000000325'
const OTHER_BUILDER_ID = '00000000-0000-4000-8000-000000000326'
const GAME_ID = '10000000-0000-4000-8000-000000000325'
const REVISION_ID = '20000000-0000-4000-8000-000000000325'
const EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
const EMPTY_SHA256_B64 = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='

const SYNTHETIC_SIGNER = createR2Signer({
  accountId: '0123456789abcdef0123456789abcdef',
  accessKeyId: 'synthetic-access-key-id',
  secretAccessKey: 'synthetic-secret-access-key',
  bucketName: 'azcade-apks-dev',
  publicBaseUrl: null,
})

function createMemoryRepository(): R2UploadRepository {
  const byId = new Map<string, R2ArtifactRecord>()
  const byKey = new Set<string>()
  let seq = 1

  return {
    createUpload(input: CreateR2UploadInput): Promise<R2UploadCreated> {
      const pending = [...byId.values()].find((r) =>
        r.objectKey === input.objectKey
      )
      if (
        pending && pending.ownerId === input.ownerId &&
        pending.gameId === input.gameId &&
        pending.revisionId === input.revisionId &&
        pending.byteLength === input.byteLength &&
        pending.sha256 === input.sha256 && pending.status === 'pending'
      ) {
        return Promise.resolve({ ...pending })
      }
      if (byKey.has(input.objectKey)) {
        return Promise.reject(
          new R2RepositoryError(
            'CONFLICT',
            'Artifact object key already exists',
          ),
        )
      }
      const id = `30000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`
      const createdAt = '2026-12-19T00:00:00.000Z'
      const record: R2ArtifactRecord = {
        id,
        ownerId: input.ownerId,
        gameId: input.gameId,
        revisionId: input.revisionId,
        objectKey: input.objectKey,
        byteLength: input.byteLength,
        sha256: input.sha256,
        contentType: APK_CONTENT_TYPE,
        status: 'pending',
        createdAt,
        confirmedAt: null,
      }
      byId.set(id, record)
      byKey.add(input.objectKey)
      return Promise.resolve({
        id,
        objectKey: record.objectKey,
        byteLength: record.byteLength,
        sha256: record.sha256,
        status: record.status,
        createdAt,
      })
    },

    confirmUpload(
      ownerId: string,
      artifactId: string,
    ): Promise<R2ArtifactRecord | null> {
      const record = byId.get(artifactId)
      if (!record || record.ownerId !== ownerId) return Promise.resolve(null)
      if (record.status === 'failed') {
        return Promise.reject(
          new R2RepositoryError(
            'CONFLICT',
            'Failed artifact cannot be confirmed',
          ),
        )
      }
      if (record.status === 'pending') {
        record.status = 'uploaded'
        record.confirmedAt = '2026-12-19T00:02:00.000Z'
      }
      return Promise.resolve({ ...record })
    },

    getArtifact(
      ownerId: string,
      artifactId: string,
    ): Promise<R2ArtifactRecord | null> {
      const record = byId.get(artifactId)
      if (!record || record.ownerId !== ownerId) return Promise.resolve(null)
      return Promise.resolve({ ...record })
    },
  }
}

function createTestApp(overrides: Partial<R2HttpOptions> = {}) {
  const repository = overrides.repository ?? createMemoryRepository()
  const options: R2HttpOptions = {
    enabled: true,
    portalOrigin: PORTAL_ORIGIN,
    authenticate: (request) => {
      const token = request.headers.get('authorization')
      if (token === 'Bearer valid-builder') {
        return Promise.resolve({ builderId: BUILDER_ID })
      }
      if (token === 'Bearer other-builder') {
        return Promise.resolve({ builderId: OTHER_BUILDER_ID })
      }
      return Promise.resolve(null)
    },
    repository,
    signer: SYNTHETIC_SIGNER,
    now: () => new Date('2026-12-19T00:00:00.000Z'),
    ...overrides,
  }
  return {
    app: createApp(
      { cluster: 'devnet', programId: null },
      undefined,
      undefined,
      undefined,
      options,
    ),
    repository,
  }
}

Deno.test('R2 routes fail closed with 503 when not configured', async () => {
  const app = createApp({ cluster: 'devnet', programId: null })
  const res = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert(res.status === 503, 'Disabled R2 must return 503')
  const body = await res.json()
  assert(body.error.code === 'R2_NOT_CONFIGURED', 'Error code must match')
})

Deno.test('presign rejects unauthorized requests and disallowed origins', async () => {
  const { app } = createTestApp()

  const badOrigin = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: {
      Origin: 'https://evil.invalid',
      Authorization: 'Bearer valid-builder',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: GAME_ID,
      revisionId: REVISION_ID,
      byteLength: 1024,
      sha256: EMPTY_SHA256,
    }),
  })
  assert(badOrigin.status === 403, 'Disallowed origin must return 403')

  const unauth = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: {
      Origin: PORTAL_ORIGIN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: GAME_ID,
      revisionId: REVISION_ID,
      byteLength: 1024,
      sha256: EMPTY_SHA256,
    }),
  })
  assert(unauth.status === 401, 'Missing auth must return 401')
  assert(
    unauth.headers.get('access-control-allow-origin') === PORTAL_ORIGIN,
    'Allowed origin header must be echoed',
  )
})

Deno.test('presign validates body and returns 201 with SigV4 PUT payload', async () => {
  const { app } = createTestApp({ maxBytes: 10_000_000 })

  const badPayload = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer valid-builder',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: GAME_ID,
      revisionId: REVISION_ID,
      byteLength: 10_000_001,
      sha256: EMPTY_SHA256,
    }),
  })
  assert(badPayload.status === 400, 'Oversized byteLength must return 400')

  const res = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer valid-builder',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: GAME_ID,
      revisionId: REVISION_ID,
      byteLength: 2048,
      sha256: EMPTY_SHA256,
    }),
  })

  assert(res.status === 201, 'Valid presign must return 201')
  const body = await res.json()
  assert(
    body.objectKey === `apks/${GAME_ID}/${REVISION_ID}/${EMPTY_SHA256}.apk`,
    'objectKey must follow canonical pattern',
  )
  assert(body.method === 'PUT', 'method must be PUT')
  assert(
    body.headers['Content-Type'] === APK_CONTENT_TYPE &&
      body.headers['Content-Length'] === '2048' &&
      body.headers['x-amz-checksum-sha256'] === EMPTY_SHA256_B64,
    'Signed headers must be returned to client',
  )
  assert(body.expiresAt === '2026-12-19T00:15:00.000Z', 'expiresAt matches')
  assert(
    body.uploadUrl.includes('X-Amz-Signature='),
    'uploadUrl must be SigV4 presigned',
  )

  // Mismatched descriptor for the same objectKey returns 409 CONFLICT
  const dup = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer valid-builder',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: GAME_ID,
      revisionId: REVISION_ID,
      byteLength: 2049,
      sha256: EMPTY_SHA256,
    }),
  })
  assert(dup.status === 409, 'Mismatched descriptor must return 409')
})

Deno.test('confirm verifies R2 object size via HEAD and transitions to uploaded', async () => {
  let headStatus = 404
  let headLength = '2048'
  const verifyObject = createR2HeadVerifier(
    SYNTHETIC_SIGNER,
    () =>
      Promise.resolve(
        new Response(null, {
          status: headStatus,
          headers: headStatus === 200
            ? {
              'Content-Length': headLength,
              'Content-Type': APK_CONTENT_TYPE,
            }
            : {},
        }),
      ),
  )

  const { app } = createTestApp({ verifyObject })

  const presignRes = await app.request('/api/v1/builder/r2/uploads/presign', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer valid-builder',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      gameId: GAME_ID,
      revisionId: REVISION_ID,
      byteLength: 2048,
      sha256: EMPTY_SHA256,
    }),
  })
  const { artifactId } = await presignRes.json()

  // Missing object on R2 -> 409
  const missingRes = await app.request(
    `/api/v1/builder/r2/uploads/${artifactId}/confirm`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-builder' },
    },
  )
  assert(missingRes.status === 409, 'Missing R2 object must return 409')

  // Size mismatch on R2 -> 422
  headStatus = 200
  headLength = '9999'
  const mismatchRes = await app.request(
    `/api/v1/builder/r2/uploads/${artifactId}/confirm`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-builder' },
    },
  )
  assert(
    mismatchRes.status === 422,
    'HEAD Content-Length mismatch must return 422',
  )

  // Other builder cannot confirm -> 404
  headLength = '2048'
  const otherRes = await app.request(
    `/api/v1/builder/r2/uploads/${artifactId}/confirm`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer other-builder' },
    },
  )
  assert(otherRes.status === 404, 'Other builder must receive 404')

  // Happy path confirm -> 200 uploaded
  const confirmRes = await app.request(
    `/api/v1/builder/r2/uploads/${artifactId}/confirm`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-builder' },
    },
  )
  assert(confirmRes.status === 200, 'Matching HEAD must confirm with 200')
  const confirmed = await confirmRes.json()
  assert(
    confirmed.status === 'uploaded' &&
      confirmed.artifactId === artifactId &&
      confirmed.confirmedAt === '2026-12-19T00:02:00.000Z',
    'Confirm response must include uploaded status and confirmedAt',
  )

  // Idempotent second confirm succeeds even without re-running HEAD
  headStatus = 404
  const secondRes = await app.request(
    `/api/v1/builder/r2/uploads/${artifactId}/confirm`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-builder' },
    },
  )
  assert(secondRes.status === 200, 'Second confirm must be idempotent')
})

Deno.test('explicit pending retry returns original artifact and fresh grant', async () => {
  let now = new Date('2026-12-19T00:00:00Z')
  const { app } = createTestApp({ now: () => now })
  const request = () =>
    app.request('/api/v1/builder/r2/uploads/presign', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-builder',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        gameId: GAME_ID,
        revisionId: REVISION_ID,
        byteLength: 2048,
        sha256: EMPTY_SHA256,
      }),
    })
  const first = await request()
  assert(first.status === 201, 'first reservation succeeds')
  const original = await first.json()
  now = new Date('2026-12-19T01:00:00Z')
  const retry = await request()
  assert(retry.status === 201, 'explicit recovery succeeds')
  const recovered = await retry.json()
  assert(recovered.artifactId === original.artifactId, 'artifact id preserved')
  assert(recovered.objectKey === original.objectKey, 'same object key')
  assert(
    Date.parse(recovered.expiresAt) > Date.parse(original.expiresAt),
    'fresh grant expiry',
  )
})
