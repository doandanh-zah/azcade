import {
  createPrivateStorage,
  storageError,
  StorageFailure,
} from './storage.ts'

const id = '00000000-0000-4000-8000-000000000001'
const ownerId = '00000000-0000-4000-8000-000000000002'
const origin = 'https://storage.example.test'
const settings = { origin, bucket: 'private-apks', capBytes: 52428800 }
// Synthetic private-key-shaped fixture, never a provider credential.
const root = 'sb_secret_' + 'x'.repeat(32)
const time = 1800000000000
const expiresAt = new Date(time + 7200000).toISOString()
const binding = { ownerId, uploadId: id, expiresAt }
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b))
}
async function failure(fn: () => unknown, outcome = 'invalid') {
  try {
    await fn()
  } catch (error) {
    assert(error instanceof StorageFailure)
    equal(error.outcome, outcome)
    equal(error.message, `Private storage ${outcome}`)
    return
  }
  throw new Error('Expected failure')
}
function token(payload: object) {
  const part = (v: object) =>
    btoa(JSON.stringify(v)).replaceAll('=', '').replaceAll('+', '-').replaceAll(
      '/',
      '_',
    )
  return `${part({ alg: 'HS256' })}.${part(payload)}.${'s'.repeat(43)}`
}
function uploadURL(payload: object = {}) {
  return `/object/upload/sign/private-apks/staging/${id}?token=${
    token({
      url: `private-apks/staging/${id}`,
      upsert: false,
      exp: (time + 7200000) / 1000,
      ...payload,
    })
  }`
}
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status })
}
function mock(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  return ((url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(url), init!))) as typeof fetch
}
const adapter = (transport: typeof fetch, key = root, clock = () => time) =>
  createPrivateStorage(settings, key, transport, clock)

Deno.test('exact REST methods, headers, paths and fixed immutable destination', async () => {
  const calls: { path: string; method: string; body?: unknown }[] = []
  const storage = adapter(mock((url, init) => {
    assert(url.startsWith(origin + '/storage/v1/'))
    equal(init.redirect, 'error')
    equal(init.credentials, 'omit')
    assert(init.signal instanceof AbortSignal)
    const headers = new Headers(init.headers)
    equal(headers.get('apikey'), root)
    equal(headers.get('authorization'), null)
    equal(headers.get('x-upsert'), 'false')
    const path = url.slice((origin + '/storage/v1').length)
    calls.push({
      path,
      method: init.method!,
      ...(init.body ? { body: JSON.parse(String(init.body)) } : {}),
    })
    if (path === '/bucket/private-apks') {
      return json({
        id: settings.bucket,
        public: false,
        file_size_limit: settings.capBytes,
        allowed_mime_types: ['application/vnd.android.package-archive'],
      })
    }
    if (path.includes('/upload/sign/')) return json({ url: uploadURL() })
    if (path.includes('/object/sign/')) {
      return json({
        signedURL: `/object/sign/private-apks/final/${id}?token=${
          token({ url: `private-apks/final/${id}`, exp: time / 1000 + 60 })
        }`,
      })
    }
    if (init.method === 'HEAD') return new Response(null)
    return json({ Key: `private-apks/final/${id}` })
  }))
  await storage.validateBucket()
  await storage.createBucket({ isolatedDev: true, approved: true })
  const grant = await storage.uploadGrant(id)
  equal(grant, { uploadUrl: origin + '/storage/v1' + uploadURL(), expiresAt })
  await storage.copy(id)
  assert(await storage.head(`final/${id}`))
  await storage.info(`staging/${id}`)
  await storage.downloadUrl(`final/${id}`, 60)
  await storage.delete(`staging/${id}`)
  equal(calls.slice(4).map((c) => [c.method, c.path]), [
    ['POST', '/object/copy'],
    ['HEAD', `/object/private-apks/final/${id}`],
    ['GET', `/object/info/private-apks/staging/${id}`],
    ['POST', `/object/sign/private-apks/final/${id}`],
    ['DELETE', '/object/private-apks'],
  ])
  equal(calls[4].body, {
    bucketId: settings.bucket,
    sourceKey: `staging/${id}`,
    destinationKey: `final/${id}`,
  })
  equal(calls.at(-1)?.body, { prefixes: [`staging/${id}`] })
})

