import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuilderClient, MAX_R2_APK_BYTES } from './builder-client.mjs';
const session = { token: 'synthetic-token', expiresAt: '2030-01-01T00:00:00Z', builder: { id: 'fixture', wallet: 'synthetic-wallet' } };
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ETag: '"revision-2"' } });
function fixture() {
  const calls = [];
  let handler = () => reply(session);
  let time = 0;
  const client = createBuilderClient({ baseUrl: 'https://example.invalid/api/', now: () => time, fetch: async (...args) => { calls.push(args); return handler(...args); } });
  return { client, calls, set: (fn) => { handler = fn; }, expire: () => { time = Date.parse('2031-01-01'); } };
}
test('explicit safe configuration, no implicit network and no session sharing', async () => {
  for (const baseUrl of ['http://example.invalid', 'https://user:pass@example.invalid', 'https://example.invalid/?token=x', 'file:///x']) {
    assert.throws(() => createBuilderClient({ baseUrl, fetch() {} }));
  }
  const a = fixture(); const b = fixture();
  assert.equal(a.calls.length, 0);
  await a.client.verify({ signature: 'synthetic-proof' });
  assert.equal(a.client.signedIn(), true);
  await assert.rejects(b.client.games(), { kind: 'signed-out' });
  a.expire();
  await assert.rejects(a.client.games(), { kind: 'signed-out' });
});
test('credentials stay on fixed dev routes, with redirects and browser cookies disabled', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => reply([]));
  await f.client.game('https://host.invalid/a?x=1');
  const [url, options] = f.calls.at(-1);
  assert.equal(new URL(url).origin, 'https://example.invalid');
  assert.match(url, /\/api\/v1\/dev\/games\/https%3A/);
  assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
  assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
  assert.throws(() => f.client.game('..'));
  assert.throws(() => f.client.game('.'));
  await f.client.challenge('synthetic-wallet');
  assert.equal(f.calls.at(-1)[1].headers.Authorization, undefined);
});
test('pending response and ETag survive; conflicts preserve exact error envelope without retry', async () => {
  const f = fixture(); await f.client.verify({});
  const args = { game: 'game', revision: 'rev', body: {}, idempotencyKey: 'operation', etag: '"rev-1"' };
  assert.throws(() => f.client.mutate('patch', { ...args, etag: 'W/"weak"' }));
  f.set(() => reply({ status: 'pending' }, 202));
  const result = await f.client.mutate('finalizeUpload', { ...args, upload: 'upload' });
  assert.equal(result.status, 202); assert.equal(result.etag, '"revision-2"');
  assert.equal(f.calls.at(-1)[1].headers['If-Match'], '"rev-1"');
  assert.equal(f.calls.at(-1)[1].headers['Idempotency-Key'], 'operation');
  const conflict = { error: { code: 'CONFLICT', message: 'Stale revision' } };
  f.set(() => reply(conflict, 409));
  const before = f.calls.length;
  await assert.rejects(f.client.mutate('patch', args), (error) => error.status === 409 && error.payload.error.code === 'CONFLICT');
  assert.equal(f.calls.length, before + 1);
});
test('transport uncertainty does not retry and logout failure clears credentials', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => { throw new Error('network'); });
  await assert.rejects(f.client.games(), { kind: 'uncertain' });
  await assert.rejects(f.client.logout(), { kind: 'uncertain' });
  assert.equal(f.client.signedIn(), false);
});
test('401 invalidates only current session; stale response cannot resurrect logged-out state', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => reply({ error: { code: 'UNAUTHORIZED' } }, 401));
  await assert.rejects(f.client.games(), { status: 401 });
  assert.equal(f.client.signedIn(), false);
  let resolve;
  f.set(() => new Promise((done) => { resolve = done; }));
  const pending = f.client.verify({});
  await f.client.logout();
  resolve(reply(session));
  await assert.rejects(pending, { kind: 'session-changed' });
  assert.equal(f.client.signedIn(), false);
});
test('late authorized reads cannot return stale data after logout or replace a newer session', async () => {
  const f = fixture(); await f.client.verify({});
  let resolve;
  f.set(() => new Promise((done) => { resolve = done; }));
  const old = f.client.games();
  f.set(() => reply(session));
  await f.client.verify({});
  resolve(reply({ error: { code: 'UNAUTHORIZED' } }, 401));
  await assert.rejects(old, { kind: 'session-changed' });
  assert.equal(f.client.signedIn(), true);
});
test('logout returns definitive failure while keeping local credentials cleared', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => reply({ error: { code: 'SERVER_ERROR' } }, 500));
  await assert.rejects(f.client.logout(), { status: 500, kind: 'server' });
  assert.equal(f.client.signedIn(), false);
});
test('malformed 401 body still clears credentials and preserves known HTTP failure', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => new Response('<html>Unauthorized</html>', { status: 401 }));
  await assert.rejects(f.client.games(), { kind: 'server', status: 401 });
  assert.equal(f.client.signedIn(), false);
});
test('creation uses explicit retained keys, exact bodies and no revision precondition', async () => {
  const f = fixture(); await f.client.verify({});
  const created = { game: { id: 'opaque-game' }, revision: { id: 'draft-1', predecessorRevisionId: null } };
  f.set(() => reply(created, 201));
  for (const key of [undefined, '', ' ', 'bad\r\nkey']) {
    assert.throws(() => f.client.createGame({ name: 'MOCK title' }, key));
    assert.throws(() => f.client.createRevision('game', { baseRevisionId: 'base' }, key));
  }
  const before = f.calls.length;
  for (let retry = 0; retry < 2; retry++) {
    const result = await f.client.createGame({ name: 'MOCK title', ownerId: 'ignored' }, 'create-1');
    assert.equal(result.status, 201); assert.deepEqual(result.data, created);
    assert.equal(result.etag, '"revision-2"');
  }
  assert.equal(f.calls.length, before + 2);
  assert.deepEqual(f.calls.at(-1), f.calls.at(-2));
  f.set(() => reply({ id: 'next', predecessorRevisionId: 'base' }, 201));
  await f.client.createRevision('game/with?query', { baseRevisionId: 'base', publication: 'ignored' }, 'revision-1');
  const [url, options] = f.calls.at(-1);
  assert.equal(url, 'https://example.invalid/api/v1/dev/games/game%2Fwith%3Fquery/revisions');
  assert.equal(options.method, 'POST');
  assert.deepEqual(JSON.parse(options.body), { baseRevisionId: 'base' });
  assert.equal(options.headers['Idempotency-Key'], 'revision-1');
  for (const [, call] of f.calls.slice(before)) {
    assert.equal(call.headers['If-Match'], undefined);
    assert.equal(call.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(call.redirect, 'error'); assert.equal(call.credentials, 'omit');
  }
  assert.deepEqual(JSON.parse(f.calls[before][1].body), { name: 'MOCK title' });
  assert.throws(() => f.client.createRevision('game', { baseRevisionId: '..' }, 'revision-2'));
});
test('uncertain creation makes one POST and explicit retries retain caller identity', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => { throw new Error('connection lost after sending'); });
  const before = f.calls.length;
  await assert.rejects(f.client.createGame({ name: 'MOCK title' }, 'uncertain-1'), { kind: 'uncertain' });
  assert.equal(f.calls.length, before + 1);
  const uncertain = f.calls.at(-1);
  f.set(() => reply({ game: { id: 'same-game' }, revision: { id: 'same-revision', predecessorRevisionId: null } }, 201));
  await f.client.createGame({ name: 'MOCK title' }, 'uncertain-1');
  assert.deepEqual(f.calls.at(-1), uncertain);
  f.set(() => reply({ error: { code: 'CONFLICT' } }, 409));
  await assert.rejects(f.client.createRevision('same-game', { baseRevisionId: 'same-revision' }, 'conflict-1'), { kind: 'server', status: 409 });
});
test('owned artifact and review reads preserve absent, pending and feedback responses', async () => {
  const f = fixture(); await f.client.verify({});
  f.set(() => reply({ error: { code: 'NOT_FOUND' } }, 404));
  await assert.rejects(f.client.artifact('game', 'revision'), { status: 404 });
  assert.equal(f.calls.at(-1)[0], 'https://example.invalid/api/v1/dev/games/game/revisions/revision/artifact');
  const artifact = { id: 'artifact', byteLength: 10, sha256: null, packageName: null, versionName: null, versionCode: null, signingCertificateSha256: null, validationStatus: 'pending', failure: null };
  f.set(() => reply(artifact, 202));
  const pending = await f.client.artifact('game', 'revision');
  assert.equal(pending.status, 202); assert.equal(pending.data.validationStatus, 'pending');
  assert.deepEqual(pending.data, artifact);
  artifact.validationStatus = 'failed'; artifact.failure = { code: 'INVALID_APK', message: 'Synthetic failure' };
  f.set(() => reply(artifact));
  assert.deepEqual((await f.client.artifact('game', 'revision')).data, artifact);
  Object.assign(artifact, { sha256: '0'.repeat(64), packageName: 'invalid.example.synthetic', versionName: '1.0', versionCode: 1, signingCertificateSha256: '0'.repeat(64), validationStatus: 'passed', failure: null });
  f.set(() => reply(artifact));
  assert.deepEqual((await f.client.artifact('game', 'revision')).data, artifact);
  const notes = [{ id: 'note', message: '<synthetic feedback>', revisionId: 'revision', createdAt: '2026-01-01T00:00:00Z' }];
  const feedback = { review: { state: 'changesRequested', feedback: notes, decisionId: 'decision' }, decisions: [{ id: 'decision', revisionId: 'revision', outcome: 'requestChanges', feedback: notes, createdAt: '2026-01-01T00:00:00Z' }] };
  f.set(() => reply(feedback));
  assert.deepEqual((await f.client.review('game', 'revision')).data, feedback);
  assert.equal(f.calls.at(-1)[0], 'https://example.invalid/api/v1/dev/games/game/revisions/revision/review');
  assert.equal(f.calls.at(-1)[1].method, 'GET');
  assert.equal(f.calls.at(-1)[1].headers['Idempotency-Key'], undefined);
  assert.throws(() => f.client.review('game', '..'));
  f.set(() => reply({ error: { code: 'UNAUTHORIZED' } }, 401));
  await assert.rejects(f.client.artifact('game', 'revision'), { status: 401 });
  assert.equal(f.client.signedIn(), false);
});
test('intake keys enforce ASCII token boundaries before any request', async () => {
  const f = fixture(); await f.client.verify({});
  const before = f.calls.length;
  for (const key of ['', 'a'.repeat(129), 'a b', 'é', 'a\r\nb', 'a\n', 'a/b']) {
    assert.throws(() => f.client.createGame({ name: 'Synthetic' }, key));
    assert.throws(() => f.client.createRevision('game', { baseRevisionId: 'revision' }, key));
    assert.throws(() => f.client.mutate('patch', { game: 'game', revision: 'revision', body: {}, etag: '"opaque"', idempotencyKey: key }));
  }
  assert.equal(f.calls.length, before);
  f.set(() => reply({}));
  for (const key of ['a', 'A_0.~-' + 'x'.repeat(122)]) {
    await f.client.createGame({ name: 'Synthetic' }, key);
    assert.equal(f.calls.at(-1)[1].headers['Idempotency-Key'], key);
  }
});
test('metadata options preserve owner-filtered registry data without defaults or write headers', async () => {
  const f = fixture();
  await assert.rejects(f.client.metadataOptions(), { kind: 'signed-out' });
  assert.equal(f.calls.length, 0);
  await f.client.verify({});
  for (const assets of [[], [{ id: 'asset', kind: 'icon', url: 'https://example.invalid/icon.png' }]]) {
    const data = { categories: [{ id: 'action', name: 'Action' }], themeKeys: ['cometCourier'], assets };
    f.set(() => reply(data));
    assert.deepEqual((await f.client.metadataOptions()).data, data);
    const [url, options] = f.calls.at(-1);
    assert.equal(url, 'https://example.invalid/api/v1/dev/metadata-options');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(options.headers['If-Match'], undefined);
    assert.equal(options.headers['Idempotency-Key'], undefined);
    assert.equal(options.body, undefined);
  }
});
test('Retry-After and opaque ETags survive pending and error responses without retries', async () => {
  const f = fixture(); await f.client.verify({});
  for (const [status, delay] of [[202, '2'], [429, 'Wed, 01 Jan 2031 00:00:00 GMT'], [503, '17']]) {
    f.set(() => new Response(JSON.stringify({ status: 'pending' }), { status, headers: { 'Retry-After': delay, ETag: '"publication:00000000-0000-0000-0000-000000000001:7"' } }));
    const before = f.calls.length;
    if (status === 202) {
      const result = await f.client.artifact('game', 'revision');
      assert.equal(result.retryAfter, delay);
      assert.equal(result.etag, '"publication:00000000-0000-0000-0000-000000000001:7"');
    } else await assert.rejects(f.client.artifact('game', 'revision'), error => error.status === status && error.retryAfter === delay);
    assert.equal(f.calls.length, before + 1);
  }
  f.set(() => new Response('unavailable', { status: 503, headers: { 'Retry-After': '9' } }));
  await assert.rejects(f.client.metadataOptions(), { status: 503, retryAfter: '9' });
  f.set(() => reply({}));
  assert.equal((await f.client.revision('game', 'revision')).retryAfter, null);
});
test('Privy JWT bearer token injects directly without exchange and preserves 401/403/503 envelopes', async () => {
  const f = fixture();
  for (const bad of ['', '   ', 'bad token', 'a\nb', null, undefined]) {
    assert.throws(() => f.client.setSessionToken(bad));
  }
  assert.throws(() => f.client.setSessionToken('privy.jwt.token', { expiresAt: '1969-12-31T23:59:59Z' }), { kind: 'invalid-session' });
  const meta = f.client.setSessionToken('privy.jwt.token');
  assert.equal(meta.expiresAt, null);
  assert.equal(f.client.signedIn(), true);
  assert.equal(f.calls.length, 0);

  f.set(() => reply({ error: { code: 'FORBIDDEN', message: 'FORBIDDEN' } }, 403));
  await assert.rejects(f.client.games(), error => error.status === 403 && error.payload?.error?.code === 'FORBIDDEN');
  assert.equal(f.calls.at(-1)[1].headers.Authorization, 'Bearer privy.jwt.token');
  assert.equal(f.client.signedIn(), true);

  f.set(() => reply({ error: { code: 'AUTH_UNAVAILABLE', message: 'AUTH_UNAVAILABLE' } }, 503));
  await assert.rejects(f.client.games(), error => error.status === 503 && error.payload?.error?.code === 'AUTH_UNAVAILABLE');
  assert.equal(f.client.signedIn(), true);

  f.set(() => reply({ error: { code: 'UNAUTHORIZED', message: 'UNAUTHORIZED' } }, 401));
  await assert.rejects(f.client.games(), error => error.status === 401 && error.payload?.error?.code === 'UNAUTHORIZED');
  assert.equal(f.client.signedIn(), false);

  f.client.setSessionToken('privy.jwt.two', { expiresAt: '2030-01-01T00:00:00Z' });
  assert.equal(f.client.signedIn(), true);
  let resolve;
  f.set(() => new Promise((done) => { resolve = done; }));
  const inflight = f.client.games();
  f.client.clearSession();
  assert.equal(f.client.signedIn(), false);
  resolve(reply([]));
  await assert.rejects(inflight, { kind: 'session-changed' });
});
test('R2 presign and confirm match exact M1-BE-01 routes, 512 MiB cap and validation', async () => {
  const f = fixture();
  const gameId = '11111111-1111-4111-8111-111111111111';
  const revisionId = '22222222-2222-4222-8222-222222222222';
  const artifactId = '33333333-3333-4333-8333-333333333333';
  const sha256 = 'a'.repeat(64);
  const chillNightBytes = Math.round(100.8 * 1024 * 1024);

  f.client.setSessionToken('privy.jwt.r2');
  const beforeInvalid = f.calls.length;
  for (const bad of [
    { gameId: 'not-a-uuid', revisionId, byteLength: 10, sha256 },
    { gameId, revisionId: 'NOT-UUID', byteLength: 10, sha256 },
    { gameId, revisionId, byteLength: 0, sha256 },
    { gameId, revisionId, byteLength: MAX_R2_APK_BYTES + 1, sha256 },
    { gameId, revisionId, byteLength: 10.5, sha256 },
    { gameId, revisionId, byteLength: 10, sha256: 'A'.repeat(64) },
    { gameId, revisionId, byteLength: 10, sha256: 'short' },
  ]) {
    assert.throws(() => f.client.presignR2ApkUpload(bad));
  }
  assert.throws(() => f.client.confirmR2ApkUpload('not-a-uuid'));
  assert.equal(f.calls.length, beforeInvalid);

  const presignReply = {
    artifactId,
    objectKey: `apks/${gameId}/${revisionId}/${sha256}.apk`,
    uploadUrl: 'https://account1234567890.r2.cloudflarestorage.com/azcade-apks/key?X-Amz-Signature=sig',
    method: 'PUT',
    headers: {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': String(chillNightBytes),
      'x-amz-checksum-sha256': 'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo=',
    },
    expiresAt: '2030-01-01T00:15:00.000Z',
    byteLength: chillNightBytes,
    sha256,
  };
  f.set(() => reply(presignReply, 201));
  const presigned = await f.client.presignR2ApkUpload({ gameId, revisionId, byteLength: chillNightBytes, sha256 });
  assert.equal(presigned.status, 201);
  assert.deepEqual(presigned.data, presignReply);
  const [presignUrl, presignOpts] = f.calls.at(-1);
  assert.equal(presignUrl, 'https://example.invalid/api/v1/builder/r2/uploads/presign');
  assert.equal(presignOpts.method, 'POST');
  assert.equal(presignOpts.credentials, 'omit');
  assert.equal(presignOpts.redirect, 'error');
  assert.equal(presignOpts.headers.Authorization, 'Bearer privy.jwt.r2');
  assert.equal(presignOpts.headers['Content-Type'], 'application/json');
  assert.equal(presignOpts.headers['Idempotency-Key'], undefined);
  assert.equal(presignOpts.headers['If-Match'], undefined);
  assert.deepEqual(JSON.parse(presignOpts.body), { gameId, revisionId, byteLength: chillNightBytes, sha256 });

  // Exact 512 MiB cap is accepted
  await f.client.presignR2ApkUpload({ gameId, revisionId, byteLength: MAX_R2_APK_BYTES, sha256 });

  const confirmReply = {
    artifactId,
    objectKey: presignReply.objectKey,
    byteLength: chillNightBytes,
    sha256,
    status: 'uploaded',
    confirmedAt: '2030-01-01T00:01:00.000Z',
  };
  f.set(() => reply(confirmReply, 200));
  const confirmed = await f.client.confirmR2ApkUpload(artifactId);
  assert.equal(confirmed.status, 200);
  assert.deepEqual(confirmed.data, confirmReply);
  const [confirmUrl, confirmOpts] = f.calls.at(-1);
  assert.equal(confirmUrl, `https://example.invalid/api/v1/builder/r2/uploads/${artifactId}/confirm`);
  assert.equal(confirmOpts.method, 'POST');
  assert.equal(confirmOpts.headers.Authorization, 'Bearer privy.jwt.r2');
  assert.equal(confirmOpts.headers['Content-Type'], undefined);
  assert.equal(confirmOpts.body, undefined);
});

test('revenue uses authenticated builder path and preserves 503', async()=>{
 const f=fixture();await f.client.verify({});f.set(()=>reply({receipts:[]}));await f.client.getGameRevenue('a/b');assert.match(f.calls.at(-1)[0],/\/v1\/builder\/games\/a%2Fb\/revenue$/);assert.equal(f.calls.at(-1)[1].headers.Authorization,'Bearer synthetic-token');f.set(()=>reply({error:{code:'CHECKOUT_NOT_CONFIGURED'}},503));await assert.rejects(f.client.getGameRevenue('game'),{status:503});
});
