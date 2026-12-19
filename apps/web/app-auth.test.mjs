import {
  renderStorePreview,
  updateMetadataCounters,
} from "./game-workspace.mjs";
import {
  renderStudio,
  studioHeader,
  studioLogin,
  studioCreate,
} from "./studio.mjs";
import { renderAdminConsole } from "./admin-console.mjs";
import {
  adminApiBaseUrl,
  isAdminOrigin,
  createAdminClient,
  createAdminController,
} from "./admin-client.mjs";
import {
  publicRoute,
  renderPublic,
  fetchPublicCatalog,
  PUBLIC_CATALOG_API_BASE,
} from "./public-pages.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import * as state from "./state.mjs";
import { isBuilderOrigin, BUILDER_SESSION_KEY, PRIVY_APP_ID } from "./builder-wallet.mjs";
import { createDraftWorkspace } from "./draft-workspace.mjs";

const rawSource = await readFile(new URL("./app.mjs", import.meta.url), "utf8");
const source = rawSource.replace(
  /import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/g,
  "",
);

function createMemoryStorage(backing = new Map()) {
  return {
    backing,
    getItem(key) {
      return backing.has(key) ? backing.get(key) : null;
    },
    setItem(key, value) {
      backing.set(key, String(value));
    },
    removeItem(key) {
      backing.delete(key);
    },
  };
}

