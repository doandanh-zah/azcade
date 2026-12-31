import postgres from 'postgres'
import { createBuilderRuntime } from '../builder/auth/bootstrap.ts'
import { postgresConnectionConfig } from '../builder/auth/postgres.ts'
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
const connection = Deno.env.get('AZCADE_DISCOVERY_TEST_DATABASE_URL')
Deno.test({
  name:
    'real PostgreSQL Discovery HTTP validates real source, filters live games and revalidates without writes',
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
        slug: 'http533-' + crypto.randomUUID(),
      }),
    )
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      BUILDER_DATABASE_URL: connection!,
      LOBBY_DISCOVERY_ENABLED: 'true',
    }
    const runtime = await createBuilderRuntime((k) => env[k], {
      localTest: true,
    })
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      (r, i) => runtime.fetch(r, i),
    )
    const base = `http://127.0.0.1:${server.addr.port}/api/v1/catalog/discovery`
    const get = (headers?: HeadersInit) => fetch(base, { headers })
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
          unknownBody.collections === null && unknownBody.stories === null,
      )
      await sql`select azcade_curated.publish_discovery('[]','[]','synthetic editor approval')`
      const empty = await get(), emptyBody = await empty.json()
      assert(
        emptyBody.availability === 'available' &&
          emptyBody.collections.length === 0 && emptyBody.stories.length === 0,
      )
      const [studio] =
        await sql`select azcade_curated.approve_studio('synthetic private studio approval') as id`
      const collections = [{
        id: 'synthetic-picks',
        kind: 'editorial',
        title: 'Synthetic curated fixture',
        summary: null,
        artwork: { kind: 'url', url: 'https://media.example/synthetic.png' },
        gameSlugs: [games[1].slug, games[0].slug, 'http533-unknown'],
        startsAt: null,
        endsAt: null,
        updatedAt: '2024-02-29T00:00:00Z',
      }]
      const stories = [{
        id: 'synthetic-story',
        studioId: studio.id,
        title: 'Synthetic approved story',
        summary: null,
        body: 'Synthetic fixture body',
        artwork: null,
        gameSlugs: [games[1].slug],
        publishedAt: null,
      }]
      await sql`select azcade_curated.publish_discovery(${
        sql.json(collections)
      },${
        sql.json(stories)
      },'synthetic private editor approval','synthetic private rights')`
      const first = await get(),
        body = await first.json(),
        tag = first.headers.get('etag')!
      assert(
        first.status === 200 &&
          body.collections[0].gameSlugs.join(',') ===
            [games[1].slug, games[0].slug].join(','),
      )
      assert(
        body.stories[0].studioId === studio.id &&
          !JSON.stringify(body).includes('private'),
      )
      const [counts] =
        await sql`select count(*)::integer as n from azcade_curated.discovery_publications`
      const repeated = await get({ 'If-None-Match': tag })
      assert(repeated.status === 304)
      await repeated.body?.cancel()
      const [after] =
        await sql`select count(*)::integer as n from azcade_curated.discovery_publications`
      assert(counts.n === after.n)
      await sql`update azcade_builder.games set published_revision_id=null where id=${
        games[1].id
      }`
      const changed = await get({ 'If-None-Match': tag }),
        changedBody = await changed.json()
      assert(
        changed.status === 200 && changed.headers.get('etag') !== tag &&
          changedBody.collections[0].gameSlugs.join(',') === games[0].slug &&
          changedBody.stories[0].gameSlugs.length === 0,
      )
      for (
        const path of ['/releases', '/games/' + games[0].slug + '/details']
      ) {
        const disabled = await fetch(base.replace('/discovery', path))
        assert(disabled.status === 503)
        await disabled.body?.cancel()
      }
      await sql`revoke execute on function azcade_curated.read_discovery() from service_role`
      try {
        const failed = await get({ 'If-None-Match': '*' })
        assert(
          failed.status === 500 &&
            failed.headers.get('cache-control') === 'no-store',
        )
        assert((await failed.json()).error.message === 'Unexpected error')
      } finally {
        await sql`grant execute on function azcade_curated.read_discovery() to service_role`
      }
      const otherRuntime = await createBuilderRuntime(
        (k) =>
          ({
            ...env,
            LOBBY_DISCOVERY_ENABLED: 'false',
            LOBBY_RELEASES_ENABLED: 'true',
            LOBBY_DETAILS_ENABLED: 'true',
          })[k],
        { localTest: true },
      )
      try {
        for (
          const path of [
            '/api/v1/catalog/releases',
            '/api/v1/catalog/games/' + games[0].slug + '/details',
          ]
        ) {
          const response = await otherRuntime.fetch(
            new Request('http://localhost' + path),
          )
          assert(response.status === 200)
        }
        assert(
          (await otherRuntime.fetch(
            new Request('http://localhost/api/v1/catalog/discovery'),
          )).status === 503,
        )
      } finally {
        await otherRuntime.close()
      }
    } finally {
      await server.shutdown()
      await runtime.close()
      await sql.end({ timeout: 5 })
    }
  },
})
