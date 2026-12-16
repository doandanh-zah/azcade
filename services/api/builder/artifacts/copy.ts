import postgres from 'postgres'
import { postgresConnectionConfig } from '../auth/postgres.ts'
import { createPrivateStorage } from './storage.ts'
export class CopyFailure extends Error {
  constructor(
    readonly code:
      | 'UNAUTHORIZED'
      | 'CONFLICT'
      | 'PILOT_NOT_ACTIVE'
      | 'ARTIFACT_REJECTED',
  ) {
    super(code)
  }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** Inactive trusted adapter. No terminal validation or quota release. */
export function createCopyPreparer(
  connection: string,
  root: string,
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
  createPrivateStorage(
    {
      origin: 'https://tcqqicjicarycfwxbpks.supabase.co',
      bucket: 'azcade-private-apk-dev',
      capBytes: 1,
    },
    root,
    options.transport,
  )
  async function prepare(
    credential: string,
    lease: string,
    generation: number,
  ) {
    if (!/^avw_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(credential)) {
      throw new CopyFailure('UNAUTHORIZED')
    }
    if (
      !uuid.test(lease) || !Number.isSafeInteger(generation) || generation < 1
    ) throw new CopyFailure('CONFLICT')
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(credential),
        ),
      ),
      (v) => v.toString(16).padStart(2, '0'),
    ).join('')
    async function bound<T>(
      work: (
        tx: postgres.TransactionSql,
        row: Record<string, unknown>,
      ) => Promise<T> | T,
    ) {
      return await sql.begin(async (tx) => {
        await tx`set local role service_role`
        await tx`select id from azcade_builder.artifact_policy where id for update`
        const [worker] =
          await tx`select id from azcade_builder.artifact_workers where credential_hash=${digest} and revoked_at is null and expires_at>clock_timestamp() and 'validate'=any(scopes)`
        if (!worker) throw new CopyFailure('UNAUTHORIZED')
        const [r] =
          await tx`select a.id as artifact,u.*,l.expires_at as lease_expiry,a.status as artifact_status
      from azcade_builder.artifact_leases l join azcade_builder.artifacts a on a.id=l.artifact_id
      join azcade_builder.artifact_uploads u on u.id=a.upload_id
      where l.id=${lease} and l.worker_id=${worker.id} and l.credential_hash=${digest} and l.generation=${generation}
      and l.expires_at>clock_timestamp() and not exists(select 1 from azcade_builder.artifact_reports x where x.lease_id=l.id)
      and not exists(select 1 from azcade_builder.artifact_leases n where n.job_id=l.job_id and n.generation>l.generation)`
        if (!r) throw new CopyFailure('CONFLICT')
        const [p] =
          await tx`select enabled,enforced_cap from azcade_builder.artifact_policy where id`
        if (
          !p.enabled || Number(p.enforced_cap) !== Number(r.cap_bytes) ||
          r.capability_ciphertext === null || r.artifact_status !== 'pending'
        ) throw new CopyFailure('PILOT_NOT_ACTIVE')
        return await work(tx, r)
      }) as T
    }
    try {
      const r = await bound((_tx, r) => r)
      const id = r.id as string, artifact = r.artifact as string
      if (
        !uuid.test(id) || r.staging_key !== `staging/${id}` ||
        r.final_key !== `final/${id}`
      ) throw new CopyFailure('PILOT_NOT_ACTIVE')
      const cap = Number(r.cap_bytes), expected = Number(r.declared_bytes)
      const storage = createPrivateStorage(
        {
          origin: 'https://tcqqicjicarycfwxbpks.supabase.co',
          bucket: 'azcade-private-apk-dev',
          capBytes: cap,
        },
        root,
        options.transport,
      )
      const auth = () => bound(() => undefined)
      const size = async (key: string) => {
        await auth()
        if (!await storage.head(key)) return null
        await auth()
        const info = await storage.info(key)
        if (
          !Number.isSafeInteger(info.size) || Number(info.size) < 1 ||
          Number(info.size) > cap || Number(info.size) !== expected
        ) throw new CopyFailure('ARTIFACT_REJECTED')
        return Number(info.size)
      }
      const existing = await bound(async (tx) =>
        (await tx`select artifact_id from azcade_builder.artifact_copy_intents where artifact_id=${artifact}`)
          .length > 0
      )
      if (!existing) {
        if (await size(`staging/${id}`) === null) {
          return { status: 'pending' as const }
        }
        const claimed = await bound(async (tx, row) => {
          if (Number(row.copy_charge) < expected) {
            throw new CopyFailure('PILOT_NOT_ACTIVE')
          }
          return (await tx`insert into azcade_builder.artifact_copy_intents(artifact_id,lease_id) values(${artifact},${lease}) on conflict do nothing returning artifact_id`)
            .length > 0
        })
        if (claimed) {
          await auth()
          try {
            await storage.copy(id)
          } catch {
            return { status: 'pending' as const }
          }
        }
      }
      const observed = await size(`final/${id}`)
      if (observed === null) return { status: 'pending' as const }
      await bound(async (tx, row) => {
        const inserted =
          await tx`insert into azcade_builder.artifact_copy_observations(artifact_id,lease_id,byte_length) values(${artifact},${lease},${observed}) on conflict do nothing returning artifact_id`
        const [old] =
          await tx`select byte_length from azcade_builder.artifact_copy_observations where artifact_id=${artifact}`
        if (Number(old.byte_length) !== observed) {
          throw new CopyFailure('PILOT_NOT_ACTIVE')
        }
        if (inserted.length) {
          await tx`select id from azcade_builder.games where id=${row
            .game_id as string} for update`
          await tx`update azcade_builder.revisions set version=version+1 where id=${row
            .revision_id as string} and artifact_reference=${artifact} and submitted_at is null and exists(select 1 from azcade_builder.games g where g.id=game_id and g.draft_revision_id=azcade_builder.revisions.id)`
        }
      })
      const remaining = await bound(async (tx) => {
        const [clock] = await tx`select clock_timestamp() as now`
        return Math.min(
          60,
          Math.floor(
            ((r.lease_expiry as Date).getTime() - clock.now.getTime()) / 1000,
          ) - 1,
        )
      })
      if (remaining < 1) throw new CopyFailure('CONFLICT')
      await auth()
      const downloadUrl = await storage.downloadUrl(`final/${id}`, remaining)
      const token = new URL(downloadUrl).searchParams.get('token')!
      const exp = JSON.parse(
        atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')),
      ).exp
      if (
        typeof exp !== 'number' ||
        exp * 1000 > (r.lease_expiry as Date).getTime()
      ) throw new CopyFailure('PILOT_NOT_ACTIVE')
      await auth()
      return {
        status: 'ready' as const,
        artifactId: artifact,
        byteLength: observed,
        sha256: r.declared_sha256 as string,
        downloadUrl,
        expiresAt: new Date(exp * 1000).toISOString(),
      }
    } catch (error) {
      if (error instanceof CopyFailure) throw error
      throw new CopyFailure('PILOT_NOT_ACTIVE')
    }
  }
  return { prepare, close: () => sql.end({ timeout: 5 }) }
}