function portal({
  real = true,
  wallet = true,
  failure = false,
  cooldown = false,
  logoutResult = { data: { revoked: true } },
  logoutFailure = false,
  crud = null,
  fetch: customFetch = null,
  origin = real
    ? "https://azcade-builder.vercel.app"
    : "https://preview.invalid",
  initialUrl = "/dashboard",
  sharedStorage = null,
  privyAdapter = null,
} = {}) {
  let active = false,
    ticks,
    clicks,
    input,
    submits,
    changes,
    popstate,
    hashchange,
    verifies = 0,
    privyLogins = 0,
    lastPrivyToken = null,
    logouts = 0;
  const loadedModules = [];
  const externalRedirects = [];
  const storage = sharedStorage || createMemoryStorage();
  const screen = {
    querySelector: () => null,
    innerHTML: "",
    addEventListener(type, fn) {
      if (type === "click") clicks = fn;
      if (type === "input") input = fn;
      if (type === "submit") submits = fn;
      if (type === "change") changes = fn;
    },
  };
  const announcement = { textContent: "" };
  const initialParsed = new URL(initialUrl, origin);
  const location = {
    origin,
    pathname: initialParsed.pathname,
    search: initialParsed.search,
    hash: initialParsed.hash,
    assign(url) {
      externalRedirects.push(String(url));
    },
  };
  const currentFull = () => `${location.pathname}${location.search}${location.hash}`;
  const entries = [currentFull()];
  let entry = 0;
  function applyUrl(nextUrl) {
    const parsed = new URL(nextUrl, `${origin}${location.pathname}`);
    location.pathname = parsed.pathname;
    location.search = parsed.search;
    location.hash = parsed.hash;
  }
  const bodyClasses = new Set();
  const document = {
    title: "",
    querySelector: (selector) =>
      selector === "#app"
        ? screen
        : selector === "#announcement"
          ? announcement
          : selector === ".skip"
            ? { addEventListener() {} }
            : null,
    body: {
      classList: {
        toggle(name, force) {
          if (force) bodyClasses.add(name);
          else bodyClasses.delete(name);
        },
        has: (name) => bodyClasses.has(name),
      },
    },
  };
  const controller = {
    crud: crud || { games: async () => ({ data: [] }) },
    signedIn: () => active,
    retryAt: () => (cooldown ? Date.now() + 60000 : 0),
    restoreSession() {
      const raw = storage.getItem(BUILDER_SESSION_KEY);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed?.token || !parsed?.builder) return null;
        if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
          storage.removeItem(BUILDER_SESSION_KEY);
          return null;
        }
        active = true;
        lastPrivyToken = parsed.builder.authMethod === "privy" ? parsed.token : null;
        return { builder: parsed.builder, expiresAt: parsed.expiresAt ?? null };
      } catch {
        storage.removeItem(BUILDER_SESSION_KEY);
        return null;
      }
    },
    signInWithPrivyToken(token) {
      privyLogins++;
      lastPrivyToken = token;
      if (failure) throw Error("invalid-token");
      active = true;
      const builder = { id: "privy-session", wallet: "Privy", authMethod: "privy" };
      storage.setItem(BUILDER_SESSION_KEY, JSON.stringify({ token, expiresAt: null, builder }));
      return {
        builder,
        expiresAt: null,
      };
    },
    async sendPrivyEmailCode(rawEmail) {
      const email = String(rawEmail ?? "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error("Enter a valid email address.");
      const client = await context.getPrivyClient();
      await client.sendEmailCode(email);
      return { email };
    },
    async verifyPrivyEmailCode(rawEmail, rawCode) {
      const email = String(rawEmail ?? "").trim();
      const code = String(rawCode ?? "").trim();
      if (!/^\d{6}$/.test(code)) throw Error("Enter the 6-digit verification code.");
      const client = await context.getPrivyClient();
      const auth = await client.loginWithEmailCode(email, code);
      const token = auth?.token || (await client.getAccessToken());
      if (!token) throw Error("Privy did not return an access token.");
      privyLogins++;
      lastPrivyToken = token;
      active = true;
      const builder = { id: auth?.user?.id || "privy-session", wallet: email, email, authMethod: "privy" };
      storage.setItem(BUILDER_SESSION_KEY, JSON.stringify({ token, expiresAt: null, builder }));
      return { builder, expiresAt: null };
    },
    async startPrivyOAuth(provider, redirectUri) {
      const client = await context.getPrivyClient();
      return await client.generateOAuthUrl(provider, redirectUri);
    },
    async completePrivyOAuth({ code, state: stateCode, provider }) {
      const client = await context.getPrivyClient();
      const auth = await client.loginWithOAuthCode(code, stateCode, provider);
      const token = auth?.token || (await client.getAccessToken());
      if (!token) throw Error("Privy did not return an access token.");
      privyLogins++;
      lastPrivyToken = token;
      active = true;
      const builder = { id: auth?.user?.id || "privy-session", wallet: "Privy", authMethod: "privy" };
      storage.setItem(BUILDER_SESSION_KEY, JSON.stringify({ token, expiresAt: null, builder }));
      return { builder, expiresAt: null };
    },
    async signIn() {
      verifies++;
      if (failure) throw Error("cancelled");
      active = true;
      const builder = { wallet: "1".repeat(32), authMethod: "phantom" };
      const expiresAt = new Date(Date.now() + 3600000).toISOString();
      storage.setItem(BUILDER_SESSION_KEY, JSON.stringify({ token: "phantom-tok", expiresAt, builder }));
      return { builder, expiresAt };
    },
    async logout() {
      active = false;
      lastPrivyToken = null;
      storage.removeItem(BUILDER_SESSION_KEY);
      logouts++;
      if (privyAdapter) {
        const client = await context.getPrivyClient({ ifLoaded: true });
        if (client?.logout) await client.logout().catch(() => {});
      }
      if (failure || logoutFailure) throw Error("network");
      return logoutResult;
    },
  };
  let clipboardText = null;
  let clipboardFail = false;
  const context = {
    history: {
      replaceState(_a, _b, url) {
        applyUrl(url);
        entries[entry] = currentFull();
      },
      pushState(_a, _b, url) {
        applyUrl(url);
        entries.splice(++entry);
        entries.push(currentFull());
      },
    },
    FormData: function FormDataMock(form) {
      return Object.entries(form.values || {});
    },
    __azcadeLoadModule: async (specifier) => {
      loadedModules.push(specifier);
      const map = {
        "./studio.mjs": { renderStudio, studioHeader, studioLogin, studioCreate },
        "./draft-workspace.mjs": { createDraftWorkspace },
        "./game-workspace.mjs": { renderStorePreview, updateMetadataCounters },
        "./admin-console.mjs": { renderAdminConsole },
        "./admin-client.mjs": {
          adminApiBaseUrl,
          isAdminOrigin,
          createAdminClient,
          createAdminController,
        },
        "/privy-auth.mjs": {
          createPrivyBrowserClient: () => {
            if (!privyAdapter) throw new Error("No privyAdapter configured in test");
            return privyAdapter;
          },
        },
      };
      if (!map[specifier]) throw new Error(`Unknown lazy module: ${specifier}`);
      return map[specifier];
    },
    publicRoute,
    renderPublic,
    fetchPublicCatalog,
    PUBLIC_CATALOG_API_BASE,
    ...state,
    document,
    location,
    URL,
    URLSearchParams,
    localStorage: createMemoryStorage(),
    sessionStorage: storage,
    navigator: {
      clipboard: {
        async writeText(value) {
          if (clipboardFail) throw new Error("clipboard denied");
          clipboardText = value;
        },
      },
    },
    Date,
    setTimeout() {},
    setInterval(fn) {
      ticks = fn;
    },
    requestAnimationFrame() {},
    window: {
      location,
      fetch(...args) {
        if (customFetch) return customFetch(...args);
        throw Error("unexpected API request");
      },
      addEventListener(type, fn) {
        if (type === "popstate") popstate = fn;
        if (type === "hashchange") hashchange = fn;
      },
      scrollTo() {},
    },
    isBuilderOrigin,
    PRIVY_APP_ID,
    createBuilderWalletController: () => controller,
    discoverBuilderWallets: () => ({
      get: () => (wallet ? [{ name: "Phantom" }] : []),
    }),
    iconPaths: new Proxy({}, { get: () => ({ d: "" }) }),
  };
  vm.runInNewContext(source, context);
  const flush = async () => {
    for (let i = 0; i < 6; i++) await new Promise(setImmediate);
  };
  return {
    flush,
    html: () => screen.innerHTML,
    history: () => [...entries],
    loadedModules: () => [...loadedModules],
    externalRedirects: () => [...externalRedirects],
    storage: () => storage,
    async back() {
      if (entry) {
        applyUrl(entries[--entry]);
        await popstate();
        await flush();
      }
    },
    async forward() {
      if (entry + 1 < entries.length) {
        applyUrl(entries[++entry]);
        await popstate();
        await flush();
      }
    },
    owned: async (id) => {
      await clicks({
        target: {
          closest: (selector) =>
            selector === "[data-owned-game]" ? { dataset: { ownedGame: id } } : null,
        },
      });
      await flush();
    },
    path: () => currentFull(),
    classes: () => [...bodyClasses].sort(),
    message: () => announcement.textContent,
    editMetadata: (values) =>
      input({
        target: {
          closest: (selector) =>
            selector === '[data-workspace-form="metadata"]'
              ? {
                  values,
                  querySelector: () => null,
                  querySelectorAll: () => [],
                }
              : null,
        },
      }),
    typeName: (value) =>
      input({
        target: {
          closest: () => ({
            elements: { name: { value } },
            querySelector: () => ({ disabled: false, textContent: "" }),
          }),
        },
      }),
    submitCreate: async (name) => {
      await submits({
        preventDefault() {},
        target: {
          closest: (sel) =>
            sel === "[data-workspace-form]"
              ? {
                  dataset: { workspaceForm: "create" },
                  values: { name },
                }
              : null,
        },
      });
      await flush();
    },
    navigate: async (url) => {
      applyUrl(url);
      await context.handleRouteChange();
      await flush();
    },
    routeNavigate: async (url) => {
      applyUrl(url);
      await context.handleRouteChange();
      await flush();
    },
    clickLink: async (href, { metaKey = false, ctrlKey = false, target = "", button = 0 } = {}) => {
      let prevented = false;
      const anchor = {
        getAttribute: (name) => (name === "href" ? href : null),
        hasAttribute: () => false,
        target,
      };
      await clicks({
        button,
        metaKey,
        ctrlKey,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        preventDefault() {
          prevented = true;
        },
        target: {
          closest: (sel) => (sel === "a[href]" ? anchor : null),
        },
      });
      await flush();
      return { prevented };
    },
    workspace: async (workspaceAction) => {
      await clicks({
        target: {
          closest: (sel) =>
            sel === "[data-workspace-action]"
              ? { dataset: { workspaceAction } }
              : null,
        },
      });
      await flush();
    },
    click: async (action) => {
      await clicks({
        target: {
          closest: (sel) =>
            sel === "[data-action]" ? { dataset: { action } } : null,
        },
      });
      await flush();
    },
    adminClick: async (adminAction, dataset = {}) => {
      await clicks({
        target: {
          closest: (selector) =>
            selector === "[data-admin-action]"
              ? { dataset: { adminAction, ...dataset } }
              : null,
        },
      });
      await flush();
    },
    adminSubmit: async (adminForm, values = {}, dataset = {}) => {
      await submits({
        preventDefault() {},
        target: {
          closest: (selector) =>
            selector === "[data-admin-form]"
              ? { dataset: { adminForm, ...dataset }, values }
              : null,
        },
      });
      await flush();
    },
    builderSubmit: async (builderForm, values = {}) => {
      await submits({
        preventDefault() {},
        target: {
          closest: (selector) =>
            selector === "[data-builder-form]"
              ? { dataset: { builderForm }, values }
              : null,
        },
      });
      await flush();
    },
    privyOAuthClick: async (provider) => {
      await clicks({
        target: {
          closest: (selector) =>
            selector === "[data-privy-oauth]"
              ? { dataset: { privyOauth: provider } }
              : null,
        },
      });
      await flush();
    },
    privyActionClick: async (privyAction) => {
      await clicks({
        target: {
          closest: (selector) =>
            selector === "[data-privy-action]"
              ? { dataset: { privyAction } }
              : null,
        },
      });
      await flush();
    },
    copyValue: (copyValue, copyLabel = "Game ID", { fail = false } = {}) => {
      clipboardFail = fail;
      const btn = {
        dataset: { copyValue, copyLabel },
        textContent: "Copy",
        isConnected: true,
      };
      return clicks({
        target: {
          closest: (selector) => (selector === "[data-copy-value]" ? btn : null),
        },
      }).then(() => ({ buttonText: btn.textContent, clipboardText }));
    },
    selectApk: (file) =>
      changes({
        target: {
          matches: (sel) => sel === "[data-apk-file]",
          files: file ? [file] : [],
        },
      }),
    expire() {
      active = false;
      storage.removeItem(BUILDER_SESSION_KEY);
      ticks();
    },
    force401() {
      active = false;
      storage.removeItem(BUILDER_SESSION_KEY);
    },
    counts: () => ({ verifies, logouts }),
    privyState: () => ({ privyLogins, lastPrivyToken }),
    triggerHashChange: async (nextHash) => {
      location.hash = nextHash;
      if (hashchange) await hashchange();
      await flush();
    },
  };
}

