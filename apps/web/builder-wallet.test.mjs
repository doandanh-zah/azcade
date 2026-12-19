import test from 'node:test';
import assert from 'node:assert/strict';
import { base58, builderOrigin, isBuilderOrigin, createBuilderWalletController, discoverBuilderWallets, BUILDER_SESSION_KEY, PRIVY_APP_ID } from './builder-wallet.mjs';

const address = '11111111111111111111111111111111';
function fixture({ change = '', rate = null, origin = builderOrigin, challengeOrigin = origin } = {}) {
  let clock = Date.parse('2026-12-16T00:00:00Z'), listener, signed, verified = false, revoked = 0;
  const account = { address, chains: ['solana:devnet'], features: ['solana:signMessage'] };
  const message = `${new URL(challengeOrigin).host} wants you to sign in with your Solana account:\n${address}\n\nSign in to AZCADE Builder.\n\nURI: ${challengeOrigin}/\nVersion: 1\nChain ID: solana:devnet\nNonce: example\nIssued At: 2026-12-16T00:00:00.000Z`;
  const wallet = { features: {
    'standard:connect': { connect: async () => ({ accounts: [account] }) },
    'standard:events': { on: (_, callback) => { listener = callback; return () => { listener = null; }; } },
    'solana:signMessage': { signMessage: async ({ message }) => {
      signed = message;
      if (change === 'account') listener();
      return [{ signedMessage: change === 'bytes' ? new Uint8Array() : message, signature: new Uint8Array(64).fill(1) }];
    } },
  } };
  const calls = [];
  const controller = createBuilderWalletController({ origin, now: () => clock, fetch: async (url, options) => {
    calls.push({ url, options });
    if (rate) return new Response('{}', { status: 429, headers: { 'Retry-After': rate } });
    if (url.endsWith('/challenge')) return Response.json({ message: change === 'context' ? message.replace('Chain ID: solana:devnet', 'Chain ID: solana:mainnet') : message, nonce: 'example', expiresAt: new Date(clock + 300000).toISOString() });
    if (url.endsWith('/verify')) {
      verified = true;
      const proof = JSON.parse(options.body);
      assert.equal(proof.message, message);
      assert.equal(proof.signature, base58(new Uint8Array(64).fill(1)));
      return Response.json({ token: 'synthetic-session', expiresAt: new Date(clock + 3600000).toISOString(), builder: { id: 'synthetic', wallet: change === 'identity' ? 'synthetic-other' : address } });
    }
    revoked++;
    return Response.json({ revoked: true });
  } });
  return { controller, wallet, calls, message, move: amount => { clock += amount; }, get signed() { return signed; }, get verified() { return verified; }, get revoked() { return revoked; } };
}

