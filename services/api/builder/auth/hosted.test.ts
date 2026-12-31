import { AZCADE_DEV_URL, createHostedReader } from './hosted.ts'
import postgres from 'postgres'
import { postgresConnectionConfig } from './postgres.ts'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
function reader(values: Record<string, string | undefined>) {
  return (key: string) => values[key]
}
function legacyRoot(role = 'service_role') {
  return [
    btoa(JSON.stringify({ alg: 'HS256' })),
    btoa(JSON.stringify({ role })),
    btoa(crypto.randomUUID() + crypto.randomUUID()),
  ].map((s) => s.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''))
    .join('.')
}
function root() {
  return 'sb_secret_' + crypto.randomUUID() + crypto.randomUUID()
}
const providerBase =
  'postgres://postgres:synthetic%40password@db.tcqqicjicarycfwxbpks.supabase.co:5432/postgres'

function rejectsConnection(value: string) {
  let rejected = false
  try {
    postgresConnectionConfig(value)
  } catch {
    rejected = true
  }
  assert(rejected)
}

Deno.test('provider preference becomes mandatory verified TLS before driver parsing', async () => {
  for (const scheme of ['postgres:', 'postgresql:']) {
    const base = providerBase.replace('postgres:', scheme)
    const input = base + '?sslmode=prefer'
    rejectsConnection(input)
    const read = await createHostedReader(reader({
      SUPABASE_URL: AZCADE_DEV_URL,
      SUPABASE_DB_URL: input,
    }))
    const upgraded = read('BUILDER_DATABASE_URL')
    assert(upgraded === base + '?sslmode=verify-full')
    const config = postgresConnectionConfig(upgraded)
    assert(config.connection === base)
    assert(config.ssl !== false && config.ssl.rejectUnauthorized === true)
    // Postgres.js is lazy: inspect real driver options without opening a socket.
    const sql = postgres(config.connection, { ssl: config.ssl })
    try {
      assert(typeof sql.options.ssl === 'object')
      assert(sql.options.ssl.rejectUnauthorized === true)
      assert(!('sslmode' in sql.options.connection))
      assert(sql.options.user === 'postgres')
      assert(sql.options.pass === 'synthetic@password')
      assert(sql.options.host[0] === new URL(base).hostname)
    } finally {
      await sql.end()
    }
  }
})

Deno.test('provider upgrade rejects unrecognized endpoints and ambiguous TLS input', async () => {
  const input = providerBase + '?sslmode=prefer'
  const cases = [
    input.replace('db.tcqqicjicarycfwxbpks.supabase.co', 'localhost'),
    input.replace('db.tcqqicjicarycfwxbpks.supabase.co', '127.0.0.1'),
    input.replace('db.tcqqicjicarycfwxbpks.supabase.co', '[::1]'),
    input.replace(
      'db.tcqqicjicarycfwxbpks.supabase.co',
      'db.other.supabase.co',
    ),
    input.replace('.supabase.co', '.supabase.co.attacker.invalid'),
    input.replace('postgres:synthetic', 'other:synthetic'),
    input.replace(
      'db.tcqqicjicarycfwxbpks.supabase.co',
      'aws-0-ap-southeast-1.pooler.supabase.com',
    ),
    input.replace('postgres:', 'https:'),
    input + '#',
    input + '#fragment',
    input + '&sslmode=prefer',
    input + '&%73slmode=disable',
    input + '&ssl=false',
    input + '&host=localhost',
    providerBase + '?sslmode=disable',
    providerBase + '?sslmode=allow',
    providerBase + '?sslmode=verify-ca',
    providerBase + '?sslmode=no-verify',
    providerBase + '?sslmode=PREFER',
    'not a URL',
  ]
  for (const value of cases) {
    const read = await createHostedReader(reader({
      SUPABASE_URL: AZCADE_DEV_URL,
      SUPABASE_DB_URL: value,
    }))
    assert(read('BUILDER_DATABASE_URL') === value)
    rejectsConnection(value)
  }
})