test("app.mjs has zero static imports of heavy studio/workspace/admin modules", () => {
  const staticImports = [...rawSource.matchAll(/^import\s+[\s\S]*?from\s+["']([^"']+)["'];/gm)].map(
    (m) => m[1],
  );
  for (const forbidden of [
    "./admin-console.mjs",
    "./admin-client.mjs",
    "./draft-workspace.mjs",
    "./game-workspace.mjs",
    "./game-workspace-views.mjs",
    "./apk-upload.mjs",
    "./studio.mjs",
    "./owned-games.mjs",
  ]) {
    assert.ok(
      !staticImports.includes(forbidden),
      `app.mjs must lazy-load ${forbidden} via dynamic import()`,
    );
  }
});

test("clean History /URL navigation, legacy /#/path normalization, and lazy module caching", async () => {
  // Boot on legacy hash URL /#/catalog -> normalizes via replaceState to /catalog with zero studio/admin imports
  const page = portal({
    real: false,
    initialUrl: "/#/catalog",
  });
  await page.flush();
  assert.equal(page.path(), "/catalog");
  assert.deepEqual(page.loadedModules(), []);
  assert.match(page.html(), /AZCADE Seeker Catalog/);

  // Clicking an internal <a> intercepts via pushState
  const clickGuide = await page.clickLink("/guide");
  assert.equal(clickGuide.prevented, true);
  assert.equal(page.path(), "/guide");
  assert.match(page.html(), /Publishing Guide/);

  // Modified clicks and _blank are NOT intercepted
  const metaClick = await page.clickLink("/tools", { metaKey: true });
  assert.equal(metaClick.prevented, false);
  const blankClick = await page.clickLink("/tools", { target: "_blank" });
  assert.equal(blankClick.prevented, false);

  // In-page #waitlist anchor stays intact and is not rewritten to /waitlist
  const home = portal({ real: false, initialUrl: "/#waitlist" });
  await home.flush();
  assert.equal(home.path(), "/#waitlist");
  assert.match(home.html(), /id="waitlist"/);
  const anchorClick = await home.clickLink("#waitlist");
  assert.equal(anchorClick.prevented, false);

  // Back/forward via popstate
  await page.back();
  assert.equal(page.path(), "/catalog");
  await page.forward();
  assert.equal(page.path(), "/guide");

  // Navigating to /login lazy-loads studio modules once and caches them
  await page.clickLink("/login");
  assert.equal(page.path(), "/login");
  assert.ok(page.loadedModules().includes("./studio.mjs"));
  const countAfterFirstStudio = page.loadedModules().length;
  await page.clickLink("/dashboard");
  assert.equal(page.loadedModules().length, countAfterFirstStudio);

  // Legacy hash change #/login normalizes cleanly
  await page.triggerHashChange("#/studio");
  assert.equal(page.path(), "/studio");
});

