import { AZCADE_DEV_URL, createHostedReader } from './hosted.ts'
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
  assert(a('BUILDER_PORTAL_ORIGIN') === AZCADE_DEV_URL)
  assert(
    a('BUILDER_SIWS_URI') === AZCADE_DEV_URL + '/functions/v1/api/v1/dev/auth',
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
    }),
  )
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
