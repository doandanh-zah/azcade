import { createApp } from '../../app.ts'
import {
  type AdminReviewQueueItem,
  type AdminReviewRepository,
  AdminReviewRepositoryError,
} from './postgres.ts'
import type { AdminPrincipal, AdminReviewHttpOptions } from './routes.ts'

const ADMIN_ORIGIN = 'https://admin.azcade.invalid'
const ENV = { cluster: 'devnet' as const, programId: null }

const REVIEWER_ID = '00000000-0000-4000-8000-000000000401'
const PUBLISHER_ID = '00000000-0000-4000-8000-000000000402'
const BOTH_ID = '00000000-0000-4000-8000-000000000403'
const GAME_ID = '10000000-0000-4000-8000-000000000401'
const MISSING_GAME_ID = '10000000-0000-4000-8000-000000000499'
const REVISION_ID = '20000000-0000-4000-8000-000000000401'
const PENDING_R2_REVISION_ID = '20000000-0000-4000-8000-000000000402'
const ARTIFACT_ID = '30000000-0000-4000-8000-000000000401'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function createFakeRepository(
  overrides: Partial<AdminReviewRepository> = {},
): AdminReviewRepository {
  const sampleItem: AdminReviewQueueItem = {
    gameId: GAME_ID,
    slug: 'synthetic-arcade',
    revisionId: REVISION_ID,
    version: 1,
    reviewState: 'inReview',
    metadata: { name: 'Synthetic Arcade' },
    submittedAt: '2026-12-19T00:00:00.000Z',
    isPublished: false,
    publishedRevisionId: null,
    artifact: {
      id: ARTIFACT_ID,
      objectKey: `apks/${GAME_ID}/${REVISION_ID}/${'a'.repeat(64)}.apk`,
      byteLength: 8192,
      sha256: 'a'.repeat(64),
      status: 'uploaded',
    },
    latestReason: null,
    updatedAt: '2026-12-19T00:00:00.000Z',
  }

  return {
    listReviewQueue: overrides.listReviewQueue ??
      (() => Promise.resolve([sampleItem])),
    approveAndPublishRevision: overrides.approveAndPublishRevision ??
      (({ gameId, revisionId }) => {
        if (gameId === MISSING_GAME_ID) {
          return Promise.reject(
            new AdminReviewRepositoryError('NOT_FOUND', 'Game not found'),
          )
        }
        if (revisionId === PENDING_R2_REVISION_ID) {
          return Promise.reject(
            new AdminReviewRepositoryError(
              'CONFLICT',
              'Confirmed uploaded R2 artifact required before approval',
            ),
          )
        }
        return Promise.resolve({
          gameId,
          revisionId,
          publishedRevisionId: revisionId,
          reviewState: 'approved',
          version: 2,
        })
      }),
    rejectRevision: overrides.rejectRevision ??
      (({ gameId, revisionId, reason }) => {
        if (gameId === MISSING_GAME_ID) {
          return Promise.reject(
            new AdminReviewRepositoryError('NOT_FOUND', 'Game not found'),
          )
        }
        return Promise.resolve({
          gameId,
          revisionId,
          reviewState: 'changesRequested',
          reason,
          version: 2,
        })
      }),
    unpublishGame: overrides.unpublishGame ??
      (({ gameId }) => {
        if (gameId === MISSING_GAME_ID) {
          return Promise.reject(
            new AdminReviewRepositoryError('NOT_FOUND', 'Game not found'),
          )
        }
        return Promise.resolve({ gameId, unpublished: true })
      }),
  }
}

function createAdminApp(
  overrides: Partial<AdminReviewHttpOptions> = {},
) {
  const principals = new Map<string, AdminPrincipal>([
    ['reviewer-token', { adminId: REVIEWER_ID, roles: ['Reviewer'] }],
    ['publisher-token', { adminId: PUBLISHER_ID, roles: ['Publisher'] }],
    ['both-token', { adminId: BOTH_ID, roles: ['Reviewer', 'Publisher'] }],
    ['roleless-token', { adminId: REVIEWER_ID, roles: [] }],
  ])

  const options: AdminReviewHttpOptions = {
    enabled: true,
    adminOrigin: ADMIN_ORIGIN,
    authenticateAdmin: (token) =>
      Promise.resolve(principals.get(token) ?? null),
    repository: createFakeRepository(),
    ...overrides,
  }

  return createApp(
    ENV,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    options,
  )
}

