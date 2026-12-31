import postgres from 'postgres'
import { createBuilderRuntime } from '../builder/auth/bootstrap.ts'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'

function assert(value: unknown, message = 'Assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
const connection = Deno.env.get('AZCADE_RELEASE_TEST_DATABASE_URL')

Deno.test({
  name:
    'real PostgreSQL release adapter and HTTP preserve snapshots, provenance, expiry and withdrawal',
  ignore: !connection,
  async fn() {
    const config = postgresConnectionConfig(connection!, true)
    const sql = postgres(config.connection, {
      ssl: false,
      max: 1,
      onnotice() {},
    })
    const owner = crypto.randomUUID(), admin = crypto.randomUUID()
    const games = Array.from({ length: 3 }, () => ({
      id: crypto.randomUUID(),
      revision: crypto.randomUUID(),
      slug: 'http514-' + crypto.randomUUID(),
    }))
    const values: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      BUILDER_DATABASE_URL: connection!,
      LOBBY_RELEASES_ENABLED: 'true',
    }
    const runtime = await createBuilderRuntime((key) => values[key], {
      localTest: true,
    })
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      (request, info) => runtime.fetch(request, info),
    )
    const base = `http://127.0.0.1:${server.addr.port}/api/v1/catalog`
    const get = (path: string, headers?: HeadersInit) =>
      fetch(base + path, { headers })
    try {
      await sql.begin(async (tx) => {
        await tx`insert into azcade_builder.identities(id,wallet) values(${owner},${
          '5' + owner.replaceAll('-', '').replaceAll('0', 'A')
        })`
        await tx`insert into azcade_admin.identities(id,wallet,active) values(${admin},${
          '6' + admin.replaceAll('-', '').replaceAll('0', 'A')
        },true)`
        await tx`insert into azcade_admin.roles(admin_id,role) values(${admin},'Reviewer')`
        for (const g of games) {
          await tx`insert into azcade_builder.games(id,owner_id,slug) values(${g.id},${owner},${g.slug})`
          await tx`insert into azcade_builder.revisions(id,game_id,metadata) values(${g.revision},${g.id},'{"name":"Synthetic HTTP QA","releaseNotes":"Synthetic test notes"}'::jsonb)`
          await tx`update azcade_builder.games set draft_revision_id=${g.revision} where id=${g.id}`
          const [artifact] =
            await tx`select * from azcade_builder.create_r2_upload(${owner},${g.id},${g.revision},${
              'apks/' + g.id + '/' + g.revision + '/' + 'a'.repeat(64) + '.apk'
            },10,${'a'.repeat(64)})`
          await tx`select * from azcade_builder.confirm_r2_upload(${owner},${artifact.id})`
          await tx`update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=${g.revision}`
          await tx`select * from azcade_admin.approve_and_publish_revision(${admin},${g.id},${g.revision})`
        }
      })
      const first = await get('/releases?limit=1')
      const body = await first.json(), tag = first.headers.get('etag')!
      assert(first.status === 200 && body.complete === false && body.nextCursor)
      const second = await get('/releases?limit=1&cursor=' + body.nextCursor, {
        'If-None-Match': tag,
      })
      const secondBody = await second.json()
      assert(second.status === 200 && secondBody.snapshotId === body.snapshotId)
      assert(second.headers.get('etag') !== tag)
      const repeated = await get('/releases?limit=1&cursor=' + body.nextCursor)
      assert(
        JSON.stringify(await repeated.json()) === JSON.stringify(secondBody),
      )
      const mismatch = await get('/releases?limit=2&cursor=' + body.nextCursor)
      assert(
        mismatch.status === 400 &&
          (await mismatch.json()).error.code === 'BAD_REQUEST',
      )
      const malformed = await get('/releases?cursor=not-a-uuid')
      assert(
        malformed.status === 400 &&
          (await malformed.json()).error.code === 'BAD_REQUEST',
      )
      const crossResource = await get(
        '/games/' + games[0].slug + '/versions?limit=1&cursor=' +
          body.nextCursor,
      )
      assert(
        crossResource.status === 400 &&
          (await crossResource.json()).error.code === 'BAD_REQUEST',
      )
      const detail = await get('/games/' + games[0].slug + '/release')
      const live = await detail.json()
      assert(
        detail.status === 200 && live.gameId === games[0].id &&
          live.slug !== live.gameId,
      )
      assert(
        live.release.identityVerification.status === 'unverified' &&
          live.release.packageName === null,
      )
      await sql`select azcade_releases.record_identity_proof(${games[0].id},${
        games[0].revision
      },${'a'.repeat(64)},10,'com.example.synthetichttp','1',1,${
        'c'.repeat(64)
      },'synthetic-http-profile','synthetic test evidence only')`
      const verified = await get('/games/' + games[0].slug + '/release')
      const verifiedBody = await verified.json()
      assert(
        verified.status === 200 &&
          verifiedBody.release.identityVerification.status === 'verified',
      )
      assert(verifiedBody.release.versionCode === 1)
      await sql`update azcade_builder.games set published_revision_id=null where id=${
        games[0].id
      }`
      const withdrawn = await get('/games/' + games[0].slug + '/release')
      const tombstone = await withdrawn.json()
      assert(
        withdrawn.status === 200 && tombstone.state === 'withdrawn' &&
          tombstone.release === null,
      )
      assert(tombstone.withdrawal.reasonCode === 'publisherWithdrawn')
      const history = await get('/games/' + games[0].slug + '/versions')
      const historyBody = await history.json()
      assert(
        history.status === 200 && historyBody.items.length === 1 &&
          historyBody.items[0].isCurrent === false,
      )
      const frozen = await get('/releases?limit=1&cursor=' + body.nextCursor)
      assert(JSON.stringify(await frozen.json()) === JSON.stringify(secondBody))
      await sql`update azcade_releases.snapshots set expires_at=clock_timestamp()-interval '1 second' where id=${body.snapshotId}`
      const expired = await get('/releases?limit=1&cursor=' + body.nextCursor, {
        'If-None-Match': '*',
      })
      assert(
        expired.status === 409 &&
          expired.headers.get('cache-control') === 'no-store',
      )
      assert((await expired.json()).error.code === 'SNAPSHOT_EXPIRED')
      const missing = await get('/games/http514-never-public/release')
      assert(
        missing.status === 404 &&
          (await missing.json()).error.code === 'NOT_FOUND',
      )
      const legacy = await get('/games')
      assert(legacy.status === 503)
      await legacy.body?.cancel()
    } finally {
      await server.shutdown()
      await runtime.close()
      // The database is explicitly disposable. Keep immutable journal/proof
      // evidence rather than deleting authority records or another test's pages.
      await sql.end({ timeout: 5 })
    }
  },
})
