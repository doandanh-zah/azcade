import postgres from 'postgres'
import { createBuilderRuntime } from '../builder/auth/bootstrap.ts'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
const connection = Deno.env.get('AZCADE_DETAILS_TEST_DATABASE_URL')
Deno.test({
  name:
    'real PostgreSQL details HTTP respects exact revision, live related games and read-only snapshots',
  ignore: !connection,
  async fn() {
    const config = postgresConnectionConfig(connection!, true)
    const sql = postgres(config.connection, {
      ssl: false,
      max: 1,
      onnotice() {},
    })
    const owner = crypto.randomUUID(), admin = crypto.randomUUID()
    const games = Array.from(
      { length: 2 },
      () => ({
        id: crypto.randomUUID(),
        revision: crypto.randomUUID(),
        slug: 'http530-' + crypto.randomUUID(),
      }),
    )
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      BUILDER_DATABASE_URL: connection!,
      LOBBY_DETAILS_ENABLED: 'true',
    }
    const runtime = await createBuilderRuntime((k) => env[k], {
      localTest: true,
    })
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      (r, i) => runtime.fetch(r, i),
    )
    const base = `http://127.0.0.1:${server.addr.port}/api/v1/catalog/games/`
    const get = (i = 0, headers?: HeadersInit) =>
      fetch(base + games[i].slug + '/details', { headers })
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
          await tx`insert into azcade_builder.revisions(id,game_id,metadata) values(${g.revision},${g.id},'{"name":"Synthetic details QA"}'::jsonb)`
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
      const unknown = await get(), unknownBody = await unknown.json()
      assert(
        unknown.status === 200 && unknownBody.availability === 'notProvided' &&
          unknownBody.awards === null,
      )
      const other = await get(1)
      assert(
        other.status === 200 &&
          other.headers.get('etag') !== unknown.headers.get('etag'),
      )
      await other.body?.cancel()
      const data = {
        relatedGameSlugs: [games[1].slug, 'http530-unknown'],
        awards: [],
        descriptionLong: 'Synthetic approved test text',
        capabilities: {
          offlineSupported: false,
          sessionMinutes: { min: 0, max: 0 },
          playModes: [],
          preferenceTags: [],
        },
      }
      await sql`select azcade_curated.publish_details(${games[0].id},${
        games[0].revision
      },${
        sql.json(data)
      },'synthetic owner approval','synthetic editor approval')`
      const available = await get(),
        tag = available.headers.get('etag')!,
        body = await available.json()
      assert(
        available.status === 200 && body.availability === 'available' &&
          body.awards.length === 0,
      )
      assert(
        body.relatedGameSlugs.length === 1 &&
          body.relatedGameSlugs[0] === games[1].slug,
      )
      assert(
        body.capabilities.offlineSupported === false &&
          body.capabilitiesProvenance.revisionId === games[0].revision,
      )
      const [{ count: before }] =
        await sql`select count(*)::int count from azcade_curated.details_publications`
      const cached = await get(0, { 'If-None-Match': tag })
      assert(cached.status === 304 && (await cached.text()) === '')
      const [{ count: after }] =
        await sql`select count(*)::int count from azcade_curated.details_publications`
      assert(before === after)
      await sql`update azcade_builder.games set published_revision_id=null where id=${
        games[1].id
      }`
      const filtered = await get(0, { 'If-None-Match': tag }),
        filteredBody = await filtered.json()
      assert(
        filtered.status === 200 && filteredBody.relatedGameSlugs.length === 0,
      )
      const withdrawn = await get(1)
      assert(
        withdrawn.status === 404 &&
          (await withdrawn.json()).error.code === 'NOT_FOUND',
      )
      const replacement = crypto.randomUUID(), g = games[0]
      await sql.begin(async (tx) => {
        await tx`insert into azcade_builder.revisions(id,game_id,metadata) values(${replacement},${g.id},'{"name":"Synthetic replacement QA"}'::jsonb)`
        await tx`update azcade_builder.games set draft_revision_id=${replacement} where id=${g.id}`
        const [artifact] =
          await tx`select * from azcade_builder.create_r2_upload(${owner},${g.id},${replacement},${
            'apks/' + g.id + '/' + replacement + '/' + 'b'.repeat(64) + '.apk'
          },10,${'b'.repeat(64)})`
        await tx`select * from azcade_builder.confirm_r2_upload(${owner},${artifact.id})`
        await tx`update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp() where id=${replacement}`
        await tx`select * from azcade_admin.approve_and_publish_revision(${admin},${g.id},${replacement})`
      })
      const replaced = await get(0, { 'If-None-Match': tag }),
        replacedBody = await replaced.json()
      assert(
        replaced.status === 200 &&
          replacedBody.availability === 'notProvided' &&
          replacedBody.descriptionLong === null &&
          replacedBody.capabilitiesProvenance === null,
      )
      await sql`update azcade_builder.games set published_revision_id=null where id=${
        games[0].id
      }`
      const missing = await get(0, { 'If-None-Match': '*' })
      assert(
        missing.status === 404 &&
          missing.headers.get('cache-control') === 'no-store',
      )
      await missing.body?.cancel()
      // Immutable source evidence remains only in this explicitly disposable DB.
    } finally {
      await server.shutdown()
      await runtime.close()
      await sql.end({ timeout: 5 })
    }
  },
})