test("stable portal authenticates, hides mock data and revokes logout", async () => {
  const page = portal();
  await page.flush();
  assert.match(page.html(), /Login/);
  await page.click("signin");
  assert.match(page.html(), /My games/);
  assert.doesNotMatch(
    page.html(),
    /New submission|Comet Courier|Block Bloom|Publication previews/,
  );
  await page.click("new");
  assert.equal(page.counts().verifies, 1);
  await page.click("logout");
  assert.equal(page.counts().logouts, 1);
  assert.match(page.message(), /revoked/);
});

test("missing provider, cancellation and cooldown never become mock success", async () => {
  for (const options of [
    { wallet: false },
    { failure: true },
    { cooldown: true },
  ]) {
    const page = portal(options);
    await page.flush();
    await page.click("signin");
    assert.doesNotMatch(
      page.html(),
      /Builder connected|Publication previews|New submission/,
    );
    if (options.cooldown) {
      assert.match(page.html(), /disabled/);
      assert.equal(page.counts().verifies, 0);
    } else
      assert.match(
        page.message(),
        options.wallet === false ? /enable Phantom/ : /not completed/,
      );
  }
});

test("session invalidation clears identity; preview stays explicitly mock", async () => {
  const page = portal();
  await page.flush();
  await page.click("signin");
  page.expire();
  assert.match(page.html(), /session ended/);
  const demo = portal({ real: false });
  await demo.flush();
  assert.match(demo.html(), /Login/);
  await demo.click("signin");
  assert.equal(demo.counts().verifies, 0);
  assert.match(demo.html(), /MOCK preview/);
});

test("logout claims revocation only with explicit server confirmation", async () => {
  for (const logoutResult of [null, {}, { data: { revoked: false } }]) {
    const page = portal({ logoutResult });
    await page.flush();
    await page.click("signin");
    await page.click("logout");
    assert.equal(page.message(), "Signed out.");
    assert.doesNotMatch(page.html(), /Builder connected/);
  }
  const uncertain = portal({ logoutFailure: true });
  await uncertain.flush();
  await uncertain.click("signin");
  await uncertain.click("logout");
  assert.match(uncertain.message(), /Server logout could not be confirmed/);
  assert.doesNotMatch(uncertain.html(), /Builder connected/);
});

test("custom domain uses real login and never falls back to mock on failed backend auth", async () => {
  for (const failure of [false, true]) {
    const page = portal({ origin: "https://azcade.zahdoan.space", failure });
    await page.flush();
    await page.click("signin");
    assert.equal(page.counts().verifies, 1);
    assert.doesNotMatch(
      page.html(),
      /Publication previews|Comet Courier|Block Bloom/,
    );
    if (failure) assert.match(page.message(), /not completed/);
    else assert.match(page.html(), /No games yet/);
  }
});

test("Studio routes keep their own meaning while preserving a named creation", async () => {
  const page = portal();
  await page.flush();
  await page.click("signin");
  await page.workspace("new");
  page.typeName("Retained draft");
  await page.navigate("/account");
  assert.match(page.html(), /Account &amp; session|Account & session/);
  assert.doesNotMatch(page.html(), /Create a new game/);
  await page.navigate("/dashboard");
  assert.match(page.html(), /No games yet/);
  assert.doesNotMatch(page.html(), /Create a new game/);
  await page.navigate("/studio");
  assert.match(page.html(), /Studio overview/);
  await page.navigate("/assets");
  assert.match(page.html(), /Studio assets &amp; team|Studio assets & team/);
  await page.navigate("/analytics");
  assert.match(page.html(), /Analytics &amp; payouts|Analytics & payouts/);
  await page.workspace("new");
  assert.match(page.html(), /Create a new game/);
  assert.match(page.html(), /value="Retained draft"/);
});

