import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuilderClient } from './builder-client.mjs';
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