Deno.test('encrypted original grant replay has fresh nonces and makes no provider requests', async () => {
  let calls = 0
  const storage = adapter(mock(() => {
    calls++
    return json({ url: uploadURL() })
  }))
  const grant = await storage.uploadGrant(id)
  const sealed = await storage.seal(grant, binding)
  const second = await storage.seal(grant, binding)
  assert(sealed.nonce !== second.nonce)
  assert(!JSON.stringify(sealed).includes(grant.uploadUrl))
  equal(await storage.unseal(sealed, binding), grant)
  equal(await storage.unseal(sealed, binding), grant)
  equal(calls, 1)
  for (
    const changed of [{ ...binding, ownerId: id }, {
      ...binding,
      uploadId: ownerId,
    }, { ...binding, expiresAt: new Date(time + 7100000).toISOString() }]
  ) await failure(() => storage.unseal(sealed, changed))
  await failure(() =>
    storage.unseal({
      ...sealed,
      ciphertext: 'AAAA' + sealed.ciphertext.slice(4),
    }, binding)
  )
  await failure(() =>
    storage.unseal({ ...sealed, nonce: 'AAAAAAAAAAAAAAAA' }, binding)
  )
  await failure(() =>
    adapter(
      mock(() => {
        throw Error('must not fetch')
      }),
      root + 'rotated',
    ).unseal(sealed, binding)
  )
  await failure(() =>
    createPrivateStorage({ ...settings, bucket: 'other' }, root).unseal(
      sealed,
      binding,
    )
  )
  await failure(() =>
    createPrivateStorage(
      { ...settings, origin: 'https://other.example.test' },
      root,
    ).unseal(sealed, binding)
  )
  equal(calls, 1)
})

Deno.test('reject unsafe config, object keys, bucket drift and capabilities', async () => {
  for (
    const key of [
      '',
      'anon',
      'sb_publishable_' + 'x'.repeat(32),
      token({ role: 'anon' }),
    ]
  ) await failure(() => createPrivateStorage(settings, key))
  for (
    const origin of [
      'http://storage.example.test',
      'https://user:pass@storage.example.test',
      'https://storage.example.test/path',
      'invalid',
    ]
  ) await failure(() => createPrivateStorage({ ...settings, origin }, root))
  for (const capBytes of [0, NaN, 52428801]) {
    await failure(() => createPrivateStorage({ ...settings, capBytes }, root))
  }
  const storage = adapter(mock(() => {
    throw Error('must not fetch')
  }))
  for (
    const object of [
      '../secret',
      `final/${id}?token=x`,
      `staging/${id}/../x`,
      'https://evil.test',
      `final/${id}%2f`,
    ]
  ) await failure(() => storage.head(object))
  await failure(() => storage.copy('../x'))
  for (const value of [0, 301, 1.5]) {
    await failure(() => storage.downloadUrl(`final/${id}`, value))
  }
  for (
    const url of [
      'https://evil.test/x',
      '//evil.test/x',
      uploadURL() + '&extra=x',
      uploadURL() + '#x',
      uploadURL({ upsert: true }),
      uploadURL({ url: 'other/key' }),
      uploadURL({ exp: time / 1000 + 60 }),
    ]
  ) await failure(() => adapter(mock(() => json({ url }))).uploadGrant(id))
  for (
    const drift of [
      { public: true },
      { file_size_limit: null },
      { file_size_limit: true },
      { file_size_limit: [52428800] },
      {
        file_size_limit: 50000000,
      },
      { allowed_mime_types: null },
    ]
  ) {
    await failure(() =>
      adapter(mock(() =>
        json({
          id: settings.bucket,
          public: false,
          file_size_limit: settings.capBytes,
          allowed_mime_types: ['application/vnd.android.package-archive'],
          ...drift,
        })
      )).validateBucket()
    )
  }
})

Deno.test('legacy service role uses private authorization; public JWT fails', async () => {
  const legacy = token({ role: 'service_role' })
  await adapter(
    mock((_url, init) => {
      equal(new Headers(init.headers).get('authorization'), `Bearer ${legacy}`)
      return json({})
    }),
    legacy,
  ).info(`final/${id}`)
})

Deno.test('provider errors sanitized, redirect and body bounds fail closed, copy remains uncertain', async () => {
  for (const status of [400, 403, 409, 500, 503, 302]) {
    await failure(
      () =>
        adapter(
          mock(() => new Response('private capability detail', { status })),
        ).copy(id),
      status >= 500 || status < 400 ? 'unknown' : 'rejected',
    )
  }
  const storage = adapter(
    mock((_url, init) =>
      init.method === 'HEAD'
        ? new Response(null, { status: 404 })
        : Promise.reject(Error('private capability detail'))
    ),
  )
  await failure(() => storage.copy(id), 'unknown')
  equal(await storage.head(`final/${id}`), false) // Snapshot only, never settles the uncertain copy.
  await failure(
    () => adapter(mock(() => new Response('x'.repeat(32769)))).copy(id),
    'unknown',
  )
  await failure(
    () => adapter(mock(() => new Response('{'))).copy(id),
    'unknown',
  )
})