test("pending create keeps recovery notice and retry button on /new after switching views", async () => {
  const keys = [];
  let listCalls = 0;
  const createdGame = {
    id: "game-1",
    slug: "pending-game",
    draftRevisionId: "rev-1",
    publishedRevisionId: null,
  };
  const createdRevision = {
    id: "rev-1",
    metadata: { name: "Pending Game", screenshots: [] },
    review: { state: "draft" },
  };
  const page = portal({
    crud: {
      games: async () => {
        listCalls++;
        return { data: [] };
      },
      createGame: async (_body, idempotencyKey) => {
        keys.push(idempotencyKey);
        if (keys.length === 1) throw new Error("network timeout");
        return { data: { game: createdGame, revision: createdRevision } };
      },
      game: async () => ({ data: { game: createdGame } }),
      metadataOptions: async () => ({
        data: { categories: [], assets: [] },
      }),
      revision: async () => ({ data: createdRevision, etag: '"v1"' }),
      review: async () => ({
        data: { review: { state: "draft" }, decisions: [] },
      }),
    },
  });
  await page.flush();
  await page.click("signin");
  assert.equal(listCalls, 1);
  assert.equal(page.path(), "/studio");
  await page.workspace("new");
  page.typeName("Pending Game");
  await page.submitCreate("Pending Game");
  assert.equal(keys.length, 1);
  assert.match(page.html(), /Retry same save/);

  // Switch away to /studio (calls drafts.list() which clears state.message)
  await page.routeNavigate("/studio");
  assert.equal(listCalls, 2);
  assert.equal(keys.length, 1);
  assert.match(page.html(), /Retry same save/);

  // Return to /new: recovery notice and Retry same save must still be visible, with no auto-retry
  await page.routeNavigate("/new");
  assert.equal(keys.length, 1);
  assert.match(page.html(), /Create a new game/);
  assert.match(page.html(), /An earlier write is unconfirmed/);
  assert.match(page.html(), /data-workspace-action="retry">Retry same save/);

  // Explicit retry uses the exact same idempotency key and recovers cleanly
  await page.workspace("retry");
  assert.equal(keys.length, 2);
  assert.equal(keys[1], keys[0]);
  assert.match(page.path(), /^\/game\/game-1\/rev-1\/overview$/);
  assert.doesNotMatch(page.html(), /A previous write is unconfirmed/);
});

test("admin routes preserve full tail route, isolate shells and make zero builder API calls", async () => {
  let crudCalls = 0;
  const page = portal({
    initialUrl: "/",
    crud: new Proxy(
      {},
      {
        get: () => async () => {
          crudCalls++;
          throw new Error("unexpected builder API call");
        },
      },
    ),
  });
  await page.flush();

  // Public shell sets cs-page
  assert.deepEqual(page.classes(), ["cs-page"]);

  // Admin root and tail routes clear cs-page and make zero builder calls
  await page.routeNavigate("/admin");
  assert.deepEqual(page.classes(), []);
  assert.match(page.html(), /Sign in as Reviewer or Publisher/);
  assert.equal(crudCalls, 0);

  // Full tail route /admin/inspect/tide preserves the tide game key
  await page.routeNavigate("/admin/inspect/tide");
  assert.deepEqual(page.classes(), []);
  assert.match(page.html(), /Tide Tiles · Revision 1/);
  assert.doesNotMatch(page.html(), /Orbit Hop|studio\.novapixel\.orbithop/);
  assert.equal(crudCalls, 0);

  // Admin control and denied routes remain read-only with zero credentials or API calls
  await page.routeNavigate("/admin/control");
  assert.match(page.html(), /Admin control center/);
  await page.routeNavigate("/admin/denied");
  assert.match(page.html(), /Access denied/);
  assert.doesNotMatch(page.html(), /Preview access denied/);
  assert.equal(crudCalls, 0);
  assert.deepEqual(page.counts(), { verifies: 0, logouts: 0 });

  // Returning to Builder Studio and Public leaves no stale shell classes
  await page.routeNavigate("/studio");
  assert.deepEqual(page.classes(), []);
  assert.match(page.html(), /Login/);
  await page.routeNavigate("/");
  assert.deepEqual(page.classes(), ["cs-page"]);
  assert.equal(crudCalls, 0);
});

function navigationFixture({ gameRead } = {}) {
  const reads = [];
  const revisions = new Map(
    ["a", "b"].map((id) => [
      id,
      {
        id: "revision-" + id,
        gameId: id,
        submittedAt: null,
        metadata: {
          name: "Game " + id,
          description: "",
          maker: null,
          category: null,
          themeKey: null,
          icon: null,
          keyArt: null,
          screenshots: [],
        },
        review: { state: "draft", decisions: [] },
        artifact: null,
      },
    ]),
  );
  const game = (id) => ({
    id,
    slug: id,
    draftRevisionId: "revision-" + id,
    publishedRevisionId: null,
  });
  const crud = {
    games: async () => ({ data: [] }),
    game: async (id) => {
      reads.push(id);
      if (gameRead) await gameRead(id);
      return { data: { game: game(id) } };
    },
    metadataOptions: async () => ({
      data: { categories: [], themeKeys: [], assets: [] },
    }),
    revision: async (id) => ({ data: revisions.get(id), etag: '"opaque"' }),
    review: async (id) => ({
      data: { review: revisions.get(id).review, decisions: [] },
    }),
  };
  return { page: portal({ crud }), reads };
}

