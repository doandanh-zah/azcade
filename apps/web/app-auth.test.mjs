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
import { isBuilderOrigin } from "./builder-wallet.mjs";
import { createDraftWorkspace } from "./draft-workspace.mjs";
const source = (
  await readFile(new URL("./app.mjs", import.meta.url), "utf8")
).replace(/import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/g, "");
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
} = {}) {
  let active = false,
    ticks,
    clicks,
    input,
    submits,
    changes,
    hashchange,
    verifies = 0,
    privyLogins = 0,
    lastPrivyToken = null,
    logouts = 0,
    storageWrites = 0;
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
  const location = { origin, hash: "#/dashboard" };
  const entries = [location.hash];
  let entry = 0;
  const bodyClasses = new Set();
  const document = {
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
    signInWithPrivyToken(token) {
      privyLogins++;
      lastPrivyToken = token;
      if (failure) throw Error("invalid-token");
      active = true;
      return {
        builder: { id: "privy-session", wallet: "Privy", authMethod: "privy" },
        expiresAt: null,
      };
    },
    async signIn() {
      verifies++;
      if (failure) throw Error("cancelled");
      active = true;
      return { builder: { wallet: "1".repeat(32) } };
    },
    async logout() {
      active = false;
      lastPrivyToken = null;
      logouts++;
      if (failure || logoutFailure) throw Error("network");
      return logoutResult;
    },
  };
  let clipboardText = null;
  let clipboardFail = false;
  const storageSpy = {
    setItem() { storageWrites++; },
    getItem() { return null; },
    removeItem() {},
  };
  const context = {
    history: {
      replaceState(_a, _b, hash) {
        location.hash = hash;
        entries[entry] = hash;
      },
      pushState(_a, _b, hash) {
        entries.splice(++entry);
        entries.push(hash);
        location.hash = hash;
      },
    },
    FormData: function FormDataMock(form) {
      return Object.entries(form.values || {});
    },
    renderStorePreview,
    updateMetadataCounters,
    renderStudio,
    studioHeader,
    studioLogin,
    studioCreate,
    renderAdminConsole,
    adminApiBaseUrl,
    isAdminOrigin,
    createAdminClient,
    createAdminController,
    publicRoute,
    renderPublic,
    fetchPublicCatalog,
    PUBLIC_CATALOG_API_BASE,
    ...state,
    createDraftWorkspace,
    document,
    location,
    localStorage: storageSpy,
    sessionStorage: storageSpy,
    navigator: {
      clipboard: {
        async writeText(value) {
          if (clipboardFail) throw new Error("clipboard denied");
          clipboardText = value;
        },
      },
    },
    Date,
    URLSearchParams,
    setTimeout() {},
    setInterval(fn) {
      ticks = fn;
    },
    requestAnimationFrame() {},
    window: {
      fetch(...args) {
        if (customFetch) return customFetch(...args);
        throw Error("unexpected API request");
      },
      addEventListener(type, fn) {
        if (type === "hashchange") hashchange = fn;
      },
      scrollTo() {},
    },
    isBuilderOrigin,
    createBuilderWalletController: () => controller,
    discoverBuilderWallets: () => ({
      get: () => (wallet ? [{ name: "Phantom" }] : []),
    }),
    iconPaths: new Proxy({}, { get: () => ({ d: "" }) }),
  };
  vm.runInNewContext(source, context);
  return {
    html: () => screen.innerHTML,
    history: () => [...entries],
    async back() {
      if (entry) { location.hash = entries[--entry]; await hashchange(); }
    },
    async forward() {
      if (entry + 1 < entries.length) { location.hash = entries[++entry]; await hashchange(); }
    },
    owned: (id) => clicks({ target: { closest: (selector) =>
      selector === "[data-owned-game]" ? { dataset: { ownedGame: id } } : null } }),

    hash: () => location.hash,
    classes: () => [...bodyClasses].sort(),
    message: () => announcement.textContent,
    editMetadata: (values) => input({ target: { closest: (selector) =>
      selector === '[data-workspace-form="metadata"]' ? {
        values, querySelector: () => null, querySelectorAll: () => [],
      } : null } }),
    typeName: (value) =>
      input({
        target: {
          closest: () => ({
            elements: { name: { value } },
            querySelector: () => ({ disabled: false, textContent: "" }),
          }),
        },
      }),
    submitCreate: (name) =>
      submits({
        preventDefault() {},
        target: {
          closest: (sel) => sel === "[data-workspace-form]" ? ({
            dataset: { workspaceForm: "create" },
            values: { name },
          }) : null,
        },
      }),
    navigate: (hash) => {
      location.hash = hash;
      context.render();
    },
    hashNavigate: async (hash) => {
      location.hash = hash;
      await hashchange();
    },
    workspace: (workspaceAction) =>
      clicks({ target: { closest: (sel) => sel === "[data-workspace-action]" ? { dataset: { workspaceAction } } : null } }),
    click: (action) =>
      clicks({ target: { closest: (sel) => sel === "[data-action]" ? { dataset: { action } } : null } }),
    adminClick: (adminAction, dataset = {}) =>
      clicks({
        target: {
          closest: (selector) =>
            selector === "[data-admin-action]"
              ? { dataset: { adminAction, ...dataset } }
              : null,
        },
      }),
    adminSubmit: (adminForm, values = {}, dataset = {}) =>
      submits({
        preventDefault() {},
        target: {
          closest: (selector) =>
            selector === "[data-admin-form]"
              ? { dataset: { adminForm, ...dataset }, values }
              : null,
        },
      }),
    builderSubmit: (builderForm, values = {}) =>
      submits({
        preventDefault() {},
        target: {
          closest: (selector) =>
            selector === "[data-builder-form]"
              ? { dataset: { builderForm }, values }
              : null,
        },
      }),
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
      ticks();
    },
    force401() {
      active = false;
    },
    counts: () => ({ verifies, logouts }),
    privyState: () => ({ privyLogins, lastPrivyToken, storageWrites }),
  };
}
test("stable portal authenticates, hides mock data and revokes logout", async () => {
  const page = portal();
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
  await page.click("signin");
  page.expire();
  assert.match(page.html(), /session ended/);
  const demo = portal({ real: false });
  assert.match(demo.html(), /Login/);
  await demo.click("signin");
  assert.equal(demo.counts().verifies, 0);
  assert.match(demo.html(), /MOCK preview/);
});
test("logout claims revocation only with explicit server confirmation", async () => {
  for (const logoutResult of [null, {}, { data: { revoked: false } }]) {
    const page = portal({ logoutResult });
    await page.click("signin");
    await page.click("logout");
    assert.equal(page.message(), "Signed out.");
    assert.doesNotMatch(page.html(), /Builder connected/);
  }
  const uncertain = portal({ logoutFailure: true });
  await uncertain.click("signin");
  await uncertain.click("logout");
  assert.match(uncertain.message(), /Server logout could not be confirmed/);
  assert.doesNotMatch(uncertain.html(), /Builder connected/);
});

