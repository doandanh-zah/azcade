import { createBuilderClient } from './builder-client.mjs';

export const builderOrigin = 'https://azcade.zahdoan.space';
const legacyBuilderOrigin = 'https://azcade-builder.vercel.app';
export const isBuilderOrigin = origin => origin === builderOrigin || origin === legacyBuilderOrigin;
export const PRIVY_APP_ID = 'cmxu4163r002u0hjo296jixkf';
export const PRIVY_OAUTH_PROVIDERS = Object.freeze(['google', 'github', 'twitter']);
export const BUILDER_SESSION_KEY = 'azcade.builder.session.v1';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_PATTERN = /^\d{6}$/;
const api = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api';
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58(bytes) {
  let value = 0n;
  for (const byte of bytes) value = value * 256n + BigInt(byte);
  let result = '';
  while (value) { result = alphabet[Number(value % 58n)] + result; value /= 58n; }
  for (const byte of bytes) { if (byte) break; result = '1' + result; }
  return result;
}

// Wallet Standard registration handshake, no connection or signature on discovery.
export function discoverBuilderWallets(target = window) {
  const wallets = new Set();
  const registry = Object.freeze({ register(...entries) {
    for (const wallet of entries) wallets.add(wallet);
    return () => entries.forEach(wallet => wallets.delete(wallet));
  } });
  const register = event => { if (typeof event.detail === 'function') event.detail(registry); };
  target.addEventListener('wallet-standard:register-wallet', register);
  const ready = new Event('wallet-standard:app-ready');
  Object.defineProperty(ready, 'detail', { value: registry });
  target.dispatchEvent(ready);
  return Object.freeze({
    get: () => [...wallets].filter(wallet => wallet.features?.['standard:connect'] &&
      wallet.features?.['standard:events'] && wallet.features?.['solana:signMessage']),
    dispose: () => { target.removeEventListener('wallet-standard:register-wallet', register); wallets.clear(); },
  });
}

function extractPrivyIdentity(user, fallbackEmail = null) {
  const linked = Array.isArray(user?.linked_accounts) ? user.linked_accounts : [];
  const emailAccount = linked.find((item) => item?.type === 'email' && typeof item.address === 'string');
  const oauthAccount = linked.find((item) => typeof item?.email === 'string' && item.email);
  const email = emailAccount?.address || oauthAccount?.email || fallbackEmail || null;
  const id = typeof user?.id === 'string' && user.id.trim() ? user.id.trim() : 'privy-session';
  return {
    id,
    wallet: email || 'Privy',
    ...(email ? { email } : {}),
    authMethod: 'privy',
  };
}

