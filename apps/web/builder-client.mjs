// Explicit transport only. The mock portal does not import this module.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
export const MAX_R2_APK_BYTES = 512 * 1024 * 1024;

export class BuilderClientError extends Error {
  constructor(kind, status = null, payload = null, retryAfter = null) {
    super(`Builder request: ${kind}`);
    this.name = 'BuilderClientError';
    this.kind = kind;
    this.status = status;
    this.payload = payload;
    this.retryAfter = retryAfter;
  }
}

export function createBuilderClient({ baseUrl, fetch: send, now = Date.now, onSessionChange = null }) {
  const base = new URL(baseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
      base.username || base.password || base.search || base.hash || typeof send !== 'function') {
    throw new TypeError('Explicit safe API base and fetch required');
  }
  base.pathname = base.pathname.replace(/\/$/, '') + '/';
  let session = null;
  let generation = 0;
  const notifySession = (next) => {
    if (typeof onSessionChange === 'function') {
      try { onSessionChange(next); } catch { /* ignore listener errors */ }
    }
  };
  const clear = () => {
    const hadSession = session !== null;
    session = null;
    generation += 1;
    if (hadSession) notifySession(null);
  };
  const component = (value) => {
    if (typeof value !== 'string' || !value || value === '.' || value === '..') {
      throw new TypeError('Opaque identifier required');
    }
    return encodeURIComponent(value);
  };
  function validKey(key) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9._~-]{1,128}$/.test(key)) {
      throw new TypeError('Explicit idempotency key required');
    }
    return key;
  }
  function current() {
    if (session && session.expiresAt <= now()) clear();
    return session;
  }
  async function request(path, { prefix = 'v1/dev', method = 'GET', body, authenticated = true, key, etag, revocation = false } = {}) {
    // Callers cannot supply URLs or arbitrary paths carrying the bearer token.
    const captured = current();
    if (authenticated && !captured) throw new BuilderClientError('signed-out');
    const epoch = generation;
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (authenticated) headers.Authorization = `Bearer ${captured.token}`;
    if (key) headers['Idempotency-Key'] = key;
    if (etag) headers['If-Match'] = etag;
    let response;
    let payload;
    try {
      response = await send(new URL(`${prefix}/${path}`, base).href, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error', credentials: 'omit', cache: 'no-store',
      });
    } catch {
      throw new BuilderClientError('uncertain');
    }
    if (authenticated && !revocation && (generation !== epoch || current() !== captured)) {
      throw new BuilderClientError('session-changed');
    }
    if (response.status === 401 && authenticated && generation === epoch) clear();
    const retryAfter = response.headers.get('Retry-After');
    try { payload = await response.json(); }
    catch {
      throw new BuilderClientError(response.ok ? 'invalid-response' : 'server', response.status, null, retryAfter);
    }
    if (authenticated && !revocation && response.status !== 401 &&
        (generation !== epoch || current() !== captured)) {
      throw new BuilderClientError('session-changed');
    }
    if (!response.ok) throw new BuilderClientError('server', response.status, payload, retryAfter);
    return { status: response.status, data: payload, etag: response.headers.get('ETag'), retryAfter };
  }
  const revisionPath = (game, revision) => `games/${component(game)}/revisions/${component(revision)}`;
  const actions = {
    patch: { method: 'PATCH', suffix: '' },
    reserveUpload: { method: 'POST', suffix: '/uploads' },
    finalizeUpload: { method: 'POST', suffix: '/uploads', upload: true },
  };
  return Object.freeze({
    signedIn: () => Boolean(current()),
    setSessionToken(token, { expiresAt } = {}) {
      if (typeof token !== 'string' || !token || /\s/.test(token)) {
        throw new TypeError('Valid bearer token required');
      }
      let expiry = Infinity;
      if (expiresAt !== undefined && expiresAt !== null) {
        expiry = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt);
        if (!Number.isFinite(expiry) || expiry <= now()) {
          throw new BuilderClientError('invalid-session');
        }
      }
      clear();
      session = { token, expiresAt: expiry };
      const isoExpiry = Number.isFinite(expiry) ? new Date(expiry).toISOString() : null;
      notifySession({ token, expiresAt: isoExpiry });
      return { expiresAt: isoExpiry };
    },
    clearSession() {
      clear();
    },
    challenge: (wallet) => request('auth/challenge', { method: 'POST', body: { wallet }, authenticated: false }),
    async verify(proof) {
      clear();
      const epoch = generation;
      const result = await request('auth/verify', { method: 'POST', body: proof, authenticated: false });
      if (generation !== epoch) throw new BuilderClientError('session-changed');
      const { token, expiresAt, builder } = result.data ?? {};
      const expiry = Date.parse(expiresAt);
      if (typeof token !== 'string' || !token || /\s/.test(token) ||
          !Number.isFinite(expiry) || expiry <= now() || !builder?.id || !builder?.wallet) {
        throw new BuilderClientError('invalid-session');
      }
      session = { token, expiresAt: expiry };
      notifySession({ token, expiresAt, builder });
      // Credentials stay private to this client instance.
      return { builder, expiresAt };
    },
    async logout() {
      const operation = current() ? request('auth/logout', { method: 'POST', revocation: true }) : Promise.resolve(null);
      clear();
      return await operation;
    },
    presignR2ApkUpload({ gameId, revisionId, byteLength, sha256 } = {}) {
      if (typeof gameId !== 'string' || !UUID_PATTERN.test(gameId) ||
          typeof revisionId !== 'string' || !UUID_PATTERN.test(revisionId) ||
          !Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > MAX_R2_APK_BYTES ||
          typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) {
        throw new TypeError('Invalid R2 presign upload parameters');
      }
      return request('uploads/presign', {
        prefix: 'v1/builder/r2',
        method: 'POST',
        body: { gameId, revisionId, byteLength, sha256 },
      });
    },
    confirmR2ApkUpload(artifactId) {
      if (typeof artifactId !== 'string' || !UUID_PATTERN.test(artifactId)) {
        throw new TypeError('Valid artifact UUID required');
      }
      return request(`uploads/${component(artifactId)}/confirm`, {
        prefix: 'v1/builder/r2',
        method: 'POST',
      });
    },
    metadataOptions: () => request('metadata-options'),
    games: () => request('games'),
    getGameRevenue: (game) => request(`games/${component(game)}/revenue`, { prefix: 'v1/builder' }),
    createGame({ name }, idempotencyKey) {
      return request('games', { method: 'POST', body: { name }, key: validKey(idempotencyKey) });
    },
    createRevision(game, { baseRevisionId }, idempotencyKey) {
      component(baseRevisionId);
      return request(`games/${component(game)}/revisions`, {
        method: 'POST', body: { baseRevisionId }, key: validKey(idempotencyKey),
      });
    },
    game: (game) => request(`games/${component(game)}`),
    revisions: (game) => request(`games/${component(game)}/revisions`),
    revision: (game, revision) => request(revisionPath(game, revision)),
    artifact: (game, revision) => request(`${revisionPath(game, revision)}/artifact`),
    review: (game, revision) => request(`${revisionPath(game, revision)}/review`),
    publication: (game, publication) => request(`games/${component(game)}/publications/${component(publication)}`),
    mutate(action, { game, revision, upload, body, idempotencyKey, etag }) {
      validKey(idempotencyKey);
      if (typeof etag !== 'string' || !/^"[^"\r\n]+"$/.test(etag)) {
        throw new TypeError('Explicit idempotency key and strong revision ETag required');
      }
      let path;
      let method;
      if (action === 'submit') {
        path = `games/${component(game)}/submit`;
        method = 'POST';
        body = { revisionId: revision };
        component(revision);
      } else {
        const operation = actions[action];
        if (!operation) throw new TypeError('Unsupported builder mutation');
        path = revisionPath(game, revision) + operation.suffix;
        if (operation.upload) path += `/${component(upload)}/finalize`;
        method = operation.method;
      }
      return request(path, { method, body, key: idempotencyKey, etag });
    },
  });
}