Deno.test('native timeout bounds stalled transport and stalled response body', async () => {
  await Promise.all([
    failure(
      () => adapter(mock(() => new Promise<Response>(() => {}))).copy(id),
      'unknown',
    ),
    failure(
      () =>
        adapter(mock(() =>
          new Response(
            new ReadableStream({
              start(c) {
                c.enqueue(new TextEncoder().encode('{'))
              },
            }),
          )
        )).copy(id),
      'unknown',
    ),
  ])
})

Deno.test('download URLs reject foreign destinations, wrong objects and excessive expiry', async () => {
  for (
    const signedURL of [
      'https://evil.test/capability',
      `/object/sign/private-apks/final/${id}?token=${
        token({ url: 'other/key', exp: time / 1000 + 60 })
      }`,
      `/object/sign/private-apks/final/${id}?token=${
        token({ url: `private-apks/final/${id}`, exp: time / 1000 + 301 })
      }`,
    ]
  ) {
    await failure(() =>
      adapter(mock(() => json({ signedURL }))).downloadUrl(`final/${id}`, 60)
    )
  }
})

Deno.test('authenticated sealed replay preserves expired original grant without renewal', async () => {
  const storage = adapter(mock(() => {
    throw new Error('No replay IO')
  }))
  const grant = { uploadUrl: origin + '/storage/v1' + uploadURL(), expiresAt }
  const sealed = await storage.seal(grant, binding)
  const later = adapter(
    mock(() => {
      throw new Error('No replay IO')
    }),
    root,
    () => time + 10800000,
  )
  equal(await later.unseal(sealed, binding), grant)
  await failure(() => later.seal(grant, binding))
})

Deno.test('strict provider envelopes preserve transport and verify absence by info', async () => {
  for (const status of [400, 413]) {
    equal(
      await storageError(
        json({ statusCode: '413', code: 'EntityTooLarge' }, status),
      ),
      { effectiveStatus: 413, code: 'EntityTooLarge' },
    )
  }
  for (const status of [400, 401, 403]) {
    equal(await storageError(json({ message: 'too large' }, status)), null)
  }
  equal(
    await storageError(json({ statusCode: '404', code: 'NoSuchKey' }, 400)),
    { effectiveStatus: 404, code: 'NoSuchKey' },
  )
  let info = 0
  const storage = createPrivateStorage(
    settings,
    root,
    mock((url, init) => {
      if (init.method === 'HEAD') return new Response(null, { status: 400 })
      assert(url.includes('/object/info/'))
      info++
      return json({ statusCode: '404', error: 'not_found' }, 400)
    }),
  )
  equal(await storage.head(`staging/${id}`), false)
  equal(info, 1)
})

Deno.test('envelope scalar and code cannot be spoofed by arrays or messages', async () => {
  for (
    const value of [
      { statusCode: ['413'], code: 'EntityTooLarge' },
      { statusCode: '413', code: ['EntityTooLarge'] },
      { statusCode: '404', message: 'Object not found' },
      { statusCode: '413', error: 'wrong' },
    ]
  ) equal(await storageError(json(value, 400)), null)
  equal(
    await storageError(new Response('x'.repeat(4097), { status: 400 })),
    null,
  )
})

Deno.test('contradictory provider status pairs never establish object absence', async () => {
  for (
    const [status, statusCode, code] of [
      [413, '404', 'NoSuchKey'],
      [404, '413', 'EntityTooLarge'],
      [400, '404', 'EntityTooLarge'],
      [400, '413', 'NoSuchKey'],
      [400, null, 'NoSuchKey'],
      [400, ['404'], 'NoSuchKey'],
      [400, '404', ['NoSuchKey']],
    ] as const
  ) {
    equal(await storageError(json({ statusCode, code }, status)), null)
  }
  const storage = createPrivateStorage(
    settings,
    root,
    mock((_url, init) =>
      init.method === 'HEAD'
        ? new Response(null, { status: 400 })
        : json({ statusCode: '404', code: 'NoSuchKey' }, 413)
    ),
  )
  await failure(() => storage.head(`staging/${id}`), 'rejected')
})

Deno.test('expected reservation cap must be safe, approved and match adapter before provider IO', async () => {
  let reads = 0
  const storage = adapter(mock(() => {
    reads++
    return json({
      id: settings.bucket,
      public: false,
      file_size_limit: settings.capBytes,
      allowed_mime_types: ['application/vnd.android.package-archive'],
    })
  }))
  for (
    const cap of [
      0,
      -1,
      NaN,
      Infinity,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
      52428801,
      1,
    ]
  ) {
    await failure(() => storage.validateBucket(cap))
  }
  equal(reads, 0)
  await storage.validateBucket(settings.capBytes)
  equal(reads, 1)
})
