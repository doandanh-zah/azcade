import postgres from 'postgres'
import {
  createRevisionRepository,
  type PrivyRevisionActor,
  type RevisionActor,
} from './postgres.ts'
import { canonicalBodyHash, initialMetadata, resourceETag } from './model.ts'

const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
const gameId = 'ec87f9d6-18af-4d77-acca-3750620eb903'
const revisionId = 'cde8dd7d-0a30-4461-ac50-ffb8d5b0b970'
const apkHash =
  '0e103ffa947f7c4b41de71a2a26bec3d3726a1030313db33fb1362783b5691c7'
const metadata = initialMetadata({ name: 'AZCADE SDK Verification' })
const media = [
  [
    'icon',
    'cd1bc2cb-908f-4206-a50c-2086d8c4d451',
    'icon-8078de3475909a649c6666953a3f3d1ea3d8590e18c8b0962f0aab24642f8ce7.png',
  ],
  [
    'keyArt',
    '55c0213c-2611-42b5-b3e7-7e223d819c6c',
    'key-art-fe49148d97951031da5b3c0d9aeef90a88cb5b69ef7547c84c97667c5dd46cab.png',
  ],
  [
    'screenshot',
    '45607ebe-8d76-4e8a-8fb1-6a3ecb860b86',
    'screenshot-83e0f91f5fd7dee4ffa67ac757eb0da20bf55786da2ffe21778148baed4ffc72.png',
  ],
].map(([kind, id, file]) => ({
  kind,
  id,
  url: `https://azcade.fun/assets/games/sdk-target-verification/v2/${file}`,
}))
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
async function fails(work: () => Promise<unknown>, expected?: string) {
  try {
    await work()
  } catch (error) {
    assert(error instanceof Error)
    if (expected) assert('code' in error && error.code === expected)
    return
  }
  throw new Error('Expected rejection')
}

