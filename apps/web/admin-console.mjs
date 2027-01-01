// Public, read-only design previews. This module has no session or transport.
const entries = [
  ["login", "Admin Login"],
  ["denied", "Access denied"],
  ["control", "Admin control center"],
  ["queue", "Review & publication queue"],
  ["catalog", "Live catalog"],
  ["inspect", "Orbit Hop · Revision 3"],
  ["changes", "Request changes"],
  ["publications", "Publication operations"],
  ["withdraw", "Withdraw from catalog"],
  ["audit", "Admin audit log"],
  ["builders", "Builders & owner consent"],
  ["assets", "Approved asset registry & curation"],
  ["gates", "Platform & gates"],
  ["sdk", "SDK & seasons"],
];
export const adminPages = Object.freeze(Object.fromEntries(entries));
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const link = (page, label) => `<a href="/admin/${page}">${escape(label)}</a>`;
const disabled = (label) =>
  `<button type="button" disabled aria-describedby="admin-dependency">${escape(label)}</button>`;
const status = (text) => {
  const asset = /failed|Withdrawn/.test(text)
    ? "27a3e9367d8e0277.svg"
    : /passed|verified|live|Approved/i.test(text)
      ? "7f93892a4ec36d2b.svg"
      : "bd9f41204ca519e2.svg";
  return `<span class="ac-status"><img src="/assets/admin/${asset}" alt="" loading="lazy" decoding="async">${escape(text)}</span>`;
};
const row = (label, value) =>
  `<div class="ac-property"><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`;
const properties = (values) =>
  `<dl>${values.map(([label, value]) => row(label, value)).join("")}</dl>`;
const section = (title, body) =>
  `<section class="ac-section"><h2>${escape(title)}</h2>${body}</section>`;
const samples = [
  [
    "Orbit Hop",
    "Rev.3 · v1.3.0",
    "Passed · 34.2 MiB",
    "In review",
    "4h",
    "inspect",
    "Inspect revision",
    "5502b1f39635e81d.png",
  ],
  [
    "Tide Tiles",
    "Rev.1 · v1.0.0",
    "Passed · 28.9 MiB",
    "In review",
    "11h",
    "inspect/tide",
    "Inspect revision",
    "3ab54212212bde0c.png",
  ],
  [
    "Comet Courier",
    "Rev.3 · v1.3.0",
    "Passed · 38.4 MiB",
    "Approved, awaiting publication",
    "1h",
    "publications/comet",
    "Manage publication",
    "74e94e4ee4f2cf79.png",
  ],
  [
    "Block Bloom",
    "Rev.2 · v1.0.2",
    "Passed · 41.0 MiB",
    "Publication failed",
    "25m",
    "publications/bloom",
    "Resolve failure",
    "3e7d9e400ea76d01.png",
  ],
];
const game = (sample) =>
  `<div class="ac-game"><img src="/assets/admin/${sample[7]}" alt="" width="44" height="44" loading="lazy" decoding="async"><div><strong>${sample[0]}</strong><small>${sample[1]}</small></div></div>`;
