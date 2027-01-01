import {
  publicRoute,
  renderPublic,
  fetchPublicCatalog,
  PUBLIC_CATALOG_API_BASE,
} from "./public-pages.mjs";
import {
  isBuilderOrigin,
  discoverBuilderWallets,
  createBuilderWalletController,
  PRIVY_APP_ID,
} from "./builder-wallet.mjs";
import {
  createState,
  newDraft,
  submitGame,
  metrics,
  parseRoute,
  examples,
  previewStates,
  statusLabels,
  publicationExamples,
  publicationState,
  publicationLabels,
  publicationMessages,
} from "./state.mjs";
import { iconPaths } from "./icons.mjs";

const ADMIN_SESSION_KEY = "azcade.admin.session.v1";
const STUDIO_VIEWS = new Set([
  "dashboard",
  "studio",
  "login",
  "new",
  "account",
  "assets",
  "analytics",
  "states",
  "loading",
]);

const app = document.querySelector("#app");
let state = createState();
const realAuth = isBuilderOrigin(location.origin);

function safeSessionStorage() {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

const tabStorage = safeSessionStorage();
const registry = realAuth ? discoverBuilderWallets(window) : null;

const moduleCache = new Map();
function loadModule(specifier) {
  if (!moduleCache.has(specifier)) {
    const promise = Promise.resolve()
      .then(() =>
        typeof globalThis.__azcadeLoadModule === "function"
          ? globalThis.__azcadeLoadModule(specifier)
          : import(specifier),
      )
      .catch((error) => {
        moduleCache.delete(specifier);
        throw error;
      });
    moduleCache.set(specifier, promise);
  }
  return moduleCache.get(specifier);
}

let privyClientPromise = null;
function getPrivyClient({ ifLoaded = false } = {}) {
  if (!realAuth) return Promise.resolve(null);
  if (ifLoaded && !privyClientPromise) return Promise.resolve(null);
  if (!privyClientPromise) {
    privyClientPromise = loadModule("/privy-auth.mjs")
      .then((mod) => mod.createPrivyBrowserClient({ appId: PRIVY_APP_ID }))
      .catch((error) => {
        privyClientPromise = null;
        throw error;
      });
  }
  return privyClientPromise;
}

const controller = realAuth
  ? createBuilderWalletController({
      origin: location.origin,
      fetch: window.fetch.bind(window),
      storage: tabStorage,
      getPrivyClient,
    })
  : null;

let studioMods = null;
let studioModsPromise = null;
let drafts = null;

function ensureStudioModules() {
  if (studioMods) return Promise.resolve(studioMods);
  if (!studioModsPromise) {
    studioModsPromise = Promise.all([
      loadModule("./studio.mjs"),
      loadModule("./draft-workspace.mjs"),
      loadModule("./game-workspace.mjs"),
    ])
      .then(([studio, draftWorkspace, gameWorkspace]) => {
        studioMods = { studio, draftWorkspace, gameWorkspace };
        if (realAuth && !drafts) {
          drafts = draftWorkspace.createDraftWorkspace({
            api: controller.crud,
            changed: () => scheduleRender(),
            r2Enabled: true,
            uploadFetch: window.fetch.bind(window),
            uploadXhr:
              typeof XMLHttpRequest === "function"
                ? () => new XMLHttpRequest()
                : null,
            storage: tabStorage,
          });
        }
        return studioMods;
      })
      .catch((error) => {
        studioModsPromise = null;
        throw error;
      });
  }
  return studioModsPromise;
}

let adminMods = null;
let adminModsPromise = null;
let adminClient = null;
let admin = null;
let adminRestored = false;

function saveAdminToken(token) {
  if (!tabStorage || typeof tabStorage.setItem !== "function") return;
  try {
    tabStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify({ token }));
  } catch {
    /* Storage unavailable. */
  }
}

function clearAdminToken() {
  if (!tabStorage || typeof tabStorage.removeItem !== "function") return;
  try {
    tabStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    /* Storage unavailable. */
  }
}

function readStoredAdminToken() {
  if (!tabStorage || typeof tabStorage.getItem !== "function") return null;
  try {
    const raw = tabStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.token === "string" &&
      parsed.token.trim() &&
      !/\s/.test(parsed.token.trim())
    ) {
      return parsed.token.trim();
    }
    clearAdminToken();
    return null;
  } catch {
    clearAdminToken();
    return null;
  }
}

function ensureAdminModules() {
  if (adminMods) return Promise.resolve(adminMods);
  if (!adminModsPromise) {
    adminModsPromise = Promise.all([
      loadModule("./admin-console.mjs"),
      loadModule("./admin-client.mjs"),
    ])
      .then(([adminConsole, adminClientMod]) => {
        adminMods = { adminConsole, adminClientMod };
        if (adminClientMod.isAdminOrigin(location.origin) && !admin) {
          adminClient = adminClientMod.createAdminClient({
            baseUrl: adminClientMod.adminApiBaseUrl,
            fetch: window.fetch.bind(window),
          });
          admin = adminClientMod.createAdminController({
            client: adminClient,
            changed: () => {
              const { signedIn, loading } = admin.snapshot();
              if (!signedIn && !loading) clearAdminToken();
              scheduleRender();
            },
          });
          if (!adminRestored) {
            adminRestored = true;
            const storedToken = readStoredAdminToken();
            if (storedToken) {
              admin.signIn(storedToken).then((ok) => {
                if (!ok) clearAdminToken();
              });
            }
          }
        }
        return adminMods;
      })
      .catch((error) => {
        adminModsPromise = null;
        throw error;
      });
  }
  return adminModsPromise;
}

function normalizeLegacyHash() {
  const hash = location.hash || "";
  if (!hash.startsWith("#/")) return false;
  const target = hash.slice(1) || "/";
  history.replaceState(null, "", target);
  return true;
}

function currentRoutePath() {
  const pathname = location.pathname || "/";
  const search = location.search || "";
  const hash = location.hash === "#waitlist" ? "#waitlist" : "";
  return `${pathname}${search}${hash}`;
}

function currentPathname() {
  return (location.pathname || "/").replace(/\/+$/, "") || "/";
}

function setUrl(target, { replace = false } = {}) {
  const next = target.startsWith("/") ? target : `/${target}`;
  if (replace) history.replaceState(null, "", next);
  else history.pushState(null, "", next);
}

let publicCatalogState = {
  key: null,
  status: "idle",
  games: [],
  message: "",
  text: "",
  requestId: 0,
};

function loadLivePublicCatalog(section = "", text = "", { force = false } = {}) {
  if (!realAuth) return;
  const queryKey = `${section}\n${text}`;
  if (
    !force &&
    publicCatalogState.key === queryKey &&
    publicCatalogState.status !== "idle"
  ) {
    return;
  }
  const requestId = ++publicCatalogState.requestId;
  publicCatalogState = {
    key: queryKey,
    status: "loading",
    games: [],
    message: "",
    text,
    requestId,
  };
  Promise.resolve()
    .then(() =>
      fetchPublicCatalog({
        apiBase: PUBLIC_CATALOG_API_BASE,
        category: section,
        text,
        fetch: window.fetch.bind(window),
      }),
    )
    .then(({ games }) => {
      if (publicCatalogState.requestId !== requestId) return;
      publicCatalogState = {
        ...publicCatalogState,
        status: games.length ? "ready" : "empty",
        games,
        message: "",
      };
      scheduleRender();
    })
    .catch((error) => {
      if (publicCatalogState.requestId !== requestId) return;
      publicCatalogState = {
        ...publicCatalogState,
        status: "error",
        games: [],
        message:
          error?.code === "PILOT_NOT_ACTIVE"
            ? "Public catalog is not active yet."
            : "Could not load published games right now. Try again in a moment.",
      };
      scheduleRender();
    });
}

