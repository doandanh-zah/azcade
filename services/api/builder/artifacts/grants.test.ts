import postgres from 'postgres'
import { createGrantRepository } from './grants.ts'
import { createPrivateStorage, StorageFailure } from './storage.ts'
import {
  createRevisionRepository,
  type RevisionActor,
} from '../revisions/postgres.ts'
import { canonicalBodyHash } from '../revisions/model.ts'
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
async function fails(fn: () => Promise<unknown>, code: string) {
  try {
    await fn()
  } catch (e) {
    assert(e instanceof Error && 'code' in e && e.code === code)
    return
  }
  throw new Error('Expected failure ' + code)
}
Deno.test({
  name:
    'native PG grants: committed claims, encryption, auth and uncertain issuance',
  ignore: !connection,
  fn: async () => {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, { prepare: false, onnotice: () => {} })
    const revisions = createRevisionRepository(connection, { localTest: true })
    let calls = 0
    let mode = 'ok'
    let unblock: (() => void) | undefined
    const codec = createPrivateStorage({
      origin: 'https://storage.example.test',
      bucket: 'private-apks',
      capBytes: 52428800,
    }, 'sb_secret_' + 'x'.repeat(32))
    const storage = {
      ...codec,
      async uploadGrant(id: string) {
        calls++
        if (mode === 'wait') {
          await new Promise<void>((r) => {
            unblock = r
          })
        }
        if (mode === 'unknown') throw new StorageFailure('unknown')
        if (mode === 'rejected') throw new StorageFailure('rejected')
        if (mode === 'database') {
          await sql`revoke insert on azcade_builder.game_operations from service_role`
        }
        const exp = Math.floor(Date.now() / 1000) + 7200
        const part = (v: object) =>
          btoa(JSON.stringify(v)).replaceAll('=', '').replaceAll('+', '-')
            .replaceAll('/', '_')
        const token = `${part({ alg: 'HS256' })}.${
          part({ url: `private-apks/staging/${id}`, upsert: false, exp })
        }.${'s'.repeat(43)}`
        return {
          uploadUrl:
            `https://storage.example.test/storage/v1/object/upload/sign/private-apks/staging/${id}?token=${token}`,
          expiresAt: new Date(exp * 1000).toISOString(),
        }
      },
    }
    const repo = createGrantRepository(connection, storage, { localTest: true })
    try {
      await sql`drop schema if exists azcade_builder cascade`
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      const migrations = []
      for await (const f of Deno.readDir('supabase/migrations')) {
        if (f.name.endsWith('.sql')) {
          migrations.push(f.name)
        }
      }
      for (const f of migrations.sort()) {
        await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${f}`))
      }
      const actor = async (wallet: string): Promise<RevisionActor> => {
        const [b] =
          await sql`insert into azcade_builder.identities(wallet) values(${wallet}) returning id`
        const iat = Math.floor(Date.now() / 1000) - 1
        const session = {
          sub: b.id,
          wallet,
          iat,
          exp: iat + 3600,
          jti: crypto.randomUUID(),
          iss: 'https://builder.example',
          aud: 'azcade-builder',
        }
        const tokenHash = await canonicalBodyHash(crypto.randomUUID())
        await sql`insert into azcade_builder.sessions values(${session.jti},${b.id},${tokenHash},${session.iss},${session.aud},to_timestamp(${iat}),to_timestamp(${
          iat + 3600
        }),null)`
        return { session, tokenHash }
      }
      const a = await actor('1'.repeat(32)), b = await actor('2'.repeat(32))
      const make = async (owner = a) => {
        const g = await revisions.createGame(owner, crypto.randomUUID(), {
          name: 'Synthetic',
        })
        return {
          game: g.result.game.id,
          revision: g.result.revision.id,
          etag: g.etag,
        }
      }
      const input = { byteLength: 10, sha256: 'a'.repeat(64) }
      const g = await make()
      const reserve = (key: string, etag: unknown = g.etag) =>
        repo.reserve(a, g.game, g.revision, key, input, etag)
      await fails(() => reserve('disabled'), 'PILOT_NOT_ACTIVE')
      await sql`update azcade_builder.artifact_policy set enabled=true,enforced_cap=52428800,verified_at=clock_timestamp(),evidence_reference=gen_random_uuid(),effective_cap_approved=true`
      mode = 'wait'
      const first = reserve('same')
      while (!unblock) await new Promise((r) => setTimeout(r, 5))
      await fails(() => reserve('same'), 'PILOT_NOT_ACTIVE')
      assert(calls === 1)
      mode = 'ok'
      unblock()
      const one = await first
      const two = await reserve('same', 'stale')
      assert(JSON.stringify(one) === JSON.stringify(two) && calls === 1)
      await fails(
        () =>
          repo.reserve(a, g.game, g.revision, 'same', {
            ...input,
            byteLength: 11,
          }, 'stale'),
        'CONFLICT',
      )
      await fails(() => reserve('stale'), 'CONFLICT')
      await fails(
        () => repo.reserve(b, g.game, g.revision, 'same', input, g.etag),
        'FORBIDDEN',
      )
      const [stored] =
        await sql`select u.*,c.body_hash from azcade_builder.artifact_uploads u join azcade_builder.artifact_grant_commands c on c.upload_id=u.id`
      assert(
        stored.capability_ciphertext !== null && stored.copy_unresolved &&
          Number(stored.staging_charge) === 52428800,
      )
      const [receipt] =
        await sql`select original_result::text as data from azcade_builder.game_operations where route like '%/uploads'`
      assert(!receipt.data.includes('token') && !receipt.data.includes('https'))
      const [count] =
        await sql`select (select count(*) from azcade_builder.artifacts) as n,(select version from azcade_builder.revisions where id=${g.revision}) as v`
      assert(Number(count.n) === 0 && Number(count.v) === 2)
      // One-time seal forbids rewrapping or releasing conservative quota.
      await fails(async () => {
        try {
          await sql`update azcade_builder.artifact_uploads set expires_at=expires_at+interval '1 second'`
        } catch {
          throw Object.assign(new Error('blocked'), { code: 'blocked' })
        }
      }, 'blocked')
      await sql`update azcade_builder.sessions set revoked_at=clock_timestamp() where id=${a.session.jti}`
      await fails(() => reserve('same'), 'UNAUTHORIZED')
      await sql`update azcade_builder.sessions set revoked_at=null where id=${a.session.jti}`
      for (const outcome of ['unknown', 'rejected', 'database']) {
        // New independent game. Retained previous charges count toward same owner.
        await sql`update azcade_builder.artifact_policy set enforced_cap=1`
        mode = outcome
        const owner = await actor(
          String(3 + ['unknown', 'rejected', 'database'].indexOf(outcome))
            .repeat(32),
        )
        const next = await make(owner)
        const work = () =>
          repo.reserve(owner, next.game, next.revision, outcome, {
            ...input,
            byteLength: 1,
          }, next.etag)
        await fails(work, 'PILOT_NOT_ACTIVE')
        await sql`grant insert on azcade_builder.game_operations to service_role`
        const before: number = calls
        await fails(work, 'PILOT_NOT_ACTIVE')
        assert(calls === before)
        // Unknown provider expiry stays active via copy_unresolved; no early release.
        const [row] =
          await sql`select u.* from azcade_builder.artifact_uploads u join azcade_builder.artifact_grant_commands c on u.id=c.upload_id where c.idempotency_key=${outcome}`
        assert(
          row.capability_ciphertext === null && row.copy_unresolved &&
            Number(row.staging_charge) === 1 && Number(row.copy_charge) === 1,
        )
      }
    } finally {
      await repo.close()
      await revisions.close()
      await sql.end({ timeout: 5 })
    }
  },
})
