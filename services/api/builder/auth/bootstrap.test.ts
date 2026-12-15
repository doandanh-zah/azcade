import { createBuilderRuntime } from './bootstrap.ts'
import { createPostgresStore } from './postgres.ts'
import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
function base58(bytes: Uint8Array) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = 0n, out = ''
  for (const b of bytes) n = n * 256n + BigInt(b)
  while (n) {
    out = alphabet[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b) break
    out = '1' + out
  }
  return out
}
Deno.test('disabled or invalid builder configuration keeps health and fails closed', async () => {
  for (
    const values of [{}, { BUILDER_AUTH_ENABLED: 'false' }, {
      BUILDER_AUTH_ENABLED: 'true',
    }, { BUILDER_AUTH_ENABLED: 'TRUE' }]
  ) {
    const env: Record<string, string | undefined> = {
      SOLANA_CLUSTER: 'devnet',
      ...values,
    }
    const runtime = await createBuilderRuntime((key) => env[key])
    try {
      assert(
        (await runtime.fetch(new Request('http://localhost/api/v1/health')))
          .status === 200,
      )
      assert(
        (await runtime.fetch(
          new Request('http://localhost/api/v1/dev/auth/challenge', {
            method: 'POST',
          }),
        )).status === 503,
      )
    } finally {
      await runtime.close()
    }
  }
})
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
Deno.test({
  name:
    'real HTTP and PostgreSQL builder sign-in, revocation and durable limit',
  ignore: !connection,
  async fn() {
    const seconds = new Date().getSeconds()
    if (seconds > 54) {
      await new Promise((resolve) => setTimeout(resolve, (61 - seconds) * 1000))
    }
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      AZCADE_ENV: 'dev',
      BUILDER_AUTH_ENABLED: 'true',
      BUILDER_SIWS_DOMAIN: 'builder.example.invalid',
      BUILDER_SIWS_URI: 'https://builder.example.invalid/auth',
      BUILDER_SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(),
      BUILDER_PORTAL_ORIGIN: 'https://builder.example.invalid',
      BUILDER_DATABASE_URL: connection!,
    }
    const runtime = await createBuilderRuntime((key) => env[key], {
      localTest: true,
    })
    const store = createPostgresStore(connection!, { localTest: true })
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      (request, info) => runtime.fetch(request, info),
    )
    const base = `http://127.0.0.1:${server.addr.port}/api/`
    let token = ''
    const send = async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.set('Origin', env.BUILDER_PORTAL_ORIGIN)
      headers.set('X-Forwarded-For', crypto.randomUUID())
      const response = await fetch(input, { ...init, headers })
      if (String(input).endsWith('/verify') && response.status === 200) {
        token = (await response.clone().json()).token
      }
      return response
    }
    try {
      assert(
        (await runtime.fetch(
          new Request(base + 'v1/dev/auth/challenge', { method: 'POST' }),
        )).status === 503,
      )
      const client = createBuilderClient({ baseUrl: base, fetch: send })
      const keys = await crypto.subtle.generateKey('Ed25519', true, [
        'sign',
        'verify',
      ]) as CryptoKeyPair
      const wallet = base58(
        new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
      )
      const challenge = (await client.challenge(wallet)).data
      const bad = await send(base + 'v1/dev/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wallet,
          message: challenge.message,
          signature: base58(new Uint8Array(64)),
        }),
      })
      assert(bad.status === 401)
      await bad.body?.cancel()
      const signature = base58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(challenge.message),
          ),
        ),
      )
      const verified = await client.verify({
        wallet,
        message: challenge.message,
        signature,
      })
      assert(verified.builder.wallet === wallet && token)
      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(token),
          ),
        ),
        (b) => b.toString(16).padStart(2, '0'),
      ).join('')
      assert(await store.active(hash, env.BUILDER_SIWS_URI, 'azcade-builder'))
      await client.logout()
      assert(
        await store.active(hash, env.BUILDER_SIWS_URI, 'azcade-builder') ===
          null,
      )
      let admitted = 4
      while (admitted < 10) {
        const response = await send(base + 'v1/dev/auth/challenge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wallet }),
        })
        assert(response.status === 200)
        await response.body?.cancel()
        admitted++
      }
      const blocked = await send(base + 'v1/dev/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wallet }),
      })
      assert(
        blocked.status === 429 &&
          Number(blocked.headers.get('Retry-After')) > 0,
      )
      assert((await blocked.json()).error.code === 'RATE_LIMITED')
      assert(
        (await runtime.fetch(new Request(base + 'v1/health'))).status === 200,
      )
      const prod = await createBuilderRuntime(
        (key) => key === 'AZCADE_ENV' ? 'prod' : env[key],
        { localTest: true },
      )
      try {
        assert(
          (await prod.fetch(
            new Request(base + 'v1/dev/auth/challenge', { method: 'POST' }),
          )).status === 503,
        )
      } finally {
        await prod.close()
      }
    } finally {
      await server.shutdown()
      await runtime.close()
      await store.close()
    }
  },
})

