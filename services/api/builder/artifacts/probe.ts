import postgres from 'postgres'
import { postgresConnectionConfig } from '../auth/postgres.ts'
import { createPrivateStorage, StorageFailure } from './storage.ts'
const project = 'tcqqicjicarycfwxbpks'
const origin = `https://${project}.supabase.co`
const bucket = 'azcade-private-apk-dev'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export class ProbeFailure extends Error {
  constructor(
    readonly code: 'UNAUTHORIZED' | 'CONFLICT' | 'PILOT_NOT_ACTIVE' =
      'PILOT_NOT_ACTIVE',
  ) {
    super(code)
  }
}
type Evidence = {
  outcome: 'verified' | 'failed' | 'unknown'
  observedCap: number | null
  statusB: number | null
  bytesB: number | null
  statusOver: number | null
  bytesOver: number | null
}
/** Trusted operator use only. No HTTP binder, policy approval or cleanup. */
export function createCapacityProbe(
  connection: string,
  providerRoot: string,
  options: { localTest?: boolean; transport?: typeof fetch } = {},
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
  const transport = options.transport ?? fetch
  createPrivateStorage({ origin, bucket, capBytes: 1 }, providerRoot, transport)
  async function run(credential: string, job: string): Promise<Evidence> {
    try {
      if (
        !uuid.test(job) ||
        !/^avw_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(credential)
      ) throw new ProbeFailure('UNAUTHORIZED')
      const digest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(credential),
          ),
        ),
        (v) => v.toString(16).padStart(2, '0'),
      ).join('')
      // Commit claim before any network side effect; never resume an existing claim.
      const claimed = await sql.begin(async (tx) => {
        await tx`set local role service_role`
        const [row] =
          await tx`select * from azcade_builder.claim_storage_probe(${job},${digest})`
        return row
      })
      if (claimed.project_ref !== project || claimed.bucket !== bucket) {
        throw new ProbeFailure()
      }
      const cap = Number(claimed.cap_bytes)
      if (!Number.isSafeInteger(cap) || cap < 1 || cap > 52428800) {
        throw new ProbeFailure()
      }
      const storage = createPrivateStorage(
        { origin, bucket, capBytes: cap },
        providerRoot,
        transport,
      )
      const evidence: Evidence = {
        outcome: 'unknown',
        observedCap: null,
        statusB: null,
        bytesB: null,
        statusOver: null,
        bytesOver: null,
      }
      const authorize = async () => {
        const valid = await sql.begin(async (tx) => {
          await tx`set local role service_role`
          return await tx`select 1 from azcade_builder.artifact_workers w join azcade_builder.storage_probes p on p.worker_id=w.id
            where p.id=${job} and p.credential_hash=${digest} and w.credential_hash=${digest}
            and w.revoked_at is null and w.expires_at>clock_timestamp() and 'probe'=any(w.scopes)`
        })
        if (!valid.length) throw new ProbeFailure('UNAUTHORIZED')
      }
      try {
        await authorize()
        try {
          await storage.createBucket({ isolatedDev: true, approved: true })
        } catch (error) {
          if (
            !(error instanceof StorageFailure) || error.outcome !== 'rejected'
          ) throw error
          // A create conflict can mean an existing bucket. Validate, never update.
        }
        await authorize()
        await storage.validateBucket()
        evidence.observedCap = cap
        for (
          const [id, count, over] of [[claimed.object_b, cap, false], [
            claimed.object_over,
            cap + 1,
            true,
          ]] as const
        ) {
          await authorize()
          const grant = await storage.uploadGrant(id)
          await authorize()
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 30000)
          let offset = 0
          const stream = new ReadableStream<Uint8Array>({
            pull(c) {
              if (offset === count) {
                c.close()
                return
              }
              const size = Math.min(65536, count - offset)
              offset += size
              c.enqueue(new Uint8Array(size))
            },
          })
          let status: number
          let tooLarge = false
          try {
            const response = await transport(grant.uploadUrl, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/vnd.android.package-archive',
                'Cache-Control': 'max-age=0',
                'x-upsert': 'false',
                'Content-Length': String(count),
              },
              body: stream,
              credentials: 'omit',
              redirect: 'error',
              signal: controller.signal,
            })
            status = response.status
            if (status >= 200 && status < 300 && offset !== count) {
              await response.body?.cancel()
              throw new ProbeFailure()
            }
            if (over && status === 413) {
              const reader = response.body?.getReader()
              let text = ''
              let length = 0
              if (reader) {
                try {
                  while (true) {
                    const part = await reader.read()
                    if (part.done) break
                    length += part.value.length
                    if (length > 4096) throw new ProbeFailure()
                    text += new TextDecoder().decode(part.value)
                  }
                } finally {
                  await reader.cancel()
                }
              }
              try {
                tooLarge = JSON.parse(text).code === 'EntityTooLarge'
              } catch { /* Unknown rejection stays failed. */ }
            } else await response.body?.cancel()
          } finally {
            clearTimeout(timer)
            controller.abort()
          }
          if (over) evidence.statusOver = status
          else evidence.statusB = status
          await authorize()
          const present = await storage.head(`staging/${id}`)
          let bytes = 0
          if (present) {
            await authorize()
            const info = await storage.info(`staging/${id}`)
            const observed = info.size
            if (
              typeof observed !== 'number' || !Number.isSafeInteger(observed) ||
              observed < 1 || observed > count
            ) throw new ProbeFailure()
            bytes = observed
          }
          if (over) {
            evidence.bytesOver = bytes
            evidence.outcome =
              evidence.statusB !== null && evidence.statusB >= 200 &&
                evidence.statusB < 300 && evidence.bytesB === cap && tooLarge &&
                bytes === 0
                ? 'verified'
                : 'failed'
          } else {
            evidence.bytesB = bytes
            if (status < 200 || status >= 300 || bytes !== cap) {
              evidence.outcome = 'failed'
              break
            }
          }
        }
      } catch {
        evidence.outcome = 'unknown'
      }
      await authorize()
      await sql.begin(async (tx) => {
        await tx`set local role service_role`
        await tx`select azcade_builder.record_storage_probe(${job},${digest},${
          tx.json(evidence)
        })`
      })
      return evidence
    } catch (error) {
      if (error instanceof ProbeFailure) throw error
      const e = error as { code?: string; message?: string }
      if (e.code === '28000') throw new ProbeFailure('UNAUTHORIZED')
      if (e.code === 'P0001' && e.message === 'CONFLICT') {
        throw new ProbeFailure('CONFLICT')
      }
      throw new ProbeFailure()
    }
  }
  return { run, close: () => sql.end() }
}