test('exact issued UTF-8 bytes, memory session and backend logout', async () => {
  const f = fixture();
  await f.controller.signIn(f.wallet, address);
  assert.deepEqual(f.signed, new TextEncoder().encode(f.message));
  assert.equal(f.controller.signedIn(), true);
  await f.controller.logout();
  assert.equal(f.revoked, 1);
  assert.equal(f.controller.signedIn(), false);
  assert.ok(f.calls.every(call => call.url.startsWith('https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api/v1/dev/auth/')));
});
test('wrong challenge context is rejected before wallet prompt', async () => {
  const f = fixture({ change: 'context' });
  await assert.rejects(f.controller.signIn(f.wallet, address), /Invalid builder challenge/);
  assert.equal(f.signed, undefined);
});
test('modified signed bytes and account changes never verify', async () => {
  for (const change of ['bytes', 'account']) {
    const f = fixture({ change });
    await assert.rejects(f.controller.signIn(f.wallet, address));
    assert.equal(f.verified, false);
    assert.equal(f.controller.signedIn(), false);
  }
});
test('wallet rejection and expired sessions stay signed out', async () => {
  const f = fixture();
  f.wallet.features['solana:signMessage'].signMessage = async () => { throw Error('Rejected'); };
  await assert.rejects(f.controller.signIn(f.wallet, address), /Rejected/);
  const valid = fixture();
  await valid.controller.signIn(valid.wallet, address);
  valid.move(3600001);
  assert.equal(valid.controller.signedIn(), false);
});
test('429 seconds/date cooldown suppresses requests and repeated prompts', async () => {
  for (const rate of ['30', 'Wed, 16 Dec 2026 00:00:30 GMT']) {
    const f = fixture({ rate });
    await assert.rejects(f.controller.signIn(f.wallet, address));
    assert.equal(f.controller.retryAt(), Date.parse('2026-12-16T00:00:30Z'));
    await assert.rejects(f.controller.signIn(f.wallet, address), /cooldown/);
    assert.equal(f.calls.length, 1);
  }
});
test('discovery registers early and late wallets without connecting', () => {
  const target = new EventTarget(), wallet = fixture().wallet;
  target.addEventListener('wallet-standard:app-ready', event => event.detail.register(wallet));
  const registry = discoverBuilderWallets(target);
  assert.deepEqual(registry.get(), [wallet]);
  registry.dispose();
  assert.deepEqual(registry.get(), []);
});
test('base58 preserves leading zeroes and origin must match', () => {
  assert.equal(base58(new Uint8Array([0, 0, 1])), '112');
  assert.throws(() => createBuilderWalletController({ origin: 'https://example.invalid', fetch }), /portal context/);
});
test('logout while a signature prompt is pending cannot verify or resurrect a session', async () => {
  const f = fixture();
  let finish, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  f.wallet.features['solana:signMessage'].signMessage = ({ message }) => {
    entered();
    return new Promise(resolve => { finish = () => resolve([{ signedMessage: message, signature: new Uint8Array(64) }]); });
  };
  const operation = f.controller.signIn(f.wallet, address);
  await waiting;
  await assert.rejects(f.controller.signIn(f.wallet, address), /pending/);
  await f.controller.logout();
  finish();
  await assert.rejects(operation, /changed/);
  assert.equal(f.verified, false);
  assert.equal(f.controller.signedIn(), false);
});
test('late registration and unregister update discovery without wallet connection', () => {
  const target = new EventTarget(), registry = discoverBuilderWallets(target), wallet = fixture().wallet;
  let unregister;
  const event = new Event('wallet-standard:register-wallet');
  Object.defineProperty(event, 'detail', { value: api => { unregister = api.register(wallet); } });
  target.dispatchEvent(event);
  assert.deepEqual(registry.get(), [wallet]);
  unregister();
  assert.deepEqual(registry.get(), []);
  registry.dispose();
});
test('fresh wallet consent chooses its sole account without a second connect', async () => {
  const f = fixture();
  f.wallet.accounts = [];
  const connect = f.wallet.features['standard:connect'].connect;
  let calls = 0;
  f.wallet.features['standard:connect'].connect = async () => { calls++; return connect(); };
  await f.controller.signIn(f.wallet);
  assert.equal(calls, 1);
  assert.equal(f.controller.signedIn(), true);
  const multiple = fixture();
  const original = multiple.wallet.features['standard:connect'].connect;
  multiple.wallet.features['standard:connect'].connect = async () => {
    const { accounts } = await original();
    return { accounts: [...accounts, { ...accounts[0], address: 'synthetic-second' }] };
  };
  await assert.rejects(multiple.controller.signIn(multiple.wallet), /Unsupported account/);
  assert.equal(multiple.calls.length, 0);
});
test('wallet unsubscribe failure or malformed cleanup cannot prevent logout revocation', async () => {
  for (const cleanup of [undefined, () => { throw Error('Wallet cleanup failed'); }]) {
    const f = fixture();
    f.wallet.features['standard:events'].on = () => cleanup;
    await f.controller.signIn(f.wallet, address);
    await f.controller.logout();
    assert.equal(f.controller.signedIn(), false);
    assert.equal(f.revoked, 1);
  }
});
test('wrong builder identity from verification is rejected and revoked', async () => {
  const f = fixture({ change: 'identity' });
  await assert.rejects(f.controller.signIn(f.wallet, address), /identity mismatch/);
  assert.equal(f.controller.signedIn(), false);
  assert.equal(f.revoked, 1);
});

