import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { createApkUpload, createR2ApkUpload, MAX_APK_BYTES, APK_CONTENT_TYPE } from './apk-upload.mjs';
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
  const oversized = new Blob(['x']);
  Object.defineProperty(oversized, 'size', { value: MAX_APK_BYTES + 1 });
  await assert.rejects(c.prepare({ ...input(), file: oversized }));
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
    { ...base, byteLength: MAX_APK_BYTES + 1 },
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

// --- M1-BE-01 Cloudflare R2 Presigned PUT tests ---

const R2_GAME_ID = '11111111-1111-4111-8111-111111111111';
const R2_REVISION_ID = '22222222-2222-4222-8222-222222222222';
const R2_ARTIFACT_ID = '33333333-3333-4333-8333-333333333333';
const R2_ORIGIN = 'https://account1234567890.r2.cloudflarestorage.com';

async function sha256Pair(bytes) {
  const hash = new Uint8Array(await webcrypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
  const b64 = btoa(String.fromCharCode(...hash));
  return { hex, b64 };
}

function r2Fixture(extra = {}) {
  const presigns = [], confirms = [], puts = [];
  const api = {
    presignR2ApkUpload: async (args) => {
      presigns.push(structuredClone(args));
      const hashBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) hashBytes[i] = parseInt(args.sha256.slice(i * 2, i * 2 + 2), 16);
      const checksum = btoa(String.fromCharCode(...hashBytes));
      const objectKey = `apks/${args.gameId}/${args.revisionId}/${args.sha256}.apk`;
      return {
        status: 201,
        data: {
          artifactId: R2_ARTIFACT_ID,
          objectKey,
          uploadUrl: `${R2_ORIGIN}/azcade-apks/${objectKey}?X-Amz-Signature=SECRET_SIG`,
          method: 'PUT',
          headers: {
            'Content-Type': APK_CONTENT_TYPE,
            'Content-Length': String(args.byteLength),
            'x-amz-checksum-sha256': checksum,
          },
          expiresAt: '2099-01-01T00:00:00.000Z',
          byteLength: args.byteLength,
          sha256: args.sha256,
        },
      };
    },
    confirmR2ApkUpload: async (artifactId) => {
      confirms.push(artifactId);
      const last = presigns.at(-1);
      return {
        status: 200,
        data: {
          artifactId,
          objectKey: `apks/${last.gameId}/${last.revisionId}/${last.sha256}.apk`,
          byteLength: last.byteLength,
          sha256: last.sha256,
          status: 'uploaded',
          confirmedAt: '2099-01-01T00:01:00.000Z',
        },
      };
    },
  };
  const c = createR2ApkUpload({
    api,
    digest: b => webcrypto.subtle.digest('SHA-256', b),
    fetch: async (url, args) => { puts.push([url, args]); return { ok: true, status: 200 }; },
    allowedOrigins: [R2_ORIGIN],
    enabled: true,
    ...extra,
  });
  c.clear('owner-privy');
  return { c, api, presigns, confirms, puts };
}

test('R2 transport defaults to disabled and makes zero requests', async () => {
  const { c, presigns, confirms, puts } = r2Fixture({ enabled: false });
  await assert.rejects(c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob(['APK']) }));
  await assert.rejects(c.presign());
  assert.equal(presigns.length + confirms.length + puts.length, 0);
});

test('R2 lifecycle: client SHA-256 -> presign -> raw PUT (provider headers only) -> confirm', async () => {
  const payload = new TextEncoder().encode('MOCK R2 APK BYTES');
  const { hex, b64 } = await sha256Pair(payload);
  const { c, presigns, confirms, puts } = r2Fixture();

  await c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob([payload]) });
  assert.equal(c.snapshot().phase, 'ready');

  await c.presign();
  assert.equal(presigns.length, 1);
  assert.deepEqual(presigns[0], {
    gameId: R2_GAME_ID,
    revisionId: R2_REVISION_ID,
    byteLength: payload.byteLength,
    sha256: hex,
  });
  assert.equal(c.snapshot().phase, 'presigned');
  assert.equal(c.snapshot().artifactId, R2_ARTIFACT_ID);
  assert.ok(!JSON.stringify(c.snapshot()).includes('SECRET_SIG'));

  await c.put();
  assert.equal(puts.length, 1);
  const [putUrl, putOpts] = puts[0];
  assert.ok(putUrl.startsWith(`${R2_ORIGIN}/azcade-apks/`));
  assert.equal(putOpts.method, 'PUT');
  assert.equal(putOpts.credentials, 'omit');
  assert.equal(putOpts.redirect, 'error');
  assert.deepEqual(putOpts.headers, {
    'Content-Type': APK_CONTENT_TYPE,
    'Content-Length': String(payload.byteLength),
    'x-amz-checksum-sha256': b64,
  });
  assert.equal(putOpts.headers.Authorization, undefined);
  assert.equal(putOpts.headers.apikey, undefined);
  assert.equal(await putOpts.body.text(), 'MOCK R2 APK BYTES');
  assert.equal(c.snapshot().phase, 'uploaded');

  await c.confirm();
  assert.deepEqual(confirms, [R2_ARTIFACT_ID]);
  assert.equal(c.snapshot().phase, 'confirmed');
  assert.equal(c.snapshot().artifact.status, 'uploaded');
  assert.equal(c.snapshot().artifact.sha256, hex);
  assert.equal(c.snapshot().artifact.byteLength, payload.byteLength);
  assert.ok(!JSON.stringify(c.snapshot()).includes('SECRET_SIG'));
});