Deno.test({
  name: 'real PostgreSQL: one SDK draft owner transfer and receipt isolation',
  ignore: !connection,
  fn: async (test) => {
    assert(
      connection &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(
          new URL(connection).hostname,
        ),
    )
    const sql = postgres(connection, {
      max: 3,
      prepare: false,
      onnotice: () => {},
    })
    const repo = createRevisionRepository(connection, { localTest: true })
    const script = (await Deno.readTextFile(
      'services/api/builder/revisions/operator-sdk-owner.sql',
    ))
      .replace(/^begin;$/m, '').replace(/^commit;$/m, '')
    const migrations: string[] = []
    for await (const f of Deno.readDir('supabase/migrations')) {
      if (f.name.endsWith('.sql')) migrations.push(f.name)
    }
    async function reset() {
      for (
        const row
          of await sql`select nspname from pg_namespace where nspname like 'azcade_%'`
      ) {
        await sql`drop schema ${sql(row.nspname)} cascade`
      }
      await sql.unsafe(
        'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
      )
      for (const file of migrations.sort()) {
        await sql.unsafe(
          await Deno.readTextFile(`supabase/migrations/${file}`),
        )
      }
      const [source] =
        await sql`select azcade_builder.resolve_privy_identity('did:privy:synthetic550') id`
      const old: PrivyRevisionActor = {
        authMethod: 'privy',
        builderId: source.id,
        privyUserId: 'did:privy:synthetic550',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      }
      const [target] =
        await sql`insert into azcade_builder.identities(wallet) values(${
          '1'.repeat(32)
        }) returning id`
      const iat = Math.floor(Date.now() / 1000) - 1
      const session = {
        wallet: '1'.repeat(32),
        sub: target.id,
        iat,
        exp: iat + 3600,
        jti: crypto.randomUUID(),
        iss: 'https://azcade.fun/',
        aud: 'azcade-builder',
      }
      const actor: RevisionActor = { session, tokenHash: 'a'.repeat(64) }
      await sql`insert into azcade_builder.sessions(id,builder_id,token_hash,issuer,audience,issued_at,expires_at) values(${session.jti},${session.sub},${actor.tokenHash},${session.iss},${session.aud},to_timestamp(${iat}),to_timestamp(${session.exp}))`
      await sql`insert into azcade_builder.games(id,owner_id,slug) values(${gameId},${source.id},'sdk-target-verification')`
      await sql`insert into azcade_builder.revisions(id,game_id,metadata) values(${revisionId},${gameId},${
        sql.json(metadata)
      })`
      await sql`update azcade_builder.games set draft_revision_id=${revisionId} where id=${gameId}`
      await sql`insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data) values(${source.id},'operatorCreateDraftIssue528',${gameId},${revisionId},'{"executionMode":"operator"}')`
      for (const asset of media) {
        await sql`insert into azcade_builder.approved_assets(id,owner_id,kind,url,approval_reference,approved_at) values(${asset.id},${source.id},${asset.kind},${asset.url},'synthetic:545',clock_timestamp())`
      }
      const original = await repo.detail(old, gameId)
      const oldEtag = resourceETag('revision', revisionId, 1)
      await sql`insert into azcade_builder.game_operations(builder_id,route,idempotency_key,canonical_body_hash,original_status,original_result,resource_etag) values(${source.id},'POST /v1/dev/games','original',${await canonicalBodyHash(
        { name: metadata.name },
      )},201,${
        sql.json({ game: original.game, revision: original.revision })
      },${oldEtag})`
      const input = {
        status: 'APPROVED_FOR_OWNER_TRANSFER',
        projectRef: 'tcqqicjicarycfwxbpks',
        gameId,
        revisionId,
        apkSha256: apkHash,
        sourceOwnerId: source.id,
        targetOwnerId: target.id,
        targetSessionId: session.jti,
        targetWalletSha256: await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(session.wallet),
        ).then((b) =>
          [...new Uint8Array(b)].map((v) => v.toString(16).padStart(2, '0'))
            .join('')
        ),
        targetSessionIssuedAt: new Date(iat * 1000).toISOString(),
        authorizationProofSha256: 'b'.repeat(64),
        walletReadbackProofSha256: 'c'.repeat(64),
      }
      return { input, actor, old, oldEtag }
    }
    async function run(
      input: Record<string, unknown>,
      role?: string,
      replica = false,
    ) {
      return await sql.begin(async (tx) => {
        if (role) await tx.unsafe(`set local role ${role}`)
        if (replica) {
          await tx.unsafe("set local session_replication_role='replica'")
        }
        await tx.unsafe(
          script.slice(
            0,
            script.indexOf('create temporary table issue550_result'),
          ),
        )
        await tx`select set_config('azcade.issue550_input',${
          JSON.stringify(input)
        },true)`
        await tx.unsafe(
          script.slice(
            script.indexOf('create temporary table issue550_result'),
          ),
        )
        return await tx`select * from issue550_result`
      })
    }
    const guard = async () =>
      (await sql`select pg_get_functiondef('azcade_builder.guard_game_identity()'::regprocedure) definition`)[
        0
      ].definition
    try {
      await test.step('operator success, concurrent retry, old-owner replay and stale ETag', async () => {
        const f = await reset()
        const unrelated = await repo.createGame(f.actor, 'unrelated', {
          name: 'Synthetic unrelated',
        })
        const before = await guard()
        await fails(() => repo.detail(f.actor, gameId), 'FORBIDDEN')
        const results = await Promise.all([run(f.input), run(f.input)])
        assert(results.flat().some((r) => r.status === 'owner-transferred'))
        assert(results.flat().some((r) => r.status === 'idempotent-existing'))
        assert(
          JSON.stringify(results[0][0].asset_ids) ===
            JSON.stringify(results[1][0].asset_ids),
        )
        assert(await guard() === before)
        assert((await repo.detail(f.actor, gameId)).revision?.version === 2)
        assert(
          (await repo.detail(f.actor, unrelated.result.game.id)).revision
            ?.version === 1,
        )
        await fails(() => repo.detail(f.old, gameId), 'FORBIDDEN')
        await fails(
          () => repo.createGame(f.old, 'original', { name: metadata.name }),
          'FORBIDDEN',
        )
        await fails(
          () =>
            repo.patch(
              f.actor,
              gameId,
              revisionId,
              'stale',
              { metadata },
              f.oldEtag,
            ),
          'CONFLICT',
        )
        await fails(() =>
          run({ ...f.input, authorizationProofSha256: 'd'.repeat(64) })
        )
        const [counts] =
          await sql`select (select count(*)::int from azcade_builder.approved_assets) assets,(select count(*)::int from azcade_builder.game_audit where action='operatorTransferOwnerIssue550') audits,(select count(*)::int from azcade_builder.game_operations where route='OPERATOR /issues/550/sdk-v2-owner') receipts`
        assert(
          counts.assets === 6 && counts.audits === 1 && counts.receipts === 1,
        )
        await fails(() =>
          sql`update azcade_builder.games set owner_id=${f.old.builderId} where id=${gameId}`
        )
        // Exercise historical replay after the ordinary local R2/submit/Admin flow.
        const options = await repo.metadataOptions(f.actor)
        const art = (kind: string) => ({
          kind: 'url',
          url: options.assets.find((a) => a.kind === kind)!.url,
        })
        await repo.patch(f.actor, gameId, revisionId, 'listing', {
          metadata: {
            ...metadata,
            description: 'Synthetic local publication fixture',
            category: 'casual',
            themeKey: 'cometCourier',
            icon: art('icon'),
            keyArt: art('keyArt'),
            screenshots: [art('screenshot')],
          },
        }, resourceETag('revision', revisionId, 2))
        const [upload] =
          await sql`select * from azcade_builder.create_r2_upload(${f.actor.session.sub},${gameId},${revisionId},${`apks/${gameId}/${revisionId}/${apkHash}.apk`},25880830,${apkHash})`
        await sql`select * from azcade_builder.confirm_r2_upload(${f.actor.session.sub},${upload.id})`
        const revision = await repo.getRevision(f.actor, gameId, revisionId)
        await repo.submit(
          f.actor,
          gameId,
          'submit',
          { revisionId },
          revision.etag!,
        )
        const [admin] =
          await sql`insert into azcade_admin.identities(wallet) values(${
            '2'.repeat(32)
          }) returning id`
        await sql`insert into azcade_admin.roles values(${admin.id},'Reviewer')`
        await sql`select * from azcade_admin.approve_and_publish_revision(${admin.id},${gameId},${revisionId})`
        const published = await repo.getRevision(f.actor, gameId, revisionId)
        await run(f.input)
        assert(
          (await repo.getRevision(f.actor, gameId, revisionId)).result
            .version === published.result.version,
        )
      })
      await test.step('wrong game/target, revoked or expired session and changed draft stop', async () => {
        for (
          const change of [
            'game',
            'target',
            'revoked',
            'expired',
            'draft',
            'role',
            'trigger',
            'timing',
            'replica',
            'body',
            'upload',
            'native',
          ]
        ) {
          const f = await reset()
          let original = await guard()
          if (change === 'game') f.input.gameId = crypto.randomUUID()
          if (change === 'target') f.input.targetOwnerId = f.old.builderId
          if (change === 'revoked') {
            await sql`update azcade_builder.sessions set revoked_at=clock_timestamp() where id=${f.actor.session.jti}`
          }
          if (change === 'expired') {
            await sql`update azcade_builder.sessions set issued_at=statement_timestamp()-interval '2 hours',expires_at=statement_timestamp()-interval '1 hour' where id=${f.actor.session.jti}`
          }
          if (change === 'body') {
            await sql.unsafe(
              "create or replace function azcade_builder.guard_game_identity() returns trigger language plpgsql security invoker set search_path='' as $$ begin return new; end $$",
            )
            original = await guard()
          }
          if (change === 'upload') {
            await sql`select * from azcade_builder.create_r2_upload(${f.old.builderId},${gameId},${revisionId},${`apks/${gameId}/${revisionId}/${apkHash}.apk`},25880830,${apkHash})`
          }
          if (change === 'native') {
            await sql`insert into azcade_sdk.android_registration_epochs values(${gameId},1)`
          }
          if (change === 'draft') {
            await sql`update azcade_builder.revisions set version=2 where id=${revisionId}`
          }
          if (change === 'trigger') {
            await sql.unsafe(
              'create function azcade_builder.synthetic_other_guard550() returns trigger language plpgsql as $$ begin return new; end $$; drop trigger guard_game_identity on azcade_builder.games; create trigger guard_game_identity before update on azcade_builder.games for each row execute function azcade_builder.synthetic_other_guard550()',
            )
          }
          if (change === 'timing') {
            await sql.unsafe(
              'drop trigger guard_game_identity on azcade_builder.games; create trigger guard_game_identity after update on azcade_builder.games for each row execute function azcade_builder.guard_game_identity()',
            )
          }
          await fails(() =>
            run(
              f.input,
              change === 'role' ? 'service_role' : undefined,
              change === 'replica',
            )
          )
          assert(
            (await sql`select owner_id from azcade_builder.games where id=${gameId}`)[
              0
            ].owner_id === f.old.builderId,
          )
          assert(await guard() === original)
        }
      })
      await test.step('session expiry during a game-lock wait refuses transfer', async () => {
        const f = await reset()
        const [session] =
          await sql`update azcade_builder.sessions set issued_at=statement_timestamp()-interval '3598 seconds',expires_at=statement_timestamp()+interval '2 seconds' where id=${f.actor.session.jti} returning issued_at`
        f.input.targetSessionIssuedAt = session.issued_at.toISOString()
        let release = () => {}
        let acquired = () => {}
        const locked = new Promise<void>((resolve) => {
          acquired = resolve
        })
        const holder = sql.begin(async (tx) => {
          await tx`lock table azcade_builder.games in access exclusive mode`
          acquired()
          await new Promise<void>((resolve) => {
            release = resolve
          })
        })
        await locked
        const attempt = run(f.input)
        try {
          await new Promise((resolve) => setTimeout(resolve, 2200))
        } finally {
          release()
        }
        await holder
        await fails(() => attempt)
        assert(
          (await sql`select owner_id from azcade_builder.games where id=${gameId}`)[
            0
          ].owner_id === f.old.builderId,
        )
      })
      await test.step('failure after guard replacement rolls back DDL and data', async () => {
        const f = await reset()
        const original = await guard()
        await sql.unsafe(
          "create function azcade_builder.synthetic_failure550() returns trigger language plpgsql as $$ begin raise exception 'synthetic failure after owner update'; end $$; create trigger synthetic_failure550 before update on azcade_builder.revisions for each row execute function azcade_builder.synthetic_failure550()",
        )
        await fails(() => run(f.input))
        assert(await guard() === original)
        assert(
          (await sql`select owner_id from azcade_builder.games where id=${gameId}`)[
            0
          ].owner_id === f.old.builderId,
        )
        assert(
          (await sql`select version from azcade_builder.revisions where id=${revisionId}`)[
            0
          ].version === '1',
        )
        assert(
          (await sql`select count(*)::int n from azcade_builder.approved_assets`)[
            0
          ].n === 3,
        )
        assert(
          (await sql`select count(*)::int n from azcade_builder.game_audit where action='operatorTransferOwnerIssue550'`)[
            0
          ].n === 0,
        )
      })
    } finally {
      await repo.close()
      await sql.end({ timeout: 5 })
    }
  },
})