let expiresAt = null;
let identity = null;
let authPending = false;
let authMessage = "";

if (realAuth && typeof controller.restoreSession === "function") {
  const restored = controller.restoreSession();
  if (restored) {
    identity = restored.builder;
    expiresAt = restored.expiresAt;
  }
}

const blocked = () =>
  authPending || (realAuth && Date.now() < controller.retryAt());
const signLabel = () => (authPending ? "Waiting for wallet..." : "Login");
const signButton = () =>
  button(
    "signin",
    signLabel(),
    "primary",
    blocked() ? 'disabled aria-busy="true"' : "",
  );

async function authenticatePrivyModal() {
  if (!realAuth || authPending || blocked()) return;
  authPending = true;
  authMessage = "";
  await ensureStudioModules();
  drafts.clear();
  render();
  try {
    const result = await controller.signInWithPrivy();
    if (!controller.signedIn()) throw new Error("session-changed");
    identity = result.builder;
    expiresAt = result.expiresAt;
    await drafts.list();
    if (!controller.signedIn()) {
      identity = null;
      expiresAt = null;
      authMessage = "Privy session was rejected. Sign in again.";
    } else {
      authMessage = "Signed in with Privy.";
      const dest = currentPathname();
      setUrl(dest === "/login" || dest === "/dashboard" ? "/studio" : dest, {
        replace: true,
      });
    }
  } catch (error) {
    identity = null;
    expiresAt = null;
    drafts?.clear();
    authMessage =
      Date.now() < controller.retryAt()
        ? "Too many requests. Wait before trying again."
        : error?.message || "Privy sign-in was not completed. Try again.";
  } finally {
    authPending = false;
    render();
    announce(authMessage);
  }
}

async function maybeRestorePrivyOAuthRedirect() {
  if (!realAuth || controller.signedIn()) return;
  const params = new URLSearchParams(location.search || "");
  const oauthError = params.get("privy_oauth_error");
  const hasOAuthCode = params.has("privy_oauth_code");
  if (!oauthError && !hasOAuthCode) return;
  if (oauthError) {
    history.replaceState(null, "", currentPathname());
    authMessage = "Privy sign-in was cancelled or failed. Try again.";
    render();
    announce(authMessage);
    return;
  }
  if (typeof controller.restorePrivySession !== "function") return;
  authPending = true;
  authMessage = "Completing Privy sign-in...";
  await ensureStudioModules();
  drafts.clear();
  render();
  try {
    const result = await controller.restorePrivySession();
    if (!result || !controller.signedIn()) {
      throw new Error("Privy sign-in could not be completed. Try again.");
    }
    identity = result.builder;
    expiresAt = result.expiresAt;
    await drafts.list();
    if (!controller.signedIn()) {
      identity = null;
      expiresAt = null;
      authMessage = "Privy session was rejected. Sign in again.";
    } else {
      authMessage = "Signed in with Privy.";
      setUrl(currentPathname() === "/new" ? "/new" : "/studio", { replace: true });
    }
  } catch (error) {
    identity = null;
    expiresAt = null;
    drafts?.clear();
    authMessage =
      Date.now() < controller.retryAt()
        ? "Too many requests. Wait before trying again."
        : error?.message || "Privy sign-in could not be completed. Try again.";
    history.replaceState(null, "", currentPathname());
  } finally {
    authPending = false;
    render();
    announce(authMessage);
  }
}

async function authenticatePrivyToken(rawToken) {
  if (!realAuth || authPending || blocked()) return;
  const token = String(rawToken ?? "").trim();
  if (!token || /\s/.test(token)) {
    authMessage = "Enter a valid Privy access token.";
    render();
    announce(authMessage);
    return;
  }
  authPending = true;
  authMessage = "";
  await ensureStudioModules();
  drafts.clear();
  render();
  try {
    const result = controller.signInWithPrivyToken(token);
    if (!controller.signedIn()) throw new Error("session-changed");
    identity = result.builder;
    expiresAt = result.expiresAt;
    await drafts.list();
    if (!controller.signedIn()) {
      identity = null;
      expiresAt = null;
      authMessage = "Privy token was rejected. Sign in again.";
    } else {
      authMessage = "Signed in with Privy token.";
      setUrl(currentPathname() === "/new" ? "/new" : "/studio", { replace: true });
    }
  } catch {
    identity = null;
    expiresAt = null;
    drafts?.clear();
    authMessage =
      Date.now() < controller.retryAt()
        ? "Too many requests. Wait before trying again."
        : "Privy token sign-in failed. Check the token and try again.";
  } finally {
    authPending = false;
    render();
    announce(authMessage);
  }
}

async function authenticate(action) {
  if (authPending || (action === "signin" && blocked())) return;
  authPending = true;
  authMessage = "";
  await ensureStudioModules();
  if (action === "logout") {
    identity = null;
    expiresAt = null;
    drafts.clear();
  }
  if (action === "logout" || currentPathname() !== "/new") setUrl("/dashboard", { replace: true });
  render();
  try {
    if (action === "logout") {
      const result = await controller.logout();
      authMessage =
        result?.data?.revoked === true
          ? "Signed out. Your builder session was revoked."
          : "Signed out.";
    } else {
      const wallet = registry.get().find((item) => item.name === "Phantom");
      if (!wallet) throw new Error("missing-wallet");
      const result = await controller.signIn(wallet);
      if (!controller.signedIn()) throw new Error("session-changed");
      identity = result.builder;
      expiresAt = result.expiresAt;
      authMessage = "Signed in.";
      await drafts.list();
      setUrl(currentPathname() === "/new" ? "/new" : "/studio", { replace: true });
    }
  } catch (error) {
    identity = null;
    expiresAt = null;
    authMessage =
      action === "logout"
        ? "Disconnected locally. Server logout could not be confirmed; the session may remain valid until expiry."
        : Date.now() < controller.retryAt()
          ? "Too many requests. Wait before trying again."
          : error.message === "missing-wallet"
            ? "Install or enable Phantom, then try again."
            : "Sign-in was not completed. Check your wallet and try again.";
  } finally {
    authPending = false;
    render();
    announce(authMessage);
  }
}

// Route reads share a queue with workspace operations so browser history cannot
// drop a destination while the workspace is busy.
let routeVersion = 0;
let routeWork = Promise.resolve();
function navigateWorkspace(work) {
  const version = ++routeVersion;
  routeWork = routeWork.catch(() => {}).then(async () => {
    if (version === routeVersion)
      await work(() => version === routeVersion);
  });
  return routeWork;
}

function syncWorkspaceDestination() {
  if (!drafts) return;
  const snapshot = drafts.snapshot();
  const destination =
    snapshot.game && snapshot.revision
      ? drafts.destination().replace(/[^/]+$/, snapshot.section)
      : drafts.destination();
  if (destination !== currentPathname()) setUrl(destination);
  render();
}

function hostedDashboard() {
  const connected = identity && controller.signedIn();
  if (connected && drafts) return drafts.render(identity?.wallet || "");
  return `<div class="workspace">${sideNav("dashboard")}<main id="main" class="dashboard-content" tabindex="-1"><div class="page-heading"><h1>My games</h1></div><div class="card state-card"><span class="large-icon">${icon("wallet")}</span><h2>${connected ? "Builder connected" : "Login to your dashboard"}</h2><p>${connected ? "Submissions are not available yet." : "Login with Privy or Phantom to manage your games."}</p>${connected ? link("quickstart", "Read the quickstart", "secondary") : signButton()}<p role="status">${escape(authMessage)}</p></div></main></div>`;
}

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const number = (value) => value.toLocaleString("en-US");

