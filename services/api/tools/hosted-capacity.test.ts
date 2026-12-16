import { capacityEvidence, hostedCapacity } from './hosted-capacity.ts'
function assert(v: unknown) {
  if (!v) throw Error('Assertion failed')
}
Deno.test('operator lifecycle keeps capability private and removes environment', async () => {
  const env = new Map<string, string>(),
    outputs: unknown[] = [],
    receipts: string[] = []
  const evidence = {
    outcome: 'verified',
    observedCap: 8,
    statusB: 200,
    bytesB: 8,
    statusOver: 413,
    bytesOver: 0,
  }
  const io = {
    env: {
      get: (n: string) => env.get(n),
      set: (n: string, v: string) => {
        env.set(n, v)
      },
      delete: (n: string) => {
        env.delete(n)
      },
    },
    emit: (v: unknown) => outputs.push(v),
    ready: () => Promise.resolve('ready'),
    fetch: ((url, init) => {
      assert(
        String(url).startsWith('https://tcqqicjicarycfwxbpks.supabase.co/'),
      )
      assert(
        init?.headers && JSON.stringify(init.headers).includes('Bearer avw_'),
      )
      return Promise.resolve(Response.json(evidence))
    }) as typeof fetch,
    save: (_p: string, v: string) => {
      receipts.push(v)
      return Promise.resolve()
    },
  }
  await hostedCapacity({
    api: 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api',
    cap: 8,
    receipt: '/Volumes/synthetic/receipt',
  }, io)
  assert(
    !env.size && !JSON.stringify(outputs).includes('avw_') &&
      !receipts[0].includes('avw_'),
  )
  io.ready = () => Promise.resolve('cancel')
  let rejected = false
  try {
    await hostedCapacity({
      api: 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api',
      cap: 8,
      receipt: '/Volumes/synthetic/receipt',
    }, io)
  } catch {
    rejected = true
  }
  assert(rejected && !env.size)
  rejected = false
  try {
    capacityEvidence({ ...evidence, url: 'private' })
  } catch {
    rejected = true
  }
  assert(rejected)
  io.ready = () => Promise.resolve('ready')
  io.fetch =
    (() =>
      Promise.resolve(new Response('private', { status: 401 }))) as typeof fetch
  rejected = false
  try {
    await hostedCapacity({
      api: 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api',
      cap: 8,
      receipt: '/Volumes/synthetic/receipt',
    }, io)
  } catch {
    rejected = true
  }
  assert(rejected && !env.size && receipts.length === 1)
})
Deno.test('receipt outcome and verified constraints reject coercion', () => {
  for (const outcome of [['verified'], {}, null, 1]) {
    let rejected = false
    try {
      capacityEvidence({
        outcome,
        observedCap: 8,
        statusB: 200,
        bytesB: 8,
        statusOver: 413,
        bytesOver: 0,
      })
    } catch {
      rejected = true
    }
    assert(rejected)
  }
})

Deno.test('actual400 requires effective413 and known code, legacy receipts preserved', () => {
  const legacy = {
    outcome: 'verified',
    observedCap: 8,
    statusB: 200,
    bytesB: 8,
    statusOver: 413,
    bytesOver: 0,
  }
  capacityEvidence(legacy)
  capacityEvidence({
    ...legacy,
    statusOver: 400,
    effectiveStatusOver: 413,
    errorCodeOver: 'EntityTooLarge',
  })
  for (
    const extra of [{ effectiveStatusOver: null, errorCodeOver: null }, {
      effectiveStatusOver: 413,
      errorCodeOver: ['EntityTooLarge'],
    }]
  ) {
    let rejected = false
    try {
      capacityEvidence({ ...legacy, statusOver: 400, ...extra })
    } catch {
      rejected = true
    }
    if (!rejected) throw Error('Invalid envelope accepted')
  }
})