test("workspace screen changes retain browser Back and Forward entries without refetching a revision", async () => {
  const { page, reads } = navigationFixture();
  await page.flush();
  await page.click("signin");
  await page.owned("a");
  await page.workspace("listing");
  page.editMetadata({ name: "Unsaved Game a", description: "Local edits" });
  await page.workspace("artwork");
  assert.match(page.path(), /\/artwork$/);
  await page.back();
  assert.match(page.html(), /Store listing/);
  assert.match(page.path(), /\/listing$/);
  await page.back();
  assert.match(page.path(), /\/overview$/);
  await page.forward();
  await page.forward();
  assert.match(page.html(), /Choose approved artwork/);
  assert.match(page.html(), /Unsaved Game a/);
  assert.equal(reads.length, 1);
  assert.deepEqual(page.history(), [
    "/studio",
    "/game/a/revision-a/overview",
    "/game/a/revision-a/listing",
    "/game/a/revision-a/artwork",
  ]);
  await page.workspace("builds");
  await page.workspace("builds-security");
  await page.back();
  assert.match(page.path(), /\/builds$/);
  await page.workspace("review");
  await page.workspace("preflight");
  await page.back();
  assert.match(page.path(), /\/review$/);
});

test("latest browser destination wins when an earlier owned read is still pending", async () => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const { page, reads } = navigationFixture({
    gameRead: (id) => (id === "a" ? held : Promise.resolve()),
  });
  await page.flush();
  await page.click("signin");
  const opening = page.owned("a");
  await new Promise(setImmediate);
  const latest = page.routeNavigate("/game/b/revision-b/listing");
  release();
  await Promise.all([opening, latest]);
  assert.match(page.path(), /b\/revision-b\/listing$/);
  assert.match(page.html(), /Game b/);
  assert.doesNotMatch(page.html(), /Game a/);
  assert.deepEqual(reads, ["a", "b"]);
  assert.equal(page.history().length, 1);
});

test("public navigation responds while a workspace read is waiting", async () => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const { page } = navigationFixture({ gameRead: () => held });
  await page.flush();
  await page.click("signin");
  const opening = page.owned("a");
  await new Promise(setImmediate);
  await page.routeNavigate("/catalog");
  assert.match(page.html(), /AZCADE Seeker Catalog/);
  release();
  await opening;
  assert.equal(page.path(), "/catalog");
  assert.match(page.html(), /AZCADE Seeker Catalog/);
});

test("canonical admin console is isolated from builder session and wires live 3-button flows while non-canonical stays read-only MOCK", async () => {
  const gameId = "11111111-1111-4111-8111-111111111111";
  const revisionId = "22222222-2222-4222-8222-222222222222";
  const requests = [];
  const page = portal({
    origin: "https://azcade.zahdoan.space",
    fetch: async (url, init) => {
      requests.push({
        url,
        method: init.method,
        auth: init.headers.Authorization,
        body: init.body,
      });
      if (url.endsWith("/v1/admin/reviews")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                gameId,
                slug: "orbit-hop",
                revisionId,
                version: 2,
                reviewState: "inReview",
                metadata: { name: "Orbit Hop" },
                submittedAt: "2026-12-19T00:00:00.000Z",
                isPublished: true,
                publishedRevisionId: revisionId,
                artifact: {
                  id: "33333333-3333-4333-8333-333333333333",
                  objectKey: "games/orbit-hop/v2.apk",
                  byteLength: 2048,
                  sha256: "c".repeat(64),
                  status: "uploaded",
                },
                latestReason: null,
                updatedAt: "2026-12-19T01:00:00.000Z",
              },
            ],
          }),
        };
      }
      if (url.endsWith("/approve")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            gameId,
            revisionId,
            publishedRevisionId: revisionId,
            status: "published",
            version: 2,
          }),
        };
      }
      if (url.endsWith("/reject")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            gameId,
            revisionId,
            status: "changesRequested",
            reason: "Needs fix",
            version: 2,
          }),
        };
      }
      if (url.endsWith("/unpublish")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ gameId, status: "unpublished" }),
        };
      }
      throw new Error(`Unexpected admin URL: ${url}`);
    },
  });
  await page.flush();

  // Builder sign-in does NOT grant admin access
  await page.click("signin");
  await page.routeNavigate("/admin/queue");
  assert.match(page.html(), /Admin sign-in required/);
  assert.equal(requests.length, 0);

  // Explicit admin token sign-in loads live queue and stores isolated admin session
  await page.routeNavigate("/admin/login");
  await page.adminSubmit("signin", { token: "admin_secret_token" });
  assert.equal(page.path(), "/admin/queue");
  assert.match(page.html(), /Orbit Hop/);
  assert.equal(requests[0].auth, "Bearer admin_secret_token");
  assert.ok(page.storage().getItem("azcade.admin.session.v1"));

  // 3 buttons: Approve, Reject, Unpublish
  await page.adminClick("approve", { gameId, revisionId });
  assert.match(page.message(), /Approved and published/);
  await page.adminSubmit("reject", { reason: "Needs fix" }, { gameId, revisionId });
  assert.match(page.message(), /Rejected revision/);
  await page.adminSubmit("unpublish", { reason: "Kill switch" }, { gameId });
  assert.match(page.message(), /Unpublished game/);

  // Sign out clears isolated admin session and loaded items
  await page.adminClick("signout");
  assert.equal(page.path(), "/admin/login");
  assert.doesNotMatch(page.html(), /Orbit Hop/);
  assert.equal(page.storage().getItem("azcade.admin.session.v1"), null);

  // Non-canonical origin stays read-only MOCK with zero network calls
  let previewCalls = 0;
  const preview = portal({
    real: false,
    fetch: async () => {
      previewCalls += 1;
      throw new Error("should not call fetch");
    },
  });
  await preview.flush();
  await preview.routeNavigate("/admin/queue");
  assert.match(preview.html(), /Proposed Admin API · Backend dependency/);
  assert.equal(previewCalls, 0);
});

