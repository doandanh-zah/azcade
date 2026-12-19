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
  return `<aside class="st-sidebar"><strong>Builder Studio</strong><p>Owner · solana:devnet</p><div class="st-desktop-nav">${navigation}</div><details class="st-mobile-nav"><summary>Studio menu</summary>${navigation}</details><div class="st-quota"><span>Pilot storage quota</span><p>[TBD] / 300 MiB</p><small>Usage reporting is not available yet.</small></div></aside>`;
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
      : '<section class="st-empty"><h2>No games yet</h2><p>Create your first private game draft to start editing your store listing.</p></section>';
  return `<div class="st-table-wrap"><table><thead><tr>${["Game", "Review", "Catalog", "Updated", "Action"].map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>${rows.map(rowMarkup).join("")}</tbody></table></div>`;
}
function skeleton() {
  return `<div class="st-loading" role="status" aria-label="Loading owned games"><h2>Loading your games...</h2>${Array.from({ length: 3 }, () => '<div class="st-skeleton-row"><span></span><span></span><span></span></div>').join("")}</div>`;
}
export function studioLogin({
  busy = false,
  message = "",
  allowPrivyToken = false,
  privy = null,
} = {}) {
  const interactive = Boolean(allowPrivyToken);
  const step = privy?.step === "otp" ? "otp" : "email";
  const email = typeof privy?.email === "string" ? privy.email : "";
  const oauthProviders = [
    ["google", "Google"],
    ["github", "GitHub"],
    ["twitter", "X"],
  ];
  const emailSection = interactive
    ? step === "otp"
      ? `<form class="st-privy-form" data-builder-form="privy-email-verify"><p class="st-privy-otp-hint">Enter the 6-digit code sent to <strong>${escape(email)}</strong>.</p><input type="hidden" name="email" value="${escape(email)}"><label>Verification code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required placeholder="123456"${busy ? " disabled" : ""}></label><button class="st-button st-primary" type="submit"${busy ? " disabled" : ""}>${busy ? "Verifying..." : "Verify & sign in"}</button><div class="st-privy-otp-actions"><button type="button" class="st-button" data-privy-action="resend-code"${busy ? " disabled" : ""}>Resend</button><button type="button" class="st-button" data-privy-action="change-email"${busy ? " disabled" : ""}>Change email</button></div></form>`
      : `<form class="st-privy-form" data-builder-form="privy-email-send"><label>Work or studio email<input name="email" type="email" autocomplete="email" required value="${escape(email)}" placeholder="builder@studio.com"${busy ? " disabled" : ""}></label><button class="st-button st-primary" type="submit"${busy ? " disabled" : ""}>${busy ? "Sending code..." : "Send code"}</button></form>`
    : "";
  const oauthButtons = `<div class="st-privy-methods">${oauthProviders
    .map(
      ([provider, label]) =>
        `<button type="button" class="st-button" data-privy-oauth="${provider}"${!interactive || busy ? " disabled" : ""}>${label}</button>`,
    )
    .join("")}</div>`;
  const manualTokenFallback = interactive
    ? `<details class="st-privy-manual"><summary>Sign in with Privy token</summary><form class="st-privy-form" data-builder-form="privy-signin"><label>Privy access token<input name="token" type="password" autocomplete="off" spellcheck="false" required placeholder="eyJ..."${busy ? " disabled" : ""}></label><button class="st-button" type="submit"${busy ? " disabled" : ""}>${busy ? "Signing in..." : "Sign in with Privy token"}</button></form></details>`
    : "";
  const privyNote = interactive
    ? ""
    : `<p class="st-secondary st-privy-note">Interactive Privy sign-in is active on canonical portal origins. Preview mode stays read-only MOCK.</p>`;
  const privyPrimary = `<div class="st-privy-primary"><div class="st-privy-head"><h2>Continue with Privy</h2><p>Sign in with Email, Google, GitHub, or X via Privy (App ID: <code>${PRIVY_APP_ID}</code>).</p></div>${emailSection}${oauthButtons}${privyNote}${manualTokenFallback}</div>`;
  const walletSecondary = `<div class="st-divider" role="separator"><span>Or continue with Solana wallet</span></div><div class="st-wallet-secondary"><p>Use your team Phantom wallet on solana:devnet. Offchain signature only, no fees or SGT required.</p>${button("signin", busy ? "Waiting for wallet..." : "Continue with Phantom", busy, "")}</div>`;
  return `<main id="main" tabindex="-1" class="st-login st-light"><section><div class="st-login-brand"><img class="st-brand-logo st-login-logo" src="/assets/brand/azcade-logo.webp" alt="" width="32" height="32" decoding="async"><span>AZCADE</span></div><h1>Login to AZCADE</h1>${privyPrimary}${walletSecondary}<p class="st-secondary">Sessions persist in this browser tab across reloads and clear on Sign out, expiry, or 401.</p><p role="status">${escape(message)}</p>${link("admin", "Admin Operations Login →")}</section></main>`;
}
export function studioCreate({ name = "", busy = false, notice = "" } = {}) {
  const normalized = name.normalize("NFC").trim();
  return `<main id="main" tabindex="-1" class="st-login st-light st-create"><section><button type="button" class="st-button st-back" data-workspace-action="cancel"${busy ? " disabled" : ""}>← Back to My games</button><h1>Create a new game</h1><p>Create a private initial draft. You can complete your store listing and APK later.</p>${notice}<form data-workspace-form="create"><label>Game name<input name="name" value="${escape(name)}" required${busy ? " disabled" : ""}></label><p class="gw-helper">${[...normalized].length} / 80 • Required</p><div class="st-actions"><button class="st-button" type="button" data-workspace-action="cancel"${busy ? " disabled" : ""}>Cancel</button><button class="st-button st-primary" type="submit"${busy || !normalized || [...normalized].length > 80 ? " disabled" : ""}>Create draft</button></div></form></section></main>`;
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
  return `<h1>Account & session</h1><p>Signing out is always an explicit action from here, never triggered by clicking your wallet address.</p><dl class="st-account">${fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join("")}</dl><button class="st-button" data-action="logout">Sign out of builder session</button><p class="st-secondary">${isPrivy ? "Clears the Privy token and all loaded workspace data from this browser tab." : "Revokes the server session and clears this browser tab."}</p>`;
}
function assets(options, identity) {
  return `<h1>Studio assets & team</h1><p>Approved store artwork and studio ownership.</p><h2>Approved artwork registry</h2><div class="st-assets">${options?.assets?.length ? options.assets.map((asset) => `<figure><img src="${escape(asset.url)}" alt="Approved ${escape(asset.kind)}" loading="lazy" decoding="async"><figcaption>${escape(asset.kind)}</figcaption></figure>`).join("") : "<p>No approved assets yet. Choose artwork inside a game draft once approved assets are available.</p>"}</div><h2>Studio ownership & team</h2><dl class="st-account"><div><dt>Owner wallet</dt><dd>${escape(identity?.wallet || "[TBD]")}</dd></div><div><dt>Distribution consent</dt><dd>[TBD] · Backend verification required</dd></div><div><dt>Team invitations</dt><dd>Stage 2 · Not enabled</dd></div></dl>`;
}
function analytics() {
  return `<h1>Analytics & payouts</h1><p>Metrics appear here once the corresponding services are activated. No estimated activity is shown.</p><dl class="st-account">${[
    ["AZCADE catalog downloads", "Stage 1 · [TBD]"],
    ["Verified rounds & Paint", "Stage 2 · Not active"],
    [
      "Season Pass developer pool",
      "Stage 2 · 60% developer pool / 40% platform",
    ],
    ["Paid games & purchases", "Stage 2 · 90% developer / 10% platform"],
  ]
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`)
    .join(
      "",
    )}</dl><p>Checkout currency: [TBD: USDC or SOL]. No settlement or Paint integration is activated.</p>`;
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
    const live = loaded.filter(
      (row) =>
        row.game.publishedRevisionId === row.published?.id &&
        row.published?.publication?.state === "live",
    ).length;
    content = `<div class="st-title"><div><h1>${view === "studio" ? "Studio overview" : "My games"}</h1><p>Your privately owned games and revisions.</p></div><button class="st-button st-primary" data-workspace-action="new">Create game</button></div>`;
    if (view === "studio")
      content += `<dl class="st-metrics"><div><dt>Total games</dt><dd>${rows.length}</dd></div><div><dt>Live on AZCADE</dt><dd>${busy ? "[TBD]" : live}</dd></div><div><dt>Storage used</dt><dd>[TBD]</dd></div></dl>`;
    content += games(rows, busy);
  }
  return `<div class="st-light st-workspace">${sidebar(view)}<main id="main" tabindex="-1" class="st-main">${message ? `<p role="status">${escape(message)}</p>` : ""}${content}</main></div>`;
}
