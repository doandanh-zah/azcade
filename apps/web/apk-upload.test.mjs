import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { createApkUpload } from './apk-upload.mjs';
const input = () => ({ game: 'g', revision: 'r', etag: '"opaque"', reserveKey: 'reserve', finalizeKey: 'finalize', file: new Blob(['MOCK APK']) });
function fixture(extra = {}) {
  const calls = [], puts = [];
  const api = {
    mutate: async (action, args) => {
      calls.push([action, structuredClone(args)]);
      return action === 'reserveUpload' ? { status: 201, data: { uploadId: 'u', uploadUrl: 'https://storage.test/x?token=SECRET', expiresAt: '2099-01-01' } }
        : { status: 202, data: { artifactId: 'a', status: 'pending' } };
    },
    revision: async () => ({ etag: '"fresh"' }),
    artifact: async () => ({ status: 200, data: { id: 'a', validationStatus: 'failed', byteLength: null, failure: { code: 'security', message: 'APK security validation failed.' } } }),
  };
  const c = createApkUpload({ api, digest: b => webcrypto.subtle.digest('SHA-256', b),
    fetch: async (url, args) => { puts.push([url, args]); return { ok: true }; },
    allowedOrigins: ['https://storage.test'], enabled: true, ...extra });
  c.clear('owner'); return { c, api, calls, puts };
}
test('disabled transport makes zero requests', async () => {
  const { c, calls, puts } = fixture({ enabled: false });
  await assert.rejects(c.prepare(input())); await assert.rejects(c.reserve());
  assert.equal(calls.length + puts.length, 0);
});
test('native PUT isolates credentials, hashes bytes, finalize refreshes validator, early failed length stays null', async () => {
  const { c, calls, puts } = fixture();
  await c.prepare(input()); await c.reserve(); await c.put(); await c.finalize();
  assert.equal(calls[0][1].body.byteLength, 8); assert.equal(calls[0][1].body.sha256.length, 64);
  const [, args] = puts[0];
  assert.equal(args.credentials, 'omit'); assert.equal(args.redirect, 'error');
  assert.deepEqual(args.headers, { 'Content-Type': 'application/vnd.android.package-archive', 'Cache-Control': 'max-age=0', 'x-upsert': 'false' });
  assert.equal(await args.body.text(), 'MOCK APK'); assert.equal(calls[1][1].etag, '"fresh"');
  await c.reconcile(); assert.equal(c.snapshot().artifact.byteLength, null);
  assert.equal(c.snapshot().phase, 'failed'); assert.ok(!JSON.stringify(c.snapshot()).includes('SECRET'));
});
test('uncertain reserve and finalize retries use identical keys bodies and validators', async () => {
  const { c, api } = fixture(); const normal = api.mutate; const requests = [];
  let fail = true;
  api.mutate = async (action, args) => {
    requests.push([action, structuredClone(args)]);
    if (fail) { fail = false; throw { kind: 'uncertain' }; }
    return normal(action, args);
  };
  await c.prepare(input()); await assert.rejects(c.reserve()); await c.reserve();
  assert.deepEqual(requests[0], requests[1]); await c.put(); fail = true;
  await assert.rejects(c.finalize()); await c.finalize(); assert.deepEqual(requests[2], requests[3]);
});
test('uncertain PUT cannot be repeated or finalized', async () => {
  let writes = 0; const { c, calls } = fixture({ fetch: async () => { writes++; throw Error('SECRET URL'); } });
  await c.prepare(input()); await c.reserve(); await assert.rejects(c.put(), /requires attention/);
  await assert.rejects(c.put()); await assert.rejects(c.finalize());
  assert.equal(writes, 1); assert.equal(calls.length, 1);
});
test('owner change invalidates delayed grant and clears private state', async () => {
  const { c, api } = fixture(); let resolve;
  api.mutate = () => new Promise(done => { resolve = done; });
  await c.prepare(input()); const pending = c.reserve(); c.clear('other');
  resolve({ status: 201, data: {} }); await assert.rejects(pending, /Session changed/);
  assert.deepEqual(c.snapshot(), { phase: 'idle', artifact: null }); await assert.rejects(c.put());
});
test('unsafe or expired grants never issue PUT, overcap allocation is blocked', async () => {
  for (const uploadUrl of ['http://storage.test/x', 'https://attacker.test/x', 'https://user:pass@storage.test/x']) {
    const { c, api, puts } = fixture();
    api.mutate = async () => ({ status: 201, data: { uploadId: 'u', uploadUrl, expiresAt: '2099-01-01' } });
    await c.prepare(input()); await assert.rejects(c.reserve()); await assert.rejects(c.put()); assert.equal(puts.length, 0);
  }
  const { c, calls } = fixture();
  await assert.rejects(c.prepare({ ...input(), file: new Blob([new Uint8Array(50 * 1024 * 1024 + 1)]) }));
  assert.equal(calls.length, 0);
  let now = Date.parse('2098-01-01'); const expired = fixture({ now: () => now });
  await expired.c.prepare(input()); await expired.c.reserve(); now = Date.parse('2100-01-01');
  await assert.rejects(expired.c.put()); assert.equal(expired.puts.length, 0);
});
test('rate limit prevents immediate explicit retry', async () => {
  let now = 1, count = 0; const { c, api } = fixture({ now: () => now });
  api.mutate = async () => { count++; throw { status: 429, retryAfter: '30' }; };
  await c.prepare(input()); await assert.rejects(c.reserve()); await assert.rejects(c.reserve());
  assert.equal(count, 1); now += 30000; await assert.rejects(c.reserve()); assert.equal(count, 2);
});
test('cap equality is admitted, missing keys and zero size rejected before allocation', async () => {
  const { c, calls } = fixture({ digest: async () => new Uint8Array(32) });
  await c.prepare({ ...input(), file: new Blob([new Uint8Array(50 * 1024 * 1024)]) });
  await c.reserve(); assert.equal(calls[0][1].body.byteLength, 50 * 1024 * 1024);
  for (const change of [{ reserveKey: undefined }, { file: new Blob([]) }]) {
    const other = fixture(); await assert.rejects(other.c.prepare({ ...input(), ...change }));
    assert.equal(other.calls.length, 0);
  }
});
test('incomplete passed identity and impossible resource status do not become success', async () => {
  for (const data of [{ id: 'a', byteLength: null, validationStatus: 'passed' },
    { id: 'a', byteLength: 0, validationStatus: 'pending' }]) {
    const { c, api } = fixture();
    await c.prepare(input()); await c.reserve(); await c.put(); await c.finalize();
    api.artifact = async () => ({ status: data.validationStatus === 'pending' ? 202 : 200, data });
    await assert.rejects(c.reconcile()); assert.equal(c.snapshot().artifact, null);
  }
});
async function validPassedArtifact(id = 'a') {
  const hash = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode('MOCK APK'));
  const sha256 = Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, '0')).join('');
  return {
    id, byteLength: 8, sha256,
    signingCertificateSha256: 'b'.repeat(64),
    packageName: 'com.azcade.pilot', versionName: '1.0.0', versionCode: 1,
    validationStatus: 'passed', failure: null,
  };
}
test('reconcile before finalize never adopts an existing passed revision artifact', async () => {
  const oldPassed = await validPassedArtifact('old-artifact');
  let artifactReads = 0;
  const { c, api } = fixture();
  api.artifact = async () => { artifactReads++; return { status: 200, data: oldPassed }; };
  await assert.rejects(c.reconcile(), /Finalize attempt first/);
  assert.equal(c.snapshot().phase, 'idle');
  await c.prepare(input());
  await assert.rejects(c.reconcile(), /Finalize attempt first/);
  assert.equal(c.snapshot().phase, 'ready');
  await c.reserve();
  await assert.rejects(c.reconcile(), /Finalize attempt first/);
  assert.equal(c.snapshot().phase, 'reserved');
  await c.put();
  await assert.rejects(c.reconcile(), /Finalize attempt first/);
  assert.equal(c.snapshot().phase, 'uploaded');
  assert.equal(c.snapshot().artifact, null);
  assert.equal(artifactReads, 0);
});
test('uncertain finalize refuses unacknowledged reconcile until explicit replay acknowledges artifactId', async () => {
  const oldPassed = await validPassedArtifact('old-artifact');
  const pendingNull = { id: 'other-pending', byteLength: null, sha256: null, packageName: null,
    versionName: null, versionCode: null, signingCertificateSha256: null, validationStatus: 'pending', failure: null };
  for (const existing of [{ status: 200, data: oldPassed }, { status: 202, data: pendingNull }]) {
    const { c, api } = fixture();
    const normal = api.mutate;
    const finalizeCalls = [];
    let failFinalize = true;
    let artifactReads = 0;
    api.mutate = async (action, args) => {
      if (action === 'finalizeUpload') {
        finalizeCalls.push(structuredClone(args));
        if (failFinalize) { failFinalize = false; throw { kind: 'uncertain' }; }
      }
      return normal(action, args);
    };
    api.artifact = async () => { artifactReads++; return existing; };
    await c.prepare(input()); await c.reserve(); await c.put();
    await assert.rejects(c.finalize());
    assert.equal(c.snapshot().phase, 'finalizing-uncertain');
    assert.equal(c.snapshot().artifactId, undefined);
    await assert.rejects(c.reconcile(), /Finalize attempt first/);
    assert.equal(artifactReads, 0);
    assert.equal(c.snapshot().phase, 'finalizing-uncertain');
    assert.equal(c.snapshot().artifact, null);
    await c.finalize();
    assert.equal(finalizeCalls.length, 2);
    assert.deepEqual(finalizeCalls[0], finalizeCalls[1]);
    assert.equal(c.snapshot().artifactId, 'a');
    assert.equal(c.snapshot().phase, 'pending');
    const ackPassed = await validPassedArtifact('a');
    api.artifact = async () => { artifactReads++; return { status: 200, data: ackPassed }; };
    await c.reconcile();
    assert.equal(artifactReads, 1);
    assert.equal(c.snapshot().phase, 'passed');
    assert.equal(c.snapshot().artifact.id, 'a');
  }
});
test('reconcile rejects mismatched artifact id across pending, passed and failed', async () => {
  const wrongPassed = await validPassedArtifact('wrong-id');
  const cases = [
    { status: 202, data: { id: 'wrong-id', byteLength: null, validationStatus: 'pending', failure: null } },
    { status: 200, data: wrongPassed },
    { status: 200, data: { id: 'wrong-id', byteLength: null, validationStatus: 'failed', failure: { code: 'apk', message: 'Invalid APK.' } } },
  ];
  for (const response of cases) {
    const { c, api } = fixture();
    await c.prepare(input()); await c.reserve(); await c.put(); await c.finalize();
    api.artifact = async () => response;
    await assert.rejects(c.reconcile());
    assert.equal(c.snapshot().artifact, null);
    assert.notEqual(c.snapshot().phase, 'passed');
  }
});
test('passed artifact rejects mismatched hash, invalid hex, bad versionCode, empty names, bad byteLength or non-null failure', async () => {
  const base = await validPassedArtifact('a');
  const invalidCases = [
    { ...base, sha256: 'c'.repeat(64) },
    { ...base, sha256: base.sha256.toUpperCase() },
    { ...base, sha256: 'not-a-hash' },
    { ...base, signingCertificateSha256: 'B'.repeat(64) },
    { ...base, signingCertificateSha256: 'short' },
    { ...base, versionCode: 0 },
    { ...base, versionCode: -1 },
    { ...base, versionCode: 1.5 },
    { ...base, versionCode: '1' },
    { ...base, packageName: '' },
    { ...base, packageName: '   ' },
    { ...base, versionName: '' },
    { ...base, versionName: ' \t ' },
    { ...base, byteLength: null },
    { ...base, byteLength: 0 },
    { ...base, byteLength: -8 },
    { ...base, byteLength: 50 * 1024 * 1024 + 1 },
    { ...base, byteLength: 9 },
    { ...base, failure: { code: 'apk', message: 'Unexpected failure on passed.' } },
  ];
  for (const data of invalidCases) {
    const { c, api } = fixture();
    await c.prepare(input()); await c.reserve(); await c.put(); await c.finalize();
    api.artifact = async () => ({ status: 200, data });
    await assert.rejects(c.reconcile());
    assert.equal(c.snapshot().artifact, null);
    assert.notEqual(c.snapshot().phase, 'passed');
  }
});