function queue() {
  return `<p>Proposed Admin Queue API. Sample records are MOCK.</p><label class="ac-search">Search game or package<input disabled placeholder="Available after Backend integration"></label><div class="ac-tabs">Needs review · Ready to publish · Failed · Live · Withdrawn</div><div class="ac-table-wrap"><table><thead><tr><th>Game & revision</th><th>APK check</th><th>State</th><th>Waiting</th><th>Action</th></tr></thead><tbody>${samples.map((sample) => `<tr><td>${game(sample)}</td><td data-label="APK check">${sample[2]}</td><td data-label="State">${status(sample[3])}</td><td data-label="Waiting">${sample[4]}</td><td>${link(sample[5], sample[6])}</td></tr>`).join("")}</tbody></table></div>`;
}
function control() {
  return `<div class="ac-heading"><p>Platform-wide operations for the Stage 1 APK catalog pilot.</p>${link("queue", "Open review queue")}</div><div class="ac-metrics">${[
    ["2", "Awaiting review"],
    ["1", "Approved, ready to publish"],
    ["1", "Publication failed"],
    ["2", "Live in AZCADE catalog"],
  ]
    .map(
      ([count, label]) =>
        `<div><strong>${count}</strong><span>${label}</span></div>`,
    )
    .join("")}</div>${section(
    "Requires operator action",
    samples
      .filter((_, i) => i !== 1)
      .reverse()
      .map(
        (sample) =>
          `<div class="ac-operation">${game(sample)}<p>${sample[3]}${sample[0] === "Comet Courier" ? " · Live Rev.2 protected" : sample[0] === "Block Bloom" ? " · No active publication" : ""}</p>${link(sample[5], sample[6])}</div>`,
      )
      .join(""),
  )}<div class="ac-notice">Pilot Gates: APK Uploads OFF · Public Downloads OFF ${link("gates", "Platform & gates")}</div>`;
}
function inspection(gameKey = "orbit") {
  if (gameKey === "tide")
    return `<p>MOCK immutable snapshot. No real submission has been loaded.</p><div class="ac-inspection"><div>${section("1. Store listing & approved artwork", `<div class="ac-art"><img src="/assets/admin/3ab54212212bde0c.png" alt="MOCK Tide Tiles icon" loading="lazy" decoding="async"></div><strong>Tide Tiles</strong><p>[TBD: submitted listing and approved artwork]</p>`)}${section(
      "2. Server-extracted APK identity",
      properties([
        ["Package & version", "[TBD]"],
        ["APK SHA-256", "[TBD]"],
        ["Signing certificate", "[TBD]"],
        ["Size", "[TBD]"],
      ]),
    )}${section("3. Owner consent & pilot checks", "<p>[TBD: authorized evidence]</p>")}</div><aside class="ac-decision"><h2>Record review decision</h2><p>Approval confirms this revision only. Catalog publication is a separate step.</p><label>Feedback for builder<textarea disabled></textarea></label>${disabled("Approve revision")}${disabled("Request changes")}${disabled("Reject revision")}</aside></div>`;
  return `<p>MOCK immutable snapshot. No real submission or permission has been loaded.</p><div class="ac-inspection"><div>${section("1. Store listing & approved artwork", `<div class="ac-art"><img src="/assets/admin/5502b1f39635e81d.png" alt="MOCK Orbit Hop icon" loading="lazy" decoding="async"><img src="/assets/admin/7e34a1cba619ef64.png" alt="MOCK Orbit Hop portrait artwork" loading="lazy" decoding="async"><img src="/assets/admin/106ae084f7a21bf2.png" alt="MOCK Orbit Hop landscape artwork" loading="lazy" decoding="async"></div><strong>Orbit Hop · Nova Pixel Studio · Action</strong><p>One-tap orbital platformer built in Unity for Seeker. No wagering, paid entry or Paint claims.</p>`)}${section(
    "2. Server-extracted APK identity",
    `${status("MOCK validation passed")}${properties([
      ["Package & version", "studio.novapixel.orbithop · v1.3.0 (code 13)"],
      ["APK SHA-256", "[TBD: verified full hash]"],
      ["Signing certificate", "[TBD: verified full hash]"],
      ["Size", "34.2 MiB / 50 MiB pilot cap"],
    ])}`,
  )}${section("3. Owner consent & pilot checks", "<p>MOCK ownership and written consent evidence. Real evidence remains a Backend dependency.</p>")}</div><aside class="ac-decision"><h2>Record review decision</h2><p>Approval confirms this revision only. Catalog publication is a separate step.</p><label>Feedback for builder<textarea disabled placeholder="Required for Request changes or Reject"></textarea></label>${disabled("Approve revision")}${disabled("Request changes")}${disabled("Reject revision")}${link("changes", "Preview request changes form")}</aside></div>`;
}
const publicationContexts = {
  comet: {
    name: "Comet Courier",
    candidate: "Rev.3 (v1.3.0)",
    state: "approved",
    live: "Rev.2 (v1.2.0)",
    art: "74e94e4ee4f2cf79.png",
  },
  bloom: {
    name: "Block Bloom",
    candidate: "Rev.2 (v1.0.2)",
    state: "failed",
    live: null,
    art: "3e7d9e400ea76d01.png",
  },
  rune: {
    name: "Rune Runner",
    candidate: null,
    live: "Rev.4 (v1.1.0)",
    art: "f5a1b6683fdb00a6.png",
  },
  "bloom-history": {
    name: "Block Bloom",
    candidate: null,
    live: null,
    withdrawn: "Rev.1 (v1.0.1)",
    art: "3e7d9e400ea76d01.png",
  },
};
function publicationContext(key) {
  return publicationContexts[key || "comet"];
}
function artifactIdentity(context, revision) {
  return properties([
    ["Selected revision", `${context.name} · ${revision}`],
    ["Artifact ID", "[TBD: immutable artifact ID]"],
    ["Package & version code", "[TBD: server-extracted identity]"],
    ["APK SHA-256", "[TBD: verified full hash]"],
    ["Signing certificate", "[TBD: verified full hash]"],
  ]);
}
function publications(key = "comet") {
  const context = publicationContext(key);
  let body = `<p>MOCK publication context: <strong>${context.name}</strong>. Approval, AZCADE publication and Solana dApp Store approval remain separate.</p>`;
  if (context.candidate) {
    const approved = context.state === "approved";
    body += section(
      approved ? "Approved, awaiting publication" : "Publication failed",
      artifactIdentity(context, context.candidate) +
        `<p>${context.live ? "The previous live version stays available until a replacement is verified." : "No active catalog publication. The failed candidate is not available for downloads."}</p><div class="ac-actions">${disabled("Check publication status")}${disabled(approved ? "Publish to AZCADE" : "Retry publication")}</div>`,
    );
  }
  if (context.live) {
    body += section(
      "Currently live, danger zone",
      artifactIdentity(context, context.live) +
        `<p>MOCK active catalog pointer. Withdrawal preserves revision and audit history. No withdrawal request can be sent from this preview.</p><div class="ac-actions">${link("withdraw/" + key, "Preview withdrawal confirmation")}</div>`,
    );
  }
  if (context.withdrawn) {
    body += section(
      "Withdrawn publication history",
      artifactIdentity(context, context.withdrawn) +
        `<p>No active catalog pointer or new downloads. This history is not an active withdrawal target.</p>${link("publications/bloom", "View failed replacement candidate")}`,
    );
  } else if (key === "bloom") {
    body += section("Publication history", `<p>The earlier Rev.1 (v1.0.1) was withdrawn.</p>${link("publications/bloom-history", "View withdrawn revision history")}`);
  }
  return body;
}
function confirmation(withdraw = false, key = "comet") {
  const context = publicationContext(key);
  if (withdraw && !context.live)
    return `<div class="ac-confirm"><h2>No active publication to withdraw</h2><p>${context.name} has no active catalog pointer in this MOCK context.</p>${link("publications/" + key, "Return to publication context")}</div>`;
  return `<div class="ac-confirm"><h2>${withdraw ? `Withdraw ${context.name} (${context.live})?` : "Send revision feedback"}</h2>${withdraw ? artifactIdentity(context, context.live) + `<ul><li>Removes the active public catalog pointer only after the authorized server operation succeeds.</li><li>Stops new download URLs; existing 60-second URLs expire naturally.</li><li>Cancels any unresolved replacement attempt.</li><li>Retains all revision artifacts and audit history.</li></ul>` : "<p>The submitted revision remains immutable. The builder prepares a new revision after receiving feedback.</p>"}<label>${withdraw ? "Required audit reason" : "Required feedback"}<textarea disabled placeholder="Backend integration required"></textarea></label>${disabled(withdraw ? "Confirm withdrawal" : "Send request changes")}${link(withdraw ? "publications/" + key : "inspect", "Cancel and return")}</div>`;
}
function catalog() {
  return `<p>MOCK catalog entries. Only an authoritative published pointer establishes a live game.</p>${["comet", "rune", "bloom-history"].map((key) => {
    const context = publicationContext(key);
    const revision = context.live || context.withdrawn;
    return `<div class="ac-operation">${game([context.name, revision, null, null, null, null, null, context.art])}<p>${context.withdrawn ? "Withdrawn, unavailable for new downloads" : "MOCK live version"}</p>${link("publications/" + key, context.withdrawn ? "View withdrawn history" : "Manage publication")}</div>`;
  }).join("")}${link("audit", "Open audit log")}`;
}

