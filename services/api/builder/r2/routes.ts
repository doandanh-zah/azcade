import type { Context, Hono } from 'hono'
import type { BuilderRuntime } from '../auth/routes.ts'
import {
  type R2ArtifactRecord,
  R2RepositoryError,
  type R2UploadRepository,
} from './postgres.ts'
import {
  buildObjectKey,
  DEFAULT_MAX_APK_BYTES,
  DEFAULT_PRESIGN_EXPIRES_SECONDS,
  MAX_PRESIGN_EXPIRES_SECONDS,
  type R2Signer,
} from './signer.ts'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/
const MAX_JSON_BODY_BYTES = 8192

export type R2VerifyObjectResult =
  | { ok: true }
  | { ok: false; reason: 'MISSING' | 'SIZE_MISMATCH' | 'ERROR' }

export interface R2HttpOptions {
  enabled: boolean
  portalOrigin: string
  authenticate: (request: Request) => Promise<{ builderId: string } | null>
  repository: R2UploadRepository
  signer: Pick<R2Signer, 'presignPut'>
  verifyObject?: (artifact: R2ArtifactRecord) => Promise<R2VerifyObjectResult>
  maxBytes?: number
  expiresInSeconds?: number
  now?: () => Date
}

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 500 | 503

function failure(
  c: Context<BuilderRuntime>,
  code: string,
  status: ErrorStatus,
  message = code,
) {
  return c.json({ error: { code, message } }, status)
}

function isConfigured(options?: R2HttpOptions): options is R2HttpOptions {
  if (
    options?.enabled !== true ||
    typeof options.authenticate !== 'function' ||
    !options.repository ||
    !options.signer
  ) {
    return false
  }
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_APK_BYTES
  if (
    !Number.isInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > DEFAULT_MAX_APK_BYTES
  ) {
    return false
  }
  const expires = options.expiresInSeconds ?? DEFAULT_PRESIGN_EXPIRES_SECONDS
  if (
    !Number.isInteger(expires) ||
    expires < 1 ||
    expires > MAX_PRESIGN_EXPIRES_SECONDS
  ) {
    return false
  }
  try {
    const parsed = new URL(options.portalOrigin)
    return parsed.protocol === 'https:' &&
      parsed.origin === options.portalOrigin
  } catch {
    return false
  }
}

async function readJsonBody(
  request: Request,
): Promise<Record<string, unknown>> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json'
  ) {
    throw new TypeError('BAD_REQUEST')
  }
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  if (reader) {
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > MAX_JSON_BODY_BYTES) {
          await reader.cancel()
          throw new RangeError('PAYLOAD_TOO_LARGE')
        }
        chunks.push(chunk.value)
      }
    } finally {
      reader.releaseLock()
    }
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new TypeError('BAD_REQUEST')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('BAD_REQUEST')
  }
  return parsed as Record<string, unknown>
}

export function createR2HeadVerifier(
  signer: Pick<R2Signer, 'headObject'>,
  fetcher: typeof fetch = fetch,
): (artifact: R2ArtifactRecord) => Promise<R2VerifyObjectResult> {
  return async (artifact: R2ArtifactRecord): Promise<R2VerifyObjectResult> => {
    try {
      const head = await signer.headObject(artifact.objectKey, fetcher)
      if (!head.exists) {
        return { ok: false, reason: 'MISSING' }
      }
      if (head.contentLength !== artifact.byteLength) {
        return { ok: false, reason: 'SIZE_MISMATCH' }
      }
      return { ok: true }
    } catch {
      return { ok: false, reason: 'ERROR' }
    }
  }
}

