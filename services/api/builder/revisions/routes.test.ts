import { canonicalJSON } from './model.ts'
import postgres from 'postgres'
import { createBuilderRuntime } from '../auth/bootstrap.ts'
import { createBuilderClient } from '../../../../apps/web/builder-client.mjs'
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
function base58(bytes: Uint8Array) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = 0n, result = ''
  for (const b of bytes) n = n * 256n + BigInt(b)
  while (n) {
    result = alphabet[Number(n % 58n)] + result
    n /= 58n
  }
  for (const b of bytes) {
    if (b) break
    result = '1' + result
  }
  return result
}
const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
Deno.test({
  name:
    'native HTTP draft CRUD with real SIWS, PostgreSQL and current FE client',
  ignore: !connection,
  async fn() {
    assert(
      connection &&
        ['localhost', '127.0.0.1'].includes(new URL(connection).hostname),
    )
    const sql = postgres(connection, { max: 1, prepare: false, onnotice() {} })
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      AZCADE_ENV: 'dev',
      BUILDER_AUTH_ENABLED: 'true',
      BUILDER_DATABASE_URL: connection,
      BUILDER_PORTAL_ORIGIN: 'https://builder.example.invalid',
      BUILDER_SIWS_DOMAIN: 'builder.example.invalid',
      BUILDER_SIWS_URI: 'https://builder.example.invalid/auth',
      BUILDER_SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    }
    await sql.unsafe(
      'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
    )
    await sql`drop schema if exists azcade_builder cascade`
    const migrations = []
    for await (const f of Deno.readDir('supabase/migrations')) {
      if (f.name.endsWith('.sql')) migrations.push(f.name)
    }
    for (const name of migrations.sort()) {
      await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${name}`))
    }
    const runtime = await createBuilderRuntime((k) => env[k], {
      localTest: true,
    })
    const server = Deno.serve(
      { hostname: '127.0.0.1', port: 0, onListen() {} },
      (r, info) => runtime.fetch(r, info),
    )
    const baseUrl = `http://127.0.0.1:${server.addr.port}/api/`
    const tokens: string[] = []
    const send = async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.set('Origin', env.BUILDER_PORTAL_ORIGIN)
      const response = await fetch(url, { ...init, headers })
      if (!url.includes('/auth/')) {
        assert(
          response.headers.get('cache-control') === 'no-store, no-transform',
        )
      }
      if (url.endsWith('/verify') && response.ok) {
        tokens.push((await response.clone().json()).token)
      }
      return response
    }
    const raw = async (
      path: string,
      token: string | null,
      method = 'GET',
      body?: string,
      extra: Record<string, string> = {},
    ) => {
      const response = await fetch(baseUrl + 'v1/dev/' + path, {
        method,
        headers: {
          Origin: env.BUILDER_PORTAL_ORIGIN,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...extra,
        },
        body,
      })
      assert(response.headers.get('cache-control') === 'no-store, no-transform')
      const data = await response.text()
      return { status: response.status, data, headers: response.headers }
    }
    const signin = async () => {
      const client = createBuilderClient({ baseUrl, fetch: send })
      const keys = await crypto.subtle.generateKey('Ed25519', true, [
        'sign',
        'verify',
      ])
      assert('publicKey' in keys)
      const wallet = base58(
        new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
      )
      const challenge = await client.challenge(wallet)
      const message = challenge.data.message
      const signature = base58(
        new Uint8Array(
          await crypto.subtle.sign(
            'Ed25519',
            keys.privateKey,
            new TextEncoder().encode(message),
          ),
        ),
      )
      await client.verify({ wallet, message, signature })
      return client
    }
    try {
      const a = await signin(), b = await signin()
      const created = await a.createGame({ name: 'Private draft' }, 'create')
      assert(created.status === 201 && created.etag)
      const { game, revision } = created.data
      assert(created.etag === `"revision:${revision.id}:1"`)
      const initial = await a.revision(game.id, revision.id)
      assert(initial.etag === created.etag)
      assert(
        revision.artifact === null && revision.predecessorRevisionId === null,
      )
      const retry = await a.createGame({ name: 'Private draft' }, 'create')
      assert(canonicalJSON(retry) === canonicalJSON(created))
      assert(
        (await a.games()).data.length === 1 &&
          (await b.games()).data.length === 0,
      )
      assert((await a.game(game.id)).data.game.id === game.id)
      assert((await a.revisions(game.id)).data.length === 1)
      assert(
        (await a.review(game.id, revision.id)).data.decisions.length === 0,
      )
      assert((await a.metadataOptions()).data.assets.length === 0)
      const path = `games/${game.id}/revisions/${revision.id}`
      for (
        const read of [
          `games/${game.id}`,
          `games/${game.id}/revisions`,
          path,
          path + '/review',
          path + '/artifact',
        ]
      ) {
        assert((await raw(read, tokens[1])).status === 403)
        assert((await raw(read, null)).status === 401)
        assert((await raw(read, 'wrong')).status === 401)
      }
      assert(
        (await raw(
          `games/${game.id}/revisions`,
          tokens[1],
          'POST',
          JSON.stringify({ baseRevisionId: revision.id }),
          { 'Idempotency-Key': 'foreign' },
        )).status === 403,
      )
      assert(
        (await raw(
          path,
          tokens[1],
          'PATCH',
          JSON.stringify({ metadata: revision.metadata }),
          { 'Idempotency-Key': 'foreign', 'If-Match': created.etag },
        )).status === 403,
      )
      assert(
        (await raw(
          `games/${game.id}/revisions`,
          tokens[0],
          'POST',
          JSON.stringify({ baseRevisionId: 'invalid' }),
          { 'Idempotency-Key': 'invalid' },
        )).status === 400,
      )
      const changed = {
        metadata: { ...revision.metadata, description: 'Saved' },
      }
      const headers = { 'Idempotency-Key': 'patch', 'If-Match': created.etag }
      const patch = await raw(
        path,
        tokens[0],
        'PATCH',
        JSON.stringify(changed),
        headers,
      )
      assert(
        patch.status === 200 &&
          patch.headers.get('etag') === `"revision:${revision.id}:2"`,
      )
      const replay = await raw(
        path,
        tokens[0],
        'PATCH',
        JSON.stringify(changed),
        headers,
      )
      assert(
        replay.status === patch.status &&
          replay.headers.get('etag') === patch.headers.get('etag') &&
          canonicalJSON(JSON.parse(replay.data)) ===
            canonicalJSON(JSON.parse(patch.data)),
      )
      assert(
        (await raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
          ...headers,
          'Idempotency-Key': 'stale',
        })).status === 409,
      )
      assert(
        (await raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
          'Idempotency-Key': 'missing',
        })).status === 409,
      )
      assert(
        (await raw('games', tokens[0], 'POST', '{"name":"changed"}', {
          'Idempotency-Key': 'create',
        })).status === 409,
      )
      const tag = (await a.revision(game.id, revision.id)).etag
      for (const invalid of [`W/${tag}`, '*', `${tag}, ${tag}`]) {
        assert(
          (await raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
            'Idempotency-Key': crypto.randomUUID(),
            'If-Match': invalid,
          })).status === 409,
        )
      }
      const race = await Promise.all(
        ['r1', 'r2'].map((key) =>
          raw(path, tokens[0], 'PATCH', JSON.stringify(changed), {
            'Idempotency-Key': key,
            'If-Match': tag,
          })
        ),
      )
      assert(
        race.filter((r) => r.status === 200).length === 1 &&
          race.filter((r) => r.status === 409).length === 1,
      )
      assert(
        (await raw('games', tokens[0], 'POST', ' '.repeat(65536) + '{}', {
          'Idempotency-Key': 'large',
        })).status === 413,
      )
      assert(
        (await raw('games', tokens[0], 'POST', '{"name":"ok","extra":true}', {
          'Idempotency-Key': 'extra',
        })).status === 400,
      )
      assert((await raw('games/not-a-uuid', tokens[0])).status === 400)
      assert(
        (await raw('games', tokens[0], 'OPTIONS', undefined, {
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers':
            'Authorization,Content-Type,Idempotency-Key,If-Match',
        })).status === 204,
      )
      assert(
        (await raw('games', tokens[0], 'OPTIONS', undefined, {
          'Access-Control-Request-Method': 'DELETE',
        })).status === 403,
      )
      assert(
        (await raw('games', tokens[0], 'GET', undefined, {
          Origin: 'https://evil.invalid',
        })).status === 403,
      )
      assert(
        patch.headers.get('cache-control') === 'no-store, no-transform' &&
          patch.headers.get('vary') === 'Origin',
      )
      // Persisted review fixture only, no upload/review-write endpoint is enabled.
      const decision = crypto.randomUUID()
      await sql.begin(async (tx) => {
        await tx`update azcade_builder.revisions set review_state='inReview',submitted_at=clock_timestamp(),version=version+1 where id=${revision.id}`
        await tx`insert into azcade_builder.review_decisions(id,revision_id,outcome,actor_builder_id) values(${decision},${revision.id},'requestChanges',${game.ownerId})`
        await tx`insert into azcade_builder.feedback(revision_id,decision_id,message) values(${revision.id},${decision},'Revise the description')`
        await tx`update azcade_builder.revisions set review_state='changesRequested',latest_decision_id=${decision},version=version+1 where id=${revision.id}`
      })
      const history = await a.review(game.id, revision.id)
      assert(
        history.data.decisions.length === 1 &&
          history.data.review.decisionId === decision &&
          history.data.review.feedback[0].message === 'Revise the description',
      )
      assert(!JSON.stringify(history.data).includes('actor_builder_id'))
      const next = await a.createRevision(game.id, {
        baseRevisionId: revision.id,
      }, 'next')
      assert(
        next.status === 201 &&
          next.data.predecessorRevisionId === revision.id &&
          next.data.artifact === null,
      )
      const nextRetry = await a.createRevision(game.id, {
        baseRevisionId: revision.id,
      }, 'next')
      assert(canonicalJSON(nextRetry) === canonicalJSON(next))
      assert((await a.revisions(game.id)).data.length === 2)
      const restarted = await createBuilderRuntime((k) => env[k], {
        localTest: true,
      })
      try {
        const response = await restarted.fetch(
          new Request(baseUrl + 'v1/dev/games', {
            headers: { Authorization: 'Bearer ' + tokens[0] },
          }),
        )
        assert(response.status === 200 && (await response.json()).length === 1)
      } finally {
        await restarted.close()
      }
      const ssd =
        (await a.createGame({ name: 'SSD fixture' }, 'ssd-fixture')).data
      const ssdPath = `games/${ssd.game.id}/revisions/${ssd.revision.id}`
      const operator = crypto.randomUUID()
      const prior = crypto.randomUUID()
      await sql`insert into azcade_builder.revisions
        (id,game_id,review_state,submitted_at,metadata,publication)
        values (${prior},${ssd.game.id},'inReview',clock_timestamp(),
          '{"name":"Prior fixture"}','{"name":"Prior live fixture"}')`
      await sql`update azcade_builder.games set published_revision_id=${prior} where id=${ssd.game.id}`
      const [intent] =
        await sql`select * from azcade_builder.allocate_ssd_intake(
        ${operator},'synthetic-ssd-intake',${ssd.game.ownerId},${ssd.game.id},${ssd.revision.id},1,
        gen_random_uuid(),gen_random_uuid(),1,gen_random_uuid(),134217728,${
          'a'.repeat(64)
        })`
      const beforeAttachment = await raw(ssdPath, tokens[0])
      assert(
        beforeAttachment.headers.get('etag') ===
          `"revision:${ssd.revision.id}:1"`,
      )
      assert(JSON.parse(beforeAttachment.data).artifact === null)
      assert((await raw(ssdPath + '/artifact', tokens[0])).status === 404)
      const denied = async (action: () => Promise<unknown>, code: string) => {
        try {
          await action()
        } catch (error) {
          assert((error as { code?: string }).code === code)
          return
        }
        throw new Error('Expected PostgreSQL rejection')
      }
      await denied(
        () =>
          sql.begin(async (tx) => {
            await tx`set local role service_role`
            await tx`select * from azcade_builder.attach_ssd_pending_artifact(${operator},${intent.intake_id})`
          }),
        '42501',
      )
      await denied(
        async () =>
          await sql`select * from azcade_builder.attach_ssd_pending_artifact(gen_random_uuid(),${intent.intake_id})`,
        '28000',
      )
      await denied(
        () =>
          sql.begin(async (tx) => {
            await tx`update azcade_builder.revisions set version=2 where id=${ssd.revision.id}`
            await tx`select * from azcade_builder.attach_ssd_pending_artifact(${operator},${intent.intake_id})`
          }),
        'P0001',
      )
      await denied(
        () =>
          sql.begin(async (tx) => {
            await tx`update azcade_builder.ssd_artifact_charges
            set closed_at=clock_timestamp(),final_charge=0 where id=${intent.intake_id}`
            await tx`select * from azcade_builder.attach_ssd_pending_artifact(${operator},${intent.intake_id})`
          }),
        'P0001',
      )
      const attach = async () =>
        (await sql`select * from azcade_builder.attach_ssd_pending_artifact(${operator},${intent.intake_id})`)[
          0
        ]
      const [attached, replayed] = await Promise.all([attach(), attach()])
      assert(canonicalJSON(attached) === canonicalJSON(replayed))
      assert(Number(attached.revision_version) === 2)
      const pending = await raw(ssdPath + '/artifact', tokens[0])
      assert(pending.status === 202 && pending.headers.get('etag') === null)
      const pendingDTO = {
        id: attached.artifact_id,
        byteLength: null,
        sha256: null,
        packageName: null,
        versionName: null,
        versionCode: null,
        signingCertificateSha256: null,
        validationStatus: 'pending',
        failure: null,
      }
      assert(
        canonicalJSON(JSON.parse(pending.data)) === canonicalJSON(pendingDTO),
      )
      const ssdRead = await raw(ssdPath, tokens[0])
      assert(ssdRead.headers.get('etag') === `"revision:${ssd.revision.id}:2"`)
      assert(
        canonicalJSON(JSON.parse(ssdRead.data).artifact) ===
          canonicalJSON(pendingDTO),
      )
      assert(
        canonicalJSON((await a.game(ssd.game.id)).data.revision.artifact) ===
          canonicalJSON(pendingDTO),
      )
      assert((await raw(ssdPath, tokens[1])).status === 403)
      assert((await raw(ssdPath + '/artifact', tokens[1])).status === 403)
      assert((await raw(ssdPath + '/artifact', null)).status === 401)
      const [storedSSD] =
        await sql`select g.published_revision_id,a.upload_id,j.transport,
        r.artifact_reference,c.staging_charge,c.final_charge,c.closed_at,
        (select count(*) from azcade_builder.artifact_jobs j2 where j2.artifact_id=a.id) as jobs
        from azcade_builder.artifacts a
        join azcade_builder.artifact_jobs j on j.artifact_id=a.id
        join azcade_builder.ssd_artifact_charges c on c.id=a.ssd_intent_id
        join azcade_builder.games g on g.id=a.game_id
        join azcade_builder.revisions r on r.id=a.revision_id where a.id=${attached.artifact_id}`
      assert(
        storedSSD.published_revision_id === prior &&
          storedSSD.upload_id === null,
      )
      assert(storedSSD.transport === 'ssd' && Number(storedSSD.jobs) === 1)
      assert(
        storedSSD.artifact_reference === attached.artifact_id &&
          storedSSD.closed_at === null,
      )
      assert(
        Number(storedSSD.staging_charge) === 134217728 &&
          Number(storedSSD.final_charge) === 134217728,
      )
      const worker = crypto.randomUUID(), workerDigest = 'f'.repeat(64)
      await sql`insert into azcade_builder.artifact_workers(id,credential_hash,scopes,expires_at)
        values (${worker},${workerDigest},array['validate'],clock_timestamp()+interval '1 hour')`
      await sql.begin(async (tx) => {
        await tx`set local role service_role`
        assert(
          (await tx`select * from azcade_builder.lease_artifact(${worker},${workerDigest})`)
            .length === 0,
        )
      })
      await sql`update azcade_builder.revisions set version=3 where id=${ssd.revision.id}`
      assert(canonicalJSON(await attach()) === canonicalJSON(attached))
      assert(
        (await raw(ssdPath, tokens[0])).headers.get('etag') ===
          `"revision:${ssd.revision.id}:3"`,
      )
      // Persist storage fixtures directly: this does not exercise upload or completion.
      const intake =
        (await a.createGame({ name: 'Artifact fixture' }, 'artifact')).data
      const artifactPath =
        `games/${intake.game.id}/revisions/${intake.revision.id}`
      assert((await raw(artifactPath + '/artifact', tokens[0])).status === 404)
      let version = 1
      for (
        const state of [
          'pending',
          'observed',
          'failed',
          'quarantined',
          'passed',
        ]
      ) {
        const uploadId = crypto.randomUUID(), artifactId = crypto.randomUUID()
        const observed = state === 'observed' || state === 'passed'
        const failed = state === 'failed' || state === 'quarantined'
        const passed = state === 'passed'
        await sql`insert into azcade_builder.artifact_uploads
          (id,owner_id,game_id,revision_id,cap_bytes,declared_bytes,declared_sha256,
           staging_key,final_key,expires_at,staging_charge,copy_charge)
          values (${uploadId},${intake.game.ownerId},${intake.game.id},${intake.revision.id},
          100,37,${'a'.repeat(64)},${'staging/' + uploadId},${
          'final/' + uploadId
        },
          clock_timestamp()+interval '1 hour',100,100)`
        await sql`insert into azcade_builder.artifacts
          (id,upload_id,game_id,revision_id,status,verified_bytes,verified_sha256,
           package_name,version_name,version_code,signing_certificate_sha256,failure_code,failure_message)
          values (${artifactId},${uploadId},${intake.game.id},${intake.revision.id},
          ${state === 'observed' ? 'pending' : state},${observed ? 100 : null},
          ${observed ? 'b'.repeat(64) : null},${
          passed ? 'invalid.example.fixture' : null
        },
          ${passed ? '1.0' : null},${passed ? 1 : null},${
          passed ? 'c'.repeat(64) : null
        },
          ${failed ? 'apk' : null},${
          failed ? 'APK format validation failed.' : null
        })`
        await sql`update azcade_builder.revisions set artifact_reference=${artifactId},version=version+1
          where id=${intake.revision.id}`
        version++
        const poll = await raw(
          artifactPath + '/artifact',
          tokens[0],
          'GET',
          undefined,
          { 'If-Match': 'irrelevant' },
        )
        assert(
          poll.status ===
            (state === 'pending' || state === 'observed' ? 202 : 200),
        )
        assert(poll.headers.get('etag') === null)
        assert(
          poll.headers.get('access-control-allow-origin') ===
            env.BUILDER_PORTAL_ORIGIN,
        )
        const projected = JSON.parse(poll.data)
        assert(
          projected.id === artifactId &&
            projected.byteLength === (observed ? 100 : null),
        )
        assert(projected.sha256 === (observed ? 'b'.repeat(64) : null))
        assert(
          projected.validationStatus ===
            (failed ? 'failed' : passed ? 'passed' : 'pending'),
        )
        assert(
          canonicalJSON(projected.failure) === canonicalJSON(
            failed
              ? { code: 'apk', message: 'APK format validation failed.' }
              : null,
          ),
        )
        assert(
          Object.keys(projected).sort().join(',') ===
            'byteLength,failure,id,packageName,sha256,signingCertificateSha256,validationStatus,versionCode,versionName',
        )
        const read = await raw(artifactPath, tokens[0])
        assert(
          read.headers.get('etag') ===
            `"revision:${intake.revision.id}:${version}"`,
        )
        assert(
          canonicalJSON(JSON.parse(read.data).artifact) ===
            canonicalJSON(projected),
        )
        assert(
          canonicalJSON(
            (await a.game(intake.game.id)).data.revision.artifact,
          ) === canonicalJSON(projected),
        )
        assert(
          canonicalJSON(
            (await a.revisions(intake.game.id)).data[0].artifact,
          ) === canonicalJSON(projected),
        )
        assert(
          (await raw(artifactPath + '/artifact', tokens[1])).status === 403,
        )
        const [unchanged] =
          await sql`select version from azcade_builder.revisions where id=${intake.revision.id}`
        assert(Number(unchanged.version) === version)
      }
      // Simulate legacy/corrupt persisted passed identity, bypassing only fixture guards.
      await sql`alter table azcade_builder.artifacts drop constraint artifact_complete_passed_identity`
      await sql`alter table azcade_builder.artifacts disable trigger guard_artifacts`
      await sql`update azcade_builder.artifacts set package_name=null where id=(
        select artifact_reference from azcade_builder.revisions where id=${intake.revision.id})`
      await sql`alter table azcade_builder.artifacts enable trigger guard_artifacts`
      assert((await raw(artifactPath + '/artifact', tokens[0])).status === 500)
      assert((await raw(artifactPath, tokens[0])).status === 500)
      assert((await raw(`games/${intake.game.id}`, tokens[0])).status === 500)
      assert(
        (await raw(`games/${intake.game.id}/revisions`, tokens[0])).status ===
          500,
      )
      // An attached reference must resolve to this exact game and revision.
      await sql`update azcade_builder.revisions set artifact_reference=${crypto.randomUUID()},version=version+1 where id=${intake.revision.id}`
      assert((await raw(artifactPath + '/artifact', tokens[0])).status === 500)
      const walletDraft = (await a.createGame(
        { name: 'Wallet submit fixture' },
        'wallet-submit-create',
      )).data
      const wg = walletDraft.game.id,
        wr = walletDraft.revision.id,
        ownerId = walletDraft.game.ownerId
      for (const kind of ['icon', 'keyArt', 'screenshot']) {
        await sql`insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at) values(${ownerId},${kind},${`https://example.invalid/wallet-${kind}.png`},'synthetic:410',clock_timestamp())`
      }
      const listing = {
        ...walletDraft.revision.metadata,
        description: 'Synthetic wallet listing',
        category: 'puzzle',
        themeKey: 'cometCourier',
        icon: { kind: 'url', url: 'https://example.invalid/wallet-icon.png' },
        keyArt: {
          kind: 'url',
          url: 'https://example.invalid/wallet-keyArt.png',
        },
        screenshots: [{
          kind: 'url',
          url: 'https://example.invalid/wallet-screenshot.png',
        }],
      }
      await a.mutate('patch', {
        upload: null,
        game: wg,
        revision: wr,
        body: { metadata: listing },
        etag: `"revision:${wr}:1"`,
        idempotencyKey: 'wallet-submit-listing',
      })
      const digest = 'b'.repeat(64),
        objectKey = `apks/${wg}/${wr}/${digest}.apk`
      const [stored] =
        await sql`select * from azcade_builder.create_r2_upload(${ownerId},${wg},${wr},${objectKey},32,${digest})`
      await sql`select * from azcade_builder.confirm_r2_upload(${ownerId},${stored.id})`
      const walletTag = (await a.revision(wg, wr)).etag
      const walletSubmission = await a.mutate('submit', {
        upload: null,
        body: null,
        game: wg,
        revision: wr,
        etag: walletTag,
        idempotencyKey: 'wallet-submit-command',
      })
      assert(
        walletSubmission.status === 200 &&
          walletSubmission.data.review.state === 'inReview',
      )
      assert((await a.game(wg)).data.game.draftRevisionId === null)
      assert(
        (await raw(
          `games/${wg}/submit`,
          tokens[1],
          'POST',
          JSON.stringify({ revisionId: wr }),
          { 'If-Match': walletTag, 'Idempotency-Key': 'wallet-foreign' },
        )).status === 403,
      )
      const [reviewer] =
        await sql`insert into azcade_admin.identities(wallet,active) values(${
          '6'.repeat(32)
        },true) returning id`
      await sql`insert into azcade_admin.roles(admin_id,role) values(${reviewer.id},'Reviewer')`
      await sql`select * from azcade_admin.approve_and_publish_revision(${reviewer.id},${wg},${wr})`
      const successor =
        (await a.createRevision(wg, { baseRevisionId: wr }, 'wallet-next')).data
      const nextDigest = 'c'.repeat(64),
        nextKey = `apks/${wg}/${successor.id}/${nextDigest}.apk`
      const [nextBytes] =
        await sql`select * from azcade_builder.create_r2_upload(${ownerId},${wg},${successor.id},${nextKey},32,${nextDigest})`
      await sql`select * from azcade_builder.confirm_r2_upload(${ownerId},${nextBytes.id})`
      const nextTag = (await a.revision(wg, successor.id)).etag
      assert(
        (await a.mutate('submit', {
          game: wg,
          revision: successor.id,
          upload: null,
          body: null,
          etag: nextTag,
          idempotencyKey: 'wallet-next-submit',
        })).status === 200,
      )
      assert((await a.game(wg)).data.game.publishedRevisionId === wr)
      const [stillLive] =
        await sql`select * from azcade_builder.list_published_catalog() where published_revision_id=${wr}`
      assert(stillLive.artifact_id === stored.id)
      await a.logout()
      assert((await raw('games', tokens[0])).status === 401)
      assert((await raw(artifactPath + '/artifact', tokens[0])).status === 401)
      // CRUD does not consume the ten-operation SIWS limiter (4 sign-in calls + logout).
      assert((await b.games()).status === 200)
      await sql`alter table azcade_builder.revisions rename column latest_decision_id to unavailable_decision`
      const unavailable = await createBuilderRuntime((k) => env[k], {
        localTest: true,
      })
      try {
        const drafts = await unavailable.fetch(
          new Request(baseUrl + 'v1/dev/games', {
            headers: { Authorization: 'Bearer ' + tokens[1] },
          }),
        )
        assert(drafts.status === 503)
        await drafts.text()
        const auth = await unavailable.fetch(
          new Request(baseUrl + 'v1/dev/auth/challenge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              wallet: base58(crypto.getRandomValues(new Uint8Array(32))),
            }),
          }),
          { remoteAddr: { transport: 'tcp', hostname: '127.0.0.1' } },
        )
        assert(auth.status === 200)
        await auth.text()
      } finally {
        await unavailable.close()
        await sql`alter table azcade_builder.revisions rename column unavailable_decision to latest_decision_id`
      }
    } finally {
      await server.shutdown()
      await runtime.close()
      await sql.end()
    }
  },
})