test('only exact custom and legacy HTTPS origins enable real auth', async () => {
  for (const origin of [builderOrigin, 'https://azcade-builder.vercel.app']) {
    assert.equal(isBuilderOrigin(origin), true);
    const f = fixture({origin});
    await f.controller.signIn(f.wallet);
    assert.equal(f.controller.signedIn(), true);
  }
  for (const origin of ['http://azcade.zahdoan.space', 'https://azcade.zahdoan.space/', 'https://azcade.zahdoan.space.evil.invalid', 'https://preview.vercel.app', 'https://azcade.zahdoan.space:443']) {
    assert.equal(isBuilderOrigin(origin), false);
    assert.throws(() => createBuilderWalletController({origin, fetch}), /portal context/);
  }
});
test('cross-origin domain and URI challenges cannot be signed on either portal', async () => {
  for (const [origin, challengeOrigin] of [[builderOrigin, 'https://azcade-builder.vercel.app'], ['https://azcade-builder.vercel.app', builderOrigin]]) {
    const f = fixture({origin, challengeOrigin});
    await assert.rejects(f.controller.signIn(f.wallet), /Invalid builder challenge/);
    assert.equal(f.signed, undefined);
    assert.equal(f.verified, false);
  }
});

test('builder session persists in sessionStorage across reload and wipes on logout, 401, or expiry', async () => {
  assert.equal(PRIVY_APP_ID, 'cmxu4163r002u0hjo296jixkf');
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  let clock = Date.parse('2026-12-19T00:00:00Z');
  let return401 = false;
  const mockFetch = async () => {
    if (return401) return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED' } }), { status: 401 });
    return Response.json([]);
  };

  // Privy sign-in persists to sessionStorage
  const c1 = createBuilderWalletController({ origin: builderOrigin, fetch: mockFetch, now: () => clock, storage });
  c1.signInWithPrivyToken('eyJ.privy.token', { expiresAt: new Date(clock + 600000).toISOString() });
  assert.ok(store.has(BUILDER_SESSION_KEY));

  // Simulated reload with a new controller restores the session
  const c2 = createBuilderWalletController({ origin: builderOrigin, fetch: mockFetch, now: () => clock + 1000, storage });
  const restored = c2.restoreSession();
  assert.equal(restored?.builder?.authMethod, 'privy');
  assert.equal(c2.signedIn(), true);

  // HTTP 401 immediately wipes sessionStorage
  return401 = true;
  await assert.rejects(() => c2.crud.games());
  assert.equal(c2.signedIn(), false);
  assert.equal(store.has(BUILDER_SESSION_KEY), false);

  // Expiry wipes sessionStorage on restore
  return401 = false;
  c2.signInWithPrivyToken('eyJ.short.lived', { expiresAt: new Date(clock + 5000).toISOString() });
  assert.equal(store.has(BUILDER_SESSION_KEY), true);
  clock += 10000;
  const c3 = createBuilderWalletController({ origin: builderOrigin, fetch: mockFetch, now: () => clock, storage });
  assert.equal(c3.restoreSession(), null);
  assert.equal(store.has(BUILDER_SESSION_KEY), false);

  // Explicit logout wipes sessionStorage immediately
  c3.signInWithPrivyToken('eyJ.logout.test');
  assert.equal(store.has(BUILDER_SESSION_KEY), true);
  await c3.logout();
  assert.equal(store.has(BUILDER_SESSION_KEY), false);
});