function icon(name, extra = "") {
  const path = iconPaths[name];
  return `<svg class="icon ${extra}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path.d}" fill="${path.stroke ? "none" : "currentColor"}" stroke="${path.stroke ? "currentColor" : "none"}" stroke-width="${path.stroke || 0}" stroke-linecap="${path.cap || "butt"}" stroke-linejoin="${path.join || "miter"}"/></svg>`;
}

const link = (href, label, className = "") =>
  `<a class="${className}" href="/${href}">${label}</a>`;
const button = (action, label, className = "", attributes = "") =>
  `<button type="button" class="${className}" data-action="${action}" ${attributes}>${label}</button>`;
const wordmark = () =>
  link(
    "",
    '<span class="wordmark">AZCADE</span><span class="pixel-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="builder-label">for builders</span>',
    "brand",
  );

function header() {
  const walletLabel = identity
    ? identity.authMethod === "privy"
      ? "Privy session"
      : escape(identity.wallet.slice(0, 4) + "..." + identity.wallet.slice(-4))
    : "";
  return `<header class="site-header"><div class="header-inner">${wordmark()}<nav aria-label="Main navigation">${link("quickstart", "Quickstart")}${link("quickstart", "Docs")}${link("dashboard", "Dashboard")}${realAuth ? (identity && controller.signedIn() ? button("logout", walletLabel, "wallet", authPending ? "disabled" : 'aria-label="Sign out of builder session"') : signButton()) : state.signedIn ? button("logout", `${icon("wallet")}<span>7Gm4…Qx9P</span>`, "wallet", 'aria-label="Disconnect mock wallet"') : signButton()}</nav></div></header>`;
}

function codeBlock(key, label) {
  return `<div class="code-block"><div class="code-header"><span>${label}</span>${button("copy", `${icon("doc")}<span>Copy</span>`, "copy", `data-example="${key}" aria-label="Copy ${label} placeholder"`)}</div><pre><code>${escape(examples[key])}</code></pre></div>`;
}

function phone(detail = false) {
  const panels = ["ember-run", "comet-courier", "tide-tiles"]
    .map(
      (slug, index) =>
        `<img class="fan-${index}" src="/assets/store/${slug}-keyArt.png" alt="" loading="lazy" decoding="async">`,
    )
    .join("");
  return `<div class="phone ${detail ? "detail-phone" : ""}" role="img" aria-label="MOCK ${detail ? "Comet Courier game detail" : "Azcade Lobby Home"} preview"><div class="phone-art">${detail ? '<img src="/assets/store/comet-courier-keyArt.png" alt="" loading="lazy" decoding="async">' : panels}</div><div class="phone-top">${detail ? icon("back") : '<b>Home</b><span class="paint-balance">● 240</span>'}</div><div class="phone-caption">${detail ? '<img class="game-icon" src="/assets/store/comet-courier-icon.png" alt="" loading="lazy" decoding="async"><strong>Comet Courier: The Last Delivery Run</strong><p>Made by Dev name</p><span>+10 paint per round</span><span class="phone-play">Play</span>' : '<span class="phone-eyebrow">AZCADE PICKS</span><strong>Built for Seeker</strong><p>Short rounds that earn paint</p><span class="glass-pill">View collection</span><span class="dots">● ○ ○</span>'}</div>${detail ? '<div class="phone-detail-meta">Paint per round &nbsp; Category &nbsp; Season<br><b>+10 &nbsp; &nbsp; GameFi &nbsp; &nbsp; 0</b></div>' : ""}</div>`;
}

function landing() {
  return `<main id="main" tabindex="-1"><div class="content"><section class="hero"><div class="hero-copy"><p class="eyebrow">For game builders</p><h1 class="t-type-web-display">Ship your game to<br>Seeker players</h1><p class="lead">Build with Unity or a coding agent. Submit your game for AZCADE review before publishing on the Solana dApp Store.</p><div class="actions">${link("dashboard", "Open dashboard", "secondary")}${link("quickstart", "Read the quickstart", "primary")}</div><p class="caption muted">Mobile previews use MOCK games and balances.</p></div>${phone()}</section><section class="section" id="tools"><h2>Choose your tools</h2><p class="section-intro">Pick what fits your workflow. Every command and URL here is [TBD] until the backend publishes them.</p><div class="tool-grid">${[
    [
      "skill",
      "Agent skill",
      "Install the AZCADE skill in your coding agent. It knows the SDK, round rules and submit steps.",
      "Terminal",
      "doc",
    ],
    [
      "mcp",
      "MCP server",
      "Connect your agent to the AZCADE MCP server to scaffold, test and submit a game.",
      "mcp.json",
      "layers",
    ],
    [
      "unity",
      "Unity SDK",
      "Add the package, start a round, report the result. The server verifies it and grants paint.",
      "Package",
      "canvas",
    ],
  ]
    .map(
      ([key, title, text, label, glyph]) =>
        `<article class="card tool-card"><span class="tool-icon">${icon(glyph)}</span><h3>${title}</h3><p>${text}</p>${codeBlock(key, label)}${link(`quickstart?section=${key === "unity" ? "rounds" : "pick"}`, `Read the guide ${icon("chevron")}`, "text-link guide-link")}</article>`,
    )
    .join(
      "",
    )}</div></section><section class="section"><h2>How it works</h2><ol class="steps">${[
    [
      "Build",
      "Make your game with the Unity SDK or let your agent do it with the skill or MCP server.",
    ],
    [
      "Test in the sandbox",
      "Run rounds against the SDK sandbox. Check that results verify and paint shows up.",
    ],
    [
      "Submit",
      "Send your build and store listing from the dashboard. Shipping is submit and review, not instant deploy.",
    ],
    [
      "Published",
      "After AZCADE review, submit for Solana dApp Store approval. Approved games appear in the AZCADE store.",
    ],
  ]
    .map(
      ([title, text], index) =>
        `<li><span class="step-number">${index + 1}</span><h3>${title}</h3><p>${text}</p></li>`,
    )
    .join(
      "",
    )}</ol></section><section class="section players">${phone(true)}<div><h2>What players see</h2><ul class="benefits"><li>${icon("check")}A store page in your game's colors, with your art, screenshots and a Play button.</li><li>${icon("check")}Paint for every verified round, up to the player's daily cap. Paint is never sold.</li><li>${icon("check")}One shared canvas where players spray that paint, which brings them back to try more games.</li></ul></div></section><section class="section"><h2>Paint and revenue</h2><div class="facts">${[
    [
      "Paint",
      "Non-transferable",
      "Token-2022 in the player wallet. Never sold, transferred or redeemed.",
    ],
    [
      "Daily cap",
      "Earned by playing",
      "Verified rounds and achievements share one daily cap, enforced onchain.",
    ],
    [
      "60 / 40",
      "Season Pass",
      "60% dev pool, 40% platform. Only verified round paint counts. Cosmetic only.",
    ],
    [
      "90 / 10",
      "Paid games and purchases",
      "90% to the dev, 10% platform, split onchain at purchase time.",
    ],
  ]
    .map(
      ([value, title, text], i) =>
        `<article class="card fact"><div class="fact-value ${i === 0 ? "paint" : i > 1 ? "mono" : ""}">${value}</div><h3>${title}</h3><p>${text}</p></article>`,
    )
    .join(
      "",
    )}</div><p class="caption muted">Source: docs/PRODUCT.md. Payouts to builders come later.</p></section><section class="section card closing"><h2>Ready to ship?</h2><p>Start with the quickstart. Your first submission needs one build and a store listing.</p><div class="actions">${link("dashboard", "Open dashboard", "secondary")}${link("quickstart", "Read the quickstart", "primary")}</div></section></div></main><footer><div class="content">AZCADE for builders. Docs, skill, MCP server and SDK links are [TBD].</div></footer>`;
}

