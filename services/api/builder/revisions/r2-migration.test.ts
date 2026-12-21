import postgres from 'postgres'

const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
Deno.test({
  name:
    'R2 upgrade preserves provenance, versions draft backfill and serializes confirmation',
  ignore: !connection,
  async fn() {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, { max: 1, prepare: false, onnotice() {} })
    const other = postgres(connection, {
      max: 1,
      prepare: false,
      onnotice() {},
    })
    try {
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      const files = []
      for await (const f of Deno.readDir('supabase/migrations')) {
        if (f.name.endsWith('.sql')) files.push(f.name)
      }
      const upgradeName = '20261221040000_r2_revision_binding.sql'
      for (const name of files.sort().filter((n) => n < upgradeName)) {
        await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${name}`))
      }
      const [owner] =
        await sql`insert into azcade_builder.identities(wallet) values(${
          '4'.repeat(32)
        }) returning id`
      const [game] =
        await sql`insert into azcade_builder.games(owner_id,slug) values(${owner.id},'migration-binding') returning id`
      const [draft] =
        await sql`insert into azcade_builder.revisions(game_id,metadata) values(${game.id},'{"name":"Synthetic draft"}') returning id`
      const [history] =
        await sql`insert into azcade_builder.revisions(game_id,metadata,submitted_at,review_state) values(${game.id},'{"name":"Synthetic history"}',clock_timestamp(),'inReview') returning id`
      await sql`update azcade_builder.games set draft_revision_id=${draft.id},published_revision_id=${history.id} where id=${game.id}`
      const upgrade = await Deno.readTextFile(
        `supabase/migrations/${upgradeName}`,
      )
      let refused = false
      try {
        await sql.unsafe(upgrade)
      } catch (e) {
        refused = e instanceof Error &&
          e.message.includes('provenance reconciliation')
      }
      await sql`rollback`
      assert(refused)
      await sql`update azcade_builder.games set published_revision_id=null where id=${game.id}`
      const artifacts = []
      for (const digest of ['a', 'b', 'c']) {
        const sha = digest.repeat(64)
        const key = `apks/${game.id}/${draft.id}/${sha}.apk`
        const [a] =
          await sql`select * from azcade_builder.create_r2_upload(${owner.id},${game.id},${draft.id},${key},32,${sha})`
        artifacts.push(a)
      }
      await sql`select * from azcade_builder.confirm_r2_upload(${owner.id},${
        artifacts[0].id
      })`
      await sql`select * from azcade_builder.confirm_r2_upload(${owner.id},${
        artifacts[1].id
      })`
      await sql`update azcade_builder.r2_artifacts set confirmed_at=created_at where id in (${
        artifacts[0].id
      },${artifacts[1].id})`
      // Give both rows the same valid timestamp, forcing the documented UUID tie-break.
      await sql`update azcade_builder.r2_artifacts set confirmed_at=clock_timestamp()+interval '1 second' where id in (${
        artifacts[0].id
      },${artifacts[1].id})`
      const [time] =
        await sql`select max(confirmed_at) as value from azcade_builder.r2_artifacts`
      await sql`update azcade_builder.r2_artifacts set confirmed_at=${time.value} where id in (${
        artifacts[0].id
      },${artifacts[1].id})`
      await sql.unsafe(upgrade)
      const [bound] =
        await sql`select r2_artifact_id,version from azcade_builder.revisions where id=${draft.id}`
      assert(
        bound.version === '2' &&
          bound.r2_artifact_id ===
            [artifacts[0].id, artifacts[1].id].sort().at(-1),
      )
      const [unbound] =
        await sql`select r2_artifact_id,version from azcade_builder.revisions where id=${history.id}`
      assert(unbound.r2_artifact_id === null && unbound.version === '1')
      assert(
        (await sql`select * from azcade_builder.get_revision_r2_artifact(${owner.id},${game.id},${history.id})`)
          .length === 0,
      )
      await Promise.all([
        sql`select * from azcade_builder.confirm_r2_upload(${owner.id},${
          artifacts[2].id
        })`,
        other`select * from azcade_builder.confirm_r2_upload(${owner.id},${
          artifacts[2].id
        })`,
      ])
      const [after] =
        await sql`select version from azcade_builder.revisions where id=${draft.id}`
      assert(after.version === '3')
    } finally {
      await sql.end()
      await other.end()
    }
  },
})