test('R2 512 MiB cap accepts > 50 MiB (100.8 MiB Chill Night) and rejects > 512 MiB', async () => {
  assert.equal(MAX_APK_BYTES, 536_870_912);
  const chillNightSize = Math.round(100.8 * 1024 * 1024);
  const chillNightBlob = new Blob([new Uint8Array(chillNightSize)]);
  const { c, presigns } = r2Fixture({ digest: async () => new Uint8Array(32) });
  await c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: chillNightBlob });
  await c.presign();
  assert.equal(presigns[0].byteLength, chillNightSize);

  const over = r2Fixture();
  const oversized = new Blob(['x']);
  Object.defineProperty(oversized, 'size', { value: MAX_APK_BYTES + 1 });
  await assert.rejects(over.c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: oversized }));
  assert.equal(over.presigns.length, 0);
});

test('R2 rejects untrusted origin, smuggled headers, mismatched sha256/byteLength and invalid confirm', async () => {
  const payload = new TextEncoder().encode('TEST APK');
  const { hex, b64 } = await sha256Pair(payload);
  const validGrant = {
    artifactId: R2_ARTIFACT_ID,
    objectKey: `apks/${R2_GAME_ID}/${R2_REVISION_ID}/${hex}.apk`,
    uploadUrl: `${R2_ORIGIN}/azcade-apks/apks/${R2_GAME_ID}/${R2_REVISION_ID}/${hex}.apk?sig=1`,
    method: 'PUT',
    headers: {
      'Content-Type': APK_CONTENT_TYPE,
      'Content-Length': String(payload.byteLength),
      'x-amz-checksum-sha256': b64,
    },
    expiresAt: '2099-01-01T00:00:00.000Z',
    byteLength: payload.byteLength,
    sha256: hex,
  };

  const badGrants = [
    { ...validGrant, uploadUrl: 'https://evil.test/bucket/key' },
    { ...validGrant, uploadUrl: `http://account1234567890.r2.cloudflarestorage.com/key` },
    { ...validGrant, uploadUrl: `https://user:pass@account1234567890.r2.cloudflarestorage.com/key` },
    { ...validGrant, method: 'POST' },
    { ...validGrant, sha256: 'f'.repeat(64) },
    { ...validGrant, byteLength: payload.byteLength + 1 },
    { ...validGrant, objectKey: `apks/${R2_GAME_ID}/${R2_REVISION_ID}/${'f'.repeat(64)}.apk` },
    { ...validGrant, headers: { ...validGrant.headers, Authorization: 'Bearer leaked' } },
    { ...validGrant, headers: { ...validGrant.headers, 'x-amz-checksum-sha256': 'wrong' } },
  ];
  for (const data of badGrants) {
    const { c, api, puts } = r2Fixture();
    api.presignR2ApkUpload = async () => ({ status: 201, data });
    await c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob([payload]) });
    await assert.rejects(c.presign());
    await assert.rejects(c.put());
    assert.equal(puts.length, 0);
  }

  const badConfirms = [
    { artifactId: R2_ARTIFACT_ID, objectKey: validGrant.objectKey, byteLength: payload.byteLength, sha256: hex, status: 'pending', confirmedAt: '2099-01-01T00:01:00.000Z' },
    { artifactId: '44444444-4444-4444-8444-444444444444', objectKey: validGrant.objectKey, byteLength: payload.byteLength, sha256: hex, status: 'uploaded', confirmedAt: '2099-01-01T00:01:00.000Z' },
    { artifactId: R2_ARTIFACT_ID, objectKey: validGrant.objectKey, byteLength: payload.byteLength + 1, sha256: hex, status: 'uploaded', confirmedAt: '2099-01-01T00:01:00.000Z' },
    { artifactId: R2_ARTIFACT_ID, objectKey: validGrant.objectKey, byteLength: payload.byteLength, sha256: '0'.repeat(64), status: 'uploaded', confirmedAt: '2099-01-01T00:01:00.000Z' },
  ];
  for (const data of badConfirms) {
    const { c, api } = r2Fixture();
    api.confirmR2ApkUpload = async () => ({ status: 200, data });
    await c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob([payload]) });
    await c.presign();
    await c.put();
    await assert.rejects(c.confirm());
    assert.equal(c.snapshot().artifact, null);
    assert.notEqual(c.snapshot().phase, 'confirmed');
  }
});