const sections = [
  ["pick", "1. Pick a way in"],
  ["rounds", "2. Report rounds with the SDK"],
  ["sandbox", "3. Test in the sandbox"],
  ["submit", "4. Submit for review"],
  ["published", "5. Published"],
];

function sideNav(page, pilot = false) {
  return `<aside class="sidebar"><nav aria-label="${page === "quickstart" ? "Documentation" : "Builder"} navigation">${page === "quickstart" ? `<span class="nav-label">Get started</span>${link("quickstart", "Quickstart", "selected")}${link("quickstart?section=rounds", "Concepts")}${link("quickstart?section=rounds", "Rounds and paint")}${link("quickstart?section=submit", "Review rules")}<span class="nav-label">Tools</span>${link("quickstart?section=pick", "Agent skill")}${link("quickstart?section=pick", "MCP server")}${link("quickstart?section=rounds", "Unity SDK")}<span class="nav-label">Ship</span>${link("submission/untitled", "Submit a game")}${link("dashboard", "Dashboard")}` : `${link("dashboard", "My games", page === "dashboard" ? "selected" : "")}${link("submission/bloom", "Submissions", page === "submission" ? "selected" : "")}${link("dashboard", pilot ? "Rewards (later)" : "Paint generated")}<span class="disabled-nav">${pilot ? "Payments (later)" : 'Payouts <span class="pill neutral">Later</span>'}</span>`}</nav></aside>`;
}

function quickstart() {
  return `<div class="workspace docs-layout">${sideNav("quickstart")}<main id="main" class="docs-content" tabindex="-1"><p class="eyebrow">Get started</p><h1>Quickstart</h1><p class="lead">From an empty project to a game in review in five steps.</p><section id="pick"><h2>${sections[0][1]}</h2><p>Use the agent skill, the MCP server, or the Unity SDK directly. All three end in the same build.</p>${codeBlock("skill", "Terminal")}</section><section id="rounds"><h2>${sections[1][1]}</h2><p>Start a round when play begins and report the result when it ends. The AZCADE server verifies the round and grants paint, up to the player's daily cap.</p>${codeBlock("round", "C#")}</section><section id="sandbox"><h2>${sections[2][1]}</h2><p>Run rounds against the SDK sandbox on devnet. Check that each round verifies and that paint shows up.</p>${codeBlock("sandbox", "Terminal")}</section><section id="submit"><h2>${sections[3][1]}</h2><p>Upload your signed APK and store listing in the dashboard. Shipping is submit and review, not instant deploy.</p><div class="notice">${icon("alert")}<p>Review checks the round rules: no paid entry, no wagering, and a Season Pass that stays cosmetic. The full checklist is [TBD].</p></div></section><section id="published"><h2>${sections[4][1]}</h2><p>After AZCADE review, submit for Solana dApp Store approval. Approved games appear in the AZCADE store.</p></section>${link("quickstart?section=pick", "<span><small>Next</small><strong>Agent skill</strong></span>" + icon("chevron"), "next-card card")}</main><aside class="toc"><span class="nav-label">On this page</span>${sections.map(([id, label]) => link(`quickstart?section=${id}`, label.replace(/^\d\. /, ""))).join("")}</aside></div>`;
}

const status = (game) =>
  `<span class="pill ${game.status}">${icon(game.status === "live" ? "check" : game.status === "changes" ? "alert" : "info")}${statusLabels[game.status]}</span>`;
const gameImage = (game) =>
  game.icon
    ? `<img class="game-icon" src="/assets/store/${game.icon}" alt="" loading="lazy" decoding="async">`
    : `<span class="game-icon placeholder">${icon("canvas")}</span>`;

function previewControl() {
  return `<div class="preview-tools"><label for="preview">MOCK preview</label><select id="preview">${previewStates.map((value) => `<option value="${value}" ${state.preview === value ? "selected" : ""}>${value === "signed-out" ? "Signed out" : value[0].toUpperCase() + value.slice(1)}</option>`).join("")}</select></div>`;
}

function dashboard() {
  if (realAuth) return hostedDashboard();
  const signedOut = !state.signedIn || state.preview === "signed-out";
  let body;
  if (signedOut)
    body = `<div class="card state-card"><span class="large-icon">${icon("wallet")}</span><h2>Login to your dashboard</h2><p>Login to manage your games and submissions.</p>${signButton()}<p class="caption muted">MOCK sign-in. No wallet connection or signature.</p></div>`;
  else if (state.preview === "error")
    body = `<div class="card state-card">${icon("alert", "warning")}<h2>Could not load your games</h2><p>Try again in a moment.</p>${button("retry", "Try again", "primary")}</div>`;
  else if (state.preview === "loading")
    body = `<div class="card loading-card" role="status" aria-label="Loading mock games">${[1, 2, 3].map(() => '<div class="skeleton-row"><span class="skeleton-icon"></span><span class="skeleton-line"></span><span class="skeleton-line short"></span></div>').join("")}<span class="sr-only">Loading mock games</span></div>`;
  else if (state.preview === "empty")
    body = `<div class="card state-card">${icon("canvas")}<h2>Your first game starts here</h2><p>Create a submission when your build and store listing are ready.</p><div class="actions">${link("quickstart", "Read the quickstart", "secondary")}${button("new", "New submission", "primary")}</div></div>`;
  else {
    const totals = metrics(state.games);
    body = `<div class="metrics card"><div><span>Live games</span><strong>${totals.live}</strong></div><div><span>In review or changes needed</span><strong>${totals.review}</strong></div><div><span>Paint generated this season</span><strong>${number(totals.paint)}</strong></div></div><div class="game-table card"><div class="table-heading"><span>Game</span><span>Status</span><span>Paint this season</span><span class="updated">Updated</span><span></span></div>${state.games.map((game) => `<a class="game-row" href="/submission/${game.id}"><span class="game-name">${gameImage(game)}<strong>${game.name}</strong></span><span>${status(game)}</span><span class="mono">${number(game.paint)}</span><span class="updated muted">${game.updated}</span>${icon("chevron")}</a>`).join("")}</div>`;
  }
  return `<div class="workspace">${sideNav("dashboard")}<main id="main" class="dashboard-content" tabindex="-1"><div class="page-heading"><h1>My games</h1>${state.signedIn && state.preview !== "signed-out" ? button("new", "New submission", "primary") : ""}</div>${body}${state.signedIn ? `<section class="pilot-examples"><h2>Publication previews</h2><p class="caption muted">MOCK states. No publication or upload is performed.</p><ul>${publicationExamples.map((game) => `<li>${link(`submission/${game.id}`, publicationLabels[publicationState(game)], "text-link")}</li>`).join("")}</ul></section>` : ""}<p class="caption muted field-map">MOCK data. Field map: builder games, submission status and paint per game this season [TBD API, backend #5].</p>${previewControl()}</main></div>`;
}

