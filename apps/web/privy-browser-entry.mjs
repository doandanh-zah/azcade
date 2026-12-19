import Privy, { LocalStorage } from "@privy-io/js-sdk-core";

export function createPrivyBrowserClient({ appId, storage = null } = {}) {
  if (typeof appId !== "string" || !appId.trim()) {
    throw new TypeError("Valid Privy appId required");
  }
  const client = new Privy({
    appId: appId.trim(),
    storage: storage || new LocalStorage(),
  });
  let readyPromise = null;

  function ensureReady() {
    if (!readyPromise) {
      readyPromise = Promise.resolve()
        .then(() => client.initialize())
        .catch((error) => {
          readyPromise = null;
          throw error;
        });
    }
    return readyPromise;
  }

  async function resolveToken(authResult) {
    const token =
      (await client.getAccessToken()) ||
      authResult?.token ||
      authResult?.privy_access_token ||
      null;
    return typeof token === "string" && token.trim() ? token.trim() : null;
  }

  return Object.freeze({
    async sendEmailCode(email) {
      await ensureReady();
      return await client.auth.email.sendCode(email);
    },
    async loginWithEmailCode(email, code) {
      await ensureReady();
      const auth = await client.auth.email.loginWithCode(email, code);
      const token = await resolveToken(auth);
      return { token, user: auth?.user ?? null };
    },
    async generateOAuthUrl(provider, redirectUri) {
      await ensureReady();
      const result = await client.auth.oauth.generateURL(provider, redirectUri);
      return { url: result?.url ?? "" };
    },
    async loginWithOAuthCode(code, state, provider) {
      await ensureReady();
      const auth = await client.auth.oauth.loginWithCode(
        code,
        state,
        provider || undefined,
      );
      const token = await resolveToken(auth);
      return { token, user: auth?.user ?? null };
    },
    async getAccessToken() {
      await ensureReady();
      return await client.getAccessToken();
    },
    async logout() {
      await ensureReady();
      await client.auth.logout();
    },
  });
}
