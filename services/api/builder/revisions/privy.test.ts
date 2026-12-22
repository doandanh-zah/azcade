import postgres from 'postgres'
import { canonicalJSON } from './model.ts'
import { createBuilderRuntime } from '../auth/bootstrap.ts'
import {
  createRevisionRepository,
  type PrivyRevisionActor,
} from './postgres.ts'

const connection = Deno.env.get('AZCADE_TEST_DATABASE_URL')
function assert(value: unknown): asserts value {
  if (!value) throw new Error('Assertion failed')
}
Deno.test({
  name: 'Privy-only Builder CRUD verifies identity, expiry, ownership and CORS',
  ignore: !connection,
  async fn() {
    assert(connection && new URL(connection).hostname === '127.0.0.1')
    const sql = postgres(connection, { max: 1, prepare: false, onnotice() {} })
    await sql.unsafe(
      'do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;',
    )
    await sql`drop schema if exists azcade_builder cascade`
    const migrations = []
    for await (const file of Deno.readDir('supabase/migrations')) {
      if (file.name.endsWith('.sql')) migrations.push(file.name)
    }
    for (const name of migrations.sort()) {
      await sql.unsafe(await Deno.readTextFile(`supabase/migrations/${name}`))
    }
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify'],
    ) as CryptoKeyPair
    const encode = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll(
        '/',
        '_',
      ).replace(/=+$/, '')
    const appId = 'syntheticPrivyApp399'
    const origin = 'https://builder.example.invalid'
    const publicKey = btoa(
      String.fromCharCode(
        ...new Uint8Array(
          await crypto.subtle.exportKey('spki', pair.publicKey),
        ),
      ),
    )
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      AZCADE_ENV: 'dev',
      BUILDER_AUTH_ENABLED: 'false',
      BUILDER_DATABASE_URL: connection,
      BUILDER_PORTAL_ORIGIN: origin,
      PRIVY_APP_ID: appId,
      PRIVY_VERIFICATION_KEY:
        `-----BEGIN PUBLIC KEY-----\n${publicKey}\n-----END PUBLIC KEY-----`,
    }
    const token = async (sub: string, claims: Record<string, unknown> = {}) => {
      const now = Math.floor(Date.now() / 1000)
      const encoder = new TextEncoder()
      const unsigned = `${
        encode(encoder.encode(JSON.stringify({ alg: 'ES256', typ: 'JWT' })))
      }.${
        encode(
          encoder.encode(
            JSON.stringify({
              iss: 'privy.io',
              aud: appId,
              sub,
              iat: now - 1,
              exp: now + 600,
              ...claims,
            }),
          ),
        )
      }`
      return `${unsigned}.${
        encode(
          new Uint8Array(
            await crypto.subtle.sign(
              { name: 'ECDSA', hash: 'SHA-256' },
              pair.privateKey,
              encoder.encode(unsigned),
            ),
          ),
        )
      }`
    }
    const runtime = await createBuilderRuntime((key) => env[key], {
      localTest: true,
    })
    const repository = createRevisionRepository(connection, {
      localTest: true,
    })
    try {
      const firstSubject = 'did:privy:syntheticUser399A'
      const first = await token(firstSubject)
      const second = await token('did:privy:syntheticUser399B')
      const request = (
        path: string,
        bearer: string,
        method = 'GET',
        body?: unknown,
        extra: Record<string, string> = {},
      ) =>
        runtime.fetch(
          new Request(`http://localhost/api/v1/dev/${path}`, {
            method,
            headers: {
              Origin: origin,
              Authorization: `Bearer ${bearer}`,
              'Content-Type': 'application/json',
              ...extra,
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        )
      assert((await request('games', first)).status === 200)
      assert((await request('metadata-options', first)).status === 200)
      const created = await request('games', first, 'POST', {
        name: 'QA Privy ownership',
      }, { 'Idempotency-Key': 'privy-create-399' })
      assert(created.status === 201)
      const data = await created.json()
      assert((await request(`games/${data.game.id}`, first)).status === 200)
      assert((await request(`games/${data.game.id}`, second)).status === 403)
      assert((await (await request('games', second)).json()).length === 0)
      const revisionPath = `games/${data.game.id}/revisions/${data.revision.id}`
      const getRevision = await request(revisionPath, first)
      const metadata = { ...data.revision.metadata, name: 'QA updated' }
      const changed = await request(
        revisionPath,
        first,
        'PATCH',
        { metadata },
        {
          'If-Match': getRevision.headers.get('ETag')!,
          'Idempotency-Key': 'privy-patch-399',
        },
      )
      assert(changed.status === 200)
      assert(
        (await request(revisionPath, second, 'PATCH', { metadata }, {
          'If-Match': changed.headers.get('ETag')!,
          'Idempotency-Key': 'other-patch-399',
        })).status === 403,
      )
      assert(data.revision.r2Artifact === null)
      const digest = 'a'.repeat(64)
      const key = `apks/${data.game.id}/${data.revision.id}/${digest}.apk`
      const [upload] = await sql`select * from azcade_builder.create_r2_upload(
        ${data.game.ownerId},${data.game.id},${data.revision.id},${key},32,${digest})`
      await sql`select * from azcade_builder.confirm_r2_upload(${data.game.ownerId},${upload.id})`
      const projected = await request(revisionPath, first)
      const current = await projected.json()
      assert(
        current.r2Artifact.id === upload.id &&
          current.r2Artifact.status === 'uploaded',
      )
      assert(
        current.r2Artifact.sha256 === digest &&
          current.r2Artifact.byteLength === 32,
      )
      assert(current.artifact === null && current.version === 3)
      assert(projected.headers.get('ETag') !== changed.headers.get('ETag'))
      await sql`select * from azcade_builder.confirm_r2_upload(${data.game.ownerId},${upload.id})`
      assert(
        (await request(revisionPath, first)).headers.get('ETag') ===
          projected.headers.get('ETag'),
      )
      const list =
        await (await request(`games/${data.game.id}/revisions`, first)).json()
      assert(list[0].r2Artifact.id === upload.id)
      for (
        const invalid of [
          'malformed',
          await token(firstSubject, { aud: 'azcade-player' }),
          await token(firstSubject, { aud: 'azcade-admin' }),
          await token(firstSubject, { exp: 1 }),
          await token(firstSubject, { iss: 'not-privy' }),
        ]
      ) {
        assert((await request('games', invalid)).status === 401)
        assert(
          (await request(`games/${data.game.id}/submit`, invalid, 'POST', {
            revisionId: data.revision.id,
          }, {
            'If-Match': projected.headers.get('ETag')!,
            'Idempotency-Key': 'invalid-auth',
          }))
            .status === 401,
        )
      }
      assert(
        (await request('games', first, 'GET', undefined, {
          Origin: 'https://wrong.example.invalid',
        })).status === 403,
      )
      const submission = await (await request('games', first, 'POST', {
        name: 'Submission fixture',
      }, { 'Idempotency-Key': 'submit-fixture-create' })).json()
      const gameId = submission.game.id, revisionId = submission.revision.id
      const submitPath = `games/${gameId}/submit`
      const headers = (tag: string, key = 'submit-fixture') => ({
        'If-Match': tag,
        'Idempotency-Key': key,
      })
      const body = { revisionId }
      const initialTag = `"revision:${revisionId}:1"`
      assert(
        (await request(submitPath, first, 'POST', body, headers(initialTag)))
          .status === 400,
      )
      for (const kind of ['icon', 'keyArt', 'screenshot']) {
        await sql`insert into azcade_builder.approved_assets(owner_id,kind,url,approval_reference,approved_at) values(${data.game.ownerId},${kind},${`https://example.invalid/submit-${kind}.png`},'synthetic:410',clock_timestamp())`
      }
      const complete = {
        ...submission.revision.metadata,
        description: 'Synthetic complete listing',
        category: 'puzzle',
        themeKey: 'cometCourier',
        icon: { kind: 'url', url: 'https://example.invalid/submit-icon.png' },
        keyArt: {
          kind: 'url',
          url: 'https://example.invalid/submit-keyArt.png',
        },
        screenshots: [{
          kind: 'url',
          url: 'https://example.invalid/submit-screenshot.png',
        }],
      }
      const saved = await request(
        `games/${gameId}/revisions/${revisionId}`,
        first,
        'PATCH',
        { metadata: complete },
        headers(initialTag, 'complete-listing'),
      )
      assert(saved.status === 200)
      const beforeUploadTag = saved.headers.get('ETag')!
      assert(
        (await request(
          submitPath,
          first,
          'POST',
          body,
          headers(beforeUploadTag),
        )).status === 409,
      )
      const sha = 'b'.repeat(64),
        objectKey = `apks/${gameId}/${revisionId}/${sha}.apk`
      const [bytes] =
        await sql`select * from azcade_builder.create_r2_upload(${data.game.ownerId},${gameId},${revisionId},${objectKey},32,${sha})`
      await sql`select * from azcade_builder.confirm_r2_upload(${data.game.ownerId},${bytes.id})`
      const ready = await request(
        `games/${gameId}/revisions/${revisionId}`,
        first,
      )
      let tag = ready.headers.get('ETag')!
      assert(
        (await request(
          submitPath,
          first,
          'POST',
          body,
          headers(beforeUploadTag),
        )).status === 409,
      )
      for (const invalidTag of [undefined, '*', `W/${tag}`, `${tag}, ${tag}`]) {
        assert(
          (await request(submitPath, first, 'POST', body, {
            'Idempotency-Key': crypto.randomUUID(),
            ...(invalidTag === undefined ? {} : { 'If-Match': invalidTag }),
          })).status === 409,
        )
      }
      assert(
        (await request(submitPath, first, 'POST', body, { 'If-Match': tag }))
          .status === 400,
      )
      for (
        const wrong of [{}, { revisionId, extra: true }, {
          revisionId: 'wrong',
        }]
      ) {
        assert(
          (await request(submitPath, first, 'POST', wrong, headers(tag)))
            .status === 400,
        )
      }
      assert(
        (await request(submitPath, second, 'POST', body, headers(tag)))
          .status === 403,
      )
      await sql`update azcade_builder.approved_assets set revoked_at=clock_timestamp() where url='https://example.invalid/submit-icon.png'`
      assert(
        (await request(submitPath, first, 'POST', body, headers(tag)))
          .status === 400,
      )
      await sql`update azcade_builder.approved_assets set revoked_at=null where url='https://example.invalid/submit-icon.png'`
      const lateSha = 'c'.repeat(64),
        lateKey = `apks/${gameId}/${revisionId}/${lateSha}.apk`
      const [late] =
        await sql`select * from azcade_builder.create_r2_upload(${data.game.ownerId},${gameId},${revisionId},${lateKey},32,${lateSha})`
      const racingSql = postgres(connection, {
        max: 1,
        prepare: false,
        onnotice() {},
      })
      let raceSubmit: Response
      try {
        const race = await Promise.allSettled([
          request(submitPath, first, 'POST', body, headers(tag)),
          racingSql`select * from azcade_builder.confirm_r2_upload(${data.game.ownerId},${late.id})`,
        ])
        assert(race[0].status === 'fulfilled')
        raceSubmit = race[0].value
        if (raceSubmit.status === 200) assert(race[1].status === 'rejected')
        else {
          assert(raceSubmit.status === 409 && race[1].status === 'fulfilled')
          tag =
            (await request(`games/${gameId}/revisions/${revisionId}`, first))
              .headers.get('ETag')!
        }
      } finally {
        await racingSql.end()
      }
      const expectedTag = raceSubmit.status === 200
        ? raceSubmit.headers.get('ETag')
        : `"revision:${revisionId}:${
          Number(tag.split(':').at(-1)!.replace('"', '')) + 1
        }"`
      const submitted = await Promise.all([
        request(submitPath, first, 'POST', body, headers(tag)),
        request(submitPath, first, 'POST', body, headers(tag)),
      ])
      assert(submitted.every((r) => r.status === 200))
      const results = await Promise.all(submitted.map((r) => r.json()))
      assert(canonicalJSON(results[0]) === canonicalJSON(results[1]))
      assert(
        results[0].review.state === 'inReview' &&
          results[0].revisionId === revisionId,
      )
      assert(submitted[0].headers.get('ETag') === expectedTag)
      assert(
        (await request(submitPath, first, 'POST', {
          revisionId: crypto.randomUUID(),
        }, headers(tag))).status === 409,
      )
      const afterSubmit =
        await (await request(`games/${gameId}/revisions/${revisionId}`, first))
          .json()
      assert(
        [bytes.id, late.id].includes(afterSubmit.r2Artifact.id) &&
          afterSubmit.artifact === null && afterSubmit.submittedAt !== null,
      )
      assert(
        (await request(
          `games/${gameId}/revisions/${revisionId}`,
          first,
          'PATCH',
          { metadata: complete },
          headers(submitted[0].headers.get('ETag')!, 'immutable'),
        )).status === 409,
      )
      const [audit] =
        await sql`select count(*)::int as count from azcade_builder.game_audit where game_id=${gameId} and action='submitRevision'`
      assert(audit.count === 1)
      const actor: PrivyRevisionActor = {
        authMethod: 'privy',
        builderId: data.game.ownerId,
        privyUserId: firstSubject,
        expiresAt: Math.floor(Date.now() / 1000) + 600,
      }
      for (
        const invalid of [{ ...actor, builderId: crypto.randomUUID() }, {
          ...actor,
          expiresAt: 1,
        }]
      ) {
        try {
          await repository.listGames(invalid)
          throw new Error('accepted invalid binding')
        } catch (error) {
          assert(
            error instanceof Error && 'code' in error &&
              error.code === 'UNAUTHORIZED',
          )
        }
      }
      const [sessions] =
        await sql`select count(*)::int as count from azcade_builder.sessions`
      assert(sessions.count === 0)
    } finally {
      await runtime.close()
      await repository.close()
      await sql.end()
    }
  },
})