Deno.test('startup diagnostics contain only fixed stages and public setting names', async () => {
  const secret = crypto.randomUUID() + crypto.randomUUID()
  const events: string[] = []
  const env: Record<string, string> = {
    SOLANA_CLUSTER: 'devnet',
    AZCADE_ENV: 'dev',
    BUILDER_AUTH_ENABLED: 'true',
    BUILDER_PORTAL_ORIGIN: 'https://builder.example.invalid',
  }
  const runtime = await createBuilderRuntime((name) => env[name], {
    onDiagnostic: (code) => events.push(code),
  })
  await runtime.close()
  assert(events.join(',') === 'missing_BUILDER_SESSION_SECRET,startup_config')
  env.BUILDER_SESSION_SECRET = secret
  env.BUILDER_DATABASE_URL = 'not-a-connection:' + secret
  const invalid = await createBuilderRuntime((name) => env[name], {
    onDiagnostic: (code) => events.push(code),
  })
  await invalid.close()
  assert(events.slice(-2).join(',') === 'database_config,startup_store')
  assert(!JSON.stringify(events).includes(secret))
  const brokenSink = await createBuilderRuntime((name) => env[name], {
    onDiagnostic: () => {
      throw new Error(secret)
    },
  })
  assert(
    (await brokenSink.fetch(
      new Request('http://localhost/api/v1/dev/auth/challenge', {
        method: 'POST',
      }),
    )).status === 503,
  )
  await brokenSink.close()
})
Deno.test('non-dev and unpinned runtime diagnostics are silent by default', async () => {
  const original = console.info
  const output: unknown[][] = []
  console.info = (...args) => {
    output.push(args)
  }
  try {
    for (const mode of ['prod', 'dev']) {
      const env: Record<string, string> = {
        SOLANA_CLUSTER: 'devnet',
        AZCADE_ENV: mode,
        BUILDER_AUTH_ENABLED: 'true',
        SUPABASE_URL: 'https://unrelated.example.invalid',
      }
      const runtime = await createBuilderRuntime((name) => env[name])
      await runtime.close()
    }
    assert(output.length === 0)
  } finally {
    console.info = original
  }
})

Deno.test('pinned dev logs fixed diagnostics without configuration values', async () => {
  const original = console.info
  const output: unknown[][] = []
  console.info = (...args) => {
    output.push(args)
  }
  try {
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      AZCADE_ENV: 'dev',
      BUILDER_AUTH_ENABLED: 'true',
      SUPABASE_URL: 'https://tcqqicjicarycfwxbpks.supabase.co',
    }
    const runtime = await createBuilderRuntime((name) => env[name])
    await runtime.close()
    assert(
      JSON.stringify(output) === JSON.stringify([
        ['azcade_builder_startup', 'missing_BUILDER_PORTAL_ORIGIN'],
        ['azcade_builder_startup', 'startup_config'],
      ]),
    )
  } finally {
    console.info = original
  }
})