Deno.test('explicit config and inactive profiles never upgrade provider preference', async () => {
  const input = providerBase + '?sslmode=prefer'
  for (const explicit of ['', input, providerBase + '?sslmode=require']) {
    const read = await createHostedReader((key) => {
      if (key === 'SUPABASE_DB_URL') throw new Error('Unexpected fallback read')
      return reader({
        SUPABASE_URL: AZCADE_DEV_URL,
        BUILDER_DATABASE_URL: explicit,
      })(key)
    })
    assert(read('BUILDER_DATABASE_URL') === explicit)
  }
  for (
    const overrides of [
      { AZCADE_ENV: 'prod' },
      { AZCADE_ENV: 'unknown' },
      { SUPABASE_URL: 'https://unknown.supabase.co' },
      { SOLANA_CLUSTER: 'mainnet-beta' },
      { BUILDER_AUTH_ENABLED: 'false' },
    ]
  ) {
    const read = await createHostedReader(reader({
      SUPABASE_URL: AZCADE_DEV_URL,
      SUPABASE_DB_URL: input,
      ...overrides,
    }))
    assert(read('BUILDER_DATABASE_URL') === undefined)
    assert(read('SUPABASE_DB_URL') === input)
  }
})
Deno.test('pinned dev profile uses provider environment without leaking raw root', async () => {
  const secret = root()
  const values = {
    SUPABASE_URL: AZCADE_DEV_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: secret }),
    SUPABASE_DB_URL: 'opaque-test-reference',
  }
  const a = await createHostedReader(reader(values))
  const b = await createHostedReader(reader(values))
  assert(a('SOLANA_CLUSTER') === 'devnet' && a('AZCADE_ENV') === 'dev')
  assert(a('BUILDER_AUTH_ENABLED') === 'true')
  assert(a('BUILDER_PORTAL_ORIGIN') === 'https://azcade.fun')
  assert(a('BUILDER_SIWS_DOMAIN') === 'azcade.fun')
  assert(
    a('BUILDER_SIWS_URI') === 'https://azcade.fun/',
  )
  assert(a('BUILDER_DATABASE_URL') === values.SUPABASE_DB_URL)
  assert(/^[a-f0-9]{64}$/.test(a('BUILDER_SESSION_SECRET') ?? ''))
  assert(a('BUILDER_SESSION_SECRET') !== secret)
  assert(a('BUILDER_SESSION_SECRET') === b('BUILDER_SESSION_SECRET'))
  const rotated = await createHostedReader(
    reader({
      ...values,
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: root() }),
    }),
  )
  assert(rotated('BUILDER_SESSION_SECRET') !== a('BUILDER_SESSION_SECRET'))
})
Deno.test('wrong project, production, unknown mode and mainnet never activate profile', async () => {
  for (
    const overrides of [
      { SUPABASE_URL: 'https://different.supabase.co' },
      { SUPABASE_URL: AZCADE_DEV_URL + '/' },
      { AZCADE_ENV: 'prod' },
      { AZCADE_ENV: '' },
      { AZCADE_ENV: 'unknown' },
      { SOLANA_CLUSTER: 'mainnet-beta' },
      { SOLANA_CLUSTER: '' },
    ]
  ) {
    const values = {
      SUPABASE_URL: AZCADE_DEV_URL,
      SUPABASE_SERVICE_ROLE_KEY: legacyRoot(),
      ...overrides,
    }
    const a = await createHostedReader(reader(values))
    for (
      const key of [
        'BUILDER_PORTAL_ORIGIN',
        'BUILDER_SIWS_DOMAIN',
        'BUILDER_SIWS_URI',
      ]
    ) {
      assert(a(key) === undefined)
    }
    assert(a('BUILDER_AUTH_ENABLED') === undefined)
    assert(a('BUILDER_SESSION_SECRET') === undefined)
  }
})
Deno.test('explicit values including blanks take precedence and disabled reads no credentials', async () => {
  const values = {
    SUPABASE_URL: AZCADE_DEV_URL,
    BUILDER_AUTH_ENABLED: 'false',
    BUILDER_PORTAL_ORIGIN: '',
    BUILDER_SESSION_SECRET: '',
  }
  const a = await createHostedReader((key) => {
    if (
      key === 'SUPABASE_DB_URL' || key === 'SUPABASE_SECRET_KEYS' ||
      key === 'SUPABASE_SERVICE_ROLE_KEY'
    ) throw new Error('Must not read credential')
    return reader(values)(key)
  })
  assert(a('BUILDER_AUTH_ENABLED') === 'false')
  assert(
    a('BUILDER_PORTAL_ORIGIN') === '' && a('BUILDER_SESSION_SECRET') === '',
  )
  const b = await createHostedReader(
    reader({
      SUPABASE_URL: AZCADE_DEV_URL,
      BUILDER_SESSION_SECRET: 'explicit-test-reference',
      BUILDER_DATABASE_URL: '',
      BUILDER_SIWS_DOMAIN: 'explicit.example',
      BUILDER_SIWS_URI: 'https://explicit.example/sign-in',
      BUILDER_PORTAL_ORIGIN: 'https://explicit.example',
    }),
  )
  assert(b('BUILDER_SIWS_URI') === 'https://explicit.example/sign-in')
  assert(b('BUILDER_PORTAL_ORIGIN') === 'https://explicit.example')
  assert(b('BUILDER_SESSION_SECRET') === 'explicit-test-reference')
  assert(
    b('BUILDER_DATABASE_URL') === '' &&
      b('BUILDER_SIWS_DOMAIN') === 'explicit.example',
  )
})
Deno.test('missing malformed or public-only roots leave auth unconfigured', async () => {
  for (
    const extra of [
      {},
      { SUPABASE_ANON_KEY: root() },
      { SUPABASE_SECRET_KEYS: '{' },
      { SUPABASE_SECRET_KEYS: 'null' },
      { SUPABASE_SECRET_KEYS: '{}' },
      { SUPABASE_SECRET_KEYS: '{"default":4}' },
      { SUPABASE_SECRET_KEYS: '{"default":"short"}' },
    ]
  ) {
    const a = await createHostedReader(
      reader({ SUPABASE_URL: AZCADE_DEV_URL, ...extra }),
    )
    assert(a('BUILDER_SESSION_SECRET') === undefined)
  }
  const malformed = await createHostedReader(
    reader({
      SUPABASE_URL: AZCADE_DEV_URL,
      SUPABASE_SECRET_KEYS: '{',
      SUPABASE_SERVICE_ROLE_KEY: legacyRoot(),
    }),
  )
  assert(malformed('BUILDER_SESSION_SECRET') === undefined)
  for (
    const bad of [
      root(),
      legacyRoot('anon'),
      legacyRoot('authenticated'),
      'not-a-jwt-but-long-enough-to-pass-length-check',
    ]
  ) {
    const denied = await createHostedReader(
      reader({ SUPABASE_URL: AZCADE_DEV_URL, SUPABASE_SERVICE_ROLE_KEY: bad }),
    )
    assert(denied('BUILDER_SESSION_SECRET') === undefined)
  }
  for (
    const bad of [
      'sb_publishable_' + crypto.randomUUID(),
      legacyRoot('anon'),
      'sb_secret_short',
    ]
  ) {
    const denied = await createHostedReader(
      reader({
        SUPABASE_URL: AZCADE_DEV_URL,
        SUPABASE_SECRET_KEYS: JSON.stringify({ default: bad }),
      }),
    )
    assert(denied('BUILDER_SESSION_SECRET') === undefined)
  }
  const legacy = await createHostedReader(
    reader({
      SUPABASE_URL: AZCADE_DEV_URL,
      SUPABASE_SERVICE_ROLE_KEY: legacyRoot(),
    }),
  )
  assert(/^[a-f0-9]{64}$/.test(legacy('BUILDER_SESSION_SECRET') ?? ''))
})