function audit() {
  const records = [
    [
      "Reviewer",
      "Block Bloom · Rev.2",
      "Request changes",
      "Debug HUD in screenshot 2; remove Stage 2 Paint claim",
    ],
    [
      "Publisher",
      "Block Bloom · Rev.2",
      "Publication failed",
      "Destination check timed out; no new live pointer",
    ],
    [
      "Reviewer",
      "Comet Courier · Rev.3",
      "Approve revision",
      "Metadata, artwork and APK passed checks",
    ],
    [
      "Publisher",
      "Block Bloom · Rev.1",
      "Withdraw catalog",
      "Crash on startup",
    ],
  ];
  return `<p>Append-only operational history. All entries below are MOCK.</p><div class="ac-table-wrap"><table><thead><tr><th>Time</th><th>Capability</th><th>Revision</th><th>Action</th><th>Reason</th></tr></thead><tbody>${records.map((record) => `<tr><td data-label="Time">[TBD]</td>${record.map((value, index) => `<td data-label="${["Capability", "Revision", "Action", "Reason"][index]}">${escape(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function builders() {
  return `<p>MOCK builder records. Written distribution consent is required before public catalog activation.</p>${["Nova Pixel Studio", "Coral Labs", "Greenleaf Indie"].map((name, i) => `<div class="ac-operation ac-operation-builder"><div class="ac-builder-meta"><strong>${name}</strong><span>Storage [TBD] / 300 MiB</span></div>${status(i === 1 ? "MOCK pending consent" : "MOCK consent verified")}<div class="ac-actions">${disabled("Record consent")}${link("assets", "View asset registry")}</div></div>`).join("")}`;
}
function assets() {
  const assets = [
    ["comet-icon-v2.png", "icon (1:1)", "74e94e4ee4f2cf79.png", "Nova Pixel Studio", "Approved · Active", "Revoke asset approval"],
    ["comet-keyart-v2.png", "keyArt (2:3)", "c43b0ca823c51c68.png", "Nova Pixel Studio", "Approved · Featured Hero", "Revoke asset approval"],
    ["bloom-keyart-v1.png", "keyArt (2:3)", "a6a5faea9eca1811.png", "Nova Pixel Studio", "Approved · Active", "Revoke asset approval"],
    ["tide-icon-v1.png", "icon (1:1)", "3ab54212212bde0c.png", "Coral Labs", "Pending review", "Approve asset"],
  ];
  return `<div class="ac-heading"><p>MOCK curated serving assets for builder store listings.</p>${disabled("Register approved asset")}</div>${assets.map(([name, role, file, owner, state, action]) => `<div class="ac-operation ac-operation-asset"><div class="ac-game"><img src="/assets/admin/${file}" alt="" width="44" height="44" loading="lazy" decoding="async"><div><strong>${name}</strong><small>MOCK owner: ${owner}</small></div></div><span>Role: ${role}</span>${status("MOCK " + state)}${disabled(action)}</div>`).join("")}`;
}
function gates() {
  return `<p>Runtime switches are server controlled. This preview cannot change platform configuration.</p>${properties(
    [
      ["APK uploads", "OFF"],
      ["Public APK downloads", "OFF"],
      ["Admin authorization", "Not integrated"],
      ["Global storage use", "[TBD] / 512 MiB"],
      ["Maximum active grants", "3 per owner"],
      ["Paint and onchain execution", "Not enabled"],
    ],
  )}${disabled("Save platform configuration")}`;
}
function sdk() {
  return `<p>Stage 2. SDK verification and season participation are separate from catalog publication.</p>${section(
    "SDK & verified events",
    properties([
      ["SDK integration", "[TBD]"],
      ["Verified game mapping", "[TBD]"],
      ["Evidence policy", "Backend dependency"],
    ]),
  )}${section("Season lifecycle", "<p>The reward-eligible game roster must be prepared before season activation. This preview does not register games or activate a season.</p>" + disabled("Configure season"))}`;
}
function login(denied = false) {
  return `<div class="ac-login"><p>ADMIN OPERATIONS</p><h1>${denied ? "Access denied" : "Sign in as Reviewer or Publisher"}</h1><p>${denied ? "A builder session does not grant admin access. No admin capability has been verified." : "Server-provisioned admin session only. Builder accounts cannot access admin routes or change roles."}</p>${disabled("Sign in with Admin session")}${denied ? "" : link("denied", "Preview access denied")}<a href="/dashboard">Return to Builder Studio</a></div>`;
}
function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0)
    return "[TBD]";
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}
function liveFeedback(live) {
  const parts = [];
  if (live.notice)
    parts.push(`<div class="ac-banner ac-banner-ok" role="status">${escape(live.notice)}</div>`);
  if (live.error) {
    const prefix = [
      live.error.status ? `HTTP ${live.error.status}` : "",
      live.error.code || "",
    ]
      .filter(Boolean)
      .join(" · ");
    parts.push(
      `<div class="ac-banner ac-banner-error" role="alert">${prefix ? `<strong>${escape(prefix)}</strong> ` : ""}${escape(live.error.message || "Admin request failed")}</div>`,
    );
  }
  return parts.join("");
}
function liveActions(item, live) {
  const busy = Boolean(live.busyKey || live.loading);
  const busyAttr = busy ? " disabled" : "";
  const gameId = escape(item.gameId);
  const revisionId = escape(item.revisionId);
  const approving = live.busyKey === `approve:${item.revisionId}`;
  const rejecting = live.busyKey === `reject:${item.revisionId}`;
  const unpublishing = live.busyKey === `unpublish:${item.gameId}`;
  return `<div class="ac-live-controls">
    <div class="ac-live-row">
      <button type="button" class="ac-btn-primary" data-admin-action="approve" data-game-id="${gameId}" data-revision-id="${revisionId}"${busyAttr}>${approving ? "Approving..." : "Approve"}</button>
      <small>Publishes this revision. Requires a confirmed uploaded R2 artifact.</small>
    </div>
    <form class="ac-live-form" data-admin-form="reject" data-game-id="${gameId}" data-revision-id="${revisionId}">
      <label>Rejection reason (required, 1 to 1000 chars)<textarea name="reason" maxlength="1000" required placeholder="Explain what the builder must fix"${busyAttr}></textarea></label>
      <button type="submit" class="ac-btn-danger"${busyAttr}>${rejecting ? "Rejecting..." : "Reject"}</button>
    </form>
    <form class="ac-live-form" data-admin-form="unpublish" data-game-id="${gameId}">
      <label>Unpublish reason (optional, max 1000 chars)<input type="text" name="reason" maxlength="1000" placeholder="Optional kill-switch reason"${busyAttr}></label>
      <button type="submit" class="ac-btn-danger"${busyAttr}>${unpublishing ? "Unpublishing..." : "Unpublish"}</button>
    </form>
  </div>`;
}
function liveLogin(live) {
  if (live.signedIn) {
    return `<div class="ac-login"><p>ADMIN OPERATIONS</p><h1>Admin session active</h1><p>Your isolated admin bearer token is active for this tab. Signing out or HTTP 401 clears it immediately.</p>${liveFeedback(live)}${link("queue", "Open live review queue")}<button type="button" data-admin-action="signout">Sign out</button><a href="/dashboard">Return to Builder Studio</a></div>`;
  }
  const busy = Boolean(live.loading || live.busyKey);
  return `<div class="ac-login"><p>ADMIN OPERATIONS</p><h1>Sign in as Reviewer or Publisher</h1><p>Enter an explicit server-provisioned admin bearer token. Admin sessions stay isolated in this tab and never read from Builder Studio sessions.</p>${liveFeedback(live)}<form class="ac-live-form" data-admin-form="signin"><label>Admin bearer token<input type="password" name="token" autocomplete="off" spellcheck="false" required placeholder="Paste admin bearer token"${busy ? " disabled" : ""}></label><button type="submit" class="ac-btn-primary"${busy ? " disabled" : ""}>${busy ? "Signing in..." : "Sign in with Admin token"}</button></form><a href="/dashboard">Return to Builder Studio</a></div>`;
}
function queueView(live, filter) {
  const published = filter === "published";
  const filtered = published || filter === "unpublished";
  return {
    ...live,
    items: filtered ? live.items.filter(item => Boolean(item.isPublished) === published) : live.items,
    query: filtered ? "?filter=" + filter : "",
    filtered,
  };
}

function liveQueue(live) {
  if (!live.signedIn) {
    return `${liveFeedback(live)}<div class="ac-confirm"><h2>Admin sign-in required</h2><p>Sign in with an explicit admin bearer token to load the live review queue.</p>${link("login", "Go to Admin Login")}</div>`;
  }
  const busy = Boolean(live.loading || live.busyKey);
  const toolbar = `<div class="ac-heading"><p>Inspect each revision before making a publishing decision.</p><div class="ac-actions"><button type="button" data-admin-action="refresh"${busy ? " disabled" : ""}>${live.loading ? "Refreshing..." : "Reload queue"}</button><button type="button" data-admin-action="signout">Sign out</button></div></div>`;
  const filters = `<nav class="ac-actions" aria-label="Publication filter">
    ${[["", "All"], ["published", "Published"], ["unpublished", "Unpublished"]].map(([key, label]) => {
      const query = key ? "?filter=" + key : "";
      return `<a href="/admin/queue${query}"${live.query === query ? ' aria-current="page"' : ""}>${label}</a>`;
    }).join("")}
  </nav>`;
  let body = "";
  if (live.loading && live.items.length === 0) {
    body = `<div class="ac-section" role="status"><p>Loading review queue...</p></div>`;
  } else if (!live.loading && live.items.length === 0) {
    body = `<div class="ac-section"><p>${live.error ? "Queue could not be loaded." : live.filtered ? "No games match this filter." : "No games in the review queue."}</p></div>`;
  } else {
    body = live.items
      .map((item) => {
        const title =
          typeof item.metadata?.name === "string" && item.metadata.name.trim()
            ? item.metadata.name.trim()
            : item.slug || item.gameId;
        const artifactText = item.artifact
          ? `${item.artifact.status} · ${formatBytes(item.artifact.byteLength)}`
          : "No uploaded R2 artifact";
        const inspectPath = `inspect/${encodeURIComponent(item.gameId)}/${encodeURIComponent(item.revisionId)}`;
        return `<article class="ac-live-card" data-game-id="${escape(item.gameId)}" data-revision-id="${escape(item.revisionId)}">
          <div class="ac-heading">
            <div>
              <h2>${escape(title)}</h2>
              <p>${escape(item.slug || "")} · v${escape(item.version)} · ${escape(item.reviewState)} · ${item.isPublished ? "Published" : "Not published"}</p>
            </div>
            ${link(inspectPath + live.query, "Inspect revision")}
          </div>
          <details><summary>Build details and actions</summary>
          ${properties([
            ["Game ID", item.gameId],
            ["Revision ID", item.revisionId],
            ["R2 Artifact", artifactText],
            ...(item.artifact ? [["SHA-256", item.artifact.sha256]] : []),
            ...(item.latestReason ? [["Latest reason", item.latestReason]] : []),
          ])}
          ${liveActions(item, live)}
          </details>
        </article>`;
      })
      .join("");
  }
  return `${toolbar}${filters}${liveFeedback(live)}${body}`;
}
function changeRequestPreview() {
  return `<details class="ac-request">
    <summary>Request changes</summary>
    <p>Preview only. Feedback delivery is unavailable. Reject is a separate decision.</p>
    <fieldset disabled>
      <legend>What needs to change</legend>
      <label><input type="checkbox"> Store listing</label>
      <label><input type="checkbox"> Media</label>
      <label><input type="checkbox"> Build</label>
      <label>Note to the builder<textarea rows="4" maxlength="1000"></textarea></label>
      <button type="button" disabled>Send feedback</button>
    </fieldset>
  </details>`;
}

function liveInspect(live, gameId, revisionId) {
  if (!live.signedIn) {
    return `${liveFeedback(live)}<div class="ac-confirm"><h2>Admin sign-in required</h2><p>Sign in with an explicit admin bearer token to inspect live revisions.</p>${link("login", "Go to Admin Login")}</div>`;
  }
  const item = live.items.find(
    (entry) => entry.gameId === gameId && entry.revisionId === revisionId,
  );
  if (!item) {
    return `${liveFeedback(live)}<div class="ac-confirm"><h2>Revision not found in loaded queue</h2><p>Reload the review queue to inspect active revisions.</p>${link("queue", "Back to review queue")}</div>`;
  }
  const index = live.items.indexOf(item);
  const adjacent = (offset, label) => {
    const row = live.items[index + offset];
    if (!row) return "";
    return link(`inspect/${encodeURIComponent(row.gameId)}/${encodeURIComponent(row.revisionId)}${live.query}`, label);
  };
  const title =
    typeof item.metadata?.name === "string" && item.metadata.name.trim()
      ? item.metadata.name.trim()
      : item.slug || item.gameId;
  return `<div class="ac-heading"><p>Live revision inspection for <strong>${escape(title)}</strong>.</p>${link("queue" + live.query, "Back to review queue")}${adjacent(-1, "Previous")}${adjacent(1, "Next")}</div>${liveFeedback(live)}
    <dl class="ac-comparison">
      <div><dt>Selected revision</dt><dd>${escape(item.revisionId)}</dd></div>
      <div><dt>Live revision</dt><dd>${item.isPublished ? escape(item.publishedRevisionId || "Unknown") : "Not published"}</dd></div>
    </dl><div class="ac-inspection"><div>${section(
    "1. Revision metadata",
    properties([
      ["Title", title],
      ["Slug", item.slug || "[none]"],
      ["Game ID", item.gameId],
      ["Revision ID", item.revisionId],
      ["Version", `v${item.version}`],
      ["Review state", item.reviewState],
      ["Published", item.isPublished ? "Yes" : "No"],
      ["Published revision", item.publishedRevisionId || "None"],
      ["Submitted at", item.submittedAt || "Not submitted"],
      ["Updated at", item.updatedAt || "[TBD]"],
      ...(item.latestReason ? [["Latest reason", item.latestReason]] : []),
    ]),
  )}${section(
    "2. R2 APK artifact",
    item.artifact
      ? properties([
          ["Artifact ID", item.artifact.id],
          ["Status", item.artifact.status],
          ["Object key", item.artifact.objectKey],
          ["Size", formatBytes(item.artifact.byteLength)],
          ["SHA-256", item.artifact.sha256],
        ])
      : "<p>No uploaded R2 artifact attached to this revision. Approving will be rejected by the server until an artifact is uploaded and confirmed.</p>",
  )}</div><aside class="ac-decision"><h2>Review actions</h2>${changeRequestPreview()}${liveActions(item, live)}</aside></div>`;
}
function liveControl(live) {
  const total = live.items.length;
  const inReview = live.items.filter(
    (item) => item.reviewState === "inReview",
  ).length;
  const published = live.items.filter((item) => item.isPublished).length;
  const missingArtifact = live.items.filter((item) => !item.artifact).length;
  return `<div class="ac-heading"><p>Live M1-BE-05 Admin operations.</p><div class="ac-actions">${link("queue", "Open review queue")}<button type="button" data-admin-action="signout">Sign out</button></div></div>${liveFeedback(live)}<div class="ac-metrics">${[
    [String(total), "Loaded queue items"],
    [String(inReview), "In review"],
    [String(published), "Published"],
    [String(missingArtifact), "Missing R2 artifact"],
  ]
    .map(
      ([count, label]) =>
        `<div><strong>${count}</strong><span>${label}</span></div>`,
    )
    .join("")}</div>`;
}
export function renderAdminConsole(page = "login", live = null, filter = "") {
  const liveEnabled = Boolean(live && live.enabled);
  if (liveEnabled) {
    if (!["login", "denied", "queue", "control"].includes(page) && !/^inspect\/[^/]+\/[^/]+$/.test(page)) page = "denied";
    if (!live.signedIn && !["login", "denied", "queue"].includes(page)) page = "login";
  }
  if (liveEnabled && ["queue", "inspect"].includes(page.split("/")[0])) {
    live = queueView(live, filter);
  }
  const parts = page.split("/");
  const [requested, gameKey, revisionKey] = parts;
  const liveInspectRoute =
    liveEnabled &&
    live.signedIn &&
    requested === "inspect" &&
    parts.length === 3 &&
    Boolean(gameKey) &&
    Boolean(revisionKey);
  const validContext =
    parts.length === 1 ||
    liveInspectRoute ||
    (parts.length === 2 && ((requested === "inspect" && gameKey === "tide") || (["publications", "withdraw"].includes(requested) && Object.hasOwn(publicationContexts, gameKey))));
  const current =
    Object.hasOwn(adminPages, requested) && validContext ? requested : "denied";
  const sidebar = liveEnabled ? [["control", "Control center"], ["queue", "Review queue"]] : [
    ["control", "Control center"],
    ["queue", "Review queue"],
    ["publications", "Publication ops"],
    ["catalog", "Live catalog"],
    ["builders", "Builders & consent"],
    ["assets", "Asset registry"],
    ["sdk", "SDK & seasons"],
    ["audit", "Audit log"],
    ["gates", "Platform & gates"],
  ];
  const safeDecode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const views = {
    control: () => (liveEnabled && live.signedIn ? liveControl(live) : control()),
    queue: () => (liveEnabled ? liveQueue(live) : queue()),
    catalog,
    inspect: () =>
      liveInspectRoute
        ? liveInspect(live, safeDecode(gameKey), safeDecode(revisionKey))
        : inspection(gameKey),
    changes: () => confirmation(),
    publications: () => publications(gameKey),
    withdraw: () => confirmation(true, gameKey),
    audit,
    builders,
    assets,
    gates,
    sdk,
  };
  const isLogin = ["login", "denied"].includes(current);
  const topRight =
    liveEnabled && live.signedIn
      ? `<span>Live Admin session</span><button type="button" data-admin-action="signout">Sign out</button><a href="/">Public site</a>`
      : `<span>${liveEnabled ? "Live Admin origin" : "Read-only design preview"}</span><a href="/">Public site</a>`;
  const banner = liveEnabled
    ? live.signedIn
      ? `<div id="admin-dependency" class="ac-dependency" role="note"><strong>Live Admin Review API · M1-BE-05</strong><span>Isolated admin tab session active. Sign out or HTTP 401 clears it immediately.</span></div>`
      : `<div id="admin-dependency" class="ac-dependency" role="note"><strong>Live Admin Review API · Sign in required</strong><span>Enter an explicit admin bearer token on Admin Login. Builder sessions are isolated and never used.</span></div>`
    : `<div id="admin-dependency" class="ac-dependency" role="note"><strong>Proposed Admin API · Backend dependency</strong><span>MOCK preview only. No admin session, capability or live records. Privileged actions are disabled.</span></div>`;
  const heading = liveInspectRoute
    ? "Live revision inspection"
    : current === "inspect" && gameKey === "tide"
      ? "Tide Tiles · Revision 1"
      : adminPages[current];
  return `<div class="ac-console"><header class="ac-top"><a class="ac-brand" href="/admin/login"><img class="ac-brand-logo" src="/assets/brand/azcade-logo.webp" alt="" width="24" height="24" decoding="async">AZCADE <span>/ Admin Console</span></a><div>${topRight}</div></header>${banner}${isLogin ? `<main id="main" tabindex="-1">${current === "login" && liveEnabled ? liveLogin(live) : login(current === "denied")}</main>` : `<div class="ac-layout"><details class="ac-mobile-nav"><summary>Admin navigation</summary><nav aria-label="Admin preview navigation">${sidebar.map(([id, label]) => link(id, label)).join("")}</nav></details><aside class="ac-sidebar"><p>OPERATIONS</p><nav aria-label="Admin navigation">${sidebar.map(([id, label]) => `<a href="/admin/${id}"${id === current ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav><p>GLOBAL PILOT STORAGE</p><small>[TBD] / 512 MiB</small></aside><main id="main" class="ac-main" tabindex="-1"><h1>${heading}</h1>${views[current]()}</main></div>`}</div>`;
}
