// Explicit preparation transport. Composition requires reviewed activation policy.
export const MAX_APK_BYTES = 512 * 1024 * 1024;
export const APK_CONTENT_TYPE = 'application/vnd.android.package-archive';
const MAX_BYTES = MAX_APK_BYTES;
const keyPattern = /^[A-Za-z0-9._~-]{1,128}$/;
const strongTag = /^"[^"\r\n]+"$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha256Pattern = /^[0-9a-f]{64}$/;
function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function digestHexAndBase64(hashBuffer) {
  const hashBytes = new Uint8Array(hashBuffer);
  if (hashBytes.byteLength !== 32) throw Error('Invalid digest');
  const sha256 = Array.from(hashBytes, value => value.toString(16).padStart(2, '0')).join('');
  if (!sha256Pattern.test(sha256)) throw Error('Invalid digest');
  const checksumSha256 = btoa(String.fromCharCode(...hashBytes));
  return { sha256, checksumSha256 };
}
function originAllowed(origin, allowedOrigins) {
  return allowedOrigins.some((entry) =>
    entry instanceof RegExp ? entry.test(origin) : entry === origin,
  );
}
function validHttpsUploadUrl(uploadUrl, allowedOrigins) {
  if (typeof uploadUrl !== 'string' || !uploadUrl) return false;
  let url;
  try { url = new URL(uploadUrl); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.hash &&
    originAllowed(url.origin, allowedOrigins);
}
function validR2Headers(headers, attempt) {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return false;
  const keys = Object.keys(headers);
  if (keys.length !== 3) return false;
  return headers['Content-Type'] === APK_CONTENT_TYPE &&
    headers['Content-Length'] === String(attempt.byteLength) &&
    headers['x-amz-checksum-sha256'] === attempt.checksumSha256;
}
function validR2Grant(value, attempt, allowedOrigins, now) {
  if (!value || typeof value !== 'object') return false;
  const expectedKey = `apks/${attempt.gameId}/${attempt.revisionId}/${attempt.sha256}.apk`;
  return validHttpsUploadUrl(value.uploadUrl, allowedOrigins) &&
    value.method === 'PUT' &&
    typeof value.artifactId === 'string' && uuidPattern.test(value.artifactId) &&
    value.objectKey === expectedKey &&
    value.byteLength === attempt.byteLength &&
    value.sha256 === attempt.sha256 &&
    Number.isFinite(Date.parse(value.expiresAt)) && Date.parse(value.expiresAt) > now() &&
    validR2Headers(value.headers, attempt);
}
function validR2Confirmed(value, grant, attempt) {
  if (!value || typeof value !== 'object') return false;
  return value.artifactId === grant.artifactId &&
    value.objectKey === grant.objectKey &&
    value.byteLength === attempt.byteLength &&
    value.sha256 === attempt.sha256 &&
    value.status === 'uploaded' &&
    nonEmptyString(value.confirmedAt) && Number.isFinite(Date.parse(value.confirmedAt));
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
function emitProgress(callback, loaded, total) {
  if (typeof callback !== 'function') return;
  const safeTotal = Number.isSafeInteger(total) && total > 0 ? total : 0;
  const safeLoaded = Number.isFinite(loaded) && loaded > 0
    ? (safeTotal > 0 ? Math.min(Math.round(loaded), safeTotal) : Math.round(loaded))
    : 0;
  const percent = safeTotal > 0
    ? Math.min(100, Math.max(0, Math.round((safeLoaded / safeTotal) * 100)))
    : 0;
  try {
    callback({ loaded: safeLoaded, total: safeTotal, percent });
  } catch {
    /* Progress listener errors must not abort or retry an active PUT. */
  }
}
function putWithXhr({ createXhr, url, headers, body, signal, total, onProgress, allowedOrigins }) {
  return new Promise((resolve, reject) => {
    let xhr;
    try {
      xhr = createXhr();
    } catch {
      reject({ kind: 'uncertain' });
      return;
    }
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      fn(value);
    };
    const onAbort = () => {
      try { xhr.abort(); } catch { /* Ignore abort errors. */ }
      finish(reject, { kind: 'uncertain' });
    };
    if (signal?.aborted) {
      finish(reject, { kind: 'uncertain' });
      return;
    }
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      xhr.open('PUT', url, true);
      xhr.withCredentials = false;
      // Strict 3-header allowlist: browsers manage Content-Length automatically for Blob bodies.
      xhr.setRequestHeader('Content-Type', headers['Content-Type']);
      xhr.setRequestHeader('x-amz-checksum-sha256', headers['x-amz-checksum-sha256']);
      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (event) => {
          const eventTotal = event?.lengthComputable && event.total > 0 ? event.total : total;
          emitProgress(onProgress, event?.loaded ?? 0, eventTotal);
        };
      }
      xhr.onerror = () => finish(reject, { kind: 'uncertain' });
      xhr.onabort = () => finish(reject, { kind: 'uncertain' });
      xhr.ontimeout = () => finish(reject, { kind: 'uncertain' });
      xhr.onload = () => {
        if (typeof xhr.responseURL === 'string' && xhr.responseURL) {
          if (!validHttpsUploadUrl(xhr.responseURL, allowedOrigins)) {
            finish(reject, { kind: 'uncertain' });
            return;
          }
        }
        const status = Number(xhr.status) || 0;
        const ok = status >= 200 && status < 300;
        if (ok) emitProgress(onProgress, total, total);
        finish(resolve, { ok, status });
      };
      emitProgress(onProgress, 0, total);
      xhr.send(body);
    } catch {
      finish(reject, { kind: 'uncertain' });
    }
  });
}
export function createR2ApkUpload({ api, fetch: send, xhr: createXhr = null, onProgress = null,
  allowedOrigins = [], enabled = false,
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
  return Object.freeze({
    clear,
    snapshot: () => structuredClone(state),
    prepare({ gameId, revisionId, file }) {
      return run('preparing', async check => {
        if (attempt) throw Error('Resolve existing attempt first');
        if (typeof gameId !== 'string' || !uuidPattern.test(gameId) ||
          typeof revisionId !== 'string' || !uuidPattern.test(revisionId) ||
          !(file instanceof Blob) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_APK_BYTES)
          throw Error('Invalid upload input');
        const buffer = await file.arrayBuffer(); check();
        if (buffer.byteLength !== file.size) throw Error('File byte length changed');
        const hash = await digest(buffer); check();
        const { sha256, checksumSha256 } = digestHexAndBase64(hash);
        bytes = new Blob([buffer], { type: APK_CONTENT_TYPE });
        attempt = { gameId, revisionId, byteLength: buffer.byteLength, sha256, checksumSha256 };
        state.phase = 'ready';
      });
    },
    presign() {
      return run('presigning', async check => {
        if (!attempt || grant) throw Error('Presign unavailable');
        const result = await api.presignR2ApkUpload({
          gameId: attempt.gameId,
          revisionId: attempt.revisionId,
          byteLength: attempt.byteLength,
          sha256: attempt.sha256,
        });
        check();
        if (result.status !== 201 || !validR2Grant(result.data, attempt, allowedOrigins, now))
          throw { kind: 'invalid-response' };
        grant = {
          artifactId: result.data.artifactId,
          objectKey: result.data.objectKey,
          uploadUrl: result.data.uploadUrl,
          method: 'PUT',
          headers: {
            'Content-Type': result.data.headers['Content-Type'],
            'Content-Length': result.data.headers['Content-Length'],
            'x-amz-checksum-sha256': result.data.headers['x-amz-checksum-sha256'],
          },
          expiresAt: result.data.expiresAt,
        };
        state.phase = 'presigned';
        state.artifactId = grant.artifactId;
        state.objectKey = grant.objectKey;
      });
    },
    put({ onProgress: callProgress } = {}) {
      return run('uploading', async check => {
        if (!grant || attempt.uploaded || state.artifact || Date.parse(grant.expiresAt) <= now())
          throw Error('Grant unavailable');
        if (attempt.putStarted) throw Error('PUT already attempted');
        attempt.putStarted = true;
        const progressCb = typeof callProgress === 'function' ? callProgress : onProgress;
        let result;
        try {
          if (typeof createXhr === 'function' && typeof progressCb === 'function') {
            result = await putWithXhr({
              createXhr,
              url: grant.uploadUrl,
              headers: { ...grant.headers },
              body: bytes,
              signal: abort.signal,
              total: attempt.byteLength,
              onProgress: progressCb,
              allowedOrigins,
            });
          } else {
            emitProgress(progressCb, 0, attempt.byteLength);
            result = await send(grant.uploadUrl, {
              method: 'PUT',
              credentials: 'omit',
              redirect: 'error',
              headers: { ...grant.headers },
              body: bytes,
              signal: abort.signal,
            });
            if (result?.ok) emitProgress(progressCb, attempt.byteLength, attempt.byteLength);
          }
        } catch { throw { kind: 'uncertain' }; }
        check();
        if (!result.ok) throw { status: result.status };
        attempt.uploaded = true; bytes = null; state.phase = 'uploaded';
      });
    },
    confirm() {
      return run('confirming', async check => {
        if (!attempt?.uploaded || !grant || state.artifact) throw Error('Confirm unavailable');
        const result = await api.confirmR2ApkUpload(grant.artifactId);
        check();
        if (result.status !== 200 || !validR2Confirmed(result.data, grant, attempt))
          throw { kind: 'invalid-response' };
        state.artifact = structuredClone({
          artifactId: result.data.artifactId,
          objectKey: result.data.objectKey,
          byteLength: result.data.byteLength,
          sha256: result.data.sha256,
          status: result.data.status,
          confirmedAt: result.data.confirmedAt,
        });
        state.phase = 'confirmed';
      });
    },
  });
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
    return validHttpsUploadUrl(value.uploadUrl, allowedOrigins) && typeof value.uploadId === 'string' && value.uploadId &&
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
        bytes = new Blob([buffer], { type: APK_CONTENT_TYPE });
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
            headers: { 'Content-Type': APK_CONTENT_TYPE,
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
