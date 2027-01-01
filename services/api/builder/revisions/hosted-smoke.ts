import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'
import { canonicalJSON, CATEGORY_IDS, THEME_KEYS } from './model.ts'
import type { Revision } from './model.ts'

const base = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api'
const origin = 'https://azcade.fun'
const results: { step: string; status: number }[] = []
const receipt: {
  builderIds: string[]
  gameIds: string[]
  revisionIds: string[]
  etags: string[]
  etagObservations: ETagObservation[]
} = {
  builderIds: [],
  gameIds: [],
  revisionIds: [],
  etags: [],
  etagObservations: [],
}
class Failure extends Error {
  constructor(readonly step: string, readonly status = 0) {
    super('Hosted draft acceptance failed')
  }
}
function check(value: unknown, step: string, status = 0): asserts value {
  if (!value) throw new Failure(step, status)
}
function encode58(bytes: Uint8Array): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let value = 0n, text = ''
  for (const byte of bytes) value = value * 256n + BigInt(byte)
  while (value) {
    text = alphabet[Number(value % 58n)] + text
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte) break
    text = '1' + text
  }
  return text
}
let cooldownUsed = false
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function request(path: string, init: RequestInit = {}) {
  check(path.startsWith('/v1/'), 'request-path')
  const response = await fetch(base + path, {
    ...init,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    headers: { Origin: origin, ...init.headers },
    signal: AbortSignal.timeout(20000),
  })
  if (path.startsWith('/v1/dev/')) {
    const sentOrigin = new Headers({ Origin: origin, ...init.headers }).get(
      'Origin',
    )
    if (sentOrigin === origin) builderHeaders(response)
    else {
      check(
        !response.headers.has('Access-Control-Allow-Origin'),
        'bad-origin-no-cors',
        response.status,
      )
    }
  }
  return response
}
async function expect(response: Response, status: number, step: string) {
  check(response.status === status, step, response.status)
  results.push({ step, status })
  return await response.json()
}
function exactStatus(
  result: { status?: number } | null,
  status: number,
  step: string,
) {
  check(result?.status === status, step, result?.status)
}
function builderHeaders(response: Response) {
  const headers = response.headers
  const values = (name: string) =>
    (headers.get(name) ?? '').toLowerCase().split(',').map((v) => v.trim())
  check(
    headers.get('Access-Control-Allow-Origin') === origin &&
      !headers.has('Access-Control-Allow-Credentials'),
    'actual-cors-origin',
    response.status,
  )
  check(
    values('Vary').includes('origin') &&
      values('Cache-Control').includes('no-store'),
    'actual-private-cache',
    response.status,
  )
  const exposed = values('Access-Control-Expose-Headers')
  check(
    exposed.includes('etag') && exposed.includes('retry-after') &&
      !exposed.includes('*'),
    'actual-exposed-headers',
    response.status,
  )
}
async function success<T extends { status?: number } | null>(
  operation: Promise<T>,
  step: string,
  status: number,
): Promise<NonNullable<T>> {
  const result = await operation
  exactStatus(result, status, step)
  check(result, step)
  results.push({ step, status })
  return result
}
async function logout(
  operation: Promise<{ status: number; data: { revoked?: boolean } } | null>,
  step: string,
) {
  const result = await operation
  exactStatus(result, 200, step)
  check(result?.data.revoked === true, 'logout-revoked')
  results.push({ step, status: 200 })
}
async function rejected(
  operation: Promise<unknown>,
  status: number,
  step: string,
) {
  try {
    await operation
  } catch (error) {
    check(
      (error as { status?: number }).status === status,
      step,
      (error as { status?: number }).status,
    )
    results.push({ step, status })
    return
  }
  throw new Failure(step)
}
type ETagObservation = {
  revisionId: string
  version: number
  kind: 'missing' | 'weakMatching' | 'strongMatching' | 'other'
  matchesExpected: boolean
}
function observeETag(etag: string | null, revision: Revision): ETagObservation {
  const expected = `"revision:${revision.id}:${revision.version}"`
  const kind = etag === null
    ? 'missing'
    : etag === expected
    ? 'strongMatching'
    : etag === `W/${expected}`
    ? 'weakMatching'
    : 'other'
  return {
    revisionId: revision.id,
    version: revision.version,
    kind,
    matchesExpected: kind === 'strongMatching',
  }
}
function tag(etag: string | null, revision: Revision) {
  const observation = observeETag(etag, revision)
  receipt.etagObservations.push(observation)
  check(observation.matchesExpected, 'revision-etag')
  check(etag !== null, 'revision-etag')
  receipt.etags.push(etag)
  return etag
}
async function wallet() {
  const keys = await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ]) as CryptoKeyPair
  check(!keys.privateKey.extractable, 'private-key-nonextractable')
  const address = encode58(
    new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
  )
  let token = ''
  const client = createBuilderClient({
    baseUrl: base,
    fetch: async (input: string, init: RequestInit) => {
      check(input.startsWith(`${base}/v1/dev/`), 'client-target')
      const response = await request(input.slice(base.length), init)
      if (input.endsWith('/auth/verify') && response.ok) {
        exactStatus(response, 200, 'verify-status')
        token = (await response.clone().json()).token
      }
      return response
    },
  })
  return {
    client,
    token: () => token,
    async signIn() {
      // A single bounded retry is allowed for the shared peer's auth budget only.
      let challenge
      try {
        challenge = await client.challenge(address)
      } catch (error) {
        const limited = error as { status?: number; retryAfter?: string }
        const seconds = Number(limited.retryAfter)
        check(
          !cooldownUsed && limited.status === 429 &&
            Number.isInteger(seconds) && seconds >= 1 &&
            seconds <= 60,
          'auth-cooldown',
        )
        cooldownUsed = true
        await pause(Math.min(60, seconds + 1) * 1000)
        challenge = await client.challenge(address)
      }
      exactStatus(challenge, 200, 'challenge-status')
      const message = challenge.data.message
      check(
        typeof message === 'string' &&
          message.startsWith(
            'azcade.fun wants you to sign in with your Solana account:\n',
          ) && message.includes(`\nURI: ${origin}/\n`) &&
          message.includes('\nChain ID: solana:devnet\n'),
        'siws-context',
      )
      const signature = encode58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(message),
          ),
        ),
      )
      const verified = await client.verify({
        wallet: address,
        message,
        signature,
      })
      check(
        verified.builder.wallet === address && client.signedIn(),
        'client-sign-in',
      )
      receipt.builderIds.push(verified.builder.id)
      results.push({ step: 'owner-sign-in', status: 200 })
    },
  }
}
async function run() {
  const health = await expect(await request('/v1/health'), 200, 'health')
  check(
    health.ok === true && health.cluster === 'devnet' &&
      health.programId === null,
    'health-context',
  )
  let serverDate = 0
  for (const method of ['GET', 'POST', 'PATCH']) {
    const response = await request('/v1/dev/games', {
      method: 'OPTIONS',
      headers: {
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers':
          'authorization,content-type,idempotency-key,if-match',
      },
    })
    check(
      response.status === 204 &&
        response.headers.get('Access-Control-Allow-Origin') === origin,
      'cors-preflight',
      response.status,
    )
    const methods = (response.headers.get('Access-Control-Allow-Methods') ?? '')
      .split(',').map((v) => v.trim())
    const headers = (response.headers.get('Access-Control-Allow-Headers') ?? '')
      .toLowerCase().split(',').map((v) => v.trim())
    check(
      ['GET', 'POST', 'PATCH'].every((v) => methods.includes(v)) &&
        ['authorization', 'content-type', 'idempotency-key', 'if-match'].every((
          v,
        ) => headers.includes(v)),
      'cors-permissions',
    )
    serverDate = Date.parse(response.headers.get('Date') ?? '')
    results.push({ step: `cors-${method}`, status: 204 })
  }
  for (
    const rejected of [
      'https://azcade.zahdoan.space',
      'https://azcade-builder.vercel.app',
      'https://azcade-builder-preview.vercel.app',
      'https://azcade.fun.attacker.invalid',
      new URL(base).origin,
      'https://unapproved.invalid',
    ]
  ) {
    for (const method of ['OPTIONS', 'GET', 'POST', 'PATCH']) {
      const response = await request('/v1/dev/games', {
        method,
        headers: {
          Origin: rejected,
          'Access-Control-Request-Method': 'PATCH',
        },
      })
      check(
        !response.headers.has('Access-Control-Allow-Origin'),
        'bad-origin-no-cors',
      )
      await expect(response, 403, `bad-origin-${method}`)
    }
  }
  check(Number.isFinite(serverDate), 'server-date')
  const seconds = Math.floor(serverDate / 1000) % 60
  if (seconds > 4) await pause((61 - seconds) * 1000)
  const owner = await wallet(), other = await wallet()
  await owner.signIn()
  await other.signIn()
  const client = owner.client
  const options = await success(
    client.metadataOptions(),
    'metadata-options',
    200,
  )
  check(
    options.status === 200 && options.data.categories.length === 12 &&
      options.data.categories.every((v: { id: string; name: string }) =>
        CATEGORY_IDS.includes(v.id as typeof CATEGORY_IDS[number]) &&
        typeof v.name === 'string' && v.name.length > 0
      ) &&
      new Set(options.data.categories.map((v: { id: string }) => v.id)).size ===
        12,
    'category-options',
  )
  check(
    options.data.themeKeys.length === 6 &&
      THEME_KEYS.every((v) => options.data.themeKeys.includes(v)) &&
      Array.isArray(options.data.assets) && options.data.assets.length === 0,
    'theme-empty-approved-assets',
  )
  const name = `Test game hosted CRUD ${crypto.randomUUID()}`
  const createKey = crypto.randomUUID()
  const created = await success(
    client.createGame({ name }, createKey),
    'create',
    201,
  )
  check(created.status === 201, 'create-status', created.status)
  const { game, revision } = created.data
  receipt.gameIds.push(game.id)
  receipt.revisionIds.push(revision.id)
  check(
    game.ownerId === receipt.builderIds[0] &&
      game.draftRevisionId === revision.id &&
      game.publishedRevisionId === null && revision.gameId === game.id &&
      revision.version === 1 && revision.predecessorRevisionId === null &&
      revision.artifact === null && revision.publication === null &&
      revision.submittedAt === null,
    'initial-pointers',
  )
  const empty = {
    name,
    description: '',
    maker: null,
    category: null,
    themeKey: null,
    icon: null,
    keyArt: null,
    screenshots: [],
  }
  check(
    canonicalJSON(revision.metadata) === canonicalJSON(empty),
    'eight-incomplete-fields',
  )
  check(
    revision.review.state === 'draft' && revision.review.decisionId === null &&
      revision.review.feedback.length === 0,
    'initial-review',
  )
  const initialTag = tag(created.etag, revision)
  const replay = await success(
    client.createGame({ name }, createKey),
    'create-replay',
    201,
  )
  check(
    canonicalJSON(replay) === canonicalJSON(created),
    'create-replay-original',
  )
  await rejected(
    client.createGame({ name: 'Test game changed body' }, createKey),
    409,
    'create-key-conflict',
  )
  const list = await success(client.games(), 'list', 200)
  check(
    list.data.length === 1 && list.data[0].id === game.id,
    'list-no-duplicate',
  )
  const detail = await success(client.game(game.id), 'detail', 200)
  check(
    detail.data.game.id === game.id &&
      detail.data.revision.id === revision.id &&
      detail.data.livePublication === null,
    'detail-private',
  )
  const revisions = await success(client.revisions(game.id), 'history', 200)
  check(
    revisions.data.length === 1 && revisions.data[0].id === revision.id,
    'one-revision',
  )
  const history = await success(
    client.review(game.id, revision.id),
    'review',
    200,
  )
  check(
    history.data.decisions.length === 0 &&
      history.data.review.feedback.length === 0 &&
      history.data.review.decisionId === null &&
      history.data.review.state === 'draft',
    'honest-empty-review',
  )
  const read = await success(
    client.revision(game.id, revision.id),
    'revision',
    200,
  )
  check(tag(read.etag, read.data) === initialTag, 'initial-read-tag')
  const patchKey = crypto.randomUUID(),
    body = {
      metadata: {
        ...empty,
        description: 'Synthetic hosted smoke draft',
        maker: 'Synthetic smoke',
      },
    }
  const patch = (payload: unknown, key: string, etag: string) =>
    client.mutate('patch', {
      upload: undefined,
      game: game.id,
      revision: revision.id,
      body: payload,
      idempotencyKey: key,
      etag,
    })
  const saved = await success(
    patch(body, patchKey, initialTag),
    'patch-replacement',
    200,
  )
  check(
    saved.status === 200 && saved.data.version === 2 &&
      canonicalJSON(saved.data.metadata) === canonicalJSON(body.metadata),
    'replacement-version',
  )
  const currentTag = tag(saved.etag, saved.data)
  const savedReplay = await success(
    patch(body, patchKey, initialTag),
    'patch-replay-before-stale',
    200,
  )
  check(
    canonicalJSON(savedReplay) === canonicalJSON(saved),
    'patch-replay-original',
  )
  await rejected(
    patch({ metadata: empty }, patchKey, currentTag),
    409,
    'patch-key-conflict',
  )
  await rejected(patch(body, crypto.randomUUID(), initialTag), 409, 'stale-tag')
  const path = `/v1/dev/games/${game.id}/revisions/${revision.id}`
  const raw = (
    method: string,
    path: string,
    body?: string,
    etag?: string,
    token = owner.token(),
  ) =>
    request(path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
        ...(etag ? { 'If-Match': etag } : {}),
      },
      ...(body === undefined ? {} : { body }),
    })
  await expect(
    await raw('PATCH', path, JSON.stringify(body)),
    409,
    'missing-if-match',
  )
  await rejected(
    patch({ metadata: { name } }, crypto.randomUUID(), currentTag),
    400,
    'partial-metadata',
  )
  await rejected(
    patch(
      { metadata: { ...empty, category: 'invalid' } },
      crypto.randomUUID(),
      currentTag,
    ),
    400,
    'invalid-category',
  )
  await rejected(
    patch(
      {
        metadata: {
          ...empty,
          icon: { kind: 'url', url: 'https://unapproved.invalid/icon.png' },
        },
      },
      crypto.randomUUID(),
      currentTag,
    ),
    400,
    'unapproved-art',
  )
  const oversized = JSON.stringify({
    metadata: { ...empty, description: 'é'.repeat(32768) },
  })
  check(
    new TextEncoder().encode(oversized).length > 65536 &&
      oversized.length < 65536,
    'utf8-byte-fixture',
  )
  await expect(
    await raw('PATCH', path, oversized, currentTag),
    413,
    'body-byte-limit',
  )
  const delayedCreateReplay = await success(
    client.createGame({ name }, createKey),
    'create-replay-after-patch',
    201,
  )
  check(
    canonicalJSON(delayedCreateReplay) === canonicalJSON(created),
    'create-replay-original-snapshot',
  )
  const latest = await success(
    client.revision(game.id, revision.id),
    'latest-after-replay',
    200,
  )
  check(
    latest.data.version === 2 && latest.etag === currentTag &&
      canonicalJSON(latest.data.metadata) === canonicalJSON(body.metadata),
    'no-extra-writes',
  )
  const attempts = await Promise.allSettled(
    ['Concurrent A', 'Concurrent B'].map((description) =>
      patch(
        { metadata: { ...empty, description } },
        crypto.randomUUID(),
        currentTag,
      )
    ),
  )
  const winners = attempts.filter((v) => v.status === 'fulfilled')
  const losers = attempts.filter((v) => v.status === 'rejected')
  check(
    winners.length === 1 && winners[0].status === 'fulfilled' &&
      winners[0].value.status === 200 && losers.length === 1 &&
      losers[0].status === 'rejected' && losers[0].reason.status === 409,
    'concurrent-one-winner',
  )
  results.push({ step: 'concurrent-winner', status: 200 }, {
    step: 'concurrent-loser',
    status: 409,
  })
  const final = await success(
    client.revision(game.id, revision.id),
    'latest-concurrent',
    200,
  )
  check(
    final.data.version === 3 && winners[0].status === 'fulfilled' &&
      canonicalJSON(final.data) === canonicalJSON(winners[0].value.data),
    'concurrent-version',
  )
  const finalTag = tag(final.etag, final.data)
  await rejected(
    client.createRevision(
      game.id,
      { baseRevisionId: revision.id },
      crypto.randomUUID(),
    ),
    409,
    'draft-successor-conflict',
  )
  const otherList = await success(other.client.games(), 'other-owner-list', 200)
  check(otherList.data.length === 0, 'other-owner-empty')
  for (
    const [step, operation] of [
      ['game', () => other.client.game(game.id)],
      ['revisions', () => other.client.revisions(game.id)],
      ['revision', () => other.client.revision(game.id, revision.id)],
      ['review', () => other.client.review(game.id, revision.id)],
      ['patch', () =>
        other.client.mutate('patch', {
          upload: undefined,
          game: game.id,
          revision: revision.id,
          body,
          idempotencyKey: crypto.randomUUID(),
          etag: finalTag,
        })],
      ['successor', () =>
        other.client.createRevision(
          game.id,
          { baseRevisionId: revision.id },
          crypto.randomUUID(),
        )],
    ] as const
  ) await rejected(operation(), 403, `cross-owner-${step}`)
  const absent = crypto.randomUUID()
  await rejected(client.game(absent), 404, 'absent-game')
  await rejected(client.revisions(absent), 404, 'absent-history')
  await rejected(client.revision(game.id, absent), 404, 'absent-revision')
  await rejected(client.review(game.id, absent), 404, 'absent-review')
  await rejected(
    client.createRevision(
      absent,
      { baseRevisionId: revision.id },
      crypto.randomUUID(),
    ),
    404,
    'absent-successor',
  )
  await expect(
    await raw(
      'PATCH',
      `/v1/dev/games/${game.id}/revisions/${absent}`,
      JSON.stringify(body),
      finalTag,
    ),
    404,
    'absent-patch',
  )
  const captured = owner.token()
  await logout(client.logout(), 'owner-logout')
  check(!client.signedIn(), 'signed-out')
  await expect(
    await raw('GET', '/v1/dev/games', undefined, undefined, captured),
    401,
    'revoked-read',
  )
  await expect(
    await raw('PATCH', path, JSON.stringify(body), finalTag, captured),
    401,
    'revoked-mutation',
  )
  await logout(other.client.logout(), 'other-logout')
}
async function writeReceipt() {
  const root = Deno.env.get('AZCADE_SSD_ROOT')
  check(root?.startsWith('/Volumes/') && !root.includes('..'), 'ssd-root')
  const directory = `${root}/.azcade-private`
  await Deno.mkdir(directory, { recursive: true, mode: 0o700 })
  await Deno.chmod(directory, 0o700)
  const path = `${directory}/165-hosted-smoke.json`
  await Deno.writeTextFile(path, JSON.stringify({ ...receipt, results }), {
    mode: 0o600,
  })
  await Deno.chmod(path, 0o600)
}
// Synthetic helper tests only, no hosted acceptance or network execution.
Deno.test('offline ETag observations classify without retaining unsafe headers', () => {
  const revision = {
    id: '00000000-0000-4000-8000-000000000001',
    version: 1,
  } as Revision
  const expected = `"revision:${revision.id}:1"`
  const before = receipt.etagObservations.length
  for (
    const [value, kind] of [
      [null, 'missing'],
      [`W/${expected}`, 'weakMatching'],
      [expected, 'strongMatching'],
      ['Bearer unsafe-header-content', 'other'],
      ['', 'other'],
    ] as const
  ) {
    const observation = observeETag(value, revision)
    check(observation.kind === kind, 'offline-etag-kind')
    check(
      observation.matchesExpected === (kind === 'strongMatching'),
      'offline-etag-match',
    )
    check(
      !JSON.stringify(observation).includes('unsafe-header-content'),
      'offline-etag-private',
    )
    let accepted = false
    try {
      tag(value, revision)
      accepted = true
    } catch (error) {
      check(error instanceof Failure, 'offline-etag-failure')
    }
    check(accepted === (kind === 'strongMatching'), 'offline-etag-strict')
    check(
      receipt.etagObservations.length === before + 1,
      'offline-etag-before-assert',
    )
    receipt.etagObservations.splice(before)
  }
  receipt.etags.length = 0
})
Deno.test('offline helpers reject wrong successful statuses and unrevoked logout', async () => {
  const before = results.length
  const mustFail = async (operation: Promise<unknown>) => {
    try {
      await operation
    } catch (error) {
      check(error instanceof Failure, 'offline-failure-type')
      return
    }
    throw new Failure('offline-missing-failure')
  }
  await mustFail(success(Promise.resolve({ status: 202 }), 'offline-read', 200))
  await mustFail(
    success(Promise.resolve({ status: 200 }), 'offline-create', 201),
  )
  await mustFail(success(Promise.resolve({}), 'offline-missing-status', 200))
  await mustFail(
    logout(Promise.resolve({ status: 200, data: {} }), 'offline-logout'),
  )
  await mustFail(
    logout(
      Promise.resolve({ status: 202, data: { revoked: true } }),
      'offline-logout-status',
    ),
  )
  check(results.length === before, 'offline-no-false-success')
  await success(Promise.resolve({ status: 200 }), 'offline-exact-read', 200)
  await success(Promise.resolve({ status: 201 }), 'offline-exact-create', 201)
  await logout(
    Promise.resolve({ status: 200, data: { revoked: true } }),
    'offline-exact-logout',
  )
  check(results.length === before + 3, 'offline-exact-results')
  results.splice(before)
})
Deno.test('offline CORS helper requires browser-readable private error responses', () => {
  const valid = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Expose-Headers': 'ETag, Retry-After',
    Vary: 'Accept-Encoding, Origin',
    'Cache-Control': 'no-store',
  }
  for (const status of [200, 401, 409, 429]) {
    builderHeaders(new Response(null, { status, headers: valid }))
    for (
      const [name, value] of [
        ['Access-Control-Allow-Origin', '*'],
        ['Access-Control-Allow-Credentials', 'true'],
        ['Access-Control-Expose-Headers', 'ETag'],
        ['Access-Control-Expose-Headers', 'Retry-After'],
        ['Access-Control-Expose-Headers', '*'],
        ['Vary', 'Accept-Encoding'],
        ['Cache-Control', 'public'],
      ]
    ) {
      let failed = false
      try {
        builderHeaders(
          new Response(null, { status, headers: { ...valid, [name]: value } }),
        )
      } catch (error) {
        check(error instanceof Failure, 'offline-cors-failure-type')
        failed = true
      }
      check(failed, 'offline-cors-missing-failure')
    }
  }
})
if (import.meta.main) {
  try {
    // Validate receipt permissions before any traffic.
    await writeReceipt()
    await run()
    await writeReceipt()
    console.log(JSON.stringify({ passed: true, results, receiptWritten: true }))
  } catch (error) {
    await writeReceipt().catch(() => {})
    console.log(
      JSON.stringify({
        passed: false,
        step: error instanceof Failure ? error.step : 'transport-or-client',
        status: error instanceof Failure ? error.status : 0,
        results,
        etagObservations: receipt.etagObservations,
      }),
    )
    Deno.exitCode = 1
  }
}
