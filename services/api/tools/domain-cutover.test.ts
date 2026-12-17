import {
  API,
  CutoverFailure,
  NEW,
  OLD,
  openReceipt,
  runCutover,
} from './domain-cutover.ts'

function assert(value: unknown): asserts value {
  if (!value) throw new Error('assertion failed')
}
const owner = '11111111-1111-4111-8111-111111111111'
const gameId = '22222222-2222-4222-8222-222222222222'
const revisionId = '33333333-3333-4333-8333-333333333333'
type Fault =
  | 'context'
  | 'owner'
  | 'metadata'
  | 'etag'
  | 'cors'
  | 'status'
  | 'revoke'
  | 'cancel'
  | 'retry'
  | 'bad-retry'
  | 'uncertain'
async function scenario(fault?: Fault) {
  let after = false, revoked = false, wallet = '', name = '', retries = 0
  let currentToken = '', oldWallet = ''
  const receipts: string[] = [], waits: number[] = []
  const sent: string[] = []
  const game = () => ({
    id: gameId,
    ownerId: owner,
    draftRevisionId: revisionId,
    publishedRevisionId: null,
  })
  const revision = () => ({
    id: revisionId,
    gameId,
    version: 1,
    metadata: { name },
    review: { state: 'draft' },
    artifact: null,
    publication: null,
    submittedAt: null,
  })
  let failure: unknown
  const send: typeof fetch = async (input, init) => {
    await Promise.resolve()
    const url = String(input)
    assert(url.startsWith(API + '/v1/dev/'))
    assert(init?.redirect === 'error' && init.credentials === 'omit')
    const path = url.slice(API.length)
    sent.push(path)
    if (fault === 'uncertain' && path.endsWith('/verify')) {
      throw new Error('SECRET transport')
    }
    const headers = new Headers(init?.headers)
    const origin = headers.get('Origin')!
    const allowed = origin === (after ? NEW : OLD)
    const output = new Headers({
      'Cache-Control': path.includes('/auth/')
        ? 'no-store'
        : 'no-store, no-transform',
      Vary: 'Origin',
    })
    if (allowed) {
      output.set(
        'Access-Control-Allow-Origin',
        fault === 'cors' && after ? OLD : origin,
      )
      output.set('Access-Control-Expose-Headers', 'ETag, Retry-After')
    }
    let status = 200, data: unknown = {}
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (!allowed) status = 403
    else if (init?.method === 'OPTIONS') {
      status = 204
      output.set('Access-Control-Allow-Methods', 'POST')
      output.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    } else if (path.endsWith('/challenge')) {
      if ((fault === 'retry' || fault === 'bad-retry') && retries++ === 0) {
        status = 429
        output.set('Retry-After', fault === 'bad-retry' ? '999999' : '1')
      } else {
        wallet = body.wallet
        if (!after) oldWallet = wallet
        else assert(wallet === oldWallet)
        data = {
          message: `${
            fault === 'context' && after
              ? 'wrong.invalid'
              : new URL(origin).host
          } wants you to sign in with your Solana account:\n${wallet}\n\nURI: ${origin}/\nChain ID: solana:devnet\n`,
        }
      }
    } else if (path.endsWith('/verify')) {
      if (after && body.message.includes(OLD + '/')) status = 401
      else {
        const payload = {
          jti: after ? gameId : owner,
          iss: origin + '/',
          aud: 'azcade-builder',
          iat: 1,
          exp: 3601,
        }
        currentToken = `header.${btoa(JSON.stringify(payload))}.SECRET`
        data = {
          token: currentToken,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
          builder: { id: fault === 'owner' && after ? gameId : owner, wallet },
        }
      }
    } else if (path.endsWith('/logout')) {
      revoked = true
      data = { revoked: fault !== 'revoke' }
    } else if (path.endsWith('/games') && init?.method === 'POST') {
      name = body.name
      status = fault === 'status' ? 202 : 201
      data = { game: game(), revision: revision() }
      output.set('ETag', `"revision:${revisionId}:1"`)
    } else if (
      after &&
      (revoked ||
        JSON.parse(atob(currentToken.split('.')[1])).iss !== NEW + '/' ||
        headers.get('Authorization') !== 'Bearer ' + currentToken)
    ) status = 401
    else if (path.includes('/revisions/')) {
      data = {
        ...revision(),
        ...(fault === 'metadata' ? { metadata: { name: 'changed' } } : {}),
      }
      output.set(
        'ETag',
        fault === 'etag' ? 'W/"changed"' : `"revision:${revisionId}:1"`,
      )
    } else data = { game: game() }
    return new Response(status === 204 ? null : JSON.stringify(data), {
      status,
      headers: output,
    })
  }
  try {
    await runCutover({
      send,
      save: (value) => {
        receipts.push(JSON.stringify(value))
        return Promise.resolve()
      },
      announce: () => {},
      ready: () => {
        assert(receipts.at(-1)?.includes('awaiting-cutover'))
        after = true
        return Promise.resolve(fault === 'cancel' ? 'cancel' : 'ready')
      },
      pause: (ms) => {
        waits.push(ms)
        return Promise.resolve()
      },
    })
  } catch (error) {
    failure = error
  }
  assert(receipts.length > 0)
  assert(
    receipts.every((value) =>
      !value.includes('SECRET') && (!wallet || !value.includes(wallet)) &&
      !value.includes('signature') && !value.includes('message') &&
      !value.includes('Bearer')
    ),
  )
  return { failure, receipt: JSON.parse(receipts.at(-1)!), sent, waits }
}
Deno.test('staged FE client lifecycle preserves owner, metadata, ETag and revokes both tokens', async () => {
  const result = await scenario()
  assert(
    !result.failure && result.receipt.passed && result.receipt.ownerContinuity,
  )
  assert(
    result.receipt.stage === 'complete' &&
      result.receipt.sessionIds.length === 2,
  )
  assert(
    result.receipt.checks.filter((v: { status: number }) => v.status === 403)
      .length === 18,
  )
})
for (
  const fault of [
    'context',
    'owner',
    'metadata',
    'etag',
    'cors',
    'status',
    'revoke',
    'cancel',
    'bad-retry',
    'uncertain',
  ] as const
) {
  Deno.test(`fails safely for ${fault} without credential output`, async () => {
    const result = await scenario(fault)
    assert(result.failure instanceof CutoverFailure && !result.receipt.passed)
    if (fault === 'cancel') assert(result.receipt.stage === 'awaiting-cutover')
    if (fault === 'uncertain') assert(!result.sent.includes('/v1/dev/games'))
  })
}
Deno.test('valid bounded Retry-After retries same lifecycle', async () => {
  const result = await scenario('retry')
  assert(
    !result.failure && result.receipt.passed && result.waits.includes(1000),
  )
})

Deno.test('receipt reserves 0600 new file and rejects public directory, overwrite and symlink escape', async () => {
  const root = '/Volumes/Extreme SSD/Project Code'
  const directory = await Deno.makeTempDir({
    dir: root,
    prefix: '.cutover-offline-',
  })
  await Deno.chmod(directory, 0o700)
  async function rejected(path: string) {
    let failed = false
    try {
      const file = await openReceipt(path, root)
      file.close()
    } catch {
      failed = true
    }
    assert(failed)
  }
  try {
    const path = directory + '/receipt.json'
    const file = await openReceipt(path, root)
    assert(((await file.stat()).mode! & 0o777) === 0o600)
    file.close()
    await rejected(path)
    await Deno.mkdir(directory + '/public', { mode: 0o755 })
    await Deno.chmod(directory + '/public', 0o755)
    await rejected(directory + '/public/receipt.json')
    await Deno.symlink(directory, directory + '/linked')
    await rejected(directory + '/linked/other.json')
    await rejected(root + '/../receipt.json')
  } finally {
    await Deno.remove(directory, { recursive: true })
  }
})