function publicationSubmission(game) {
  const display = publicationState(game);
  return `<div class="workspace pilot-workspace">${sideNav("submission", true)}<main id="main" class="dashboard-content pilot-content" tabindex="-1">
    ${link("dashboard", `${icon("back")} My games`, "text-link back-link")}
    <div class="pilot-heading"><div class="game-name">${gameImage(game)}<div><h1>${escape(game.name)}</h1><p class="submission-meta">${publicationLabels[display]} | MOCK revision [TBD]</p></div></div>${link("dashboard", "Back to dashboard", "primary")}</div>
    <section class="card pilot-note"><h2>Review and publication</h2><p>${escape(publicationMessages[display])}</p></section>
    <section class="card pilot-note"><h2>Current catalog version</h2><p class="muted">${game.publishedRevisionId ? "MOCK prior revision [TBD] remains live while this revision is reviewed or published." : "No active catalog version. Withdrawal preserves review and publication history."}</p></section>
    <section class="card pilot-artifact"><h2>Artifact identity</h2><dl>${["Revision", "Package", "Version", "SHA-256", "Signing certificate", "Destination"].map((label) => `<div><dt>${label}</dt><dd>${label === "Destination" ? "AZCADE private APK" : "[TBD]"}</dd></div>`).join("")}</dl><p class="caption muted">MOCK artifact fields. Values come from server-validated bytes. Approval applies to this revision only.</p></section>
    <section class="card pilot-note"><h2>Reward eligibility</h2><p>Not eligible</p><p class="caption muted">Catalog publication grants no Paint or dApp Store approval.</p></section>
  </main></div>`;
}

function submission(id) {
  if (realAuth) return hostedDashboard();
  const publication = publicationExamples.find((game) => game.id === id);
  if (publication && state.signedIn) return publicationSubmission(publication);
  const game = state.games.find((item) => item.id === id);
  if (!state.signedIn) return dashboard();
  const rows = [
    "Signed APK uploaded",
    "Rounds verified by the AZCADE server",
    "No paid entry, wagering or paid loot boxes",
    "Season Pass gives no gameplay advantage",
    "Store listing assets and description [TBD]",
    "Solana dApp Store publisher review",
  ];
  const canSubmit = ["draft", "changes"].includes(game.status);
  return `<div class="workspace">${sideNav("submission")}<main id="main" class="dashboard-content" tabindex="-1">${link("dashboard", `${icon("back")} My games`, "text-link back-link")}<div class="page-heading submission-heading"><div class="game-name">${gameImage(game)}<div><h1>${game.name}</h1><div class="submission-meta">${status(game)}<span>Submitted today. Version [TBD].</span></div></div></div>${canSubmit ? button("submit", game.status === "draft" ? "Submit for review" : "Resubmit", "primary", `data-game="${game.id}"`) : ""}</div><div class="submission-grid"><section class="card review-card"><h2>Review checklist</h2><ul>${rows
    .map((text, index) => {
      const done =
        game.status === "live" || (game.status === "changes" && index < 4);
      const issue = game.status === "changes" && index === 4;
      return `<li><span class="${done ? "success" : issue ? "warning" : "muted"}">${icon(done ? "check" : issue ? "alert" : "info")}</span><span>${text}</span><span class="${issue ? "warning" : "muted"}">${done ? "Done" : issue ? "Add screenshots" : game.status === "changes" && index === 5 ? "After AZCADE review" : "Pending"}</span></li>`;
    })
    .join(
      "",
    )}</ul><p class="caption muted">Checklist items are [TBD] until review rules are set with backend #5. Field map: submission checklist [TBD API].</p></section><aside class="submission-aside"><section class="card"><h3>Reviewer note</h3><p>${game.status === "changes" ? "Add the required store listing assets, then resubmit. Final requirements are [TBD]." : game.status === "review" ? "Your game is in review. This is a MOCK submission, nothing was uploaded." : game.status === "draft" ? "Prepare your build and listing. Submit for review to preview the next state. Nothing will be uploaded." : "This game is live in the MOCK catalog. Real publication requires review and dApp Store approval."}</p></section><section class="card"><h3>Paint generated this season</h3><strong class="big-number">${number(game.paint)}</strong><p class="caption muted">MOCK. Paint per game [TBD API].</p></section><section class="card"><h3>Payouts</h3><p>Later. Season Pass dev pool shares use verified round paint. Achievement paint is excluded.</p></section></aside></div><p class="caption muted field-map">MOCK submission. No APK or personal data is uploaded.</p></main></div>`;
}