Deno.test('admin review routes fail closed with 503 when disabled or unconfigured', async () => {
  const defaultApp = createApp(ENV)
  const disabledApp = createAdminApp({ enabled: false })
  const badOriginApp = createAdminApp({
    adminOrigin: 'http://insecure.invalid',
  })

  for (const app of [defaultApp, disabledApp, badOriginApp]) {
    for (
      const [path, method] of [
        ['/api/v1/admin/reviews', 'GET'],
        [
          `/api/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/approve`,
          'POST',
        ],
        [
          `/api/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/reject`,
          'POST',
        ],
        [`/api/v1/admin/games/${GAME_ID}/unpublish`, 'POST'],
      ]
    ) {
      const response = await app.request(path, { method })
      const body = await response.json()
      assert(
        response.status === 503 &&
          body.error?.code === 'ADMIN_REVIEW_NOT_CONFIGURED',
        `Expected 503 ADMIN_REVIEW_NOT_CONFIGURED for ${method} ${path}`,
      )
    }
  }
})

Deno.test('admin review enforces exact adminOrigin CORS and preflight rules', async () => {
  const app = createAdminApp()

  const badOrigin = await app.request('/api/v1/admin/reviews', {
    headers: {
      Origin: 'https://evil.invalid',
      Authorization: 'Bearer reviewer-token',
    },
  })
  assert(badOrigin.status === 403, 'Mismatched origin must be rejected')
  assert(
    (await badOrigin.json()).error.code === 'FORBIDDEN',
    'Mismatched origin returns FORBIDDEN',
  )

  const preflightOk = await app.request('/api/v1/admin/reviews', {
    method: 'OPTIONS',
    headers: {
      Origin: ADMIN_ORIGIN,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    },
  })
  assert(preflightOk.status === 204, 'Valid preflight succeeds')
  assert(
    preflightOk.headers.get('Access-Control-Allow-Origin') === ADMIN_ORIGIN,
    'Allowed origin echoed',
  )

  const preflightBadMethod = await app.request('/api/v1/admin/reviews', {
    method: 'OPTIONS',
    headers: {
      Origin: ADMIN_ORIGIN,
      'Access-Control-Request-Method': 'DELETE',
    },
  })
  assert(
    preflightBadMethod.status === 403,
    'Disallowed preflight method rejected',
  )
})

Deno.test('admin review returns 401 UNAUTHORIZED when bearer token is missing or invalid', async () => {
  const app = createAdminApp()

  const missingHeader = await app.request('/api/v1/admin/reviews')
  assert(missingHeader.status === 401, 'Missing Authorization header')
  assert(
    (await missingHeader.json()).error.code === 'UNAUTHORIZED',
    'Missing header error code',
  )

  const invalidToken = await app.request('/api/v1/admin/reviews', {
    headers: { Authorization: 'Bearer unknown-token' },
  })
  assert(invalidToken.status === 401, 'Unknown token')
  assert(
    (await invalidToken.json()).error.code === 'UNAUTHORIZED',
    'Unknown token error code',
  )

  const throwingAuthApp = createAdminApp({
    authenticateAdmin: () => Promise.reject(new Error('auth backend down')),
  })
  const authError = await throwingAuthApp.request('/api/v1/admin/reviews', {
    headers: { Authorization: 'Bearer reviewer-token' },
  })
  assert(
    authError.status === 401,
    'Auth verifier exception fails closed as 401',
  )
})

Deno.test('GET /v1/admin/reviews returns 200 items for Reviewer/Publisher and 403 for roleless', async () => {
  const app = createAdminApp()

  const roleless = await app.request('/api/v1/admin/reviews', {
    headers: { Authorization: 'Bearer roleless-token' },
  })
  assert(roleless.status === 403, 'Roleless admin rejected')
  assert((await roleless.json()).error.code === 'FORBIDDEN', 'Roleless code')

  const ok = await app.request('/api/v1/admin/reviews', {
    headers: {
      Origin: ADMIN_ORIGIN,
      Authorization: 'Bearer reviewer-token',
    },
  })
  assert(ok.status === 200, 'Reviewer can list queue')
  assert(
    ok.headers.get('Access-Control-Allow-Origin') === ADMIN_ORIGIN,
    'CORS header set on allowed origin',
  )
  const body = await ok.json()
  assert(
    Array.isArray(body.items) && body.items.length === 1,
    'Queue items returned',
  )
  assert(
    body.items[0].artifact?.sha256 === 'a'.repeat(64) &&
      body.items[0].artifact?.status === 'uploaded',
    'Uploaded R2 artifact metadata included',
  )
})

