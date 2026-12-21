import postgres from 'postgres'
import { createRevisionRepository, type RevisionActor } from './postgres.ts'
import { canonicalBodyHash } from './model.ts'

const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(v: unknown): asserts v {
  if (!v) throw new Error('Assertion failed')
}
async function fails(work: () => Promise<unknown>, code: string) {
  try {
    await work()
  } catch (e) {
    assert(e instanceof Error && 'code' in e && e.code === code)
    return
  }
  throw new Error('Expected failure')
}
Deno.test({
  name:
    'real PostgreSQL: ownership, concurrency, receipts, persisted history and rollback',
  ignore: !connection,
  fn: async () => {
    assert(
      connection &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(
          new URL(connection).hostname,
        ),
    )
    const sql = postgres(connection, {
      max: 1,
      prepare: false,
      onnotice: () => {},
    })
    let repo = createRevisionRepository(connection, { localTest: true })
    try {
      await sql`drop schema if exists azcade_builder cascade`
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      const migrations = []
      for await (
        const f of Deno.readDir('supabase/migrations')
      ) if (f.name.endsWith('.sql')) migrations.push(f.name)
      for (const name of migrations.sort()) {
        await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${name}`))
      }
      const actor = async (wallet: string): Promise<RevisionActor> => {
        const [b] =
          await sql`insert into azcade_builder.identities(wallet) values(${wallet}) returning id`
        const iat = Math.floor(Date.now() / 1000) - 1
        const session = {
          wallet,
          sub: b.id,
          iat,
          exp: iat + 3600,
          jti: crypto.randomUUID(),
          iss: 'https://builder.example',
          aud: 'azcade-builder',
        }
        const tokenHash = await canonicalBodyHash(crypto.randomUUID())
        await sql`insert into azcade_builder.sessions(id,builder_id,token_hash,issuer,audience,issued_at,expires_at) values(${session.jti},${b.id},${tokenHash},${session.iss},${session.aud},to_timestamp(${iat}),to_timestamp(${session.exp}))`
        return { session, tokenHash }
      }
      const a = await actor('11111111111111111111111111111111')
      const b = await actor('22222222222222222222222222222222')
      const [one, two] = await Promise.all([
        repo.createGame(a, 'same', { name: ' A ' }),
        repo.createGame(a, 'same', { name: ' A ' }),
      ])
      assert(await canonicalBodyHash(one) === await canonicalBodyHash(two))
      const { game, revision } = one.result
      assert(
        (await repo.listGames(a)).length === 1 &&
          (await repo.listGames(b)).length === 0,
      )
      await fails(() => repo.detail(b, game.id), 'FORBIDDEN')
      await fails(() =>
        repo.patch(b, game.id, revision.id, 'bad', {
          metadata: revision.metadata,
        }, one.etag), 'FORBIDDEN')
      await fails(() => repo.detail(a, crypto.randomUUID()), 'NOT_FOUND')
      await fails(() => repo.createGame(a, 'same', { name: 'B' }), 'CONFLICT')
      await fails(
        () => repo.listGames({ ...a, tokenHash: '0'.repeat(64) }),
        'UNAUTHORIZED',
      )
      await fails(
        () =>
          repo.listGames({
            ...a,
            session: { ...a.session, jti: crypto.randomUUID() },
          }),
        'UNAUTHORIZED',
      )
      const changed = {
        metadata: { ...revision.metadata, description: 'Saved' },
      }
      const race = await Promise.allSettled([
        repo.patch(a, game.id, revision.id, 'p1', changed, one.etag),
        repo.patch(a, game.id, revision.id, 'p2', changed, one.etag),
      ])
      assert(race.filter((r) => r.status === 'fulfilled').length === 1)
      const winner = race[0].status === 'fulfilled' ? 'p1' : 'p2'
      const saved = await repo.patch(
        a,
        game.id,
        revision.id,
        winner,
        changed,
        one.etag,
      )
      assert(saved.result.version === 2)
      await repo.close()
      repo = createRevisionRepository(connection, { localTest: true })
      assert(
        (await repo.getRevision(a, game.id, revision.id)).result.metadata
          .description === 'Saved',
      )
      const options = await repo.metadataOptions(a)
      assert(options.assets.length === 0)
      await fails(
        () =>
          repo.patch(a, game.id, revision.id, 'art', {
            metadata: {
              ...changed.metadata,
              icon: { kind: 'url', url: 'https://example.com/art' },
            },
          }, saved.etag),
        'BAD_REQUEST',
      )
      await sql`insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at) values(${a.session.sub},'icon','https://example.com/owned','test-fixture',clock_timestamp()),(${b.session.sub},'keyArt','https://example.com/other','test-fixture',clock_timestamp()),(null,'screenshot','https://example.com/global','test-fixture',clock_timestamp())`
      const approved = await repo.metadataOptions(a)
      assert(
        approved.assets.length === 2 &&
          !approved.assets.some((x) => x.url.endsWith('/other')),
      )
      assert(
        approved.categories.find((c) => c.id === 'gameFi')?.name !== 'gameFi',
      )
      const [before] =
        await sql`select (select count(*) from azcade_builder.game_operations) receipts,(select count(*) from azcade_builder.game_audit) audit`
      await sql.unsafe(
        "create function azcade_builder.test_fail() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$; create trigger test_fail before insert on azcade_builder.game_operations for each row execute function azcade_builder.test_fail()",
      )
      await fails(
        () =>
          repo.patch(a, game.id, revision.id, 'rollback', {
            metadata: { ...changed.metadata, description: 'Lost' },
          }, saved.etag),
        'INTERNAL',
      )
      await sql.unsafe(
        'drop trigger test_fail on azcade_builder.game_operations',
      )
      const [after] =
        await sql`select (select count(*) from azcade_builder.game_operations) receipts,(select count(*) from azcade_builder.game_audit) audit`
      assert(JSON.stringify(before) === JSON.stringify(after))
      assert(
        (await repo.getRevision(a, game.id, revision.id)).result.version === 2,
      )
      // Synthetic submitted storage fixture, not APK-validation evidence.
      const decision = crypto.randomUUID()
      await sql.begin(async (tx) => {
        await tx`update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp(),version=version+1 where id=${revision.id}`
        await tx`insert into azcade_builder.review_decisions(id,revision_id,outcome,actor_builder_id) values(${decision},${revision.id},'requestChanges',${b.session.sub})`
        await tx`insert into azcade_builder.feedback(revision_id,decision_id,message) values(${revision.id},${decision},'Use an approved icon')`
        await tx`update azcade_builder.revisions set review_state='changesRequested',latest_decision_id=${decision},version=version+1 where id=${revision.id}`
        await tx`update azcade_builder.games set published_revision_id=${revision.id} where id=${game.id}`
      })
      const review = await repo.reviewHistory(a, game.id, revision.id)
      assert(
        review.decisions.length === 1 && review.review.decisionId === decision,
      )
      assert(review.review.feedback[0].message === 'Use an approved icon')
      assert(!JSON.stringify(review).includes('actor_builder_id'))
      const successors = await Promise.allSettled([
        repo.createRevision(a, game.id, 'next1', {
          baseRevisionId: revision.id,
        }),
        repo.createRevision(a, game.id, 'next2', {
          baseRevisionId: revision.id,
        }),
      ])
      assert(successors.filter((r) => r.status === 'fulfilled').length === 1)
      const history = await repo.history(a, game.id)
      assert(history.length === 2)
      const next = history.find((r) => r.predecessorRevisionId === revision.id)
      assert(
        next && next.artifact === null && next.review.state === 'draft' &&
          next.review.decisionId === null,
      )
      assert(next.metadata.description === 'Saved')
      assert(
        (await repo.detail(a, game.id)).game.publishedRevisionId ===
          revision.id,
      )
      await fails(
        () =>
          repo.patch(a, game.id, revision.id, 'immutable', changed, saved.etag),
        'CONFLICT',
      )
      await sql`update azcade_builder.sessions set revoked_at=clock_timestamp() where id=${a.session.jti}`
      await fails(
        () => repo.createGame(a, 'same', { name: ' A ' }),
        'UNAUTHORIZED',
      )
      await sql`update azcade_builder.sessions set issued_at=statement_timestamp()-interval '2 hours',expires_at=statement_timestamp()-interval '1 hour' where id=${b.session.jti}`
      await fails(() => repo.listGames(b), 'UNAUTHORIZED')
    } finally {
      await repo.close()
      await sql.end({ timeout: 5 })
    }
  },
})