test('R2 uncertain PUT never auto-retries; clear/401 wipes in-memory state', async () => {
  let putAttempts = 0;
  const { c, confirms } = r2Fixture({
    fetch: async () => { putAttempts++; throw new Error('https://secret-r2-url'); },
  });
  await c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob(['APK']) });
  await c.presign();
  await assert.rejects(c.put(), /requires attention/);
  assert.equal(c.snapshot().phase, 'uploading-uncertain');
  await assert.rejects(c.put());
  await assert.rejects(c.confirm());
  assert.equal(putAttempts, 1);
  assert.equal(confirms.length, 0);

  const authFail = r2Fixture();
  authFail.api.presignR2ApkUpload = async () => { throw { status: 401, payload: { error: { code: 'UNAUTHORIZED' } } }; };
  await authFail.c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob(['APK']) });
  await assert.rejects(authFail.c.presign());
  assert.deepEqual(authFail.c.snapshot(), { phase: 'idle', artifact: null });
});

test('R2 upload reports onProgress via default fetch and browser XHR without leaking auth headers or auto-retrying', async () => {
  const payload = new Uint8Array(200);
  const fetchProgress = [];
  const fetchCase = r2Fixture({
    onProgress: (p) => fetchProgress.push(p),
  });
  await fetchCase.c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob([payload]) });
  await fetchCase.c.presign();
  await fetchCase.c.put();
  assert.deepEqual(fetchProgress, [
    { loaded: 0, total: 200, percent: 0 },
    { loaded: 200, total: 200, percent: 100 },
  ]);

  const xhrProgress = [];
  const capturedHeaders = {};
  let xhrWithCredentials = true;
  let xhrAttempts = 0;
  const xhrCase = r2Fixture({
    xhr: () => {
      xhrAttempts += 1;
      return {
        upload: {},
        status: 200,
        responseURL: '',
        open(method, url) {
          this.method = method;
          this.responseURL = url;
        },
        set withCredentials(v) {
          xhrWithCredentials = v;
        },
        setRequestHeader(k, v) {
          capturedHeaders[k] = v;
        },
        send() {
          this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 });
          this.upload.onprogress?.({ lengthComputable: true, loaded: 150, total: 200 });
          this.onload?.();
        },
        abort() {},
      };
    },
  });
  await xhrCase.c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob([payload]) });
  await xhrCase.c.presign();
  await xhrCase.c.put({ onProgress: (p) => xhrProgress.push(p) });
  assert.equal(xhrAttempts, 1);
  assert.equal(xhrWithCredentials, false);
  assert.deepEqual(Object.keys(capturedHeaders).sort(), ['Content-Type', 'x-amz-checksum-sha256']);
  assert.equal(capturedHeaders.Authorization, undefined);
  assert.deepEqual(xhrProgress, [
    { loaded: 0, total: 200, percent: 0 },
    { loaded: 50, total: 200, percent: 25 },
    { loaded: 150, total: 200, percent: 75 },
    { loaded: 200, total: 200, percent: 100 },
  ]);

  // Uncertain XHR network failure never auto-retries
  let failAttempts = 0;
  const xhrFail = r2Fixture({
    onProgress: () => {},
    xhr: () => {
      failAttempts += 1;
      return {
        upload: {},
        open() {},
        setRequestHeader() {},
        send() { this.onerror?.(); },
        abort() {},
      };
    },
  });
  await xhrFail.c.prepare({ gameId: R2_GAME_ID, revisionId: R2_REVISION_ID, file: new Blob([payload]) });
  await xhrFail.c.presign();
  await assert.rejects(xhrFail.c.put(), /requires attention/);
  assert.equal(xhrFail.c.snapshot().phase, 'uploading-uncertain');
  await assert.rejects(xhrFail.c.put());
  assert.equal(failAttempts, 1);
});