Deno.test('explicit legacy and invalid context settings are never silently migrated', async () => {
  for (
    const value of [
      'https://azcade.zahdoan.space',
      'https://azcade-builder.vercel.app',
      '',
      'invalid',
    ]
  ) {
    const values = {
      SUPABASE_URL: AZCADE_DEV_URL,
      BUILDER_PORTAL_ORIGIN: value,
      BUILDER_SIWS_DOMAIN: value,
      BUILDER_SIWS_URI: value,
    }
    const read = await createHostedReader(reader(values))
    for (
      const key of [
        'BUILDER_PORTAL_ORIGIN',
        'BUILDER_SIWS_DOMAIN',
        'BUILDER_SIWS_URI',
      ]
    ) {
      assert(read(key) === value)
    }
  }
})

Deno.test('portal migration preserves signing key and independent player settings', async () => {
  const values = {
    SUPABASE_URL: AZCADE_DEV_URL,
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: root() }),
    PLAYER_SIWS_DOMAIN: 'play.example.invalid',
    PLAYER_SIWS_URI: 'https://play.example.invalid/auth',
    PLAYER_SESSION_SECRET: 'synthetic-player-secret'.repeat(3),
  }
  const current = await createHostedReader(reader(values))
  const previous = await createHostedReader(reader({
    ...values,
    BUILDER_PORTAL_ORIGIN: 'https://azcade.zahdoan.space',
    BUILDER_SIWS_DOMAIN: 'azcade.zahdoan.space',
    BUILDER_SIWS_URI: 'https://azcade.zahdoan.space/',
  }))
  assert(
    current('BUILDER_SESSION_SECRET') === previous('BUILDER_SESSION_SECRET'),
  )
  for (
    const name of [
      'PLAYER_SIWS_DOMAIN',
      'PLAYER_SIWS_URI',
      'PLAYER_SESSION_SECRET',
    ]
  ) {
    assert(current(name) === reader(values)(name))
  }
})