export function installR2Routes(
  app: Hono<BuilderRuntime>,
  options?: R2HttpOptions,
) {
  app.use('/v1/builder/r2/uploads/*', async (c, next) => {
    c.header('Cache-Control', 'no-store, no-transform')
    c.header('Vary', 'Origin')
    if (!isConfigured(options)) {
      return failure(c, 'R2_NOT_CONFIGURED', 503)
    }
    const origin = c.req.header('Origin')
    if (origin && origin !== options.portalOrigin) {
      return failure(c, 'FORBIDDEN', 403)
    }
    if (origin) {
      c.header('Access-Control-Allow-Origin', options.portalOrigin)
    }
    if (c.req.method === 'OPTIONS') {
      const requestedMethod = c.req.header('Access-Control-Request-Method') ??
        ''
      const requestedHeaders =
        c.req.header('Access-Control-Request-Headers')?.split(',').map((h) =>
          h.trim().toLowerCase()
        ) ?? []
      if (
        requestedMethod !== 'POST' ||
        requestedHeaders.some((h) =>
          !['authorization', 'content-type'].includes(h)
        )
      ) {
        return failure(c, 'FORBIDDEN', 403)
      }
      c.header('Access-Control-Allow-Methods', 'POST')
      c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      return c.body(null, 204)
    }
    await next()
  })

  app.post('/v1/builder/r2/uploads/presign', async (c) => {
    if (!isConfigured(options)) {
      return failure(c, 'R2_NOT_CONFIGURED', 503)
    }

    let actor: { builderId: string } | null = null
    try {
      actor = await options.authenticate(c.req.raw)
    } catch {
      return failure(c, 'UNAUTHORIZED', 401)
    }
    if (!actor || !UUID_PATTERN.test(actor.builderId)) {
      return failure(c, 'UNAUTHORIZED', 401)
    }

    let body: Record<string, unknown>
    try {
      body = await readJsonBody(c.req.raw)
    } catch (error) {
      if (error instanceof RangeError) {
        return failure(c, 'PAYLOAD_TOO_LARGE', 413)
      }
      return failure(c, 'BAD_REQUEST', 400)
    }

    const { gameId, revisionId, byteLength, sha256 } = body
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_APK_BYTES
    if (
      typeof gameId !== 'string' ||
      !UUID_PATTERN.test(gameId) ||
      typeof revisionId !== 'string' ||
      !UUID_PATTERN.test(revisionId) ||
      typeof sha256 !== 'string' ||
      !SHA256_PATTERN.test(sha256) ||
      typeof byteLength !== 'number' ||
      !Number.isInteger(byteLength) ||
      byteLength < 1 ||
      byteLength > maxBytes
    ) {
      return failure(c, 'BAD_REQUEST', 400, 'Invalid upload parameters')
    }

    const objectKey = buildObjectKey(gameId, revisionId, sha256)

    let created
    try {
      created = await options.repository.createUpload({
        ownerId: actor.builderId,
        gameId,
        revisionId,
        objectKey,
        byteLength,
        sha256,
      })
    } catch (error) {
      if (error instanceof R2RepositoryError) {
        if (error.code === 'NOT_FOUND') {
          return failure(c, 'NOT_FOUND', 404, error.message)
        }
        if (error.code === 'CONFLICT') {
          return failure(c, 'CONFLICT', 409, error.message)
        }
        if (error.code === 'BAD_REQUEST') {
          return failure(c, 'BAD_REQUEST', 400, error.message)
        }
      }
      return failure(c, 'INTERNAL', 500)
    }

    try {
      const signed = await options.signer.presignPut({
        objectKey: created.objectKey,
        byteLength: created.byteLength,
        sha256: created.sha256,
        expiresInSeconds: options.expiresInSeconds ??
          DEFAULT_PRESIGN_EXPIRES_SECONDS,
        now: options.now ? options.now() : new Date(),
      })

      return c.json(
        {
          artifactId: created.id,
          objectKey: created.objectKey,
          uploadUrl: signed.uploadUrl,
          method: signed.method,
          headers: signed.headers,
          expiresAt: signed.expiresAt,
          byteLength: created.byteLength,
          sha256: created.sha256,
        },
        201,
      )
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
  })

  app.post('/v1/builder/r2/uploads/:id/confirm', async (c) => {
    if (!isConfigured(options)) {
      return failure(c, 'R2_NOT_CONFIGURED', 503)
    }

    let actor: { builderId: string } | null = null
    try {
      actor = await options.authenticate(c.req.raw)
    } catch {
      return failure(c, 'UNAUTHORIZED', 401)
    }
    if (!actor || !UUID_PATTERN.test(actor.builderId)) {
      return failure(c, 'UNAUTHORIZED', 401)
    }

    const artifactId = c.req.param('id')
    if (!UUID_PATTERN.test(artifactId)) {
      return failure(c, 'BAD_REQUEST', 400, 'Invalid artifact ID')
    }

    let artifact: R2ArtifactRecord | null
    try {
      artifact = await options.repository.getArtifact(
        actor.builderId,
        artifactId,
      )
    } catch {
      return failure(c, 'INTERNAL', 500)
    }
    if (!artifact) {
      return failure(c, 'NOT_FOUND', 404)
    }
    if (artifact.status === 'failed') {
      return failure(c, 'CONFLICT', 409, 'Failed artifact cannot be confirmed')
    }

    if (artifact.status === 'pending' && options.verifyObject) {
      const verification = await options.verifyObject(artifact)
      if (!verification.ok) {
        if (verification.reason === 'MISSING') {
          return failure(c, 'ARTIFACT_NOT_UPLOADED', 409)
        }
        if (verification.reason === 'SIZE_MISMATCH') {
          return failure(c, 'ARTIFACT_SIZE_MISMATCH', 422)
        }
        return failure(c, 'STORAGE_VERIFICATION_FAILED', 503)
      }
    }

    try {
      const confirmed = await options.repository.confirmUpload(
        actor.builderId,
        artifactId,
      )
      if (!confirmed) {
        return failure(c, 'NOT_FOUND', 404)
      }
      return c.json(
        {
          artifactId: confirmed.id,
          objectKey: confirmed.objectKey,
          byteLength: confirmed.byteLength,
          sha256: confirmed.sha256,
          status: confirmed.status,
          confirmedAt: confirmed.confirmedAt,
        },
        200,
      )
    } catch (error) {
      if (error instanceof R2RepositoryError && error.code === 'CONFLICT') {
        return failure(c, 'CONFLICT', 409, error.message)
      }
      return failure(c, 'INTERNAL', 500)
    }
  })
}
