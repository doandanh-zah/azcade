import { AwsClient } from 'aws4fetch'

export const APK_CONTENT_TYPE = 'application/vnd.android.package-archive'
export const DEFAULT_MAX_APK_BYTES = 536_870_912
export const DEFAULT_PRESIGN_EXPIRES_SECONDS = 900
export const MAX_PRESIGN_EXPIRES_SECONDS = 900

const ACCOUNT_ID_PATTERN = /^[a-z0-9]{16,64}$/i
const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/
const OBJECT_KEY_PATTERN = /^apks\/[0-9a-f-]+\/[0-9a-f-]+\/[0-9a-f]{64}\.apk$/

export class R2ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'R2ConfigError'
  }
}

export interface R2Config {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucketName: string
  publicBaseUrl: string | null
}

export interface PresignPutInput {
  objectKey: string
  byteLength: number
  sha256: string
  expiresInSeconds?: number
  now?: Date
}

export interface PresignPutResult {
  uploadUrl: string
  method: 'PUT'
  headers: {
    'Content-Type': typeof APK_CONTENT_TYPE
    'Content-Length': string
    'x-amz-checksum-sha256': string
  }
  expiresAt: string
}

export interface PresignGetInput {
  objectKey: string
  expiresInSeconds?: number
  now?: Date
}

export interface PresignGetResult {
  downloadUrl: string
  method: 'GET'
  expiresAt: string
}

export interface HeadObjectResult {
  exists: boolean
  contentLength: number | null
  contentType: string | null
}

export interface R2Signer {
  presignPut(input: PresignPutInput): Promise<PresignPutResult>
  presignGet(input: PresignGetInput): Promise<PresignGetResult>
  headObject(
    objectKey: string,
    fetcher?: typeof fetch,
  ): Promise<HeadObjectResult>
}

function normalizePublicBaseUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new R2ConfigError('R2_PUBLIC_BASE_URL must be a valid HTTPS URL')
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new R2ConfigError(
      'R2_PUBLIC_BASE_URL must be a clean HTTPS URL without credentials, query, or hash',
    )
  }
  return parsed.toString().replace(/\/+$/, '')
}

function isCleanSecret(value: string): boolean {
  if (value.length === 0) return false
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 0x21 || code > 0x7e) return false
  }
  return true
}

function normalizeCredential(
  raw: string,
  name: string,
  hexLength: number,
): string {
  // Accept one copied presentation wrapper only around a complete R2 hex value.
  for (const char of raw) {
    const code = char.charCodeAt(0)
    if (code < 32 || code === 127) {
      throw new R2ConfigError(`${name} is missing or malformed`)
    }
  }
  const value = raw.trim()
  if (!value.includes('<') && !value.includes('>')) return value
  const inner = value.slice(1, -1)
  if (
    value.startsWith('<') && value.endsWith('>') &&
    inner.length === hexLength && /^[a-fA-F0-9]+$/.test(inner)
  ) return inner
  throw new R2ConfigError(`${name} is missing or malformed`)
}

export function validateR2Config(config: R2Config): R2Config {
  const accountId = config.accountId.trim().toLowerCase()
  const accessKeyId = normalizeCredential(
    config.accessKeyId,
    'R2_ACCESS_KEY_ID',
    32,
  )
  const secretAccessKey = normalizeCredential(
    config.secretAccessKey,
    'R2_SECRET_ACCESS_KEY',
    64,
  )
  const bucketName = config.bucketName.trim()
  const rawPublicBase = config.publicBaseUrl?.trim() ?? ''

  if (!ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new R2ConfigError('R2_ACCOUNT_ID is missing or malformed')
  }
  if (!isCleanSecret(accessKeyId)) {
    throw new R2ConfigError('R2_ACCESS_KEY_ID is missing or malformed')
  }
  if (!isCleanSecret(secretAccessKey)) {
    throw new R2ConfigError('R2_SECRET_ACCESS_KEY is missing or malformed')
  }
  if (!BUCKET_NAME_PATTERN.test(bucketName)) {
    throw new R2ConfigError('R2_BUCKET_NAME is missing or malformed')
  }

  const publicBaseUrl = rawPublicBase === ''
    ? null
    : normalizePublicBaseUrl(rawPublicBase)

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
  }
}

export function readR2Config(
  read: (name: string) => string | undefined,
): R2Config {
  return validateR2Config({
    accountId: read('R2_ACCOUNT_ID') ?? '',
    accessKeyId: read('R2_ACCESS_KEY_ID') ?? '',
    secretAccessKey: read('R2_SECRET_ACCESS_KEY') ?? '',
    bucketName: read('R2_BUCKET_NAME') ?? '',
    publicBaseUrl: read('R2_PUBLIC_BASE_URL') ?? null,
  })
}

export function sha256HexToBase64(sha256Hex: string): string {
  if (!SHA256_PATTERN.test(sha256Hex)) {
    throw new RangeError('sha256 must be a 64-character lowercase hex digest')
  }
  let binary = ''
  for (let i = 0; i < 64; i += 2) {
    binary += String.fromCharCode(parseInt(sha256Hex.slice(i, i + 2), 16))
  }
  return btoa(binary)
}

