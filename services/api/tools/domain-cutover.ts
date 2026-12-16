import { createBuilderClient } from '../../../apps/web/builder-client.mjs'

export const API = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api'
export const OLD = 'https://azcade-builder.vercel.app'
export const NEW = 'https://azcade.zahdoan.space'
type Receipt = {
  stage: string
  passed: boolean
  checks: { step: string; status: number }[]
  builderId?: string
  gameId?: string
  revisionId?: string
  sessionIds: string[]
  ownerContinuity: boolean
}
export class CutoverFailure extends Error {
  constructor(readonly step: string) {
    super(`Cutover stopped: ${step}`)
  }
}
function check(value: unknown, step: string): asserts value {
  if (!value) throw new CutoverFailure(step)
}
function id(value: unknown): string {
  check(
    typeof value === 'string' &&
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value),
    'identifier',
  )
  return value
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
export function cors(
  response: Response,
  origin: string,
  allowed = true,
  draft = false,
) {
  check(
    allowed
      ? response.headers.get('Access-Control-Allow-Origin') === origin
      : !response.headers.has('Access-Control-Allow-Origin'),
    'cors-origin',
  )
  const values = (name: string) =>
    (response.headers.get(name) ?? '').toLowerCase().split(',').map((v) =>
      v.trim()
    )
  check(
    values('Cache-Control').includes('no-store') &&
      (!draft || values('Cache-Control').includes('no-transform')),
    'cache-policy',
  )
  check(values('Vary').includes('origin'), 'cors-vary')
  if (allowed) {
    check(
      ['etag', 'retry-after'].every((v) =>
        values('Access-Control-Expose-Headers').includes(v)
      ),
      'cors-exposure',
    )
  }
}
export async function runCutover(options: {
  send: typeof fetch
  ready: () => Promise<string>
  save: (receipt: Receipt) => Promise<void>
  announce: () => void
  pause?: (ms: number) => Promise<void>
}) {
  const receipt: Receipt = {
    stage: 'initial',
    passed: false,
    checks: [],
    sessionIds: [],
    ownerContinuity: false,
  }
  const pause = options.pause ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  let origin = OLD, token = '', oldToken = '', cooldowns = 0
  let calls: number[] = []
  const stage = async (name: string) => {
    receipt.stage = name
    await options.save(structuredClone(receipt))
  }
  async function request(
    path: string,
    init: RequestInit = {},
    allowed = true,
    requestOrigin = origin,
  ): Promise<Response> {
    const auth = path.startsWith('/v1/dev/auth/') &&
      init.method !== 'OPTIONS' && allowed
    // Sliding window, independent of server bucket boundaries; shared-peer 429 gets one bounded retry.
    if (auth) {
      calls = calls.filter((t) => Date.now() - t < 61000)
      if (calls.length >= 10) {
        await pause(61000 - (Date.now() - calls[0]))
        calls = []
      }
      calls.push(Date.now())
    }
    const headers = new Headers(init.headers)
    headers.set('Origin', requestOrigin)
    const response = await options.send(API + path, {
      ...init,
      headers,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    })
    cors(response, requestOrigin, allowed, !path.startsWith('/v1/dev/auth/'))
    if (response.status === 429 && auth) {
      const delay = response.headers.get('Retry-After') ?? ''
      check(
        cooldowns++ < 2 && /^(?:[1-9]|[1-5][0-9]|60)$/.test(delay),
        'auth-retry-after',
      )
      await response.body?.cancel()
      await pause(Number(delay) * 1000)
      return await request(path, init, allowed, requestOrigin)
    }
    return response
  }
  async function expect(response: Response, expected: number, step: string) {
    receipt.checks.push({ step, status: response.status })
    check(response.status === expected, step)
    return response.status === 204 ? null : await response.json()
  }
  const post = (path: string, body: unknown) =>
    request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  const readToken = (bearer: string, game: string) =>
    request(`/v1/dev/games/${game}`, {
      headers: { Authorization: `Bearer ${bearer}` },
    })
  try {
    const keys = await crypto.subtle.generateKey('Ed25519', false, [
      'sign',
      'verify',
    ]) as CryptoKeyPair
    check(!keys.privateKey.extractable, 'nonextractable-key')
    const wallet = encode58(
      new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
    )
    const client = createBuilderClient({
      baseUrl: API,
      fetch: async (input: string, init: RequestInit) => {
        check(input.startsWith(API + '/v1/dev/'), 'client-target')
        const path = input.slice(API.length)
        const response = await request(path, init)
        if (path.endsWith('/auth/verify') && response.status === 200) {
          const data = await response.clone().json()
          token = data.token
          const session = JSON.parse(
            atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')),
          )
          check(
            session.iss === origin + '/' && session.aud === 'azcade-builder' &&
              session.exp - session.iat === 3600,
            'session-context',
          )
          receipt.sessionIds.push(id(session.jti))
          await options.save(structuredClone(receipt))
        }
        const status = path.endsWith('/games') && init.method === 'POST'
          ? 201
          : 200
        receipt.checks.push({
          step: path.endsWith('/auth/challenge')
            ? 'challenge-context'
            : path.endsWith('/auth/verify')
            ? 'signin-context'
            : path.endsWith('/auth/logout')
            ? 'logout'
            : 'owned-resource',
          status: response.status,
        })
        check(response.status === status, 'client-status')
        return response
      },
    })
    const proof = async () => {
      const challenge = await client.challenge(wallet)
      check(challenge.status === 200, 'challenge-status')
      const message = challenge.data.message
      check(typeof message === 'string', 'challenge-shape')
      const lines = message.split('\n')
      check(
        lines[0] ===
            `${
              new URL(origin).host
            } wants you to sign in with your Solana account:` &&
          lines[1] === wallet && lines.filter((v: string) =>
              v.startsWith('URI:')
            ).join() === `URI: ${origin}/` &&
          lines.filter((v: string) => v.startsWith('Chain ID:')).join() ===
            'Chain ID: solana:devnet',
        'challenge-context',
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
      return { wallet, message, signature }
    }
    const oldProof = await proof()
    const before = await client.verify(oldProof)
    check(before.builder.wallet === wallet, 'old-wallet')
    receipt.builderId = id(before.builder.id)
    oldToken = token
    await stage('old-signed-in')
    const created = await client.createGame({
      name: `Test game domain cutover ${crypto.randomUUID()}`,
    }, crypto.randomUUID())
    const { game, revision } = created.data
    receipt.gameId = id(game.id)
    receipt.revisionId = id(revision.id)
    await stage('synthetic-created')
    check(
      game.ownerId === receipt.builderId &&
        game.draftRevisionId === revision.id &&
        game.publishedRevisionId === null && revision.gameId === game.id &&
        revision.review.state === 'draft' && revision.artifact === null &&
        revision.publication === null && revision.submittedAt === null,
      'private-draft',
    )
    const tag = `"revision:${revision.id}:${revision.version}"`
    check(created.etag === tag, 'initial-etag')
    // Retain an unused, correctly signed old-context challenge, rather than relying on replay rejection.
    const unused = await proof()
    await stage('awaiting-cutover')
    options.announce()
    check(await options.ready() === 'ready', 'operator-cancelled')
    origin = NEW
    await stage('after-cutover')
    for (
      const rejected of [
        OLD,
        'https://azcade-builder-preview.vercel.app',
        NEW + '.invalid',
      ]
    ) {
      for (const suffix of ['challenge', 'verify', 'logout']) {
        for (const method of ['OPTIONS', 'POST']) {
          await expect(
            await request(
              `/v1/dev/auth/${suffix}`,
              {
                method,
                headers: {
                  'Access-Control-Request-Method': 'POST',
                  'Content-Type': 'application/json',
                },
                ...(method === 'POST' ? { body: '{}' } : {}),
              },
              false,
              rejected,
            ),
            403,
            'rejected-origin',
          )
        }
      }
    }
    for (const suffix of ['challenge', 'verify', 'logout']) {
      const response = await request(`/v1/dev/auth/${suffix}`, {
        method: 'OPTIONS',
        headers: {
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization,content-type',
        },
      })
      await expect(response, 204, `preflight-${suffix}`)
      check(
        response.headers.get('Access-Control-Allow-Methods') === 'POST' &&
          response.headers.get('Access-Control-Allow-Headers')?.toLowerCase()
              .split(',').map((v) => v.trim()).sort().join() ===
            'authorization,content-type',
        'preflight-permissions',
      )
    }
    await expect(await readToken(oldToken, game.id), 401, 'old-token-rejected')
    await expect(
      await post('/v1/dev/auth/verify', unused),
      401,
      'old-proof-rejected',
    )
    const after = await client.verify(await proof())
    check(
      after.builder.wallet === wallet && after.builder.id === receipt.builderId,
      'builder-continuity',
    )
    await stage('new-signed-in')
    const restored = await client.game(game.id)
    const restoredRevision = await client.revision(game.id, revision.id)
    check(
      JSON.stringify(restored.data.game) === JSON.stringify(game) &&
        JSON.stringify(restoredRevision.data) ===
          JSON.stringify(revision),
      'owned-record-continuity',
    )
    check(restoredRevision.etag === tag, 'etag-continuity')
    receipt.ownerContinuity = true
    await stage('ownership-verified')
    const logout = await client.logout()
    check(
      logout?.status === 200 && logout.data.revoked === true &&
        !client.signedIn(),
      'logout-revoked',
    )
    receipt.checks.push({ step: 'logout-revoked', status: 200 })
    await expect(
      await readToken(oldToken, game.id),
      401,
      'old-token-after-logout',
    )
    await expect(await readToken(token, game.id), 401, 'new-token-after-logout')
    receipt.passed = true
    await stage('complete')
  } catch (error) {
    await options.save(structuredClone(receipt))
    throw error instanceof CutoverFailure
      ? error
      : new CutoverFailure('transport-or-client-uncertain')
  } finally {
    token = ''
    oldToken = ''
  }
  return receipt
}

// Reserve a new receipt before any network activity. Reject symlink escape and public directories.
export async function openReceipt(path: string, root: string) {
  const realRoot = await Deno.realPath(root)
  check(realRoot.startsWith('/Volumes/') && realRoot === root, 'ssd-root')
  check(
    path.startsWith(realRoot + '/') && !path.split('/').includes('..'),
    'receipt-path',
  )
  const directory = path.slice(0, path.lastIndexOf('/'))
  const realDirectory = await Deno.realPath(directory)
  const info = await Deno.stat(realDirectory)
  check(
    realDirectory === directory && info.isDirectory && info.mode !== null &&
      (info.mode & 0o077) === 0,
    'private-directory',
  )
  const file = await Deno.open(path, {
    createNew: true,
    write: true,
    mode: 0o600,
  })
  const created = await file.stat()
  check(
    created.mode !== null && (created.mode & 0o777) === 0o600,
    'receipt-mode',
  )
  return file
}
if (import.meta.main) {
  let file: Deno.FsFile | undefined
  try {
    check(
      Deno.args.length === 1 && Deno.stdin.isTerminal(),
      'interactive-usage',
    )
    file = await openReceipt(
      Deno.args[0],
      Deno.env.get('AZCADE_SSD_ROOT') ?? '',
    )
    const output = file
    await runCutover({
      send: fetch,
      save: async (receipt) => {
        await output.seek(0, Deno.SeekMode.Start)
        await output.truncate(0)
        const bytes = new TextEncoder().encode(JSON.stringify(receipt))
        let offset = 0
        while (offset < bytes.length) {
          offset += await output.write(bytes.subarray(offset))
        }
        await output.sync()
      },
      announce: () =>
        console.log(
          'Private draft ready. Deploy reviewed cutover and revoke old issuer sessions. Type ready to continue, anything else cancels.',
        ),
      ready: async () => {
        const reader = Deno.stdin.readable.pipeThrough(new TextDecoderStream())
          .getReader()
        let line = ''
        try {
          while (!line.includes('\n') && line.length < 32) {
            const chunk = await reader.read()
            if (chunk.done) break
            line += chunk.value
          }
          return line.trim()
        } finally {
          reader.releaseLock()
        }
      },
    })
    console.log('Cutover acceptance passed. Private metadata receipt saved.')
  } catch (error) {
    console.log(
      error instanceof CutoverFailure
        ? error.message
        : 'Cutover stopped: receipt-or-input-failure',
    )
    Deno.exitCode = 1
  } finally {
    file?.close()
  }
}
