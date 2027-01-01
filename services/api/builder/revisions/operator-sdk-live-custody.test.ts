import postgres from 'postgres'
import { createApp } from '../../app.ts'
import { createCatalogRepository } from '../../catalog/postgres.ts'
import { createReleaseRepository } from '../../catalog/releases-postgres.ts'
import { createDetailsRepository } from '../../catalog/details-postgres.ts'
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
const artifactId = '50f9b30a-8191-47b3-8617-eb15dafb88b3'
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
async function fails(
  work: () => Promise<unknown>,
  expected?: string,
  message?: string,
) {
  try {
    await work()
  } catch (error) {
    assert(error instanceof Error)
    if (expected) assert('code' in error && error.code === expected)
    if (message && !error.message.includes(message)) {
      throw new Error(`Expected ${message}, received ${error.message}`)
    }
    return
  }
  throw new Error('Expected rejection')
}

Deno.test({
  name:
    'real PostgreSQL: one published SDK custody transfer preserves public delivery',
  ignore: !connection,
  fn: async (test) => {
    assert(
      connection &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(
          new URL(connection).hostname,
        ),
    )
    const sql = postgres(connection, {
      max: 6,
      prepare: false,
      onnotice: () => {},
    })
    const repo = createRevisionRepository(connection, { localTest: true })
    const script = (await Deno.readTextFile(
      'services/api/builder/revisions/operator-sdk-live-custody.sql',
    ))
      .replace(/^begin;$/m, '').replace(/^commit;$/m, '')
    const migrations: string[] = []
    for await (const f of Deno.readDir('supabase/migrations')) {
      if (f.name.endsWith('.sql')) migrations.push(f.name)
    }
    const catalog = createCatalogRepository(connection, { localTest: true })
    const releases = createReleaseRepository(connection, { localTest: true })
    const details = createDetailsRepository(connection, { localTest: true })
    const app = createApp(
      { cluster: 'devnet', programId: null },
      undefined,
      undefined,
      undefined,
      undefined,
      {
        enabled: true,
        repository: catalog,
        publicBaseUrl: 'https://synthetic.invalid',
      },
      undefined,
      undefined,
      undefined,
      undefined,
      { enabled: true, repository: releases },
      { enabled: true, repository: details },
    )
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      app.fetch,
    )
    const base = `http://127.0.0.1:${server.addr.port}/api/v1/catalog`
    async function httpState() {
      const result: Record<string, unknown> = {}
      for (
        const path of [
          '/games/sdk-target-verification',
          '/games/sdk-target-verification/release',
          '/games/sdk-target-verification/details',
          '/games/sdk-target-verification/versions',
        ]
      ) {
        const response = await fetch(base + path)
        assert(response.status === 200)
        const body = await response.json()
        result[path] = path.endsWith('/versions')
          ? body.items
          : { body, etag: response.headers.get('etag') }
      }
      const download = await fetch(
        base + '/games/sdk-target-verification/downloads',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ publishedRevisionId: revisionId }),
        },
      )
      assert(download.status === 200)
      result.download = await download.json()
      return JSON.stringify(result)
    }
    async function baseline(source: string, target: string) {
      const query = script.slice(
        script.indexOf(" select jsonb_build_object(\n  'game'"),
        script.indexOf(' into baseline;'),
      ).trim()
        .replaceAll('custody.game_id', `'${gameId}'::uuid`).replaceAll(
          'custody.revision_id',
          `'${revisionId}'::uuid`,
        ).replaceAll('custody.artifact_id', `'${artifactId}'::uuid`)
      const [state] = await sql.unsafe(query + ' as body')
      const [account] =
        await sql`select coalesce(jsonb_agg(jsonb_build_object('status',x.status,'source',x.source,'target',x.target,'global',x.total,'sourceCount',x.source_count,'targetCount',x.target_count,'globalCount',x.total_count) order by x.status),'[]') body from (select status,coalesce(sum(byte_length) filter(where owner_id=${source}),0) source,coalesce(sum(byte_length) filter(where owner_id=${target}),0) target,sum(byte_length) total,count(*) filter(where owner_id=${source}) source_count,count(*) filter(where owner_id=${target}) target_count,count(*) total_count from azcade_builder.r2_artifacts group by status) x`
      const [digest] =
        await sql`select encode(sha256(convert_to(jsonb_build_object('state',${
          sql.json(state.body)
        },'descriptorAccounting',${
          sql.json(account.body)
        })::text,'UTF8')),'hex') hash`
      return digest.hash as string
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
        await sql`select azcade_builder.resolve_privy_identity('did:privy:synthetic553') id`
      const old: PrivyRevisionActor = {
        authMethod: 'privy',
        builderId: source.id,
        privyUserId: 'did:privy:synthetic553',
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
        status: 'APPROVED_FOR_LIVE_CUSTODY',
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
      // Pin synthetic fixture IDs before ordinary confirmation, never on hosted data.
      const [upload] =
        await sql`select * from azcade_builder.create_r2_upload(${old.builderId},${gameId},${revisionId},${`apks/${gameId}/${revisionId}/${apkHash}.apk`},25880830,${apkHash})`
      await sql`update azcade_builder.r2_artifacts set id=${artifactId} where id=${upload.id}`
      await sql`select * from azcade_builder.confirm_r2_upload(${old.builderId},${artifactId})`
      const options = await repo.metadataOptions(old)
      const art = (kind: string) => ({
        kind: 'url',
        url: options.assets.find((a) => a.kind === kind)!.url,
      })
      await repo.patch(old, gameId, revisionId, 'listing', {
        metadata: {
          ...metadata,
          description: 'Synthetic local SDK test fixture',
          category: 'casual',
          themeKey: 'cometCourier',
          icon: art('icon'),
          keyArt: art('keyArt'),
          screenshots: [art('screenshot')],
        },
      }, resourceETag('revision', revisionId, 2))
      const current = await repo.getRevision(old, gameId, revisionId)
      await repo.submit(old, gameId, 'submit', { revisionId }, current.etag!)
      const [admin] =
        await sql`insert into azcade_admin.identities(wallet) values(${
          '2'.repeat(32)
        }) returning id`
      await sql`insert into azcade_admin.roles values(${admin.id},'Reviewer')`
      await sql`select * from azcade_admin.approve_and_publish_revision(${admin.id},${gameId},${revisionId})`
      const pin = {
        ...input,
        baselineSha256: await baseline(source.id, target.id),
      }
      return {
        input: pin,
        actor,
        old,
        oldEtag: resourceETag('revision', revisionId, 5),
        admin: admin.id,
      }
    }
    async function run(
      input: Record<string, unknown>,
      role?: string,
      replica = false,
      fault?: string,
    ) {
      return await sql.begin(async (tx) => {
        if (role) await tx.unsafe(`set local role ${role}`)
        if (replica) {
          await tx.unsafe("set local session_replication_role='replica'")
        }
        await tx.unsafe(
          script.slice(
            0,
            script.indexOf('create temporary table issue553_result'),
          ),
        )
        await tx`select set_config('azcade.issue553_input',${
          JSON.stringify(input)
        },true)`
        let body = script.slice(
          script.indexOf('create temporary table issue553_result'),
        )
        if (fault) {
          assert(body.split(fault).length === 2)
          body = body.replace(
            fault,
            " raise exception 'synthetic forced failure';\n" + fault,
          )
        }
        await tx.unsafe(body)
        return await tx`select * from issue553_result`
      })
    }
    const guard = async () =>
      (await sql`select pg_get_functiondef('azcade_builder.guard_game_identity()'::regprocedure) definition`)[
        0
      ].definition
    try {
      await test.step('published custody, concurrent readers/retry and future owner management', async () => {
        const f = await reset()
        const unrelated = await repo.createGame(f.actor, 'unrelated', {
          name: 'Synthetic unrelated',
        })
        const otherId = unrelated.result.game.id,
          otherRevision = unrelated.result.revision.id
        const [other] =
          await sql`select * from azcade_builder.create_r2_upload(${f.actor.session.sub},${otherId},${otherRevision},${`apks/${otherId}/${otherRevision}/${
            'e'.repeat(64)
          }.apk`},9,${'e'.repeat(64)})`
        await sql`select * from azcade_builder.confirm_r2_upload(${f.actor.session.sub},${other.id})`
        f.input.baselineSha256 = await baseline(
          f.old.builderId,
          f.actor.session.sub,
        )
        const before = await httpState(), original = await guard()
        const [descriptorGuard] =
          await sql`select pg_get_functiondef('azcade_builder.guard_r2_descriptor()'::regprocedure) definition`
        await fails(() => repo.detail(f.actor, gameId), 'FORBIDDEN')
        const [results, , reads] = await Promise.all([
          run(f.input),
          run(f.input),
          Promise.all(Array.from({ length: 4 }, () => httpState())),
        ])
        assert(results.length === 1 && reads.every((x) => x === before))
        assert(await httpState() === before)
        assert(await guard() === original)
        assert(
          (await sql`select pg_get_functiondef('azcade_builder.guard_r2_descriptor()'::regprocedure) definition`)[
            0
          ].definition === descriptorGuard.definition,
        )
        const current = await repo.getRevision(f.actor, gameId, revisionId)
        assert(
          current.result.version === 6 &&
            current.result.r2Artifact?.id === artifactId,
        )
        await fails(() => repo.detail(f.old, gameId), 'FORBIDDEN')
        await fails(
          () => repo.createGame(f.old, 'original', { name: metadata.name }),
          'FORBIDDEN',
        )
        assert(
          (await sql`select * from azcade_builder.get_revision_r2_artifact(${f.old.builderId},${gameId},${revisionId})`)
            .length === 0,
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
        await fails(() => run({ ...f.input, baselineSha256: 'f'.repeat(64) }))
        const [counts] =
          await sql`select (select count(*)::int from azcade_builder.approved_assets) assets,(select count(*)::int from azcade_builder.game_audit where action='operatorTransferOwnerIssue553') audits,(select count(*)::int from azcade_builder.game_operations where route='OPERATOR /issues/553/sdk-v2-owner') receipts`
        assert(
          counts.assets === 6 && counts.audits === 1 && counts.receipts === 1,
        )
        assert((await repo.detail(f.actor, otherId)).game.id === otherId)
        const next = await repo.createRevision(
          f.actor,
          gameId,
          'next',
          { baseRevisionId: revisionId },
        )
        assert(next.result.id !== revisionId)
        assert(await httpState() === before)
        await run(f.input)
        assert(
          (await repo.getRevision(f.actor, gameId, revisionId)).result
            .version === 6,
        )
      })
      await test.step('state, proof, both guards and reviewed baseline drift fail closed', async () => {
        for (
          const change of [
            'game',
            'apkHash',
            'target',
            'revoked',
            'expired',
            'version',
            'role',
            'replica',
            'gameBody',
            'artifactBody',
            'gameTrigger',
            'artifactTrigger',
            'gameWhen',
            'artifactWhen',
            'gameUpdateOf',
            'artifactUpdateOf',
            'gameArguments',
            'artifactArguments',
            'approvedAt',
            'approval',
            'acl',
            'missingCategory',
            'nullCategory',
            'pricing',
            'quote',
            'handoff',
            'native',
            'pending',
          ]
        ) {
          const f = await reset()
          if (change === 'game') f.input.gameId = crypto.randomUUID()
          if (change === 'apkHash') f.input.apkSha256 = 'f'.repeat(64)
          if (change === 'target') f.input.targetOwnerId = f.old.builderId
          if (change === 'revoked') {
            await sql`update azcade_builder.sessions set revoked_at=clock_timestamp() where id=${f.actor.session.jti}`
          }
          if (change === 'expired') {
            await sql`update azcade_builder.sessions set issued_at=issued_at-interval '2 hours',expires_at=expires_at-interval '2 hours' where id=${f.actor.session.jti}`
          }
          if (change === 'version') {
            await sql`update azcade_builder.revisions set version=6 where id=${revisionId}`
          }
          if (change === 'gameBody' || change === 'artifactBody') {
            await sql.unsafe(
              `create or replace function azcade_builder.${
                change === 'gameBody'
                  ? 'guard_game_identity'
                  : 'guard_r2_descriptor'
              }() returns trigger language plpgsql security invoker set search_path='' as $$ begin return new; end $$`,
            )
          }
          if (change === 'gameTrigger' || change === 'artifactTrigger') {
            const name = change === 'gameTrigger'
                ? 'guard_game_identity'
                : 'guard_r2_descriptor',
              table = change === 'gameTrigger' ? 'games' : 'r2_artifacts'
            await sql.unsafe(
              `drop trigger ${name} on azcade_builder.${table};create trigger ${name} after update on azcade_builder.${table} for each row execute function azcade_builder.${name}()`,
            )
          }
          const triggerQualifier = [
            'gameWhen',
            'artifactWhen',
            'gameUpdateOf',
            'artifactUpdateOf',
            'gameArguments',
            'artifactArguments',
          ].includes(change)
          if (triggerQualifier) {
            const game = change.startsWith('game'),
              table = game ? 'games' : 'r2_artifacts',
              name = game ? 'guard_game_identity' : 'guard_r2_descriptor'
            await sql.unsafe(
              `drop trigger ${name} on azcade_builder.${table};create trigger ${name} before update ${
                change.endsWith('UpdateOf') ? 'of id' : ''
              } on azcade_builder.${table} for each row ${
                change.endsWith('When') ? 'when(false)' : ''
              } execute function azcade_builder.${name}(${
                change.endsWith('Arguments') ? "'synthetic'" : ''
              })`,
            )
          }
          if (change === 'approvedAt') {
            await sql`update azcade_builder.approved_assets set approved_at=approved_at-interval '1 second' where id=${
              media[0].id
            }`
          }
          if (change === 'approval') {
            await sql`update azcade_builder.approved_assets set approval_reference='synthetic:changed-approval' where id=${
              media[0].id
            }`
          }
          if (change === 'acl') {
            await sql.unsafe(
              'grant execute on function azcade_builder.guard_r2_descriptor() to authenticated',
            )
          }
          if (change === 'missingCategory' || change === 'nullCategory') {
            await sql.unsafe(
              'alter table azcade_builder.revisions disable trigger guard_revision_snapshot',
            )
            await sql`update azcade_builder.revisions set metadata=${
              change === 'missingCategory'
                ? sql`metadata-'category'`
                : sql`jsonb_set(metadata,'{category}','null')`
            } where id=${revisionId}`
            await sql.unsafe(
              'alter table azcade_builder.revisions enable trigger guard_revision_snapshot',
            )
          }
          if (change === 'pricing') {
            await sql`update azcade_builder.games set payout_wallet=${
              '1'.repeat(32)
            } where id=${gameId}`
          }
          if (change === 'quote') {
            await sql`insert into azcade_checkout.quotes(game_id,buyer_wallet,currency,decimals,total_base_units,fee_bps,platform_base_units,dev_base_units,dev_wallet,treasury_wallet,expires_at) values(${gameId},${
              '1'.repeat(32)
            },'SOL',9,1,1500,0,1,${'2'.repeat(32)},${
              '3'.repeat(32)
            },clock_timestamp()+interval '1 minute')`
          }
          if (change === 'handoff') {
            await sql`insert into azcade_sdk.handoffs(code,purpose,game_id,wallet,expires_at) values(${
              'a'.repeat(64)
            },'auth',${gameId},${
              '1'.repeat(32)
            },clock_timestamp()+interval '1 minute')`
          }
          if (change === 'native') {
            await sql`insert into azcade_sdk.android_registrations values(${gameId},1,'active',${revisionId},${apkHash},'com.example.synthetic',${
              'b'.repeat(64)
            },'Synthetic native','synthetic',clock_timestamp())`
          }
          if (change === 'pending') {
            const other = await repo.createGame(f.actor, 'pending', {
              name: 'Synthetic pending',
            })
            await sql`select * from azcade_builder.create_r2_upload(${f.actor.session.sub},${other.result.game.id},${other.result.revision.id},${`apks/${other.result.game.id}/${other.result.revision.id}/${
              'e'.repeat(64)
            }.apk`},9,${'e'.repeat(64)})`
          }
          if (
            triggerQualifier ||
            ['missingCategory', 'nullCategory'].includes(change)
          ) {
            f.input.baselineSha256 = await baseline(
              f.old.builderId,
              f.actor.session.sub,
            )
          }
          const original = await guard()
          await fails(
            () =>
              run(
                f.input,
                change === 'role' ? 'service_role' : undefined,
                change === 'replica',
              ),
            undefined,
            triggerQualifier
              ? change.startsWith('game')
                ? 'Original enabled immutable guard required'
                : 'Original enabled descriptor guard required'
              : change === 'apkHash'
              ? 'Exact approved private input required'
              : change === 'missingCategory' || change === 'nullCategory'
              ? 'Exact free published v2 custody baseline required'
              : undefined,
          )
          assert(await guard() === original)
          assert(
            (await sql`select owner_id from azcade_builder.games where id=${gameId}`)[
              0
            ].owner_id === f.old.builderId,
          )
          assert(
            (await sql`select owner_id from azcade_builder.r2_artifacts where id=${artifactId}`)[
              0
            ].owner_id === f.old.builderId,
          )
        }
      })
      await test.step('expiry and competing publication state while waiting on games stop custody', async () => {
        for (const state of ['expiry', 'publication']) {
          const f = await reset()
          if (state === 'expiry') {
            const [session] =
              await sql`with timing as materialized (select clock_timestamp() sampled) update azcade_builder.sessions set issued_at=timing.sampled-interval '3598 seconds',expires_at=timing.sampled+interval '2 seconds' from timing where id=${f.actor.session.jti} returning issued_at::text as exact_issued_at`
            f.input.targetSessionIssuedAt = session.exact_issued_at
          }
          let release = () => {}, acquired = () => {}
          const ready = new Promise<void>((r) => {
            acquired = r
          })
          const holder = sql.begin(async (tx) => {
            if (state === 'expiry') {
              // A row lock lets the DO block resolve row types and validate the
              // session before waiting, so this reaches the post-wait check.
              await tx`select id from azcade_builder.revisions where id=${revisionId} for update`
            } else {
              await tx`lock table azcade_builder.games in access exclusive mode`
            }
            acquired()
            await new Promise<void>((r) => {
              release = r
            })
            if (state === 'publication') {
              await tx`update azcade_builder.games set published_revision_id=null where id=${gameId}`
            }
          })
          await ready
          const attempt = run(f.input)
          let settled = false
          void attempt.then(() => {
            settled = true
          }, () => {
            settled = true
          })
          await new Promise((r) => setTimeout(r, 100))
          assert(!settled)
          if (state === 'expiry') {
            await new Promise((r) => setTimeout(r, 2100))
          }
          release()
          await holder
          await fails(
            () => attempt,
            'P0001',
            state === 'expiry'
              ? 'Target session expired while waiting'
              : 'Exact free published v2 custody baseline required',
          )
          assert(
            (await sql`select owner_id from azcade_builder.games where id=${gameId}`)[
              0
            ].owner_id === f.old.builderId,
          )
        }
      })
      await test.step('failure after either guard or custody change restores every DDL/data write', async () => {
        for (
          const fault of [
            ' execute $definition$\n create or replace function azcade_builder.guard_r2_descriptor()',
            ' update azcade_builder.games set owner_id=target',
            ' update azcade_builder.r2_artifacts set owner_id=target',
            ' update azcade_builder.revisions set version=version+1',
            ' execute artifact_guard;',
            ' execute original_guard;',
            " if pg_get_functiondef('azcade_builder.guard_game_identity()'",
            '  insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at)',
            ' insert into azcade_builder.game_audit(actor_builder_id,action,game_id,revision_id,data)',
          ]
        ) {
          const f = await reset(),
            original = await guard(),
            before = await httpState()
          const [descriptor] =
            await sql`select pg_get_functiondef('azcade_builder.guard_r2_descriptor()'::regprocedure) definition`
          assert(script.split(fault).length === 2)
          await fails(
            () => run(f.input, undefined, false, fault),
            'P0001',
            'synthetic forced failure',
          )
          assert(await guard() === original)
          assert(
            (await sql`select pg_get_functiondef('azcade_builder.guard_r2_descriptor()'::regprocedure) definition`)[
              0
            ].definition === descriptor.definition,
          )
          assert(await httpState() === before)
          assert(
            (await sql`select owner_id from azcade_builder.games where id=${gameId}`)[
              0
            ].owner_id === f.old.builderId,
          )
          assert(
            (await sql`select owner_id from azcade_builder.r2_artifacts where id=${artifactId}`)[
              0
            ].owner_id === f.old.builderId,
          )
          assert(
            (await sql`select version from azcade_builder.revisions where id=${revisionId}`)[
              0
            ].version === '5',
          )
          assert(
            (await sql`select count(*)::int n from azcade_builder.approved_assets`)[
              0
            ].n === 3,
          )
        }
      })
    } finally {
      await server.shutdown()
      await catalog.close()
      await releases.close()
      await details.close()
      await repo.close()
      await sql.end({ timeout: 5 })
    }
  },
})