function adminRoute(routePath) {
  const clean = String(routePath || "")
    .replace(/^#/, "")
    .split("?")[0];
  if (clean === "/admin/sign-in") return "login";
  if (clean === "/admin" || clean === "/admin/") return "login";
  if (clean.startsWith("/admin/")) return clean.slice("/admin/".length);
  return null;
}

let lastRenderedHtml = null;
let renderScheduled = false;

app.addEventListener("error", event => {
  const image = event.target;
  if (image.tagName === "IMG" && image.closest(".cs-public") && image.getAttribute("alt") !== "AZCADE") {
    image.hidden = true;
    image.parentElement.classList.add("cs-no-art");
  }
}, true);

function commitHtml(nextHtml) {
  if (nextHtml === lastRenderedHtml) return;
  lastRenderedHtml = nextHtml;
  app.innerHTML = nextHtml;
}

function scheduleRender() {
  if (renderScheduled) return;
  renderScheduled = true;
  Promise.resolve().then(() => {
    renderScheduled = false;
    render();
  });
}

function render() {
  normalizeLegacyHash();
  const routePath = currentRoutePath();
  const pathname = currentPathname();
  const adminPage = adminRoute(pathname);
  if (pathname === "/pages" || pathname === "/editor" || pathname.startsWith("/editor/") || pathname.startsWith("/studio/")) {
    document.title = "Page not found · AZCADE";
    commitHtml('<main id="main" tabindex="-1"><h1>Page not found</h1><a href="/dashboard">Open Studio</a></main>');
    return;
  }
  const publicPage = adminPage === null ? publicRoute(routePath) : null;
  document.body.classList.toggle("cs-page", Boolean(publicPage));
  document.body.classList.toggle("pilot-page", false);

  if (adminPage !== null) {
    document.title = "Admin Console · AZCADE";
    if (!adminMods) {
      commitHtml(
        '<main id="main" tabindex="-1" class="st-login st-light"><section><p role="status">Loading Admin Console...</p></section></main>',
      );
      ensureAdminModules().then(() => scheduleRender());
      return;
    }
    commitHtml(
      adminMods.adminConsole.renderAdminConsole(
        adminPage,
        admin ? admin.snapshot() : null,
        new URLSearchParams(location.search).get("filter"),
      ),
    );
    return;
  }

  if (publicPage) {
    let options = { slug: publicPage.slug, shelf: publicPage.shelf };
    if (["home", "catalog", "listing"].includes(publicPage.page) && realAuth) {
      loadLivePublicCatalog(publicPage.section, publicPage.text || "");
      options = { liveCatalog: publicCatalogState, slug: publicPage.slug };
    }
    commitHtml(renderPublic(publicPage.page, publicPage.section, options));
    document.title = publicPage.page === "home" ? "AZCADE | Publish your game on Seeker" : `${publicPage.page} · AZCADE`;
    if (publicPage.page === "guide" && publicPage.section)
      requestAnimationFrame(() =>
        document
          .getElementById(`guide-${publicPage.section}`)
          ?.scrollIntoView(),
      );
    if (publicPage.page === "home" && publicPage.section === "waitlist")
      requestAnimationFrame(() =>
        document.getElementById("waitlist")?.scrollIntoView(),
      );
    return;
  }

  const studioView = pathname.replace(/^\/+/, "") || "studio";
  if (
    STUDIO_VIEWS.has(studioView) ||
    (realAuth && pathname.startsWith("/game/"))
  ) {
    document.title = "Builder Studio · AZCADE";
    if (!studioMods) {
      commitHtml(
        '<main id="main" tabindex="-1" class="st-login st-light"><section><p role="status">Loading Builder Studio...</p></section></main>',
      );
      ensureStudioModules().then(() => {
        if (
          realAuth &&
          controller.signedIn() &&
          (pathname.startsWith("/game/") ||
            ["/dashboard", "/studio", "/assets"].includes(pathname))
        ) {
          handleRouteChange();
        } else {
          scheduleRender();
        }
      });
      return;
    }
    const { renderStudio, studioHeader, studioLogin, studioCreate } =
      studioMods.studio;
    if (realAuth && identity && !controller.signedIn()) {
      identity = null;
      expiresAt = null;
    }
    const connected = realAuth
      ? identity && controller.signedIn()
      : state.signedIn;
    const snapshot = realAuth && drafts ? drafts.snapshot() : {};
    const mockIdentity = { wallet: "MOCK-preview" };
    let body;
    const inGameWorkspace =
      realAuth &&
      connected &&
      pathname.startsWith("/game/") &&
      Boolean(snapshot.game) &&
      !snapshot.creating;
    if (!connected)
      body = studioLogin({
        busy: blocked(),
        message: snapshot.message || authMessage,
        allowPrivyToken: realAuth,
      });
    else if (inGameWorkspace) body = drafts.render(identity?.wallet || "");
    else if (studioView === "new") {
      const pending = realAuth && drafts.presentation().pending;
      const statusText = pending
        ? snapshot.message ||
          "An earlier write is unconfirmed. Retry that same attempt before making another change."
        : snapshot.message;
      const notice = statusText
        ? `<div class="st-notice"><p role="status">${escape(statusText)}</p>${pending ? `<button type="button" class="st-button" data-workspace-action="retry"${snapshot.busy ? " disabled" : ""}>Retry same save</button>` : ""}</div>`
        : "";
      body = studioCreate({
        name: snapshot.createName || "",
        busy: Boolean(snapshot.busy || pending),
        notice,
      });
    } else
      body = renderStudio({
        view: studioView,
        filter: new URLSearchParams(location.search).get("filter"),
        rows: realAuth ? drafts.ownedRows() : [],
        busy: Boolean(snapshot.busy),
        message: snapshot.message || authMessage,
        identity: identity || mockIdentity,
        expiresAt,
        options: snapshot.options,
      });
    if (
      realAuth &&
      connected &&
      drafts.presentation().pending &&
      studioView !== "new" &&
      !inGameWorkspace
    )
      body =
        '<section role="status"><p>A previous write is unconfirmed. Your input is preserved.</p><button class="st-button" data-workspace-action="retry">Retry same save</button></section>' +
        body;
    commitHtml(
      studioHeader(connected ? identity || mockIdentity : null) +
        (!realAuth
          ? '<p role="status">MOCK preview. No wallet or API is connected.</p>'
          : "") +
        body,
    );
    return;
  }

  const route =
    realAuth && pathname.startsWith("/game/")
      ? { page: "dashboard" }
      : parseRoute(routePath, [...state.games, ...publicationExamples]);
  const pages = {
    landing,
    quickstart,
    dashboard,
    submission: () => submission(route.id),
  };
  document.body.classList.toggle(
    "pilot-page",
    Boolean(route.id?.startsWith("pilot-")),
  );
  commitHtml(header() + pages[route.page]());
  document.title = `${route.page === "landing" ? "AZCADE" : route.page === "quickstart" ? "Quickstart" : route.page === "dashboard" ? "My games" : "Submission"} · AZCADE for builders`;
  if (route.page === "quickstart" && route.anchor)
    requestAnimationFrame(() =>
      document.getElementById(route.anchor)?.scrollIntoView(),
    );
}

function announce(message) {
  document.querySelector("#announcement").textContent = message;
}

function handleRouteChange() {
  normalizeLegacyHash();
  const destination = currentPathname();
  const isAdmin = adminRoute(destination) !== null;
  if (isAdmin && !adminMods) {
    routeVersion++;
    render();
    return ensureAdminModules().then(() => {
      window.scrollTo(0, 0);
      render();
      document.querySelector("#main")?.focus({ preventScroll: true });
    });
  }
  const needsStudio =
    !isAdmin &&
    (STUDIO_VIEWS.has(destination.replace(/^\/+/, "") || "studio") ||
      destination.startsWith("/game/"));
  const needsRead =
    realAuth &&
    controller.signedIn() &&
    !isAdmin &&
    (destination.startsWith("/game/") ||
      ["/dashboard", "/studio", "/assets"].includes(destination));

  if (!needsRead) {
    routeVersion++;
    if (needsStudio && !studioMods) {
      render();
      return ensureStudioModules().then(() => {
        window.scrollTo(0, 0);
        render();
        document.querySelector("#main")?.focus({ preventScroll: true });
      });
    }
    window.scrollTo(0, 0);
    render();
    document.querySelector("#main")?.focus({ preventScroll: true });
    return Promise.resolve();
  }

  return navigateWorkspace(async (current) => {
    await ensureStudioModules();
    if (!current()) return;
    if (adminRoute(destination) === null && realAuth && controller.signedIn()) {
      const match =
        /^\/game\/([^/]+)\/([^/]+)\/(overview|listing|artwork|pricing|builds|builds-upload|builds-security|sdk|review|preflight|publication|settings)$/.exec(
          destination,
        );
      if (match) {
        const gameId = decodeURIComponent(match[1]);
        const revisionId = decodeURIComponent(match[2]);
        const snapshot = drafts.snapshot();
        if (snapshot.game?.id !== gameId || snapshot.revision?.id !== revisionId)
          await drafts.open(gameId, revisionId);
        if (current() && drafts.snapshot().section !== match[3])
          await drafts.action(match[3]);
      } else if (["/dashboard", "/studio"].includes(destination))
        await drafts.list();
      else if (destination === "/assets") await drafts.loadOptions();
    }
    if (!current()) return;
    window.scrollTo(0, 0);
    render();
    document.querySelector("#main")?.focus({ preventScroll: true });
  });
}

function navigateTo(target, { replace = false } = {}) {
  const next = target.startsWith("/") ? target : `/${target}`;
  if (next !== currentRoutePath()) {
    setUrl(next, { replace });
  }
  return handleRouteChange();
}

app.addEventListener("submit", async (event) => {
  const adminForm = event.target.closest("[data-admin-form]");
  if (adminForm?.dataset?.adminForm) {
    event.preventDefault();
    await ensureAdminModules();
    if (!admin) return;
    const values = Object.fromEntries(new FormData(adminForm));
    const kind = adminForm.dataset.adminForm;
    if (kind === "signin") {
      const ok = await admin.signIn(values.token);
      if (ok) {
        saveAdminToken(String(values.token || "").trim());
        setUrl("/admin/queue");
        render();
      } else {
        clearAdminToken();
      }
      const snap = admin.snapshot();
      announce(snap.error?.message || snap.notice || "Admin sign-in completed.");
      return;
    }
    if (kind === "reject") {
      await admin.reject(
        adminForm.dataset.gameId,
        adminForm.dataset.revisionId,
        values.reason,
      );
      const snap = admin.snapshot();
      announce(snap.error?.message || snap.notice || "Reject request completed.");
      return;
    }
    if (kind === "unpublish") {
      await admin.unpublish(adminForm.dataset.gameId, values.reason);
      const snap = admin.snapshot();
      announce(
        snap.error?.message || snap.notice || "Unpublish request completed.",
      );
      return;
    }
    return;
  }
  const catalogSearch = event.target.closest("[data-catalog-search]");
  if (catalogSearch) {
    event.preventDefault();
    const route = publicRoute(currentRoutePath());
    const values = Object.fromEntries(new FormData(catalogSearch));
    const params = new URLSearchParams();
    if (route?.section) params.set("section", route.section);
    const queryText = String(values.text || "").trim();
    if (queryText) params.set("text", queryText);
    const qs = params.toString();
    await navigateTo(`/catalog${qs ? `?${qs}` : ""}`);
    return;
  }
  const builderForm = event.target.closest("[data-builder-form]");
  if (builderForm?.dataset?.builderForm) {
    event.preventDefault();
    if (!realAuth) return;
    const values = Object.fromEntries(new FormData(builderForm));
    const kind = builderForm.dataset.builderForm;
    if (kind === "privy-signin") {
      await authenticatePrivyToken(values.token);
      return;
    }
    return;
  }
  const form = event.target.closest("[data-workspace-form]");
  if (!realAuth || !form) return;
  event.preventDefault();
  await ensureStudioModules();
  const values = Object.fromEntries(new FormData(form));
  if (form.dataset.workspaceForm === "pricing") {
    const ok = drafts.savePricing({
      tier: values.distributionTier,
      payoutWallet: values.payoutWallet,
    });
    announce(
      ok
        ? "Pricing preferences saved locally for this browser tab."
        : "Invalid Solana wallet address. Must be 32-44 Base58 characters.",
    );
    return;
  }
  await navigateWorkspace(async (current) => {
    if (form.dataset.workspaceForm === "create") await drafts.create(values.name);
    else await drafts.save(values);
    if (current()) syncWorkspaceDestination();
  });
});

app.addEventListener("input", (event) => {
  const form = event.target.closest('[data-workspace-form="create"]');
  if (form) {
    if (realAuth && drafts) drafts.captureName(form.elements.name.value);
    const name = form.elements.name.value.normalize("NFC").trim();
    form.querySelector('[type="submit"]').disabled =
      !name || [...name].length > 80;
    form.querySelector(".gw-helper").textContent =
      `${[...name].length} / 80 • Required`;
    return;
  }
  const metaForm = event.target.closest('[data-workspace-form="metadata"]');
  if (metaForm && realAuth && drafts && studioMods) {
    drafts.capture(Object.fromEntries(new FormData(metaForm)));
    studioMods.gameWorkspace.updateMetadataCounters(metaForm);
    const current = drafts.snapshot();
    const preview = metaForm.querySelector(".gw-preview-card");
    if (preview && current.revision)
      preview.outerHTML = studioMods.gameWorkspace.renderStorePreview(
        current.revision.metadata,
        current.options?.categories ?? [],
      );
    for (const choice of metaForm.querySelectorAll("[data-theme-choice]"))
      choice.setAttribute(
        "aria-pressed",
        String(
          choice.dataset.themeChoice === current.revision?.metadata.themeKey,
        ),
      );

    const indicator = metaForm.querySelector(".gw-subtitle .gw-dot");
    if (indicator) {
      indicator.className = "gw-dot gw-dot-warning";
      indicator.textContent = "Unsaved";
    }
    return;
  }
  const pricingForm = event.target.closest('[data-workspace-form="pricing"]');
  if (pricingForm && realAuth && drafts && studioMods) {
    const values = Object.fromEntries(new FormData(pricingForm));
    const rawWallet = String(values.payoutWallet ?? "");
    const trimmed = rawWallet.trim();
    const valid = !trimmed || studioMods.gameWorkspace.isValidSolanaWallet(trimmed);
    drafts.capturePricing({
      tier: values.distributionTier,
      payoutWallet: rawWallet,
    });
    const submitBtn = pricingForm.querySelector('[type="submit"]');
    if (submitBtn) submitBtn.disabled = !valid;
    const feedback = pricingForm.querySelector("[data-wallet-feedback]");
    if (feedback) {
      if (!trimmed) {
        feedback.removeAttribute("role");
        feedback.textContent =
          "Optional for now. Enter a Base58 Solana wallet address (32-44 characters) for Phase 2 payouts.";
      } else if (valid) {
        feedback.removeAttribute("role");
        feedback.innerHTML =
          '<span class="gw-dot gw-dot-success">Valid Base58 Solana address</span>';
      } else {
        feedback.setAttribute("role", "alert");
        feedback.innerHTML =
          '<span class="gw-dot gw-dot-danger">Invalid Solana wallet address. Must be 32-44 Base58 characters.</span>';
      }
    }
  }
});

app.addEventListener("click", async (event) => {
  const crop = event.target.closest?.("[data-crop]");
  if (crop) {
    const gallery = crop.closest(".cs-gallery");
    gallery.dataset.view = crop.dataset.crop;
    gallery.querySelectorAll("button").forEach(el => el.setAttribute("aria-pressed", String(el === crop)));
    return;
  }
  const toggleGrid = event.target.closest?.("[data-grid]");
  if (toggleGrid) {
    const shelf = toggleGrid.closest("main").querySelector(".cs-shelf");
    const grid = shelf.classList.toggle("cs-grid");
    toggleGrid.setAttribute("aria-pressed", String(grid));
    toggleGrid.textContent = grid ? "View carousel" : "View all games";
    return;
  }
  const tour = event.target.closest?.("[data-tour]");
  if (tour) {
    const container = tour.closest(".cs-tour");
    container.querySelectorAll("[data-tour]").forEach(el => el.setAttribute("aria-pressed", String(el === tour)));
    container.querySelectorAll("figure").forEach((el, i) => { el.hidden = i !== Number(tour.dataset.tour); });
    return;
  }
  const scroll = event.target.closest?.("[data-scroll-games]");
  if (scroll) {
    const track = scroll.closest(".cs-shelf").querySelector(".cs-track");
    const card = track.firstElementChild;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    track.scrollBy({ left: Number(scroll.dataset.scrollGames) * (card.offsetWidth + gap) });
    return;
  }
  const slide = event.target.closest?.("[data-slide-to]");
  if (slide) {
    const group = slide.closest(".cs-hero-preview");
    group.querySelectorAll("[data-slide]").forEach(item => {
      item.hidden = item.dataset.slide !== slide.dataset.slideTo;
    });
    group.querySelectorAll("[data-slide-to]").forEach(item => {
      item.setAttribute("aria-pressed", String(item === slide));
    });
    return;
  }
  const anchor = event.target.closest?.("a[href]");
  if (anchor && typeof anchor.getAttribute === "function") {
    const rawHref = anchor.getAttribute("href") || "";
    const menu = anchor.closest?.(".cs-mobile-nav");
    if (menu) menu.open = false;
    const isModified =
      event.defaultPrevented ||
      (typeof event.button === "number" && event.button !== 0) ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      anchor.target === "_blank" ||
      (typeof anchor.hasAttribute === "function" && anchor.hasAttribute("download"));
    if (!isModified && rawHref && !rawHref.startsWith("mailto:") && !rawHref.startsWith("tel:")) {
      if (rawHref.startsWith("#") && !rawHref.startsWith("#/")) {
        return;
      }
      if (rawHref.startsWith("#/")) {
        event.preventDefault();
        await navigateTo(rawHref.slice(1) || "/");
        return;
      }
      try {
        const resolved = new URL(rawHref, `${location.origin}${location.pathname || "/"}`);
        if (resolved.origin === location.origin) {
          if (
            resolved.pathname === (location.pathname || "/") &&
            resolved.search === (location.search || "") &&
            resolved.hash &&
            !resolved.hash.startsWith("#/")
          ) {
            return;
          }
          event.preventDefault();
          const target = `${resolved.pathname}${resolved.search}${resolved.hash}`;
          await navigateTo(target);
          return;
        }
      } catch {
        /* Let browser handle malformed URLs. */
      }
    }
  }

  const adminAction = event.target.closest("[data-admin-action]");
  if (adminAction?.dataset?.adminAction) {
    await ensureAdminModules();
    if (!admin) return;
    const kind = adminAction.dataset.adminAction;
    if (kind === "signout") {
      clearAdminToken();
      admin.signOut();
      setUrl("/admin/login");
      render();
      announce("Signed out of Admin Console.");
      return;
    }
    if (kind === "refresh") {
      await admin.refresh();
      const snap = admin.snapshot();
      announce(snap.error?.message || "Admin review queue refreshed.");
      return;
    }
    if (kind === "approve") {
      await admin.approve(
        adminAction.dataset.gameId,
        adminAction.dataset.revisionId,
      );
      const snap = admin.snapshot();
      announce(
        snap.error?.message || snap.notice || "Approve request completed.",
      );
      return;
    }
    return;
  }

  const catalogRetry = event.target.closest("[data-catalog-retry]");
  if (catalogRetry && realAuth) {
    const route = publicRoute(currentRoutePath());
    if (["home","catalog","listing"].includes(route?.page)) {
      loadLivePublicCatalog(route.section, route.text || "", { force: true });
      render();
    }
    return;
  }

  const copyBtn = event.target.closest("[data-copy-value]");
  if (copyBtn?.dataset?.copyValue) {
    const label = copyBtn.dataset.copyLabel || "Value";
    const originalText = copyBtn.dataset.copyOriginal || copyBtn.textContent || "Copy";
    copyBtn.dataset.copyOriginal = originalText;
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.copyValue);
      copyBtn.textContent = "Copied";
      announce(`${label} copied`);
      setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.textContent = originalText;
      }, 1600);
    } catch {
      announce(`Could not access clipboard. Copy the ${label} manually.`);
      copyBtn.textContent = "Copy failed";
    }
    return;
  }

  const waitlistCopy = event.target.closest("[data-waitlist-copy]");
  if (waitlistCopy?.dataset.waitlistCopy) {
    try {
      await navigator.clipboard.writeText(waitlistCopy.dataset.waitlistCopy);
      waitlistCopy.textContent = "Copied";
      announce("Waitlist URL copied");
      setTimeout(() => {
        if (waitlistCopy.isConnected) waitlistCopy.textContent = "Copy URL";
      }, 1600);
    } catch {
      announce("Could not access clipboard. Copy the waitlist URL manually.");
      waitlistCopy.textContent = "Copy failed";
    }
    return;
  }

  const themeChoice = event.target.closest("[data-theme-choice]");
  if (themeChoice?.dataset?.themeChoice && !themeChoice.disabled) {
    const select = themeChoice
      .closest("form")
      ?.querySelector('select[name="themeKey"]');
    if (select && !select.disabled) {
      select.value = themeChoice.dataset.themeChoice;
      select.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return;
  }

  if (realAuth) {
    const retry = event.target.closest("[data-owned-retry]");
    if (retry?.dataset.ownedRetry) {
      await ensureStudioModules();
      await drafts.retryGame(retry.dataset.ownedRetry);
      return;
    }
    const owned = event.target.closest("[data-owned-game]");
    if (owned?.dataset.ownedGame) {
      await ensureStudioModules();
      await navigateWorkspace(async (current) => {
        await drafts.open(owned.dataset.ownedGame);
        if (current()) syncWorkspaceDestination();
      });
      return;
    }
    const workspace = event.target.closest("[data-workspace-action]");
    if (workspace?.dataset.workspaceAction) {
      await ensureStudioModules();
      const form = app.querySelector('[data-workspace-form="metadata"]');
      if (form) drafts.capture(Object.fromEntries(new FormData(form)));
      await navigateWorkspace(async (current) => {
        await drafts.action(workspace.dataset.workspaceAction);
        if (current()) syncWorkspaceDestination();
      });
      const field = workspace.dataset.fix;
      if (field) {
        const target = field === "apk" ? "[data-apk-file]"
          : ["icon", "keyArt", "screenshots"].includes(field)
            ? `[data-art-group="${field === "screenshots" ? "screenshot" : field}"]`
          : `[data-workspace-form="metadata"] [name="${field}"]`;
        const control = app.querySelector(target) || app.querySelector(".gw-main");
        if (control) {
          if (!control.matches("input, textarea, select, button")) control.tabIndex = -1;
          control.focus({ preventScroll: true });
          control.scrollIntoView({ block: "center" });
        }
      }
      return;
    }
  }

  const privyAction = event.target.closest("[data-privy-action]");
  if (privyAction?.dataset?.privyAction) {
    if (!realAuth || authPending) return;
    if (privyAction.dataset.privyAction === "login") {
      await authenticatePrivyModal();
    }
    return;
  }

  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if (realAuth && ["signin", "logout"].includes(action)) {
    await authenticate(action);
    return;
  }
  if (realAuth && ["new", "submit", "retry"].includes(action)) return;
  if (action === "copy") {
    try {
      await navigator.clipboard.writeText(examples[target.dataset.example]);
      target.innerHTML = `${icon("check")}<span>Copied</span>`;
      announce("Displayed placeholder copied");
      setTimeout(() => {
        if (target.isConnected)
          target.innerHTML = `${icon("doc")}<span>Copy</span>`;
      }, 1600);
    } catch {
      announce(
        "Could not access clipboard. Select the displayed text and copy it manually.",
      );
      target.querySelector("span").textContent = "Copy failed";
    }
    return;
  }
  if (action === "signin") {
    state = { ...state, signedIn: true, preview: "normal" };
    if (currentPathname() !== "/new" && parseRoute(currentRoutePath(), publicationExamples).page !== "submission")
      setUrl("/dashboard", { replace: true });
    render();
    announce("Signed in to MOCK dashboard. No wallet was connected.");
  }
  if (action === "logout") {
    state = { ...state, signedIn: false };
    setUrl("/dashboard", { replace: true });
    render();
    announce("Mock wallet disconnected");
  }
  if (action === "retry") {
    state = { ...state, preview: "normal" };
    render();
    announce("Mock data loaded");
  }
  if (action === "new") {
    const draft = newDraft(state);
    state = draft.state;
    setUrl(`/submission/${draft.id}`);
    render();
  }
  if (action === "submit") {
    state = submitGame(state, target.dataset.game);
    render();
    announce("MOCK submission is now In review. No upload was made.");
  }
});