test('interactive Privy Email OTP and OAuth flows persist sessionStorage and clear Privy on logout or 401', async () => {
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  const events = [];
  let return401 = false;
  let logoutShouldThrow = false;
  const mockPrivy = {
    async sendEmailCode(email) {
      events.push(['sendEmailCode', email]);
      return { success: true };
    },
    async loginWithEmailCode(email, code) {
      events.push(['loginWithEmailCode', email, code]);
      if (code !== '654321') throw new Error('Invalid verification code');
      return {
        token: null,
        user: { id: 'did:privy:builder1', linked_accounts: [{ type: 'email', address: email }] },
      };
    },
    async generateOAuthUrl(provider, redirectUri) {
      events.push(['generateOAuthUrl', provider, redirectUri]);
      return { url: `https://auth.privy.io/oauth/${provider}?redirect=${encodeURIComponent(redirectUri)}` };
    },
    async loginWithOAuthCode(code, state, provider) {
      events.push(['loginWithOAuthCode', code, state, provider]);
      return {
        token: 'eyJ.oauth.access.token',
        user: { id: 'did:privy:oauth1', linked_accounts: [{ type: 'google_oauth', email: 'dev@studio.gg' }] },
      };
    },
    async getAccessToken() {
      events.push(['getAccessToken']);
      return 'eyJ.email.access.token';
    },
    async logout() {
      events.push(['logout']);
      if (logoutShouldThrow) throw new Error('privy logout offline');
    },
  };
  const controller = createBuilderWalletController({
    origin: builderOrigin,
    storage,
    getPrivyClient: async () => mockPrivy,
    fetch: async () =>
      return401
        ? new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED' } }), { status: 401 })
        : Response.json([]),
  });

  // Invalid email and invalid 6-digit code are rejected before calling SDK
  await assert.rejects(() => controller.sendPrivyEmailCode('not-an-email'), /valid email/);
  await assert.rejects(() => controller.verifyPrivyEmailCode('builder@studio.com', '123'), /6-digit/);
  assert.equal(events.length, 0);

  // Email OTP happy path
  await controller.sendPrivyEmailCode('builder@studio.com');
  await assert.rejects(() => controller.verifyPrivyEmailCode('builder@studio.com', '000000'), /Invalid verification code/);
  assert.equal(controller.signedIn(), false);
  assert.equal(store.has(BUILDER_SESSION_KEY), false);

  const emailSession = await controller.verifyPrivyEmailCode('builder@studio.com', '654321');
  assert.equal(emailSession.builder.authMethod, 'privy');
  assert.equal(emailSession.builder.email, 'builder@studio.com');
  assert.equal(controller.signedIn(), true);
  assert.ok(store.get(BUILDER_SESSION_KEY).includes('eyJ.email.access.token'));

  // Explicit logout calls Privy logout best-effort and clears storage even if Privy logout throws
  logoutShouldThrow = true;
  await controller.logout();
  assert.equal(controller.signedIn(), false);
  assert.equal(store.has(BUILDER_SESSION_KEY), false);
  assert.ok(events.some(([name]) => name === 'logout'));

  // OAuth start validates provider and redirect URI
  logoutShouldThrow = false;
  await assert.rejects(() => controller.startPrivyOAuth('facebook', `${builderOrigin}/login`), /Unsupported OAuth provider/);
  await assert.rejects(() => controller.startPrivyOAuth('google', 'https://evil.invalid/login'), /Invalid OAuth redirect URI/);
  const { url } = await controller.startPrivyOAuth('google', `${builderOrigin}/login`);
  assert.match(url, /^https:\/\/auth\.privy\.io\/oauth\/google/);

  // OAuth callback completion persists sessionStorage and signs in
  const oauthSession = await controller.completePrivyOAuth({ code: 'auth-code-1', state: 'state-1', provider: 'google' });
  assert.equal(oauthSession.builder.authMethod, 'privy');
  assert.equal(oauthSession.builder.email, 'dev@studio.gg');
  assert.equal(controller.signedIn(), true);
  assert.ok(store.get(BUILDER_SESSION_KEY).includes('eyJ.oauth.access.token'));

  // 401 mid-session clears sessionStorage and triggers best-effort Privy logout
  const logoutsBefore401 = events.filter(([name]) => name === 'logout').length;
  return401 = true;
  await assert.rejects(() => controller.crud.games());
  await new Promise(setImmediate);
  assert.equal(controller.signedIn(), false);
  assert.equal(store.has(BUILDER_SESSION_KEY), false);
  assert.equal(events.filter(([name]) => name === 'logout').length, logoutsBefore401 + 1);
});