Deno.test('POST approve returns 200 published, 404 not found, and 409 when R2 artifact missing', async () => {
  const app = createAdminApp()

  const ok = await app.request(
    `/api/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/approve`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer reviewer-token' },
    },
  )
  assert(ok.status === 200, 'Approve succeeds with confirmed R2 artifact')
  const okBody = await ok.json()
  assert(
    okBody.gameId === GAME_ID &&
      okBody.revisionId === REVISION_ID &&
      okBody.publishedRevisionId === REVISION_ID &&
      okBody.status === 'published' &&
      okBody.version === 2,
    'Approve response payload',
  )

  const missingGame = await app.request(
    `/api/v1/admin/games/${MISSING_GAME_ID}/revisions/${REVISION_ID}/approve`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer publisher-token' },
    },
  )
  assert(missingGame.status === 404, 'Missing game returns 404')
  assert((await missingGame.json()).error.code === 'NOT_FOUND', '404 code')

  const missingR2 = await app.request(
    `/api/v1/admin/games/${GAME_ID}/revisions/${PENDING_R2_REVISION_ID}/approve`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer reviewer-token' },
    },
  )
  assert(missingR2.status === 409, 'Missing confirmed R2 artifact returns 409')
  assert((await missingR2.json()).error.code === 'CONFLICT', '409 code')

  const badUuid = await app.request(
    `/api/v1/admin/games/not-a-uuid/revisions/${REVISION_ID}/approve`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer reviewer-token' },
    },
  )
  assert(badUuid.status === 400, 'Invalid UUID returns 400')
})

Deno.test('POST reject requires Reviewer role and non-empty reason (1..1000 chars)', async () => {
  const app = createAdminApp()

  const publisherDenied = await app.request(
    `/api/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/reject`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer publisher-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Missing gameplay screenshots' }),
    },
  )
  assert(publisherDenied.status === 403, 'Publisher-only cannot reject')
  assert(
    (await publisherDenied.json()).error.code === 'FORBIDDEN',
    '403 FORBIDDEN for Publisher-only reject',
  )

  for (
    const invalidBody of [
      JSON.stringify({ reason: '   ' }),
      JSON.stringify({ reason: 'x'.repeat(1001) }),
      JSON.stringify({}),
      JSON.stringify({ reason: 'ok', extra: true }),
    ]
  ) {
    const bad = await app.request(
      `/api/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/reject`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer reviewer-token',
          'Content-Type': 'application/json',
        },
        body: invalidBody,
      },
    )
    assert(
      bad.status === 400,
      `Expected 400 for body ${invalidBody.slice(0, 32)}`,
    )
    assert((await bad.json()).error.code === 'BAD_REQUEST', '400 BAD_REQUEST')
  }

  const ok = await app.request(
    `/api/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/reject`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer reviewer-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: '  Crash on startup  ' }),
    },
  )
  assert(ok.status === 200, 'Valid reject succeeds')
  const okBody = await ok.json()
  assert(
    okBody.gameId === GAME_ID &&
      okBody.revisionId === REVISION_ID &&
      okBody.status === 'changesRequested' &&
      okBody.reason === 'Crash on startup' &&
      okBody.version === 2,
    'Reject response payload',
  )
})

Deno.test('POST unpublish requires Publisher role, accepts optional reason, and returns 404 on missing game', async () => {
  let capturedReason: string | undefined
  const app = createAdminApp({
    repository: createFakeRepository({
      unpublishGame: ({ gameId, reason }) => {
        capturedReason = reason
        if (gameId === MISSING_GAME_ID) {
          return Promise.reject(
            new AdminReviewRepositoryError('NOT_FOUND', 'Game not found'),
          )
        }
        return Promise.resolve({ gameId, unpublished: true })
      },
    }),
  })

  const reviewerDenied = await app.request(
    `/api/v1/admin/games/${GAME_ID}/unpublish`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer reviewer-token' },
    },
  )
  assert(reviewerDenied.status === 403, 'Reviewer-only cannot unpublish')
  assert(
    (await reviewerDenied.json()).error.code === 'FORBIDDEN',
    '403 FORBIDDEN for Reviewer-only unpublish',
  )

  const okEmptyBody = await app.request(
    `/api/v1/admin/games/${GAME_ID}/unpublish`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer publisher-token' },
    },
  )
  assert(okEmptyBody.status === 200, 'Unpublish succeeds without body')
  const emptyRes = await okEmptyBody.json()
  assert(
    emptyRes.gameId === GAME_ID && emptyRes.status === 'unpublished',
    'Unpublish response payload',
  )
  assert(capturedReason === undefined, 'Empty body passes undefined reason')

  const okWithReason = await app.request(
    `/api/v1/admin/games/${GAME_ID}/unpublish`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer both-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: '  Emergency kill-switch  ' }),
    },
  )
  assert(okWithReason.status === 200, 'Unpublish succeeds with reason')
  assert(capturedReason === 'Emergency kill-switch', 'Trimmed reason forwarded')

  const missing = await app.request(
    `/api/v1/admin/games/${MISSING_GAME_ID}/unpublish`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer publisher-token' },
    },
  )
  assert(missing.status === 404, 'Missing game returns 404')
  assert((await missing.json()).error.code === 'NOT_FOUND', '404 NOT_FOUND')
})
