import { createCapacityRuntime } from './probe-runtime.ts'
function assert(v: unknown) {
  if (!v) throw Error('Assertion failed')
}
const values: Record<string, string> = {
  AZCADE_ENV: 'dev',
  SOLANA_CLUSTER: 'devnet',
  SUPABASE_URL: 'https://tcqqicjicarycfwxbpks.supabase.co',
  BUILDER_DATABASE_URL: 'synthetic',
  SUPABASE_SECRET_KEYS: JSON.stringify({
    default: 'sb_secret_' + 'a'.repeat(32),
  }),
}
const target =
  'https://example.test/api/internal/artifacts/capacity-probes/10000000-0000-0000-0000-000000000184/run'
const bearer = 'Bearer avw_' + 'A'.repeat(43)
Deno.test('isolated runtime validates requests, forwards unrelated work and closes', async () => {
  let calls = 0, closed = 0
  const runtime = createCapacityRuntime((n) => values[n], () => ({
    run: () => {
      calls++
      return Promise.resolve({ outcome: 'unknown' })
    },
    close: () => {
      closed++
      return Promise.resolve()
    },
  }))
  const req = (
    body = '{}',
    headers: Record<string, string> = { Authorization: bearer },
    url = target,
  ) => new Request(url, { method: 'POST', headers, body })
  assert(
    runtime.handle(new Request('https://example.test/api/v1/health')) === null,
  )
  for (
    const [r, status] of [
      [req(), 200],
      [
        req('{}', {
          Authorization: bearer,
          Origin: 'https://azcade-builder.vercel.app',
        }),
        403,
      ],
      [req('{}', {}), 401],
      [req('{"B":1}'), 400],
      [req('[]'), 400],
      [req('{}', { Authorization: bearer }, target + '?B=8'), 400],
      [req(' '.repeat(65537)), 413],
      [new Request(target), 404],
    ] as const
  ) assert((await runtime.handle(r))?.status === status)
  assert(calls === 1)
  await runtime.close()
  assert(closed === 1)
})
Deno.test('prod and other projects refuse before accessing roots or constructing adapter', async () => {
  for (
    const change of [{ AZCADE_ENV: 'prod' }, {
      SUPABASE_URL: 'https://other.supabase.co',
    }, { SOLANA_CLUSTER: 'mainnet-beta' }]
  ) {
    let roots = 0, factory = 0
    const runtime = createCapacityRuntime((n) => {
      if (n.startsWith('SUPABASE_SECRET')) roots++
      return ({ ...values, ...change } as Record<string, string | undefined>)[n]
    }, () => {
      factory++
      throw Error()
    })
    assert(
      (await runtime.handle(
        new Request(target, {
          method: 'POST',
          headers: { Authorization: bearer },
          body: '{}',
        }),
      ))?.status === 503,
    )
    assert(!factory && !roots)
  }
})
Deno.test('malformed modern root never selects legacy and errors are sanitized', async () => {
  let legacy = 0
  const runtime = createCapacityRuntime((n) => {
    if (n === 'SUPABASE_SERVICE_ROLE_KEY') legacy++
    return n === 'SUPABASE_SECRET_KEYS' ? 'bad' : values[n]
  }, () => {
    throw Error('private')
  })
  assert(
    (await runtime.handle(
      new Request(target, {
        method: 'POST',
        headers: { Authorization: bearer },
        body: '{}',
      }),
    ))?.status === 503,
  )
  assert(!legacy)
  for (
    const [code, status] of [['UNAUTHORIZED', 401], ['CONFLICT', 409], [
      'private',
      503,
    ]] as const
  ) {
    const r = createCapacityRuntime(
      (n) => values[n],
      () => ({
        run: () => Promise.reject({ code, secret: 'private' }),
        close: () => Promise.resolve(),
      }),
    )
    const response = await r.handle(
      new Request(target, {
        method: 'POST',
        headers: { Authorization: bearer },
        body: '{}',
      }),
    )
    assert(response?.status === status)
    assert(!(await response!.text()).includes('private'))
  }
})
Deno.test('reject truncated UTF8 and UTF8 split across chunks before JSON parsing', async () => {
  const runtime = createCapacityRuntime(
    (n) => values[n],
    () => ({ run: () => Promise.resolve({}), close: () => Promise.resolve() }),
  )
  for (
    const chunks of [[new Uint8Array([123, 125, 0xe2])], [
      new Uint8Array([123, 125, 0xe2]),
      new Uint8Array([0x82, 0xac]),
    ]]
  ) {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (const chunk of chunks) c.enqueue(chunk)
        c.close()
      },
    })
    const request = new Request(target, {
      method: 'POST',
      headers: { Authorization: bearer },
      body: stream,
    })
    assert((await runtime.handle(request))?.status === 400)
  }
})
