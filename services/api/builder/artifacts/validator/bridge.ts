import type { Hono } from 'hono'
import postgres from 'postgres'
import { postgresConnectionConfig } from '../../auth/postgres.ts'

class BridgeError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 401 | 409 | 413 | 503,
  ) {
    super(code)
  }
}
const bad = () => new BridgeError('BAD_REQUEST', 400)
const unauthorized = () => new BridgeError('UNAUTHORIZED', 401)
const unavailable = () => new BridgeError('PILOT_NOT_ACTIVE', 503)
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
async function credential(header: string | undefined) {
  if (
    !header || !/^Bearer avw_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(header)
  ) {
    throw unauthorized()
  }
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(header.slice(7)),
  )
  return Array.from(
    new Uint8Array(bytes),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('')
}
function exact(
  value: unknown,
  keys: string[],
): asserts value is Record<string, unknown> {
  if (
    !value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(value, k))
  ) throw bad()
}
async function body(request: Request) {
  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    if (reader) {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 65536) {
          await reader.cancel()
          throw new BridgeError('ARTIFACT_TOO_LARGE', 413)
        }
        chunks.push(value)
      }
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    try {
      return JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      ) as unknown
    } catch {
      throw bad()
    }
  } finally {
    reader?.releaseLock()
  }
}
function result(value: unknown) {
  if (!value || typeof value !== 'object') throw bad()
  const r = value as Record<string, unknown>
  if (r.outcome === 'passed') {
    exact(r, [
      'outcome',
      'byteLength',
      'sha256',
      'packageName',
      'versionName',
      'versionCode',
      'signingCertificateSha256',
      'validationProfileId',
    ])
    if (
      typeof r.validationProfileId !== 'string' ||
      !uuid.test(r.validationProfileId) ||
      !Number.isSafeInteger(r.byteLength) || Number(r.byteLength) < 1 ||
      Number(r.byteLength) > 52428800 ||
      !Number.isSafeInteger(r.versionCode) || Number(r.versionCode) < 1 ||
      typeof r.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.sha256) ||
      typeof r.signingCertificateSha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(r.signingCertificateSha256) ||
      typeof r.packageName !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(
        r.packageName,
      ) ||
      typeof r.versionName !== 'string' || !r.versionName.trim()
    ) throw bad()
  } else {
    exact(r, ['outcome', 'code'])
    if (
      (r.outcome !== 'failed' && r.outcome !== 'retryable') ||
      typeof r.code !== 'string' ||
      !['size', 'digest', 'apk', 'signature', 'security', 'toolchain'].includes(
        r.code,
      ) ||
      (r.outcome === 'failed' && r.code === 'toolchain') ||
      (r.outcome === 'retryable' && r.code === 'security')
    ) throw bad()
  }
  return r
}
/** Internal only. Reports store ledger evidence, never complete artifacts. */
export function createValidatorBridge(
  connection: string,
  options: { localTest?: boolean } = {},
) {
  const config = postgresConnectionConfig(connection, options.localTest)
  const sql = postgres(config.connection, {
    ssl: config.ssl,
    max: 2,
    prepare: false,
    connect_timeout: 5,
    onnotice: () => {},
    debug: false,
  })
  async function operation(
    digest: string,
    lease?: string,
    generation?: number,
    payload?: Record<string, unknown>,
    prepare = false,
  ) {
    try {
      return await sql.begin(async (tx) => {
        await tx`set local role service_role`
        const [worker] =
          await tx`select id from azcade_builder.artifact_workers where credential_hash=${digest} and revoked_at is null and expires_at>clock_timestamp() and 'validate'=any(scopes)`
        if (!worker) throw unauthorized()
        if (prepare) {
          const [bound] =
            await tx`select l.id from azcade_builder.artifact_leases l
            where l.id=${lease!} and l.worker_id=${worker.id} and l.credential_hash=${digest}
            and l.generation=${generation!} and l.expires_at>clock_timestamp()
            and not exists(select 1 from azcade_builder.artifact_leases n where n.job_id=l.job_id and n.generation>l.generation)`
          if (!bound) throw new BridgeError('CONFLICT', 409)
          throw unavailable()
        }
        if (lease) {
          const [row] =
            await tx`select azcade_builder.report_artifact(${worker.id},${digest},${lease},${generation!},${
              tx.json(payload as postgres.JSONValue)
            }) as result`
          return { result: row.result }
        }
        const [row] =
          await tx`select * from azcade_builder.lease_artifact(${worker.id},${digest})`
        return row
          ? {
            leaseId: row.id,
            jobId: row.job_id,
            artifactId: row.artifact_id,
            generation: Number(row.generation),
            expiresAt: row.expires_at.toISOString(),
          }
          : null
      })
    } catch (error) {
      if (error instanceof BridgeError) throw error
      const code = (error as { code?: string }).code
      if (code === '28000') throw unauthorized()
      if (code === 'P0001') throw new BridgeError('CONFLICT', 409)
      if (code === '23514') throw bad()
      throw unavailable()
    }
  }
  return { operation, close: () => sql.end() }
}
export function bindValidatorBridge(
  app: Hono,
  bridge?: ReturnType<typeof createValidatorBridge>,
) {
  app.post('/internal/artifacts/*', async (c) => {
    try {
      const digest = await credential(c.req.header('Authorization'))
      const path = c.req.path
      const match = /^\/internal\/artifacts\/leases\/([^/]+)\/(result|prepare)$/
        .exec(path)
      if (path !== '/internal/artifacts/jobs/lease' && !match) {
        return c.notFound()
      }
      const input = await body(c.req.raw)
      if (match) {
        if (!uuid.test(match[1])) throw bad()
        exact(
          input,
          match[2] === 'prepare' ? ['generation'] : ['generation', 'result'],
        )
        if (
          !Number.isSafeInteger(input.generation) ||
          Number(input.generation) < 1
        ) throw bad()
        if (match[2] === 'prepare') {
          if (!bridge) throw unavailable()
          await bridge.operation(
            digest,
            match[1],
            Number(input.generation),
            undefined,
            true,
          )
          throw unavailable()
        }
        const payload = result(input.result)
        if (!bridge) throw unavailable()
        return c.json(
          await bridge.operation(
            digest,
            match[1],
            Number(input.generation),
            payload,
          ),
        )
      }
      exact(input, [])
      if (!bridge) throw unavailable()
      const response = await bridge.operation(digest)
      return response ? c.json(response) : c.body(null, 204)
    } catch (error) {
      const e = error instanceof BridgeError ? error : unavailable()
      return c.json({ error: { code: e.code, message: e.code } }, e.status)
    }
  })
}
