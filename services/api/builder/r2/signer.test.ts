import {
  APK_CONTENT_TYPE,
  buildObjectKey,
  buildPublicDownloadUrl,
  createR2Signer,
  DEFAULT_MAX_APK_BYTES,
  R2ConfigError,
  readR2Config,
  sha256HexToBase64,
} from './signer.ts'

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const SYNTHETIC_CONFIG = {
  accountId: '0123456789abcdef0123456789abcdef',
  accessKeyId: 'synthetic-access-key-id',
  secretAccessKey: 'synthetic-secret-access-key',
  bucketName: 'azcade-apks-dev',
  publicBaseUrl: 'https://downloads.azcade.invalid',
}

const GAME_ID = '10000000-0000-4000-8000-000000000325'
const REVISION_ID = '20000000-0000-4000-8000-000000000325'
// SHA-256 of empty byte string, known standard test vector.
const EMPTY_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
const EMPTY_SHA256_B64 = '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='

Deno.test('sha256HexToBase64 converts 32-byte digest to standard base64', () => {
  assert(
    sha256HexToBase64(EMPTY_SHA256) === EMPTY_SHA256_B64,
    'Base64 checksum must match RFC 4648 encoding of 32-byte SHA-256',
  )
})

Deno.test('presignPut produces SigV4 R2 URL with bound headers and checksum', async () => {
  const signer = createR2Signer(SYNTHETIC_CONFIG)
  const objectKey = buildObjectKey(GAME_ID, REVISION_ID, EMPTY_SHA256)
  const now = new Date('2026-12-19T00:00:00.000Z')

  const result = await signer.presignPut({
    objectKey,
    byteLength: 1048576,
    sha256: EMPTY_SHA256,
    now,
  })

  assert(result.method === 'PUT', 'Method must be PUT')
  assert(
    result.headers['Content-Type'] === APK_CONTENT_TYPE,
    'Content-Type must be APK MIME type',
  )
  assert(
    result.headers['Content-Length'] === '1048576',
    'Content-Length must match declared byteLength',
  )
  assert(
    result.headers['x-amz-checksum-sha256'] === EMPTY_SHA256_B64,
    'x-amz-checksum-sha256 must match base64 SHA-256',
  )
  assert(
    result.expiresAt === '2026-12-19T00:15:00.000Z',
    'Default expiry must be 900 seconds',
  )

  const parsed = new URL(result.uploadUrl)
  assert(
    parsed.origin ===
      `https://${SYNTHETIC_CONFIG.accountId}.r2.cloudflarestorage.com`,
    'Origin must target Cloudflare R2 endpoint',
  )
  assert(
    parsed.pathname === `/${SYNTHETIC_CONFIG.bucketName}/${objectKey}`,
    'Pathname must include bucket and object key',
  )
  assert(
    parsed.searchParams.get('X-Amz-Algorithm') === 'AWS4-HMAC-SHA256',
    'SigV4 algorithm required',
  )
  assert(
    parsed.searchParams.get('X-Amz-Credential') ===
      `${SYNTHETIC_CONFIG.accessKeyId}/20261219/auto/s3/aws4_request`,
    'SigV4 credential scope must target auto/s3',
  )
  assert(
    parsed.searchParams.get('X-Amz-Date') === '20261219T000000Z',
    'SigV4 date must match clock',
  )
  assert(
    parsed.searchParams.get('X-Amz-Expires') === '900',
    'X-Amz-Expires must be 900',
  )
  const signedHeaders = (parsed.searchParams.get('X-Amz-SignedHeaders') ?? '')
    .split(';')
  for (
    const header of [
      'content-length',
      'content-type',
      'host',
      'x-amz-checksum-sha256',
    ]
  ) {
    assert(
      signedHeaders.includes(header),
      `Signed headers must bind ${header}`,
    )
  }
  assert(
    /^[0-9a-f]{64}$/.test(parsed.searchParams.get('X-Amz-Signature') ?? ''),
    'SigV4 signature must be 64-char hex',
  )
})

Deno.test('presignGet and buildPublicDownloadUrl generate download URLs', async () => {
  const signer = createR2Signer(SYNTHETIC_CONFIG)
  const objectKey = buildObjectKey(GAME_ID, REVISION_ID, EMPTY_SHA256)
  const now = new Date('2026-12-19T00:00:00.000Z')

  const presigned = await signer.presignGet({
    objectKey,
    expiresInSeconds: 300,
    now,
  })
  assert(presigned.method === 'GET', 'Method must be GET')
  assert(
    presigned.expiresAt === '2026-12-19T00:05:00.000Z',
    'GET expiry must match 300s',
  )
  const parsed = new URL(presigned.downloadUrl)
  assert(
    parsed.searchParams.get('X-Amz-Algorithm') === 'AWS4-HMAC-SHA256',
    'Presigned GET must carry SigV4 params',
  )

  const publicUrl = buildPublicDownloadUrl(
    'https://downloads.azcade.invalid/',
    objectKey,
  )
  assert(
    publicUrl === `https://downloads.azcade.invalid/${objectKey}`,
    'Public URL must trim trailing slash and append objectKey',
  )
})