export function createBuilderWalletController({ origin, fetch: send, now = Date.now, storage = null, getPrivyClient = null }) {
  if (!isBuilderOrigin(origin) || typeof send !== 'function') throw new TypeError('Builder portal context required');
  let retryAt = 0, generation = 0, busy = false, stop = () => {};
  let authMethod = null;
  let activeToken = null;
  let revocation = Promise.resolve();
  function saveStoredSession(record) {
    if (!storage || typeof storage.setItem !== 'function') return;
    try { storage.setItem(BUILDER_SESSION_KEY, JSON.stringify(record)); } catch { /* Storage unavailable. */ }
  }
  function clearStoredSession() {
    if (!storage || typeof storage.removeItem !== 'function') return;
    try { storage.removeItem(BUILDER_SESSION_KEY); } catch { /* Storage unavailable. */ }
  }
  function bestEffortPrivyLogout() {
    if (typeof getPrivyClient !== 'function') return Promise.resolve();
    return Promise.resolve()
      .then(() => getPrivyClient({ ifLoaded: true }))
      .then((privy) => (privy && typeof privy.logout === 'function' ? privy.logout() : undefined))
      .catch(() => {});
  }
  async function requirePrivyClient() {
    if (typeof getPrivyClient !== 'function') throw new Error('Privy client is unavailable');
    const privy = await getPrivyClient({ ifLoaded: false });
    if (!privy) throw new Error('Privy client is unavailable');
    return privy;
  }
  const client = createBuilderClient({
    baseUrl: api,
    now,
    onSessionChange: (next) => {
      activeToken = next?.token ?? null;
      if (!next) {
        const wasPrivy = authMethod === 'privy';
        authMethod = null;
        clearStoredSession();
        if (wasPrivy) bestEffortPrivyLogout();
      }
    },
    fetch: async (...args) => {
      const response = await send(...args);
      if (response.status === 429) {
        const header = response.headers.get('Retry-After');
        const delay = /^\d+$/.test(header ?? '') ? Number(header) * 1000 : Date.parse(header) - now();
        // Invalid or excessive cooldown fails closed until an explicit new controller.
        retryAt = Number.isFinite(delay) && delay >= 0 && delay <= 3600000 ? now() + delay : Infinity;
      }
      return response;
    },
  });
  function guard(epoch) {
    if (epoch !== generation) throw new Error('Wallet session changed');
  }
  function invalidate() {
    generation += 1;
    const prevMethod = authMethod;
    authMethod = null;
    activeToken = null;
    clearStoredSession();
    const unsubscribe = stop;
    stop = () => {};
    // Untrusted wallet cleanup must never prevent local/server session logout.
    try { if (typeof unsubscribe === 'function') unsubscribe(); } catch { /* Session cleanup continues. */ }
    if (prevMethod === 'privy') {
      client.clearSession();
      revocation = bestEffortPrivyLogout().then(() => ({ data: { revoked: false } }));
      return revocation;
    }
    // logout clears local state synchronously, even while revocation is pending.
    revocation = client.logout();
    revocation.catch(() => {});
    return revocation;
  }
  return Object.freeze({
    crud: Object.freeze(Object.fromEntries(["games","game","revision","review","metadataOptions","createGame","createRevision","mutate","presignR2ApkUpload","confirmR2ApkUpload"].map(name => [name, (...args) => client[name](...args)]))),
    signedIn: () => client.signedIn(),
    retryAt: () => retryAt,
    logout: invalidate,
    restoreSession() {
      if (!storage || typeof storage.getItem !== 'function') return null;
      let raw = null;
      try { raw = storage.getItem(BUILDER_SESSION_KEY); } catch { return null; }
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.token !== 'string' || !parsed.token || /\s/.test(parsed.token)) {
          clearStoredSession();
          return null;
        }
        const builder = parsed.builder;
        if (!builder || typeof builder !== 'object' || typeof builder.wallet !== 'string' || !builder.wallet) {
          clearStoredSession();
          return null;
        }
        const method = builder.authMethod === 'privy' ? 'privy' : 'phantom';
        const result = client.setSessionToken(parsed.token, { expiresAt: parsed.expiresAt ?? undefined });
        authMethod = method;
        return { builder: { ...builder, authMethod: method }, expiresAt: result.expiresAt };
      } catch {
        clearStoredSession();
        return null;
      }
    },
    signInWithPrivyToken(token, options) {
      if (busy) throw new Error('Sign-in already pending');
      if (now() < retryAt) throw new Error('Auth cooldown active');
      invalidate();
      const result = client.setSessionToken(token, options);
      authMethod = 'privy';
      const builder = options?.builder || { id: 'privy-session', wallet: 'Privy', authMethod: 'privy' };
      saveStoredSession({ token, expiresAt: result.expiresAt, builder });
      return {
        builder,
        expiresAt: result.expiresAt,
      };
    },
    async sendPrivyEmailCode(rawEmail) {
      if (busy) throw new Error('Sign-in already pending');
      if (now() < retryAt) throw new Error('Auth cooldown active');
      const email = String(rawEmail ?? '').trim();
      if (!EMAIL_PATTERN.test(email)) throw new Error('Enter a valid email address.');
      busy = true;
      try {
        const privy = await requirePrivyClient();
        await privy.sendEmailCode(email);
        return { email };
      } finally {
        busy = false;
      }
    },
    async verifyPrivyEmailCode(rawEmail, rawCode) {
      if (busy) throw new Error('Sign-in already pending');
      if (now() < retryAt) throw new Error('Auth cooldown active');
      const email = String(rawEmail ?? '').trim();
      const code = String(rawCode ?? '').trim();
      if (!EMAIL_PATTERN.test(email)) throw new Error('Enter a valid email address.');
      if (!OTP_PATTERN.test(code)) throw new Error('Enter the 6-digit verification code.');
      busy = true;
      try {
        await invalidate();
        const epoch = generation;
        const privy = await requirePrivyClient();
        const auth = await privy.loginWithEmailCode(email, code);
        guard(epoch);
        const token = typeof auth?.token === 'string' && auth.token.trim()
          ? auth.token.trim()
          : (typeof privy.getAccessToken === 'function' ? await privy.getAccessToken() : null);
        guard(epoch);
        if (typeof token !== 'string' || !token.trim() || /\s/.test(token.trim())) {
          throw new Error('Privy did not return an access token.');
        }
        const cleanToken = token.trim();
        const result = client.setSessionToken(cleanToken);
        authMethod = 'privy';
        const builder = extractPrivyIdentity(auth?.user, email);
        saveStoredSession({ token: cleanToken, expiresAt: result.expiresAt, builder });
        return { builder, expiresAt: result.expiresAt };
      } catch (error) {
        await invalidate().catch(() => {});
        throw error;
      } finally {
        busy = false;
      }
    },
    async startPrivyOAuth(provider, redirectUri = `${origin}/login`) {
      if (busy) throw new Error('Sign-in already pending');
      if (now() < retryAt) throw new Error('Auth cooldown active');
      if (!PRIVY_OAUTH_PROVIDERS.includes(provider)) throw new Error('Unsupported OAuth provider.');
      const targetRedirect = String(redirectUri || '');
      if (!targetRedirect.startsWith(`${origin}/login`)) throw new Error('Invalid OAuth redirect URI.');
      busy = true;
      try {
        const privy = await requirePrivyClient();
        const result = await privy.generateOAuthUrl(provider, targetRedirect);
        const url = typeof result?.url === 'string' ? result.url.trim() : '';
        if (!url || !url.startsWith('https://')) {
          throw new Error('Privy did not return a valid OAuth URL.');
        }
        return { url };
      } finally {
        busy = false;
      }
    },
    async completePrivyOAuth({ code, state, provider = null } = {}) {
      if (busy) throw new Error('Sign-in already pending');
      if (now() < retryAt) throw new Error('Auth cooldown active');
      const authCode = String(code ?? '').trim();
      const stateCode = String(state ?? '').trim();
      if (!authCode || !stateCode) throw new Error('Missing OAuth callback parameters.');
      const cleanProvider = PRIVY_OAUTH_PROVIDERS.includes(provider) ? provider : undefined;
      busy = true;
      try {
        await invalidate();
        const epoch = generation;
        const privy = await requirePrivyClient();
        const auth = await privy.loginWithOAuthCode(authCode, stateCode, cleanProvider);
        guard(epoch);
        const token = typeof auth?.token === 'string' && auth.token.trim()
          ? auth.token.trim()
          : (typeof privy.getAccessToken === 'function' ? await privy.getAccessToken() : null);
        guard(epoch);
        if (typeof token !== 'string' || !token.trim() || /\s/.test(token.trim())) {
          throw new Error('Privy did not return an access token.');
        }
        const cleanToken = token.trim();
        const result = client.setSessionToken(cleanToken);
        authMethod = 'privy';
        const builder = extractPrivyIdentity(auth?.user);
        saveStoredSession({ token: cleanToken, expiresAt: result.expiresAt, builder });
        return { builder, expiresAt: result.expiresAt };
      } catch (error) {
        await invalidate().catch(() => {});
        throw error;
      } finally {
        busy = false;
      }
    },
    async signIn(wallet, address) {
      if (busy) throw new Error('Sign-in already pending');
      if (now() < retryAt) throw new Error('Auth cooldown active');
      busy = true;
      try {
        await invalidate();
        const epoch = generation;
        const connect = wallet?.features?.['standard:connect'];
        const events = wallet?.features?.['standard:events'];
        const signer = wallet?.features?.['solana:signMessage'];
        if (!connect || !events || !signer) throw new Error('Unsupported wallet');
        const connected = await connect.connect();
        guard(epoch);
        const account = address === undefined && connected.accounts.length === 1
          ? connected.accounts[0] : connected.accounts.find(item => item.address === address);
        if (!account || !account.chains.includes('solana:devnet') ||
            !account.features.includes('solana:signMessage')) throw new Error('Unsupported account');
        address = account.address;
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw new Error('Invalid wallet address');
        stop = events.on('change', () => { invalidate(); });
        const { data } = await client.challenge(address);
        guard(epoch);
        const lines = typeof data?.message === 'string' ? data.message.split('\n') : [];
        if (lines[0] !== `${new URL(origin).host} wants you to sign in with your Solana account:` ||
            lines[1] !== address || lines.filter(line => line.startsWith('URI:')).join() !== `URI: ${origin}/` ||
            lines.filter(line => line.startsWith('Chain ID:')).join() !== 'Chain ID: solana:devnet' ||
            !data.nonce || !lines.includes(`Nonce: ${data.nonce}`) || Date.parse(data.expiresAt) <= now() ||
            !Number.isFinite(Date.parse(data.expiresAt))) throw new Error('Invalid builder challenge');
        const message = new TextEncoder().encode(data.message);
        const [signed] = await signer.signMessage({ account, message });
        guard(epoch);
        if (!(signed?.signature instanceof Uint8Array) || signed.signature.length !== 64 ||
            !(signed.signedMessage instanceof Uint8Array) || signed.signedMessage.length !== message.length ||
            !message.every((byte, index) => signed.signedMessage[index] === byte)) throw new Error('Wallet changed message');
        const result = await client.verify({ wallet: address, message: data.message, signature: base58(signed.signature) });
        guard(epoch);
        if (result.builder?.wallet !== address || typeof result.builder?.id !== 'string' || !result.builder.id) {
          throw new Error('Builder identity mismatch');
        }
        authMethod = 'phantom';
        const builder = { ...result.builder, authMethod: 'phantom' };
        if (activeToken) {
          saveStoredSession({ token: activeToken, expiresAt: result.expiresAt, builder });
        }
        return { builder, expiresAt: result.expiresAt };
      } catch (error) {
        await invalidate().catch(() => {});
        throw error;
      } finally { busy = false; }
    },
  });
}