app.addEventListener("change", (event) => {
  if (event.target.id === "preview") {
    state = { ...state, preview: event.target.value };
    render();
    document.querySelector("#preview")?.focus();
    return;
  }
  if (realAuth && drafts && event.target.matches?.("[data-apk-file]")) {
    drafts.selectApkFile(event.target.files?.[0] ?? null);
    return;
  }
  const pricingForm = event.target.closest?.('[data-workspace-form="pricing"]');
  if (pricingForm && realAuth && drafts) {
    const values = Object.fromEntries(new FormData(pricingForm));
    drafts.capturePricing({
      tier: values.distributionTier,
      payoutWallet: values.payoutWallet,
    });
    for (const card of pricingForm.querySelectorAll("[data-tier-card]")) {
      card.classList.toggle(
        "gw-option-card-active",
        card.dataset.tierCard === values.distributionTier,
      );
    }
  }
});

window.addEventListener("popstate", () => {
  handleRouteChange();
});

window.addEventListener("hashchange", () => {
  if (normalizeLegacyHash()) {
    handleRouteChange();
  } else if (location.hash === "#waitlist") {
    render();
  }
});

document.querySelector(".skip").addEventListener("click", (event) => {
  event.preventDefault();
  document.querySelector("#main")?.focus();
});

render();

if (realAuth) {
  maybeRestorePrivyOAuthRedirect();
  let wasBlocked = blocked();
  setInterval(() => {
    const expired = identity && !controller.signedIn();
    const changed = wasBlocked !== blocked();
    wasBlocked = blocked();
    if (expired) {
      drafts?.clear();
      identity = null;
      expiresAt = null;
      authMessage = "Your session ended. Login again.";
    }
    if (expired || changed) render();
  }, 1000);
}