test("canonical builder login is Privy-first, persists across reload in sessionStorage, and wipes on Sign out or 401", async () => {
  let gamesCalls = 0;
  const sharedStorage = createMemoryStorage();
  const crud = {
    games: async () => {
      gamesCalls += 1;
      return { data: [] };
    },
  };
  const page = portal({
    origin: "https://azcade.zahdoan.space",
    initialUrl: "/login",
    sharedStorage,
    crud,
  });
  await page.flush();

  // Privy is primary login above divider; Phantom is secondary below
  const loginHtml = page.html();
  assert.match(loginHtml, /Continue with Privy/);
  assert.match(loginHtml, /cmxu4163r002u0hjo296jixkf/);
  assert.match(loginHtml, /Or continue with Solana wallet/);
  assert.match(loginHtml, /Continue with Phantom/);
  assert.match(loginHtml, /data-builder-form="privy-signin"/);
  assert.ok(
    loginHtml.indexOf("Continue with Privy") < loginHtml.indexOf("Or continue with Solana wallet"),
  );
  assert.ok(
    loginHtml.indexOf("Or continue with Solana wallet") < loginHtml.indexOf("Continue with Phantom"),
  );

  // Reject whitespace/empty tokens
  await page.builderSubmit("privy-signin", { token: "   " });
  assert.equal(page.privyState().privyLogins, 0);
  assert.match(page.message(), /valid Privy access token/i);

  // Valid Privy token authenticates, persists in sessionStorage, and navigates to /studio
  await page.builderSubmit("privy-signin", { token: "eyJhbGciOiJFUzI1NiJ9.payload.sig" });
  assert.equal(page.privyState().privyLogins, 1);
  assert.equal(page.privyState().lastPrivyToken, "eyJhbGciOiJFUzI1NiJ9.payload.sig");
  assert.ok(sharedStorage.getItem(BUILDER_SESSION_KEY));
  assert.equal(gamesCalls, 1);
  assert.equal(page.path(), "/studio");
  assert.match(page.html(), /Privy session/);

  // Simulated page reload restores Privy session automatically from sessionStorage
  const reloaded = portal({
    origin: "https://azcade.zahdoan.space",
    initialUrl: "/studio",
    sharedStorage,
    crud,
  });
  await reloaded.flush();
  assert.match(reloaded.html(), /Privy session/);
  assert.match(reloaded.html(), /Studio overview/);
  assert.equal(gamesCalls, 2);

  await reloaded.routeNavigate("/account");
  assert.match(reloaded.html(), /Privy JWT Bearer \(cmxu4163r002u0hjo296jixkf\)/);

  // Sign out wipes sessionStorage immediately
  await reloaded.click("logout");
  assert.equal(sharedStorage.getItem(BUILDER_SESSION_KEY), null);
  assert.match(reloaded.html(), /Login to AZCADE/);

  // 401 during initial games read clears Privy session and sessionStorage immediately
  const rejectedStorage = createMemoryStorage();
  let rejectedPage;
  rejectedPage = portal({
    origin: "https://azcade.zahdoan.space",
    initialUrl: "/login",
    sharedStorage: rejectedStorage,
    crud: {
      games: async () => {
        rejectedPage.force401();
        throw { status: 401 };
      },
    },
  });
  await rejectedPage.flush();
  await rejectedPage.builderSubmit("privy-signin", { token: "expired.jwt.token" });
  assert.match(rejectedPage.message(), /rejected/i);
  assert.match(rejectedPage.html(), /Login to AZCADE/);
  assert.equal(rejectedStorage.getItem(BUILDER_SESSION_KEY), null);

  // Non-canonical origin hides Privy token form and makes zero network calls
  let previewCalls = 0;
  const preview = portal({
    real: false,
    initialUrl: "/login",
    fetch: async () => {
      previewCalls += 1;
      throw new Error("unexpected fetch on non-canonical origin");
    },
  });
  await preview.flush();
  assert.doesNotMatch(preview.html(), /data-builder-form="privy-signin"/);
  await preview.builderSubmit("privy-signin", { token: "ignored.token" });
  assert.equal(preview.privyState().privyLogins, 0);
  assert.equal(previewCalls, 0);
});

test("Settings copy action copies Game ID with honest clipboard feedback", async () => {
  const page = portal({ origin: "https://azcade.zahdoan.space" });
  await page.flush();
  const ok = await page.copyValue("11111111-1111-4111-8111-111111111111", "Game ID");
  assert.equal(ok.buttonText, "Copied");
  assert.equal(ok.clipboardText, "11111111-1111-4111-8111-111111111111");
  assert.equal(page.message(), "Game ID copied");

  const denied = await page.copyValue("11111111-1111-4111-8111-111111111111", "Game ID", {
    fail: true,
  });
  assert.equal(denied.buttonText, "Copy failed");
  assert.match(page.message(), /Could not access clipboard/);
});

