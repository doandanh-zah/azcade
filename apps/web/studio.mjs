export const PRIVY_APP_ID = "cmxu4163r002u0hjo296jixkf";
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const link = (route, label, kind = "") =>
  `<a class="st-button ${kind}" href="/${route}">${label}</a>`;
const button = (action, label, disabled = false, kind = "st-primary") =>
  `<button type="button" class="st-button${kind ? ` ${kind}` : ""}" data-action="${action}"${disabled ? " disabled" : ""}>${label}</button>`;
const reviewLabels = {
  draft: "Draft",
  inReview: "In review",
  changesRequested: "Changes requested",
  rejected: "Rejected",
  approved: "Approved",
};
const status = (value) => `<span class="st-status">${escape(value)}</span>`;
export function studioHeader(identity) {
  const identityLabel = identity
    ? identity.authMethod === "privy"
      ? "Privy session ▾"
      : `${escape(identity.wallet.slice(0, 4))}...${escape(identity.wallet.slice(-4))} ▾`
    : null;
  return `<header class="st-header"><a class="st-brand" href="/"><img class="st-brand-logo" src="/assets/brand/azcade-logo.webp" alt="" width="24" height="24" decoding="async">AZCADE</a><span class="st-mode">/ <span class="st-full-mode">Builder Studio</span><span class="st-short-mode">Builders</span></span><nav aria-label="Builder navigation">${link("dashboard", "My games")}${link("guide", "Publishing guide")}${identityLabel ? link("account", identityLabel) : link("login", "Login")}</nav></header>`;
}
function sidebar(view) {
  const entries = [
    ["studio", "Dashboard"],
    ["dashboard", "My games"],
    ["assets", "Assets & team"],
    ["analytics", "Analytics & payouts"],
    ["account", "Account & session"],
  ];
  const navigation = `<nav aria-label="Studio management">${entries.map(([route, label]) => `<a href="/${route}"${view === route ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
  return `<aside class="st-sidebar"><strong>Builder Studio</strong><p>Owner · solana:devnet</p><div class="st-desktop-nav">${navigation}</div><details class="st-mobile-nav"><summary>Studio menu</summary>${navigation}</details><div class="st-quota"><a href="/guide">Publishing guide</a><p><a href="/">← View the store</a></p></div></aside>`;
}
function rowMarkup(row) {
  const id = escape(row.game.id);
  if (row.state === "loading")
    return `<tr><td colspan="5"><span class="st-skeleton">Loading game details...</span></td></tr>`;
  if (row.state === "error")
    return `<tr><td>Game details unavailable</td><td colspan="3">Your saved draft is safe.</td><td><button class="st-button" data-owned-retry="${id}">Retry loading game</button></td></tr>`;
  const metadata = row.revision?.metadata;
  const published = row.published?.publication;
  const live =
    row.game.publishedRevisionId === row.published?.id &&
    published?.state === "live";
  return `<tr><td><div class="st-game">${metadata?.icon?.url ? `<img src="${escape(metadata.icon.url)}" alt="" loading="lazy" decoding="async">` : '<span class="st-art-empty" aria-hidden="true"></span>'}<div><strong>${escape(metadata?.name || "Untitled draft")}</strong><small>${escape(row.game.slug)}</small></div></div></td><td>${status(reviewLabels[row.revision?.review?.state] || "No revision")}</td><td>${status(live ? "Live on AZCADE" : "Not published")}</td><td><time>${escape(row.game.updatedAt || "[TBD]")}</time></td><td><button class="st-button" data-owned-game="${id}">Open game</button></td></tr>`;
}
function games(rows, busy) {
  if (!rows.length)
    return busy
      ? skeleton()
      : '<section class="st-empty"><h2>No games yet</h2><p>Create your first private game draft to start editing your store listing.</p><ol><li>Add your game name and description</li><li>Choose approved artwork</li><li>Upload a signed APK and review your submission</li></ol></section>';
  return `<div class="st-table-wrap"><table><thead><tr>${["Game", "Review", "Catalog", "Updated", "Action"].map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>${rows.map(rowMarkup).join("")}</tbody></table></div>`;
}
function skeleton() {
  return `<div class="st-loading" role="status" aria-label="Loading owned games"><h2>Loading your games...</h2>${Array.from({ length: 3 }, () => '<div class="st-skeleton-row"><span></span><span></span><span></span></div>').join("")}</div>`;
}
export function studioLogin({
  busy = false,
  message = "",
  allowPrivyToken = false,
} = {}) {
  const interactive = Boolean(allowPrivyToken);
  const privyButton = `<button type="button" class="st-button st-primary st-privy-cta" data-privy-action="login"${!interactive || busy ? " disabled" : ""}>${busy ? "Opening Privy..." : "Continue with Privy"}</button>`;
  const manualTokenFallback = interactive
    ? `<details class="st-privy-manual"><summary>Sign in with Privy token</summary><form class="st-privy-form" data-builder-form="privy-signin"><label>Privy access token<input name="token" type="password" autocomplete="off" spellcheck="false" required placeholder="eyJ..."${busy ? " disabled" : ""}></label><button class="st-button" type="submit"${busy ? " disabled" : ""}>${busy ? "Signing in..." : "Sign in with Privy token"}</button></form></details>`
    : "";
  const privyNote = interactive
    ? ""
    : `<p class="st-secondary st-privy-note">MOCK preview · Privy is available on the official portal.</p>`;
  const privyPrimary = `<div class="st-privy-primary"><div class="st-privy-head" data-app-id="${PRIVY_APP_ID}"><p>Email, Google, GitHub, or X.</p></div>${privyButton}${privyNote}${manualTokenFallback}</div>`;
  const walletSecondary = `<div class="st-divider" role="separator"><span>Or continue with Solana wallet</span></div><div class="st-wallet-secondary">${button("signin", busy ? "Waiting for wallet..." : "Continue with Phantom", busy, "")}</div>`;
  return `<main id="main" tabindex="-1" class="st-login st-light"><section><div class="st-login-brand"><img class="st-brand-logo st-login-logo" src="/assets/brand/azcade-logo.webp" alt="" width="32" height="32" decoding="async"><span>AZCADE</span></div><h1>Sign in to Studio</h1>${privyPrimary}${walletSecondary}<p role="status">${escape(message)}</p></section></main>`;
}
export function studioCreate({ name = "", busy = false, notice = "" } = {}) {
  const normalized = name.normalize("NFC").trim();
  return `<main id="main" tabindex="-1" class="st-login st-light st-create"><section><button type="button" class="st-button st-back" data-workspace-action="cancel"${busy ? " disabled" : ""}>← Back to My games</button><h1>Create a new game</h1><p>Create a private initial draft. You can complete your store listing and APK later.</p><div class="st-create-flow"><strong>Game name</strong><span>Upload APK after creation</span></div>
    ${notice}<form data-workspace-form="create"><label>Game name<input name="name" value="${escape(name)}" required${busy ? " disabled" : ""}></label><p class="gw-helper">${[...normalized].length} / 80 • Required</p><div class="st-actions"><button class="st-button" type="button" data-workspace-action="cancel"${busy ? " disabled" : ""}>Cancel</button><button class="st-button st-primary" type="submit"${busy || !normalized || [...normalized].length > 80 ? " disabled" : ""}>Create draft</button></div></form></section></main>`;
}
function account(identity, expiresAt, now) {
  const isPrivy = identity?.authMethod === "privy";
  const minutes = expiresAt
    ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 60000))
    : null;
  const fields = [
    [
      isPrivy ? "Builder session" : "Connected wallet",
      isPrivy
        ? identity?.email
          ? `${identity.email} (Privy)`
          : "Privy JWT Bearer session"
        : identity?.wallet || "[TBD]",
    ],
    [
      "Auth method",
      isPrivy
        ? `Privy JWT Bearer (${PRIVY_APP_ID})`
        : "Phantom · solana:devnet (offchain SIWS)",
    ],
    ["Role", "Builder (game owner only, no admin access)"],
    [
      "Session",
      `Tab session (persists across reload)${minutes === null ? "" : ` · ${minutes} minutes remaining`}`,
    ],
  ];
  return `<h1>Account & session</h1><h2>Builder identity</h2><dl class="st-account">${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join("")}</dl><section class="st-session"><h2>Current session</h2><button class="st-button" data-action="logout">Sign out of builder session</button><p class="st-secondary">${isPrivy ? "Clears the Privy token and all loaded workspace data from this browser tab." : "Revokes the server session and clears this browser tab."}</p></section>`;
}
function assets(options, identity) {
  return `<h1>Studio assets & team</h1><p>Approved store artwork and studio ownership.</p><h2>Approved artwork registry</h2><div class="st-assets">${options?.assets?.length ? options.assets.map((asset) => `<figure><img src="${escape(asset.url)}" alt="Approved ${escape(asset.kind)}" loading="lazy" decoding="async"><figcaption>${escape(asset.kind)}</figcaption></figure>`).join("") : "<p>No approved assets yet. Choose artwork inside a game draft once approved assets are available.</p>"}</div><h2>Studio ownership & team</h2><dl class="st-account"><div><dt>Owner wallet</dt><dd>${escape(identity?.wallet || "[TBD]")}</dd></div><div><dt>Distribution consent</dt><dd>[TBD] · Backend verification required</dd></div><div><dt>Team invitations</dt><dd>Stage 2 · Not enabled</dd></div></dl>`;
}
function analytics() {
  return `<h1>Analytics & payouts</h1><div class="st-revenue">
    <section><h2>Revenue</h2><p>Paid checkout is planned after Season 0. Earnings data is not available yet.</p></section>
    <section><h2>Payouts</h2><p>Settlement dates and balances are unavailable. No withdrawal is available here.</p></section>
  </div><h2>Publishing terms</h2><dl class="st-account">${[
    ["AZCADE catalog downloads", "Stage 1 · [TBD]"],
    ["Listing & R2 hosting", "$0 upfront listing fee (0% platform fee for Season 0 Founding Developers)"],
    ["15% Standard tier", "85% Dev / 15% AZCADE (self-serve R2 hosting, catalog listing, Seed Vault checkout)"],
    ["30% Full-Service Publishing", "70% Dev / 30% AZCADE (UA, Seeker store featuring, localization & growth)"],
    [
      "Season Pass developer pool",
      "Phase 2 · 60% developer pool / 40% platform",
    ],
  ]
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`)
    .join(
      "",
    )}</dl><p>Checkout currency: [TBD: USDC or SOL]. Configure your optional Solana payout wallet inside each game's Pricing tab.</p>`;
}
function states() {
  const examples = [
    ["Empty", "No games yet", "Create your first game draft."],
    ["Loading", "Loading your games...", "Owned details are being read."],
    ["Load error", "Could not load your games", "Your saved drafts are safe."],
    [
      "Save lifecycle",
      "Unsaved → Saving → Saved",
      "Feedback stays next to the save action.",
    ],
    [
      "409 conflict",
      "Draft updated elsewhere",
      "Your edits stay in the form until you explicitly discard and reload.",
    ],
    [
      "Pending recovery",
      "Could not confirm last save",
      "Retry the same save before making another edit.",
    ],
  ];
  return `<h1>System states & recovery</h1><p>UI reference only. These examples do not change your data.</p><div class="st-state-grid">${examples.map(([label, title, description]) => `<section><small>${label}</small><h2>${title}</h2><p>${description}</p></section>`).join("")}</div>${link("loading", "Open full loading screen →")}`;
}
export function renderStudio({
  view = "dashboard",
  filter = "",
  rows = [],
  busy = false,
  message = "",
  identity = null,
  expiresAt = null,
  options = null,
  now = Date.now(),
} = {}) {
  let content;
  if (view === "account") content = account(identity, expiresAt, now);
  else if (view === "assets") content = assets(options, identity);
  else if (view === "analytics") content = analytics();
  else if (view === "states") content = states();
  else if (view === "loading") content = skeleton();
  else {
    const loaded = rows.filter((row) => row.state === "loaded");
    const published = loaded.filter(
      (row) =>
        row.game.publishedRevisionId === row.published?.id &&
        row.published?.publication?.state === "live",
    );
    const inState = (state) => loaded.filter(row => row.revision?.review?.state === state);
    const changes = inState("changesRequested");
    const tabs = [
      ["", "All", rows], ["live", "Live", published],
      ["inReview", "In review", inState("inReview")], ["draft", "Draft", inState("draft")],
      ["changes", "Changes requested", changes],
    ];
    const [key, , visible] = tabs.find(([id]) => id === filter) || tabs[0];
    content = `<div class="st-title"><div><h1>${view === "studio" ? "Studio overview" : "My games"}</h1><p>Your privately owned games and revisions.</p></div><button class="st-button st-primary" data-workspace-action="new">Create game</button></div>`;
    if (view === "studio")
      content += `<dl class="st-metrics"><div><dt>Total games</dt><dd>${rows.length}</dd></div><div><dt>Live on AZCADE</dt><dd>${busy ? "..." : published.length}</dd></div><div><dt>In review</dt><dd>${busy ? "..." : inState("inReview").length}</dd></div></dl>`;
    if (view === "studio" && changes.length) {
      const row = changes[0];
      content += `<section class="st-attention">
        <div><strong>${escape(row.revision.metadata?.name || row.game.slug)}</strong>
        <p>Changes requested</p></div>
        <button class="st-button st-primary" data-owned-game="${escape(row.game.id)}">Review feedback</button>
      </section>`;
    }
    if (rows.length) {
      content += `<nav class="st-filters" aria-label="Filter games">
        ${tabs.map(([id, label, group]) => `<a href="/${view === "studio" ? "studio" : "dashboard"}${id ? "?filter=" + id : ""}"${id === key ? ' aria-current="page"' : ""}>${label} <span>${group.length}</span></a>`).join("")}
      </nav>`;
    }
    content += key && !visible.length && !busy
      ? '<p role="status">No games match this filter.</p>'
      : games(visible, busy);
  }
  return `<div class="st-light st-workspace">${sidebar(view)}<main id="main" tabindex="-1" class="st-main">${message ? `<p role="status">${escape(message)}</p>` : ""}${content}</main></div>`;
}
