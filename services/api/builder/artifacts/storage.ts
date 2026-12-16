const mime = 'application/vnd.android.package-archive'
const encoder = new TextEncoder()
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const objectKey = new RegExp(`^(staging|final)/${uuid}$`)
export class StorageFailure extends Error {
  constructor(readonly outcome: 'invalid' | 'rejected' | 'unknown') {
    super(`Private storage ${outcome}`)
  }
}
/** Only documented codes/status pairs, never provider messages. */
export async function storageError(response: Response) {
  const reader = response.body?.getReader()
  let text = '', length = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    if (!reader || ![400, 404, 413].includes(response.status)) return null
    while (true) {
      const part = await reader.read()
      if (part.done) break
      length += part.value.length
      if (length > 4096) return null
      text += decoder.decode(part.value, { stream: true })
    }
    const r = JSON.parse(text + decoder.decode())
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null
    if (
      r.statusCode !== undefined &&
      ![404, 413, '404', '413'].includes(r.statusCode)
    ) return null
    const effective = r.statusCode === undefined
      ? response.status
      : Number(r.statusCode)
    if (
      [400, 413].includes(response.status) && effective === 413 &&
      (r.code === 'EntityTooLarge' ||
        (r.code === undefined && r.error === 'Payload too large'))
    ) return { effectiveStatus: 413, code: 'EntityTooLarge' as const }
    if (
      [400, 404].includes(response.status) && effective === 404 &&
      (r.code === 'NoSuchKey' ||
        (r.code === undefined && r.error === 'not_found'))
    ) return { effectiveStatus: 404, code: 'NoSuchKey' as const }
    return null
  } catch {
    return null
  } finally {
    await reader?.cancel()
  }
}
function requireValue(value: unknown): asserts value {
  if (!value) throw new StorageFailure('invalid')
}
function decode(value: string) {
  return Uint8Array.from(
    atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (c) => c.charCodeAt(0),
  )
}
function encode(value: Uint8Array) {
  return btoa(String.fromCharCode(...value))
}
function claims(token: string): Record<string, unknown> {
  requireValue(token.length <= 8192 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))
  try {
    const value = JSON.parse(
      new TextDecoder().decode(decode(token.split('.')[1])),
    )
    requireValue(value && typeof value === 'object' && !Array.isArray(value))
    return value
  } catch {
    throw new StorageFailure('invalid')
  }
}
function privateRoot(root: string) {
  try {
    requireValue(
      /^sb_secret_[\w-]{24,}$/.test(root) ||
        (root.split('.')[2]?.length >= 32 &&
          claims(root).role === 'service_role'),
    )
  } catch {
    throw new StorageFailure('invalid')
  }
}
export type GrantContext = {
  ownerId: string
  uploadId: string
  expiresAt: string
}
export type UploadGrant = { uploadUrl: string; expiresAt: string }
export type SealedGrant = { version: 1; nonce: string; ciphertext: string }
export type StorageSettings = {
  origin: string
  bucket: string
  capBytes: number
}
/** Server configuration only. The caller must authorize ownership and reserve quota first. */
export function createPrivateStorage(
  settings: StorageSettings,
  providerRoot: string,
  transport: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  const { origin, bucket, capBytes } = settings
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    throw new StorageFailure('invalid')
  }
  requireValue(
    parsed.protocol === 'https:' && parsed.origin === origin &&
      /^[a-z0-9][a-z0-9.-]+$/.test(parsed.hostname) && !parsed.username &&
      !parsed.password &&
      /^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucket) &&
      Number.isSafeInteger(capBytes) &&
      capBytes > 0 && capBytes <= 52428800,
  )
  privateRoot(providerRoot)
  const base = `${origin}/storage/v1`
  const headers: Record<string, string> = {
    apikey: providerRoot,
    'Content-Type': 'application/json',
    'x-upsert': 'false',
  }
  if (!providerRoot.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${providerRoot}`
  }
  function key(value: string, kind?: string) {
    requireValue(
      objectKey.test(value) && (!kind || value.startsWith(`${kind}/`)),
    )
    return `${bucket}/${value}`
  }
  async function request(
    path: string,
    method: string,
    body?: unknown,
  ): Promise<unknown> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const uncertain = method !== 'GET' && method !== 'HEAD'
    try {
      const operation = async (): Promise<unknown> => {
        const response = await transport(`${base}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect: 'error',
          credentials: 'omit',
          signal: controller.signal,
        })
        if (!response.ok) {
          if (method === 'HEAD') {
            await response.body?.cancel()
            if (response.status === 404) return null
            if (response.status === 400) {
              return await request(
                path.replace('/object/', '/object/info/'),
                'GET',
              )
            }
          } else {
            const error = await storageError(response)
            if (
              method === 'GET' && path.startsWith('/object/info/') &&
              error?.code === 'NoSuchKey'
            ) return null
          }
          throw new StorageFailure(
            uncertain &&
              (response.status >= 500 || response.status === 408 ||
                response.status < 400)
              ? 'unknown'
              : 'rejected',
          )
        }
        if (method === 'HEAD') {
          await response.body?.cancel()
          return {}
        }
        const reader = response.body?.getReader()
        requireValue(reader)
        let size = 0
        let text = ''
        const decoder = new TextDecoder()
        try {
          while (true) {
            const chunk = await reader.read()
            if (chunk.done) break
            size += chunk.value.byteLength
            if (size > 32768) {
              throw new StorageFailure(uncertain ? 'unknown' : 'rejected')
            }
            text += decoder.decode(chunk.value, { stream: true })
          }
        } finally {
          await reader.cancel()
        }
        const data: unknown = JSON.parse(text + decoder.decode())
        return data
      }
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort()
            reject(new StorageFailure('unknown'))
          }, 5000)
        }),
      ])
    } catch (error) {
      if (error instanceof StorageFailure) throw error
      throw new StorageFailure('unknown')
    } finally {
      clearTimeout(timer)
    }
  }
  function signed(value: unknown, path: string) {
    requireValue(typeof value === 'string' && value.startsWith(path + '?'))
    const url = new URL(`${base}${value}`)
    requireValue(
      url.origin === origin && url.pathname === `/storage/v1${path}` &&
        [...url.searchParams.keys()].length === 1 &&
        url.searchParams.has('token') && !url.hash,
    )
    return url
  }
  function record(value: unknown): Record<string, unknown> {
    requireValue(value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>
  }
  function context(value: GrantContext) {
    requireValue(
      new RegExp(`^${uuid}$`).test(value.ownerId) &&
        new RegExp(`^${uuid}$`).test(value.uploadId) &&
        Number.isFinite(Date.parse(value.expiresAt)) &&
        new Date(value.expiresAt).toISOString() === value.expiresAt,
    )
    return encoder.encode(
      JSON.stringify([
        'azcade:private-upload:v1',
        origin,
        bucket,
        value.ownerId,
        value.uploadId,
        value.expiresAt,
      ]),
    )
  }
  async function encryptionKey() {
    const root = await crypto.subtle.importKey(
      'raw',
      encoder.encode(providerRoot),
      'HKDF',
      false,
      ['deriveKey'],
    )
    return crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: encoder.encode('AZCADE artifact grant salt v1'),
        info: encoder.encode(`${origin}:${bucket}:private-upload:AES-GCM:v1`),
      },
      root,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
  }
  function validateGrant(grant: UploadGrant, uploadId: string, replay = false) {
    let url: URL
    try {
      url = new URL(grant.uploadUrl)
    } catch {
      throw new StorageFailure('invalid')
    }
    requireValue(grant.uploadUrl === url.href)
    requireValue(
      url.origin === origin &&
        url.pathname ===
          `/storage/v1/object/upload/sign/${key(`staging/${uploadId}`)}` &&
        [...url.searchParams.keys()].length === 1 && !url.hash &&
        !url.username && !url.password,
    )
    const tokenClaims = claims(url.searchParams.get('token') ?? '')
    requireValue(
      tokenClaims.url === key(`staging/${uploadId}`) &&
        tokenClaims.upsert === false,
    )
    const exp = tokenClaims.exp
    requireValue(
      typeof exp === 'number' && Number.isSafeInteger(exp) &&
        exp * 1000 <= 8640000000000000 &&
        new Date(exp * 1000).toISOString() === grant.expiresAt &&
        (replay || exp * 1000 > now()),
    )
  }
  return {
    async validateBucket(expectedCapBytes = capBytes) {
      requireValue(
        Number.isSafeInteger(expectedCapBytes) && expectedCapBytes > 0 &&
          expectedCapBytes <= 52428800 && expectedCapBytes === capBytes,
      )
      const data = record(await request(`/bucket/${bucket}`, 'GET'))
      requireValue(
        data.id === bucket && data.public === false &&
          (typeof data.file_size_limit === 'number' ||
            (typeof data.file_size_limit === 'string' &&
              /^[1-9][0-9]*$/.test(data.file_size_limit))) &&
          Number(data.file_size_limit) === capBytes &&
          Array.isArray(data.allowed_mime_types) &&
          data.allowed_mime_types.length === 1 &&
          data.allowed_mime_types[0] === mime,
      )
    },
    /** Operator-only, isolated dev. Never updates an existing bucket or activates uploads. */
    async createBucket(operator: { isolatedDev: true; approved: true }) {
      requireValue(operator.isolatedDev === true && operator.approved === true)
      await request('/bucket', 'POST', {
        id: bucket,
        name: bucket,
        public: false,
        file_size_limit: capBytes,
        allowed_mime_types: [mime],
      })
      await this.validateBucket()
    },
    async uploadGrant(uploadId: string): Promise<UploadGrant> {
      const path = `/object/upload/sign/${
        key(`staging/${uploadId}`, 'staging')
      }`
      const started = now()
      const data = record(await request(path, 'POST', {}))
      const url = signed(data.url, path)
      const exp = claims(url.searchParams.get('token') ?? '').exp
      requireValue(
        typeof exp === 'number' && Number.isSafeInteger(exp) &&
          exp * 1000 >= started + 7190000 && exp * 1000 <= now() + 7210000,
      )
      const grant = {
        uploadUrl: url.href,
        expiresAt: new Date(exp * 1000).toISOString(),
      }
      validateGrant(grant, uploadId)
      return grant
    },
    async seal(
      grant: UploadGrant,
      binding: GrantContext,
    ): Promise<SealedGrant> {
      validateGrant(grant, binding.uploadId)
      requireValue(grant.expiresAt === binding.expiresAt)
      const additionalData = context(binding)
      const nonce = crypto.getRandomValues(new Uint8Array(12))
      const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: nonce, additionalData },
        await encryptionKey(),
        encoder.encode(grant.uploadUrl),
      )
      return {
        version: 1,
        nonce: encode(nonce),
        ciphertext: encode(new Uint8Array(ciphertext)),
      }
    },
    async unseal(
      sealed: SealedGrant,
      binding: GrantContext,
    ): Promise<UploadGrant> {
      try {
        requireValue(
          sealed.version === 1 && sealed.nonce.length === 16 &&
            sealed.ciphertext.length <= 16384,
        )
        const plaintext = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: decode(sealed.nonce),
            additionalData: context(binding),
          },
          await encryptionKey(),
          decode(sealed.ciphertext),
        )
        const grant = {
          uploadUrl: new TextDecoder().decode(plaintext),
          expiresAt: binding.expiresAt,
        }
        validateGrant(grant, binding.uploadId, true)
        return grant
      } catch {
        throw new StorageFailure('invalid')
      }
    },
    copy(uploadId: string) {
      key(`staging/${uploadId}`)
      key(`final/${uploadId}`)
      return request('/object/copy', 'POST', {
        bucketId: bucket,
        sourceKey: `staging/${uploadId}`,
        destinationKey: `final/${uploadId}`,
      }).then(() => undefined)
    },
    async head(object: string) {
      return (await request(`/object/${key(object)}`, 'HEAD')) !== null
    },
    async info(object: string) {
      return record(await request(`/object/info/${key(object)}`, 'GET'))
    },
    async downloadUrl(object: string, expiresIn: number) {
      requireValue(
        Number.isInteger(expiresIn) && expiresIn > 0 && expiresIn <= 300,
      )
      const path = `/object/sign/${key(object)}`
      const data = record(await request(path, 'POST', { expiresIn }))
      const url = signed(data.signedURL, path)
      const token = claims(url.searchParams.get('token') ?? '')
      requireValue(
        token.url === key(object) && typeof token.exp === 'number' &&
          Number.isSafeInteger(token.exp) && token.exp * 1000 > now() &&
          token.exp * 1000 <= now() + expiresIn * 1000,
      )
      return url.href
    },
    async delete(object: string) {
      key(object)
      await request(`/object/${bucket}`, 'DELETE', { prefixes: [object] })
    },
  }
}