export function buildObjectKey(
  gameId: string,
  revisionId: string,
  sha256: string,
): string {
  if (!UUID_PATTERN.test(gameId) || !UUID_PATTERN.test(revisionId)) {
    throw new RangeError('gameId and revisionId must be lowercase UUIDs')
  }
  if (!SHA256_PATTERN.test(sha256)) {
    throw new RangeError('sha256 must be a 64-character lowercase hex digest')
  }
  return `apks/${gameId}/${revisionId}/${sha256}.apk`
}

export function buildPublicDownloadUrl(
  publicBaseUrl: string,
  objectKey: string,
): string {
  const base = normalizePublicBaseUrl(publicBaseUrl)
  if (!OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new RangeError('objectKey does not match allowed APK key pattern')
  }
  return `${base}/${objectKey}`
}

function assertObjectKey(objectKey: string): void {
  if (!OBJECT_KEY_PATTERN.test(objectKey)) {
    throw new RangeError('objectKey does not match allowed APK key pattern')
  }
}

function assertExpires(expiresInSeconds: number): void {
  if (
    !Number.isInteger(expiresInSeconds) ||
    expiresInSeconds < 1 ||
    expiresInSeconds > MAX_PRESIGN_EXPIRES_SECONDS
  ) {
    throw new RangeError(
      `expiresInSeconds must be an integer between 1 and ${MAX_PRESIGN_EXPIRES_SECONDS}`,
    )
  }
}

function formatAmzDatetime(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, '')
}

export function createR2Signer(rawConfig: R2Config): R2Signer {
  const config = validateR2Config(rawConfig)
  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: 'auto',
  })

  function objectUrl(objectKey: string): URL {
    assertObjectKey(objectKey)
    return new URL(
      `https://${config.accountId}.r2.cloudflarestorage.com/${config.bucketName}/${objectKey}`,
    )
  }

  return {
    async presignPut(input: PresignPutInput): Promise<PresignPutResult> {
      assertObjectKey(input.objectKey)
      if (
        !Number.isInteger(input.byteLength) ||
        input.byteLength < 1 ||
        input.byteLength > DEFAULT_MAX_APK_BYTES
      ) {
        throw new RangeError(
          `byteLength must be an integer between 1 and ${DEFAULT_MAX_APK_BYTES}`,
        )
      }
      const expiresInSeconds = input.expiresInSeconds ??
        DEFAULT_PRESIGN_EXPIRES_SECONDS
      assertExpires(expiresInSeconds)

      const now = input.now ?? new Date()
      const checksumSha256 = sha256HexToBase64(input.sha256)
      const url = objectUrl(input.objectKey)
      url.searchParams.set('X-Amz-Expires', String(expiresInSeconds))

      const headers = {
        'Content-Type': APK_CONTENT_TYPE,
        'Content-Length': String(input.byteLength),
        'x-amz-checksum-sha256': checksumSha256,
      } as const

      const signed = await aws.sign(
        new Request(url.toString(), {
          method: 'PUT',
          headers,
        }),
        {
          aws: {
            signQuery: true,
            allHeaders: true,
            datetime: formatAmzDatetime(now),
          },
        },
      )

      return {
        uploadUrl: signed.url,
        method: 'PUT',
        headers: { ...headers },
        expiresAt: new Date(now.getTime() + expiresInSeconds * 1000)
          .toISOString(),
      }
    },

    async presignGet(input: PresignGetInput): Promise<PresignGetResult> {
      assertObjectKey(input.objectKey)
      const expiresInSeconds = input.expiresInSeconds ??
        DEFAULT_PRESIGN_EXPIRES_SECONDS
      assertExpires(expiresInSeconds)

      const now = input.now ?? new Date()
      const url = objectUrl(input.objectKey)
      url.searchParams.set('X-Amz-Expires', String(expiresInSeconds))

      const signed = await aws.sign(
        new Request(url.toString(), { method: 'GET' }),
        {
          aws: {
            signQuery: true,
            datetime: formatAmzDatetime(now),
          },
        },
      )

      return {
        downloadUrl: signed.url,
        method: 'GET',
        expiresAt: new Date(now.getTime() + expiresInSeconds * 1000)
          .toISOString(),
      }
    },

    async headObject(
      objectKey: string,
      fetcher: typeof fetch = fetch,
    ): Promise<HeadObjectResult> {
      const url = objectUrl(objectKey)
      const signed = await aws.sign(
        new Request(url.toString(), { method: 'HEAD' }),
      )
      const response = await fetcher(signed)
      if (response.status === 404) {
        return { exists: false, contentLength: null, contentType: null }
      }
      if (!response.ok) {
        throw new Error(`R2 HEAD failed with status ${response.status}`)
      }
      const rawLength = response.headers.get('content-length')
      const parsedLength = rawLength !== null && /^\d+$/.test(rawLength)
        ? Number(rawLength)
        : null
      return {
        exists: true,
        contentLength: parsedLength,
        contentType: response.headers.get('content-type'),
      }
    },
  }
}