test("interactive Privy Email OTP, OAuth redirect/callback, sign-out, and lazy-load isolation", async () => {
  const sdkEvents = [];
  const privyAdapter = {
    async sendEmailCode(email) {
      sdkEvents.push(["sendEmailCode", email]);
      return { success: true };
    },
    async loginWithEmailCode(email, code) {
      sdkEvents.push(["loginWithEmailCode", email, code]);
      if (code !== "123456") throw new Error("Invalid verification code");
      return { token: null, user: { id: "did:privy:dev1" } };
    },
    async generateOAuthUrl(provider, redirectUri) {
      sdkEvents.push(["generateOAuthUrl", provider, redirectUri]);
      return { url: `https://auth.privy.io/oauth/${provider}?redirect_to=${encodeURIComponent(redirectUri)}` };
    },
    async loginWithOAuthCode(code, stateCode, provider) {
      sdkEvents.push(["loginWithOAuthCode", code, stateCode, provider]);
      return { token: "eyJ.oauth.jwt", user: { id: "did:privy:oauth1" } };
    },
    async getAccessToken() {
      sdkEvents.push(["getAccessToken"]);
      return "eyJ.email.otp.jwt";
    },
    async logout() {
      sdkEvents.push(["logout"]);
    },
  };

  // Public landing and catalog NEVER load /privy-auth.mjs
  const pub = portal({
    origin: "https://azcade.zahdoan.space",
    initialUrl: "/",
    privyAdapter,
  });
  await pub.flush();
  assert.ok(!pub.loadedModules().includes("/privy-auth.mjs"));

  // Canonical /login: Email OTP invalid email & invalid code never fall back to mock
  const sharedStorage = createMemoryStorage();
  const page = portal({
    origin: "https://azcade.zahdoan.space",
    initialUrl: "/login",
    sharedStorage,
    privyAdapter,
  });
  await page.flush();
  assert.match(page.html(), /data-builder-form="privy-email-send"/);
  assert.match(page.html(), /data-privy-oauth="google"/);

  await page.builderSubmit("privy-email-send", { email: "bad-email" });
  assert.match(page.message(), /valid email/i);
  assert.equal(sdkEvents.length, 0);

  // Email OTP happy path: send code -> OTP screen -> invalid code error -> valid code -> /studio
  await page.builderSubmit("privy-email-send", { email: "builder@studio.com" });
  assert.ok(page.loadedModules().includes("/privy-auth.mjs"));
  assert.match(page.html(), /data-builder-form="privy-email-verify"/);
  assert.match(page.html(), /builder@studio\.com/);

  await page.builderSubmit("privy-email-verify", { email: "builder@studio.com", code: "000000" });
  assert.match(page.message(), /Invalid verification code/);
  assert.equal(page.path(), "/login");
  assert.equal(sharedStorage.getItem(BUILDER_SESSION_KEY), null);

  await page.builderSubmit("privy-email-verify", { email: "builder@studio.com", code: "123456" });
  assert.equal(page.path(), "/studio");
  assert.equal(page.privyState().lastPrivyToken, "eyJ.email.otp.jwt");
  assert.ok(sharedStorage.getItem(BUILDER_SESSION_KEY));

  // Sign out calls Privy adapter logout AND clears sessionStorage
  await page.click("logout");
  assert.equal(sharedStorage.getItem(BUILDER_SESSION_KEY), null);
  assert.ok(sdkEvents.some(([name]) => name === "logout"));

  // OAuth start redirects to Privy OAuth URL
  await page.routeNavigate("/login");
  await page.privyOAuthClick("google");
  assert.equal(page.externalRedirects().length, 1);
  assert.match(page.externalRedirects()[0], /^https:\/\/auth\.privy\.io\/oauth\/google/);

  // OAuth callback completes login, cleans query params, persists sessionStorage, and navigates to /studio
  const oauthStorage = createMemoryStorage();
  const callbackPage = portal({
    origin: "https://azcade.zahdoan.space",
    initialUrl: "/login?privy_oauth_code=code123&privy_oauth_state=state456&privy_oauth_provider=google",
    sharedStorage: oauthStorage,
    privyAdapter,
  });
  await callbackPage.flush();
  assert.equal(callbackPage.path(), "/studio");
  assert.equal(callbackPage.privyState().lastPrivyToken, "eyJ.oauth.jwt");
  assert.ok(oauthStorage.getItem(BUILDER_SESSION_KEY));
  assert.ok(!callbackPage.history().some((entry) => entry.includes("privy_oauth_code")));

  // Non-canonical origin makes zero Privy SDK calls and never loads /privy-auth.mjs
  const previewEventsBefore = sdkEvents.length;
  const preview = portal({
    real: false,
    initialUrl: "/login?privy_oauth_code=ignored&privy_oauth_state=ignored",
    privyAdapter,
  });
  await preview.flush();
  await preview.builderSubmit("privy-email-send", { email: "builder@studio.com" });
  await preview.privyOAuthClick("google");
  assert.equal(sdkEvents.length, previewEventsBefore);
  assert.ok(!preview.loadedModules().includes("/privy-auth.mjs"));
});