test("custom domain uses real login and never falls back to mock on failed backend auth", async () => {
  for (const failure of [false, true]) {
    const page = portal({ origin: "https://azcade.zahdoan.space", failure });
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
  await page.click("signin");
  await page.workspace("new");
  page.typeName("Retained draft");
  page.navigate("#/account");
  assert.match(page.html(), /Account &amp; session|Account & session/);
  assert.doesNotMatch(page.html(), /Create a new game/);
  page.navigate("#/dashboard");
  assert.match(page.html(), /No games yet/);
  assert.doesNotMatch(page.html(), /Create a new game/);
  page.navigate("#/studio");
  assert.match(page.html(), /Studio overview/);
  page.navigate("#/assets");
  assert.match(page.html(), /Studio assets &amp; team|Studio assets & team/);
  page.navigate("#/analytics");
  assert.match(page.html(), /Analytics &amp; payouts|Analytics & payouts/);
  await page.workspace("new");
  assert.match(page.html(), /Create a new game/);
  assert.match(page.html(), /value="Retained draft"/);
});

test("pending create keeps recovery notice and retry button on #/new after switching views", async () => {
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
  await page.click("signin");
  assert.equal(listCalls, 1);
  assert.equal(page.hash(), "#/studio");
  await page.workspace("new");
  page.typeName("Pending Game");
  await page.submitCreate("Pending Game");
  assert.equal(keys.length, 1);
  assert.match(page.html(), /Retry same save/);

  // Switch away to #/studio (calls drafts.list() which clears state.message)
  await page.hashNavigate("#/studio");
  assert.equal(listCalls, 2);
  assert.equal(keys.length, 1);
  assert.match(page.html(), /Retry same save/);

  // Return to #/new: recovery notice and Retry same save must still be visible, with no auto-retry
  await page.hashNavigate("#/new");
  assert.equal(keys.length, 1);
  assert.match(page.html(), /Create a new game/);
  assert.match(page.html(), /An earlier write is unconfirmed/);
  assert.match(page.html(), /data-workspace-action="retry">Retry same save/);

  // Explicit retry uses the exact same idempotency key and recovers cleanly
  await page.workspace("retry");
  assert.equal(keys.length, 2);
  assert.equal(keys[1], keys[0]);
  assert.match(page.hash(), /^#\/game\/game-1\/rev-1\/overview$/);
  assert.doesNotMatch(page.html(), /A previous write is unconfirmed/);
});

test("admin routes preserve full tail route, isolate shells and make zero builder API calls", async () => {
  let crudCalls = 0;
  const page = portal({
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

  // Public shell sets cs-page
  await page.hashNavigate("#/");
  assert.deepEqual(page.classes(), ["cs-page"]);

  // Admin root and tail routes clear cs-page and make zero builder calls
  await page.hashNavigate("#/admin");
  assert.deepEqual(page.classes(), []);
  assert.match(page.html(), /Sign in as Reviewer or Publisher/);
  assert.equal(crudCalls, 0);

  // Full tail route #/admin/inspect/tide preserves the tide game key
  await page.hashNavigate("#/admin/inspect/tide");
  assert.deepEqual(page.classes(), []);
  assert.match(page.html(), /Tide Tiles · Revision 1/);
  assert.doesNotMatch(page.html(), /Orbit Hop|studio\.novapixel\.orbithop/);
  assert.equal(crudCalls, 0);

  // Admin control and denied routes remain read-only with zero credentials or API calls
  await page.hashNavigate("#/admin/control");
  assert.match(page.html(), /Admin control center/);
  await page.hashNavigate("#/admin/denied");
  assert.match(page.html(), /Access denied/);
  assert.doesNotMatch(page.html(), /Preview access denied/);
  assert.equal(crudCalls, 0);
  assert.deepEqual(page.counts(), { verifies: 0, logouts: 0 });

  // Returning to Builder Studio and Public leaves no stale shell classes
  await page.hashNavigate("#/studio");
  assert.deepEqual(page.classes(), []);
  assert.match(page.html(), /Login/);
  await page.hashNavigate("#/");
  assert.deepEqual(page.classes(), ["cs-page"]);
  assert.equal(crudCalls, 0);
});

function navigationFixture({ gameRead } = {}) {
  const reads = [];
  const revisions = new Map(["a", "b"].map((id) => [id, {
    id: "revision-" + id, gameId: id, submittedAt: null,
    metadata: { name: "Game " + id, description: "", maker: null,
      category: null, themeKey: null, icon: null, keyArt: null, screenshots: [] },
    review: { state: "draft", decisions: [] }, artifact: null,
  }]));
  const game = (id) => ({ id, slug: id, draftRevisionId: "revision-" + id,
    publishedRevisionId: null });
  const crud = {
    games: async () => ({ data: [] }),
    game: async (id) => {
      reads.push(id);
      if (gameRead) await gameRead(id);
      return { data: { game: game(id) } };
    },
    metadataOptions: async () => ({ data: { categories: [], themeKeys: [], assets: [] } }),
    revision: async (id) => ({ data: revisions.get(id), etag: '"opaque"' }),
    review: async (id) => ({ data: { review: revisions.get(id).review, decisions: [] } }),
  };
  return { page: portal({ crud }), reads };
}

test("workspace screen changes retain browser Back and Forward entries without refetching a revision", async () => {
  const { page, reads } = navigationFixture();
  await page.click("signin");
  await page.owned("a");
  await page.workspace("listing");
  page.editMetadata({ name: "Unsaved Game a", description: "Local edits" });
  await page.workspace("artwork");
  assert.match(page.hash(), /\/artwork$/);
  await page.back();
  assert.match(page.html(), /Store listing/);
  assert.match(page.hash(), /\/listing$/);
  await page.back();
  assert.match(page.hash(), /\/overview$/);
  await page.forward();
  await page.forward();
  assert.match(page.html(), /Choose approved artwork/);
  assert.match(page.html(), /Unsaved Game a/);
  assert.equal(reads.length, 1);
  assert.deepEqual(page.history(), [
    "#/studio", "#/game/a/revision-a/overview",
    "#/game/a/revision-a/listing", "#/game/a/revision-a/artwork",
  ]);
  await page.workspace("builds");
  await page.workspace("builds-security");
  await page.back();
  assert.match(page.hash(), /\/builds$/);
  await page.workspace("review");
  await page.workspace("preflight");
  await page.back();
  assert.match(page.hash(), /\/review$/);
});

test("latest browser destination wins when an earlier owned read is still pending", async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const { page, reads } = navigationFixture({
    gameRead: (id) => id === "a" ? held : Promise.resolve(),
  });
  await page.click("signin");
  const opening = page.owned("a");
  await new Promise(setImmediate);
  const latest = page.hashNavigate("#/game/b/revision-b/listing");
  release();
  await Promise.all([opening, latest]);
  assert.match(page.hash(), /b\/revision-b\/listing$/);
  assert.match(page.html(), /Game b/);
  assert.doesNotMatch(page.html(), /Game a/);
  assert.deepEqual(reads, ["a", "b"]);
  assert.equal(page.history().length, 1);
});

test("public navigation responds while a workspace read is waiting", async () => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const { page } = navigationFixture({ gameRead: () => held });
  await page.click("signin");
  const opening = page.owned("a");
  await new Promise(setImmediate);
  await page.hashNavigate("#/catalog");
  assert.match(page.html(), /AZCADE Seeker Catalog/);
  release();
  await opening;
  assert.equal(page.hash(), "#/catalog");
  assert.match(page.html(), /AZCADE Seeker Catalog/);
});

test("canonical admin console is isolated from builder session and wires live 3-button flows while non-canonical stays read-only MOCK", async () => {
  const gameId = "11111111-1111-4111-8111-111111111111";
  const revisionId = "22222222-2222-4222-8222-222222222222";
  const requests = [];
  const page = portal({
    origin: "https://azcade.zahdoan.space",
    fetch: async (url, init) => {
      requests.push({ url, method: init.method, auth: init.headers.Authorization, body: init.body });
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

  // Builder sign-in does NOT grant admin access
  await page.click("signin");
  await page.hashNavigate("#/admin/queue");
  assert.match(page.html(), /Admin sign-in required/);
  assert.equal(requests.length, 0);

  // Explicit admin token sign-in loads live queue
  await page.hashNavigate("#/admin/login");
  await page.adminSubmit("signin", { token: "admin_secret_token" });
  assert.equal(page.hash(), "#/admin/queue");
  assert.match(page.html(), /Orbit Hop/);
  assert.equal(requests[0].auth, "Bearer admin_secret_token");

  // 3 buttons: Approve, Reject, Unpublish
  await page.adminClick("approve", { gameId, revisionId });
  assert.match(page.message(), /Approved and published/);
  await page.adminSubmit("reject", { reason: "Needs fix" }, { gameId, revisionId });
  assert.match(page.message(), /Rejected revision/);
  await page.adminSubmit("unpublish", { reason: "Kill switch" }, { gameId });
  assert.match(page.message(), /Unpublished game/);

  // Sign out clears in-memory admin token and loaded items
  await page.adminClick("signout");
  assert.equal(page.hash(), "#/admin/login");
  assert.doesNotMatch(page.html(), /Orbit Hop/);

  // Non-canonical origin stays read-only MOCK with zero network calls
  let previewCalls = 0;
  const preview = portal({
    real: false,
    fetch: async () => {
      previewCalls += 1;
      throw new Error("should not call fetch");
    },
  });
  await preview.hashNavigate("#/admin/queue");
  assert.match(preview.html(), /Proposed Admin API · Backend dependency/);
  assert.equal(previewCalls, 0);
});

test("canonical builder login supports in-memory Privy token sign-in and sign-out with zero storage persistence and non-canonical isolation", async () => {
  let gamesCalls = 0;
  const page = portal({
    origin: "https://azcade.zahdoan.space",
    crud: {
      games: async () => {
        gamesCalls += 1;
        return { data: [] };
      },
    },
  });

  await page.hashNavigate("#/login");
  assert.match(page.html(), /Continue with Phantom/);
  assert.match(page.html(), /Sign in with Privy token/);
  assert.match(page.html(), /data-builder-form="privy-signin"/);

  // Reject whitespace/empty tokens without touching controller or storage
  await page.builderSubmit("privy-signin", { token: "   " });
  assert.equal(page.privyState().privyLogins, 0);
  assert.match(page.message(), /valid Privy access token/i);

  // Valid Privy token authenticates in-memory only and loads dashboard
  await page.builderSubmit("privy-signin", { token: "eyJhbGciOiJFUzI1NiJ9.payload.sig" });
  assert.equal(page.privyState().privyLogins, 1);
  assert.equal(page.privyState().lastPrivyToken, "eyJhbGciOiJFUzI1NiJ9.payload.sig");
  assert.equal(page.privyState().storageWrites, 0);
  assert.equal(gamesCalls, 1);
  assert.equal(page.hash(), "#/studio");
  assert.match(page.html(), /Privy session/);

  await page.hashNavigate("#/account");
  assert.match(page.html(), /Privy access token \(in-memory Bearer\)/);

  // Sign out clears in-memory session
  await page.click("logout");
  assert.equal(page.privyState().lastPrivyToken, null);
  assert.equal(page.privyState().storageWrites, 0);
  assert.match(page.html(), /Login to AZCADE/);

  // 401 during initial games read clears Privy session immediately
  let rejectedPage;
  rejectedPage = portal({
    origin: "https://azcade.zahdoan.space",
    crud: {
      games: async () => {
        rejectedPage.force401();
        throw { status: 401 };
      },
    },
  });
  await rejectedPage.hashNavigate("#/login");
  await rejectedPage.builderSubmit("privy-signin", { token: "expired.jwt.token" });
  assert.match(rejectedPage.message(), /rejected/i);
  assert.match(rejectedPage.html(), /Login to AZCADE/);
  assert.equal(rejectedPage.privyState().storageWrites, 0);

  // Non-canonical origin hides Privy token form and makes zero network calls
  let previewCalls = 0;
  const preview = portal({
    real: false,
    fetch: async () => {
      previewCalls += 1;
      throw new Error("unexpected fetch on non-canonical origin");
    },
  });
  await preview.hashNavigate("#/login");
  assert.doesNotMatch(preview.html(), /data-builder-form="privy-signin"/);
  await preview.builderSubmit("privy-signin", { token: "ignored.token" });
  assert.equal(preview.privyState().privyLogins, 0);
  assert.equal(previewCalls, 0);
});

test("Settings copy action copies Game ID with honest clipboard feedback", async () => {
  const page = portal({ origin: "https://azcade.zahdoan.space" });
  const ok = await page.copyValue("11111111-1111-4111-8111-111111111111", "Game ID");
  assert.equal(ok.buttonText, "Copied");
  assert.equal(ok.clipboardText, "11111111-1111-4111-8111-111111111111");
  assert.equal(page.message(), "Game ID copied");

  const denied = await page.copyValue("11111111-1111-4111-8111-111111111111", "Game ID", { fail: true });
  assert.equal(denied.buttonText, "Copy failed");
  assert.match(page.message(), /Could not access clipboard/);
});