Deno.test('readR2Config fails closed on missing or malformed variables', () => {
  const baseEnv: Record<string, string> = {
    R2_ACCOUNT_ID: SYNTHETIC_CONFIG.accountId,
    R2_ACCESS_KEY_ID: SYNTHETIC_CONFIG.accessKeyId,
    R2_SECRET_ACCESS_KEY: SYNTHETIC_CONFIG.secretAccessKey,
    R2_BUCKET_NAME: SYNTHETIC_CONFIG.bucketName,
    R2_PUBLIC_BASE_URL: SYNTHETIC_CONFIG.publicBaseUrl,
  }

  const valid = readR2Config((k) => baseEnv[k])
  assert(valid.bucketName === SYNTHETIC_CONFIG.bucketName, 'Valid config')

  const invalidCases: Array<Record<string, string | undefined>> = [
    { ...baseEnv, R2_ACCOUNT_ID: undefined },
    { ...baseEnv, R2_ACCOUNT_ID: 'bad.host.inject' },
    { ...baseEnv, R2_ACCESS_KEY_ID: '' },
    { ...baseEnv, R2_SECRET_ACCESS_KEY: 'has space' },
    { ...baseEnv, R2_BUCKET_NAME: 'Invalid_Bucket' },
    { ...baseEnv, R2_PUBLIC_BASE_URL: 'http://insecure.invalid' },
    {
      ...baseEnv,
      R2_PUBLIC_BASE_URL: 'https://downloads.azcade.invalid?x=1',
    },
  ]

  for (const env of invalidCases) {
    let threw = false
    try {
      readR2Config((k) => env[k])
    } catch (error) {
      threw = error instanceof R2ConfigError
    }
    assert(threw, 'Malformed R2 config must throw R2ConfigError')
  }
})

Deno.test('presignPut rejects invalid sha256, byteLength, expires, and objectKey', async () => {
  const signer = createR2Signer(SYNTHETIC_CONFIG)
  const validKey = buildObjectKey(GAME_ID, REVISION_ID, EMPTY_SHA256)

  const badCalls = [
    () =>
      signer.presignPut({
        objectKey: '../escape.apk',
        byteLength: 1024,
        sha256: EMPTY_SHA256,
      }),
    () =>
      signer.presignPut({
        objectKey: validKey,
        byteLength: 0,
        sha256: EMPTY_SHA256,
      }),
    () =>
      signer.presignPut({
        objectKey: validKey,
        byteLength: DEFAULT_MAX_APK_BYTES + 1,
        sha256: EMPTY_SHA256,
      }),
    () =>
      signer.presignPut({
        objectKey: validKey,
        byteLength: 1024,
        sha256: 'UPPERCASE' + '0'.repeat(55),
      }),
    () =>
      signer.presignPut({
        objectKey: validKey,
        byteLength: 1024,
        sha256: EMPTY_SHA256,
        expiresInSeconds: 901,
      }),
  ]

  for (const call of badCalls) {
    let rejected = false
    try {
      await call()
    } catch {
      rejected = true
    }
    assert(rejected, 'Invalid presignPut input must fail closed')
  }
})

Deno.test('headObject inspects R2 HEAD response and handles 404', async () => {
  const signer = createR2Signer(SYNTHETIC_CONFIG)
  const objectKey = buildObjectKey(GAME_ID, REVISION_ID, EMPTY_SHA256)

  const found = await signer.headObject(objectKey, (_input) =>
    Promise.resolve(
      new Response(null, {
        status: 200,
        headers: {
          'Content-Length': '4096',
          'Content-Type': APK_CONTENT_TYPE,
        },
      }),
    ))
  assert(
    found.exists && found.contentLength === 4096 &&
      found.contentType === APK_CONTENT_TYPE,
    'headObject should parse existing object metadata',
  )

  const missing = await signer.headObject(
    objectKey,
    () => Promise.resolve(new Response(null, { status: 404 })),
  )
  assert(!missing.exists && missing.contentLength === null, '404 means missing')
})

Deno.test('single credential presentation wrappers sign identically to raw hex values', async () => {
  const raw = {
    ...SYNTHETIC_CONFIG,
    accessKeyId: 'a'.repeat(32),
    secretAccessKey: 'b'.repeat(64),
  }
  const input = {
    objectKey: buildObjectKey(GAME_ID, REVISION_ID, EMPTY_SHA256),
    byteLength: 42,
    sha256: EMPTY_SHA256,
    now: new Date('2026-12-21T00:00:00Z'),
  }
  const expected = await createR2Signer(raw).presignPut(input)
  for (
    const config of [
      { ...raw, accessKeyId: `<${raw.accessKeyId}>` },
      { ...raw, secretAccessKey: `<${raw.secretAccessKey}>` },
      {
        ...raw,
        accessKeyId: `<${raw.accessKeyId}>`,
        secretAccessKey: `<${raw.secretAccessKey}>`,
      },
    ]
  ) {
    const actual = await createR2Signer(config).presignPut(input)
    assert(
      JSON.stringify(actual) === JSON.stringify(expected),
      'Normalized signing must equal raw signing',
    )
  }
})

Deno.test('credential normalization rejects ambiguous delimiters without disclosing inputs', () => {
  for (const field of ['accessKeyId', 'secretAccessKey'] as const) {
    const length = field === 'accessKeyId' ? 32 : 64
    for (
      const value of [
        `<${'a'.repeat(length)}`,
        `${'a'.repeat(length)}>`,
        `<<${'a'.repeat(length)}>>`,
        `<${'a'.repeat(length - 1)}>`,
        `<${'a'.repeat(length + 1)}>`,
        '<placeholder>',
        `<${'a'.repeat(length - 1)}g>`,
        `<${'a'.repeat(length - 1)}\n>`,
        `<${'a'.repeat(length - 1)}\u0000>`,
        'opaque<value>suffix',
        `\n<${'a'.repeat(length)}>`,
        `opaque\nvalue`,
      ]
    ) {
      let error: unknown
      try {
        createR2Signer({ ...SYNTHETIC_CONFIG, [field]: value })
      } catch (caught) {
        error = caught
      }
      assert(
        error instanceof R2ConfigError,
        'Malformed presentation must fail closed',
      )
      assert(!error.message.includes(value), 'Error must not echo credential')
    }
  }
})
