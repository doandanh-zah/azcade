// Explicit preparation transport. Composition requires reviewed activation policy.
const MAX_BYTES = 50 * 1024 * 1024;
const keyPattern = /^[A-Za-z0-9._~-]{1,128}$/;
const strongTag = /^"[^"\r\n]+"$/;
const sha256Pattern = /^[0-9a-f]{64}$/;
function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function validArtifact(artifact, status, expectedId, expectedBody) {
  if (!artifact || typeof artifact !== 'object' || artifact.id !== expectedId ||
    !Object.hasOwn(artifact, 'byteLength') || !['pending', 'passed', 'failed'].includes(artifact.validationStatus) ||
    status !== (artifact.validationStatus === 'pending' ? 202 : 200)) return false;
  if (artifact.byteLength !== null && (!Number.isSafeInteger(artifact.byteLength) || artifact.byteLength < 1 || artifact.byteLength > MAX_BYTES))
    return false;
  if (artifact.validationStatus === 'pending') return artifact.failure == null;
  if (artifact.validationStatus === 'passed') {
    return Number.isSafeInteger(artifact.byteLength) && artifact.byteLength >= 1 && artifact.byteLength <= MAX_BYTES &&
      artifact.byteLength === expectedBody.byteLength &&
      typeof artifact.sha256 === 'string' && sha256Pattern.test(artifact.sha256) && artifact.sha256 === expectedBody.sha256 &&
      typeof artifact.signingCertificateSha256 === 'string' && sha256Pattern.test(artifact.signingCertificateSha256) &&
      nonEmptyString(artifact.packageName) && nonEmptyString(artifact.versionName) &&
      Number.isSafeInteger(artifact.versionCode) && artifact.versionCode > 0 &&
      artifact.failure == null;
  }
  return true;
}
export function createApkUpload({ api, fetch: send, allowedOrigins = [], enabled = false,
  now = Date.now, digest = bytes => crypto.subtle.digest('SHA-256', bytes) }) {
  let epoch = 0, busy = false, owner = null, attempt = null, grant = null, bytes = null;
  let state = { phase: 'idle', artifact: null }, abort = new AbortController();
  function clear(nextOwner = null) {
    epoch++; abort.abort(); abort = new AbortController(); busy = false;
    owner = nextOwner; attempt = grant = bytes = null;
    state = { phase: 'idle', artifact: null };
  }
  async function run(phase, operation) {
    if (!enabled || !owner) throw Error('Upload unavailable');
    if (busy || now() < (state.retryAt || 0)) throw Error('Operation unavailable');
    busy = true;
    const captured = epoch;
    const check = () => { if (captured !== epoch) throw Error('Session changed'); };
    state.phase = phase;
    try { await operation(check); check(); }
    catch (error) {
      if (captured === epoch) {
        if ([429, 503].includes(error.status) && error.retryAfter != null) {
          const delay = /^\d+$/.test(error.retryAfter) ? Number(error.retryAfter) * 1000 : Date.parse(error.retryAfter) - now();
          state.retryAt = Number.isFinite(delay) && delay >= 0 ? now() + delay : Infinity;
        }
        state.phase = error.kind === 'uncertain' || error.kind === 'invalid-response' || (error.status >= 500 && error.status !== 503)
          ? `${phase}-uncertain` : 'blocked';
        if (error.status === 401 || ['signed-out', 'session-changed'].includes(error.kind)) clear();
      }
      // Provider errors can include signed URLs. Never propagate their payload.
      throw Error(captured === epoch ? 'Upload operation requires attention' : 'Session changed');
    } finally { if (captured === epoch) busy = false; }
  }
  function validGrant(value) {
    const url = new URL(value.uploadUrl);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash &&
      allowedOrigins.includes(url.origin) && typeof value.uploadId === 'string' && value.uploadId &&
      Number.isFinite(Date.parse(value.expiresAt)) && Date.parse(value.expiresAt) > now();
  }
  return Object.freeze({
    clear,
    snapshot: () => structuredClone(state),
    prepare({ game, revision, etag, reserveKey, finalizeKey, file }) {
      return run('preparing', async check => {
        if (attempt) throw Error('Resolve existing attempt first');
        if (!game || !revision || !strongTag.test(etag) || typeof reserveKey !== 'string' || !keyPattern.test(reserveKey) ||
          typeof finalizeKey !== 'string' || !keyPattern.test(finalizeKey) || reserveKey === finalizeKey ||
          !(file instanceof Blob) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_BYTES)
          throw Error('Invalid upload input');
        const buffer = await file.arrayBuffer(); check();
        if (buffer.byteLength !== file.size) throw Error('File byte length changed');
        const hash = await digest(buffer); check();
        const sha256 = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
        if (!sha256Pattern.test(sha256)) throw Error('Invalid digest');
        bytes = new Blob([buffer], { type: 'application/vnd.android.package-archive' });
        attempt = { game, revision, etag, reserveKey, finalizeKey, body: { byteLength: buffer.byteLength, sha256 } };
        state.phase = 'ready';
      });
    },
    reserve() {
      return run('reserving', async check => {
        if (!attempt || grant) throw Error('Reservation unavailable');
        const result = await api.mutate('reserveUpload', { game: attempt.game, revision: attempt.revision,
          etag: attempt.etag, idempotencyKey: attempt.reserveKey, body: attempt.body });
        check();
        if (result.status !== 201 || !validGrant(result.data)) throw { kind: 'invalid-response' };
        grant = { ...result.data }; state.phase = 'reserved';
      });
    },
    put() {
      return run('uploading', async check => {
        if (!grant || state.artifact || Date.parse(grant.expiresAt) <= now()) throw Error('Grant unavailable');
        // An uncertain/partial PUT needs operator reconciliation or a new attempt,
        // never an automatic repeat against an x-upsert:false grant.
        if (attempt.putStarted) throw Error('PUT already attempted');
        attempt.putStarted = true;
        let result;
        try {
          result = await send(grant.uploadUrl, { method: 'PUT', credentials: 'omit', redirect: 'error',
            headers: { 'Content-Type': 'application/vnd.android.package-archive',
              'Cache-Control': 'max-age=0', 'x-upsert': 'false' }, body: bytes, signal: abort.signal });
        } catch { throw { kind: 'uncertain' }; }
        check();
        if (!result.ok) throw { status: result.status };
        attempt.uploaded = true; bytes = null; state.phase = 'uploaded';
      });
    },
    finalize() {
      return run('finalizing', async check => {
        if (!attempt?.uploaded || !grant || state.artifactId || state.artifact) throw Error('Finalize unavailable');
        if (!attempt.finalizeEtag) {
          const fresh = await api.revision(attempt.game, attempt.revision); check();
          if (!strongTag.test(fresh.etag)) throw { kind: 'invalid-response' };
          attempt.finalizeEtag = fresh.etag;
        }
        const result = await api.mutate('finalizeUpload', { game: attempt.game, revision: attempt.revision,
          upload: grant.uploadId, etag: attempt.finalizeEtag, idempotencyKey: attempt.finalizeKey, body: {} });
        check();
        if (result.status !== 202 || !nonEmptyString(result.data?.artifactId) || result.data.status !== 'pending')
          throw { kind: 'invalid-response' };
        state.phase = 'pending'; state.artifactId = result.data.artifactId;
      });
    },
    reconcile() {
      if (!enabled || !owner) return Promise.reject(Error('Upload unavailable'));
      if (!attempt || !nonEmptyString(state.artifactId)) return Promise.reject(Error('Finalize attempt first'));
      return run('reading', async check => {
        const result = await api.artifact(attempt.game, attempt.revision); check();
        const artifact = result.data;
        if (!validArtifact(artifact, result.status, state.artifactId, attempt.body))
          throw { kind: 'invalid-response' };
        const fresh = await api.revision(attempt.game, attempt.revision); check();
        if (!strongTag.test(fresh.etag)) throw { kind: 'invalid-response' };
        state.artifact = structuredClone(artifact); state.etag = fresh.etag;
        state.phase = artifact.validationStatus;
      });
    },
  });
}
