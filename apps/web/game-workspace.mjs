// Rendering only: callers own transport, navigation and server-authorized mutations.
import {
  escape,
  dot,
  button,
  artifactStatusInfo,
  hasConfirmedR2,
  canSubmitR2,
  revisionIssues,
  revisionStorageStatus,
  hasValidPassedArtifact,
  isVerifiedLivePublication,
  isValidSolanaWallet,
  derivePipelineStatus,
  renderPipelineBar,
  renderPricing,
  renderBuilds,
  renderBuildsUploadRef,
  renderBuildsSecurityRef,
  renderSdk,
  renderPublication,
  renderSettings,
} from "./game-workspace-views.mjs";

export { isValidSolanaWallet, derivePipelineStatus };

const normalize = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .trim();

export const WORKSPACE_SECTIONS = [
  ["overview", "Overview"],
  ["listing", "Store listing"],
  ["pricing", "Pricing"],
  ["builds", "Builds (APK)"],
  ["sdk", "SDK & Events"],
  ["review", "Revisions & review"],
  ["publication", "Publication"],
  ["settings", "Settings & IDs"],
];

const NAV_MAP = Object.fromEntries(WORKSPACE_SECTIONS);
const SUB_VIEWS = {
  artwork: "listing",
  "builds-upload": "builds",
  "builds-security": "builds",
  preflight: "review",
};

const REVIEW_LABELS = {
  draft: "Draft",
  inReview: "In review",
  changesRequested: "Changes requested",
  rejected: "Rejected",
  approved: "Approved",
};

const REVIEW_TONES = {
  draft: "neutral",
  inReview: "info",
  changesRequested: "warning",
  rejected: "danger",
  approved: "success",
};

const THEME_LABELS = {
  cometCourier: "Comet Courier",
  blockBloom: "Block Bloom",
  orbitHop: "Orbit Hop",
  emberRun: "Ember Run",
  tideTiles: "Tide Tiles",
  runeRunner: "Rune Runner",
};

export function draftMetadata(values, previous) {
  return {
    name: normalize(values.name),
    description: normalize(values.description),
    maker: normalize(values.maker) || null,
    category: values.category || null,
    themeKey: values.themeKey || null,
    icon: previous.icon ?? null,
    keyArt: previous.keyArt ?? null,
    screenshots: [...(previous.screenshots ?? [])],
  };
}

export function renderCreateGame({ name = "", busy = false } = {}) {
  const len = [...normalize(name)].length;
  const valid = len > 0 && len <= 80;
  return `<section class="gw-create"><h1>Create game</h1><form data-workspace-form="create"><label class="gw-field">Game name<input name="name" value="${escape(name)}" required${busy ? " disabled" : ""}></label><p class="gw-helper">${len} / 80 · Required</p><button class="gw-button gw-primary" type="submit"${!valid || busy ? " disabled" : ""}>Create game</button></form></section>`;
}

function safeUrl(value) {
  try {
    const url = new URL(value?.url);
    if (value.kind === "url" && url.protocol === "https:") return url.href;
  } catch {
    /* An invalid or absent image remains unavailable. */
  }
  return null;
}

function renderImage(value, alt, className = "gw-preview-art") {
  const href = safeUrl(value);
  if (href)
    return `<img class="${className}" src="${escape(href)}" alt="${escape(alt)}" referrerpolicy="no-referrer">`;
  return '<div class="gw-art-placeholder">Artwork preview</div>';
}

export function updateMetadataCounters(form) {
  for (const [name, limit, suffix] of [
    ["name", "80", " · Required"],
    ["maker", "80", ""],
    ["description", "4,000", " · Required for review"],
  ]) {
    const field = form.elements?.[name];
    const counter = form.querySelector(`[data-metadata-counter="${name}"]`);
    if (field && counter) {
      counter.textContent = `${[...normalize(field.value)].length} / ${limit} characters${suffix}`;
    }
  }
}

export function renderStorePreview(metadata, categories = []) {
  const categoryName =
    categories.find((c) => c.id === metadata.category)?.name ??
    metadata.category ??
    "Category not set";
  const iconHref = safeUrl(metadata.icon);
  const artworkSelected = Boolean(
    metadata.icon && metadata.keyArt && metadata.screenshots?.length,
  );
  return `<section class="gw-preview-card" data-theme="${escape(Object.hasOwn(THEME_LABELS, metadata.themeKey) ? metadata.themeKey : "")}" aria-label="Your game store preview">
            <p class="gw-preview-eyebrow">Draft store preview</p>
            ${renderImage(metadata.keyArt, "Selected game key art")}
            <div class="gw-preview-meta">
              ${iconHref ? `<img class="gw-preview-icon" src="${escape(iconHref)}" alt="Selected icon" referrerpolicy="no-referrer">` : '<span class="gw-game-thumb-empty" aria-hidden="true"></span>'}
              <div>
                <p class="gw-preview-name">${escape(metadata.name || "Untitled draft")}</p>
                <p class="gw-preview-sub">${escape(categoryName)}${metadata.maker ? ` · ${escape(metadata.maker)}` : ""}</p>
                <p class="gw-preview-sub">${artworkSelected ? "Artwork selected" : "Artwork incomplete"}</p>
              </div>
            </div>
          </section>`;
}

function renderThemeSwatches(themes, selected, readonly) {
  return `<div class="gw-theme-swatches" role="group" aria-label="Store palette colors">${themes
    .filter((id) => Object.hasOwn(THEME_LABELS, id))
    .map(
      (id) =>
        `<button type="button" class="gw-theme-choice" data-theme-choice="${escape(id)}" aria-pressed="${id === selected}"${readonly ? " disabled" : ""}><span>${escape(THEME_LABELS[id])}</span><span class="gw-palette" data-theme="${escape(id)}" aria-hidden="true"><i></i><i></i><i></i></span></button>`,
    )
    .join("")}</div>`;
}

function renderChoices(name, title, values, selected, readonly, helper) {
  const known = values.some((item) => item.id === selected);
  const list =
    !known && selected
      ? [{ id: selected, name: "Unavailable selection" }, ...values]
      : values;
  return `<label class="gw-field">${escape(title)}<select name="${escape(name)}"${readonly ? " disabled" : ""}><option value="">Choose ${escape(title.toLowerCase())}</option>${list.map((item) => `<option value="${escape(item.id)}"${item.id === selected ? " selected" : ""}>${escape(item.name)}</option>`).join("")}</select><span class="gw-helper">${escape(helper)}</span></label>`;
}

function renderRecoveryBanner({
  pending,
  conflict,
  refreshRequired,
  message,
  busy,
}) {
  if (!pending && !conflict && !refreshRequired && !message) return "";
  const text = pending
    ? "Could not confirm the last save. Your edits are preserved. Retry the same save before making another change."
    : conflict
      ? "This revision changed elsewhere. Your edits are preserved."
      : refreshRequired
        ? "Saved, but the latest revision could not be loaded. Reload before editing again."
        : message;
  const danger = pending || conflict;
  const actions = pending
    ? button("Retry same save", "retry", { disabled: busy, primary: true })
    : conflict
      ? button("Discard edits and reload", "reload", {
          disabled: busy,
          danger: true,
        })
      : refreshRequired
        ? button("Retry", "retry", { disabled: busy, primary: true })
        : "";
  return `<div class="gw-banner${danger ? " gw-banner-danger" : ""}" role="status"><p>${escape(text)}</p>${actions ? `<div class="gw-banner-actions">${actions}</div>` : ""}</div>`;
}

function renderSaveIndicator({ readonly, busy, dirty, pending, saveState }) {
  if (readonly) return dot("Immutable snapshot", "info");
  if (saveState === "saving" || busy) return dot("Saving...", "info");
  if (saveState === "unsaved" || dirty || pending)
    return dot("Unsaved", "warning");
  return dot("Saved", "success");
}

function renderOverview({
  game,
  revision,
  publishedRevision,
  liveUnverified,
  detailsComplete,
  artworkComplete,
  readonly,
  apkUpload,
}) {
  const metadata = revision.metadata;
  const artifact = revision.artifact;
  const artStatus = revisionStorageStatus(revision);
  const reviewState = revision.review.state;
  const reviewLabel = REVIEW_LABELS[reviewState] ?? reviewState;
  const detailsSummary = detailsComplete
    ? `${metadata.name}, ${metadata.category}, ${THEME_LABELS[metadata.themeKey] ?? metadata.themeKey}`
    : "Name, description, category, and color theme required for review.";
  const artSummary = artworkComplete
    ? `Icon 1:1, Key art 2:3, ${metadata.screenshots.length} screenshot${metadata.screenshots.length === 1 ? "" : "s"} selected`
    : "Icon, key art, and at least 1 screenshot required for review.";
  const liveSubtitle = publishedRevision
    ? ` · Live on AZCADE: Revision ${publishedRevision.id} (unchanged while editing)`
    : liveUnverified
      ? " · Live status unverified"
      : " · Not published";
  const subtitle = `${readonly ? "Immutable" : "Draft"} · Revision ${revision.id}${liveSubtitle}`;
  return `
    <div class="gw-header">
      <div>
        <h1>${escape(metadata.name || game.slug || "Untitled draft")}</h1>
        <p class="gw-subtitle">${escape(subtitle)}</p>
      </div>
      <div class="gw-header-actions">
        ${button("Edit store listing", "listing", { disabled: readonly, primary: true })}
      </div>
    </div>
    ${renderPipelineBar({ revision, publishedRevision, liveUnverified, apkUpload })}
    <p class="gw-eyebrow">Release checklist for Revision ${escape(revision.id)}</p>
    <div class="gw-list">
      <div class="gw-row">
        <div class="gw-row-main"><p class="gw-row-title">Store details</p><p class="gw-row-desc">${escape(detailsSummary)}</p></div>
        <div class="gw-row-side">${dot(detailsComplete ? "Complete" : "Incomplete", detailsComplete ? "success" : "warning")}${button("Edit listing", "listing", { disabled: readonly })}</div>
      </div>
      <div class="gw-row">
        <div class="gw-row-main"><p class="gw-row-title">Approved artwork</p><p class="gw-row-desc">${escape(artSummary)}</p></div>
        <div class="gw-row-side">${dot(artworkComplete ? "Selected" : "Incomplete", artworkComplete ? "success" : "warning")}${button("Manage art", "listing", { disabled: readonly })}</div>
      </div>
      <div class="gw-row">
        <div class="gw-row-main"><p class="gw-row-title">Android APK build</p><p class="gw-row-desc">${hasConfirmedR2(revision.r2Artifact) ? "Storage confirmed. Manual review required." : artifact ? `Server validation: ${escape(artStatus.label)}` : "Upload activates after pilot storage approval. Drafts still save."}</p></div>
        <div class="gw-row-side">${dot(hasConfirmedR2(revision.r2Artifact) || artifact ? artStatus.label : "Awaiting APK", hasConfirmedR2(revision.r2Artifact) || artifact ? artStatus.tone : "warning")}${button("Open Builds", "builds")}</div>
      </div>
      <div class="gw-row">
        <div class="gw-row-main"><p class="gw-row-title">Submit for AZCADE review</p><p class="gw-row-desc">${readonly ? "This submitted revision is read only." : "Requires confirmed R2 upload and complete listing. Submitting locks this revision."}</p></div>
        <div class="gw-row-side">${dot(reviewState === "draft" ? (hasConfirmedR2(revision.r2Artifact) || hasValidPassedArtifact(artifact) ? "Review not submitted" : "Waiting for APK") : reviewLabel, REVIEW_TONES[reviewState] ?? "neutral")}${button("Open Review", "review")}</div>
      </div>
    </div>
    <div class="gw-callout">
      <div>
        <p class="gw-callout-title">${publishedRevision ? dot(`Currently live on AZCADE: Revision ${publishedRevision.id}`, "success") : liveUnverified ? dot("Live catalog status unverified.", "neutral") : dot("No published version.", "neutral")}</p>
        <p class="gw-callout-desc">AZCADE review, catalog publication, and Solana dApp Store approval are three separate steps.</p>
      </div>
      ${button("Publication status", "publication")}
    </div>`;
}

function renderArtworkPicker({ revision, options, readonly, busy, locked }) {
  const metadata = revision.metadata;
  const assets = options?.assets ?? [];
  const disabled = readonly || busy || locked;
  const groups = [
    ["icon", "App icon (1:1 · Required for review)"],
    ["keyArt", "Key art (2:3 · Required for review)"],
    ["screenshot", "Screenshots (1 to 8 · Required for review)"],
  ];
  const isSelected = (asset) => {
    if (asset.kind === "icon") return metadata.icon?.url === asset.url;
    if (asset.kind === "keyArt") return metadata.keyArt?.url === asset.url;
    return (metadata.screenshots ?? []).some((item) => item.url === asset.url);
  };
  return `
    <button type="button" class="gw-back" data-workspace-action="listing">&larr; Back to Store listing</button>
    <div class="gw-header">
      <div>
        <h1>Choose approved artwork</h1>
        <p class="gw-subtitle">Select from your server-approved asset registry. Arbitrary external image URLs are not accepted.</p>
      </div>
      <div class="gw-header-actions">
        ${button("Apply artwork to draft", "listing", { disabled: busy || locked, primary: true })}
      </div>
    </div>
    ${
      !assets.length
        ? `<div class="gw-callout"><div><p class="gw-callout-title">No approved assets yet</p><p class="gw-callout-desc">Icon, key art and a screenshot are required for review; drafts can be saved without them.</p></div></div>`
        : groups
            .map(([kind, heading]) => {
              const items = assets.filter((item) => item.kind === kind);
              return `<p class="gw-eyebrow" data-art-group="${kind}">${escape(heading)}</p>${
                items.length
                  ? `<div class="gw-asset-grid">${items
                      .map((asset) => {
                        const active = isSelected(asset);
                        const img = safeUrl({ kind: "url", url: asset.url });
                        return `<button type="button" class="gw-asset-tile" data-workspace-action="asset:${escape(asset.id)}" aria-pressed="${active ? "true" : "false"}"${disabled ? " disabled" : ""}>${img ? `<img src="${escape(img)}" alt="${escape(asset.kind)}" referrerpolicy="no-referrer">` : '<div class="gw-art-placeholder">Asset</div>'}<span>${active ? "&#10003; " : ""}${escape(asset.id)}</span></button>`;
                      })
                      .join("")}</div>`
                  : `<p class="gw-helper">No approved ${escape(kind)} assets available yet.</p>`
              }`;
            })
            .join("")
    }`;
}

function renderListing({
  revision,
  options,
  readonly,
  busy,
  locked,
  dirty,
  pending,
  saveState,
}) {
  const metadata = revision.metadata;
  const assets = options?.assets ?? [];
  const artworkSelected = Boolean(
    metadata.icon && metadata.keyArt && metadata.screenshots?.length,
  );
  const categoryName =
    options.categories.find((c) => c.id === metadata.category)?.name ??
    metadata.category ??
    "Category not set";
  const themeChoices = options.themeKeys.map((id) => ({
    id,
    name: THEME_LABELS[id] ?? id,
  }));
  const thumbs = [
    metadata.icon,
    metadata.keyArt,
    ...(metadata.screenshots ?? []),
  ]
    .map((item) => safeUrl(item))
    .filter(Boolean);
  const iconHref = safeUrl(metadata.icon);
  const formHtml = `
    <form data-workspace-form="metadata">
      <div class="gw-header">
        <div>
          <h1>Store listing</h1>
          <p class="gw-subtitle">${renderSaveIndicator({ readonly, busy, dirty, pending, saveState })} · Revision ${escape(revision.id)}</p>
        </div>
        ${
          readonly
            ? ""
            : `<div class="gw-header-actions">${dirty ? button("Discard", "discard", { disabled: busy || locked }) : ""}<button class="gw-button gw-primary" type="submit"${busy || locked ? " disabled" : ""}>${busy ? "Saving..." : "Save draft"}</button></div>`
        }
      </div>
      <div class="gw-columns">
        <div>
          <div class="gw-field-row">
            <label class="gw-field">Game name<input name="name" value="${escape(metadata.name)}"${readonly ? " readonly" : ""}><span class="gw-helper" data-metadata-counter="name">${[...normalize(metadata.name)].length} / 80 characters · Required</span></label>
            <label class="gw-field">Maker (optional)<input name="maker" value="${escape(metadata.maker ?? "")}"${readonly ? " readonly" : ""}><span class="gw-helper" data-metadata-counter="maker">${[...normalize(metadata.maker ?? "")].length} / 80 characters</span></label>
          </div>
          <label class="gw-field">Description<textarea name="description"${readonly ? " readonly" : ""}>${escape(metadata.description)}</textarea><span class="gw-helper" data-metadata-counter="description">${[...normalize(metadata.description)].length} / 4,000 characters · Required for review</span></label>
          <div class="gw-field-row">
            ${renderChoices("category", "Category", options.categories, metadata.category, readonly, "12 AZCADE categories")}
            ${renderChoices("themeKey", "Store color theme", themeChoices, metadata.themeKey, readonly, "6 approved palettes")}
          </div>
          ${renderThemeSwatches(options.themeKeys, metadata.themeKey, readonly || busy || locked)}
          <hr class="gw-divider">
          <div class="gw-art-bar">
            <h2>Approved store artwork</h2>
            ${button("Choose approved artwork", "artwork", { disabled: readonly || busy || locked || !assets.length })}
          </div>
          ${
            thumbs.length
              ? `<div class="gw-thumb-strip">${thumbs.map((href) => `<img src="${escape(href)}" alt="Selected artwork" referrerpolicy="no-referrer">`).join("")}</div>`
              : `<p class="gw-helper">${assets.length ? "Choose approved artwork for this revision." : "No approved assets yet. Icon, key art and a screenshot are required for review; drafts can be saved without them."}</p>`
          }
        </div>
        <aside>
          ${renderStorePreview(metadata, options.categories)}
        </aside>
      </div>
    </form>`;
  return locked
    ? `<fieldset class="gw-lock" disabled>${formHtml}</fieldset>`
    : formHtml;
}

function renderInReviewLocked({ revision }) {
  const art = revisionStorageStatus(revision);
  return `
    <div class="gw-header">
      <div>
        <h1>Revision ${escape(revision.id)} is in AZCADE review</h1>
        <p class="gw-subtitle">${dot(`Locked immutable snapshot · Submitted ${revision.submittedAt ?? "[TBD]"}`, "info")}</p>
      </div>
      <div class="gw-header-actions">
        ${button("← Back to My games", "back")}
      </div>
    </div>
    <div class="gw-list">
      <div class="gw-info-row"><div>${dot("1. Draft created & saved", "success")}</div><p class="gw-row-desc">Store listing and approved artwork locked</p></div>
      <div class="gw-info-row"><div>${dot(hasConfirmedR2(revision.r2Artifact) ? "2. R2 storage confirmed, not scanned" : hasValidPassedArtifact(revision.artifact) ? "2. APK validated" : "2. APK validation not confirmed", art.tone)}</div><p class="gw-row-desc">${escape(revision.artifact?.packageName ?? "[TBD]")} · ${escape(art.label)}</p></div>
      <div class="gw-info-row"><div>${dot("3. In AZCADE review (Current)", "info")}</div><p class="gw-row-desc">Waiting for AZCADE reviewer decision. Editing is locked until review finishes.</p></div>
      <div class="gw-info-row"><div>${dot("4. AZCADE catalog publication", "neutral")}</div><p class="gw-row-desc">Separate step after review approval. Not started yet.</p></div>
    </div>`;
}

function renderPreflight({
  revision,
  publishedRevision,
  liveUnverified,
  detailsComplete,
  artworkComplete,
  submitReady,
}) {
  const metadata = revision.metadata;
  const art = revisionStorageStatus(revision);
  return `
    <button type="button" class="gw-back" data-workspace-action="review">&larr; Back to Revisions &amp; review</button>
    <div class="gw-header">
      <div>
        <h1>Submit Revision ${escape(revision.id)} for AZCADE review</h1>
        <p class="gw-subtitle">Confirm every item below before locking Revision ${escape(revision.id)}. Once submitted, metadata and APK become immutable.</p>
      </div>
    </div>
    <div class="gw-list">
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">Store listing</p><p class="gw-row-desc">${escape(metadata.name || "Untitled")} · ${escape(metadata.category ?? "No category")} · ${[...normalize(metadata.description)].length} chars</p></div><div class="gw-row-side">${dot(detailsComplete ? "Ready" : "Incomplete", detailsComplete ? "success" : "warning")}</div></div>
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">Approved artwork</p><p class="gw-row-desc">Icon (1:1), Key art (2:3), and screenshots from approved registry</p></div><div class="gw-row-side">${dot(artworkComplete ? "Ready" : "Incomplete", artworkComplete ? "success" : "warning")}</div></div>
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">Confirmed R2 APK</p><p class="gw-row-desc">${escape(hasConfirmedR2(revision.r2Artifact) ? "Storage confirmed, not scanned" : "No confirmed R2 APK")}</p></div><div class="gw-row-side">${dot(art.label, art.tone)}</div></div>
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">Live version protection</p><p class="gw-row-desc">${publishedRevision ? `Revision ${escape(publishedRevision.id)} stays live on AZCADE during review and until publication succeeds.` : liveUnverified ? "Live catalog status could not be verified from the current pointer and destination." : "No live version exists yet."}</p></div><div class="gw-row-side">${publishedRevision ? dot("Protected", "success") : liveUnverified ? dot("Unverified", "neutral") : dot("No live version", "neutral")}</div></div>
    </div>
    <div class="gw-callout">
      <p class="gw-callout-desc">Submission requests manual Admin review. No malware scan is implied. Solana dApp Store approval is separate.</p>
    </div>
    <div class="gw-actions-bar">
      ${button("Cancel", "review")}
      ${button("Submit revision for review", "submit", { disabled: !submitReady, primary: true })}
    </div>`;
}

function renderReview({
  submitReady,
  game,
  revision,
  publishedRevision,
  revisions = [],
  history = [],
  readonly,
  busy,
  locked,
}) {
  const state = revision.review.state;
  if (state === "inReview") return renderInReviewLocked({ revision });
  const canCreateSuccessor =
    !game.draftRevisionId &&
    ["approved", "rejected", "changesRequested"].includes(state);
  const feedbackItems = [
    ...(revision.review.feedback ?? []),
    ...history.flatMap((d) => d.feedback ?? []),
  ];
  const uniqueFeedback = [];
  const seenIds = new Set();
  for (const item of feedbackItems) {
    const k = item.id || item.message;
    if (!seenIds.has(k)) {
      seenIds.add(k);
      uniqueFeedback.push(item);
    }
  }
  const revList = revisions.length
    ? revisions
    : [
        revision,
        ...(publishedRevision &&
        !publishedRevision._summaryOnly &&
        publishedRevision.id !== revision.id
          ? [publishedRevision]
          : []),
      ];
  return `
    <div class="gw-header">
      <div>
        <h1>Revisions &amp; review</h1>
        <p class="gw-subtitle">${dot(`Revision ${revision.id} · ${REVIEW_LABELS[state] ?? state} · ${readonly ? "Immutable snapshot" : "Editable draft"}`, REVIEW_TONES[state] ?? "neutral")}</p>
      </div>
      <div class="gw-header-actions">
        ${
          canCreateSuccessor
            ? button("Create new draft revision", "successor", {
                disabled: busy || locked,
                primary: true,
              })
            : state === "draft"
              ? `${button("Submit pre-flight", "preflight")}${button("Submit for review", "submit", { disabled: !submitReady, primary: true })}`
              : ""
        }
      </div>
    </div>
    <section class="gw-feedback">
      <p class="gw-eyebrow">Reviewer feedback</p>
      ${
        uniqueFeedback.length
          ? uniqueFeedback
              .map((item) => `<p>${escape(item.message)}</p>`)
              .join("")
          : "<p>No feedback yet.</p>"
      }
    </section>
    <p class="gw-eyebrow">Revision history</p>
    <div class="gw-list">
      ${revList
        .map((item) => {
          const itemState = item.review?.state ?? "draft";
          const current = item.id === revision.id;
          return `<div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">Revision ${escape(item.id)}${current ? " (Current)" : ""}</p><p class="gw-row-desc">${item.submittedAt ? `Submitted ${escape(item.submittedAt)}` : "Not submitted"}${item.artifact?.versionName ? ` · ${escape(item.artifact.versionName)}` : ""}</p></div><div class="gw-row-side">${dot(REVIEW_LABELS[itemState] ?? itemState, REVIEW_TONES[itemState] ?? "neutral")}${button("Open revision", `revision:${item.id}`)}</div></div>`;
        })
        .join("")}
    </div>`;
}

function resolveVerifiedLive({
  game,
  revision,
  publishedRevision,
  livePublication,
}) {
  const r2Live = candidate => candidate?.id === game?.publishedRevisionId &&
    candidate?.gameId === game?.id && candidate?.submittedAt != null &&
    candidate?.review?.state === "approved" && hasConfirmedR2(candidate.r2Artifact);
  if (r2Live(publishedRevision)) return publishedRevision;
  if (r2Live(revision)) return revision;
  if (publishedRevision) {
    const pub = publishedRevision.publication ?? livePublication;
    const primaryOk = isVerifiedLivePublication(game, pub, publishedRevision);
    const secondaryOk =
      !livePublication ||
      !publishedRevision.publication ||
      isVerifiedLivePublication(game, livePublication, publishedRevision);
    return primaryOk && secondaryOk ? publishedRevision : null;
  }
  if (livePublication) {
    if (revision?.id === game?.publishedRevisionId) {
      return isVerifiedLivePublication(game, livePublication, revision)
        ? { ...revision, publication: livePublication }
        : null;
    }
    return isVerifiedLivePublication(game, livePublication, null)
      ? {
          id: livePublication.revisionId,
          publication: livePublication,
          artifact: null,
          _summaryOnly: true,
        }
      : null;
  }
  if (revision?.publication && revision.id === game?.publishedRevisionId) {
    return isVerifiedLivePublication(game, revision.publication, revision)
      ? revision
      : null;
  }
  return null;
}

export function renderGameWorkspace({
  game,
  revision,
  publishedRevision = null,
  livePublication = null,
  revisions = [],
  history = [],
  options = { categories: [], themeKeys: [], assets: [] },
  section = "overview",
  busy = false,
  locked = false,
  dirty = false,
  saveState = null,
  conflict = false,
  pending = false,
  refreshRequired = false,
  message = "",
  artOpen = false,
  ownerWallet = "",
  apkUpload = null,
  pricing = null,
  revenue = null,
}) {
  const activeView =
    artOpen && section === "listing"
      ? "artwork"
      : NAV_MAP[section] || SUB_VIEWS[section]
        ? section
        : "overview";
  const activeNav = SUB_VIEWS[activeView] ?? activeView;
  const rawPublishedRevision = publishedRevision;
  publishedRevision = resolveVerifiedLive({
    game,
    revision,
    publishedRevision: rawPublishedRevision,
    livePublication,
  });
  const liveUnverified =
    !publishedRevision &&
    Boolean(game?.publishedRevisionId || rawPublishedRevision || livePublication);
  const metadata = revision.metadata;
  const readonly =
    revision.submittedAt !== null || revision.review.state !== "draft";
  const artworkComplete = Boolean(
    metadata.icon && metadata.keyArt && metadata.screenshots?.length,
  );
  const detailsComplete = Boolean(
    normalize(metadata.name) &&
    normalize(metadata.description) &&
    metadata.category &&
    metadata.themeKey,
  );
  const iconHref = safeUrl(metadata.icon);
  const stateLabel =
    REVIEW_LABELS[revision.review.state] ?? revision.review.state;

  const issues = revisionIssues(revision, options);
  const needs = action => issues.some(item => item.action === action);
  const steps = [
    ["listing", "Listing"], ["artwork", "Media"], ["builds", "Build"], ["review", "Review"],
  ];
  const currentStep = activeView === "artwork" ? activeView : activeNav;
  const progress = readonly ? "" : `<nav class="gw-steps" aria-label="Draft progress">
    ${steps.map(([action, title], index) => {
      const status = action === "review"
        ? (issues.length ? "Incomplete" : dirty || pending || refreshRequired ? "Check save" : "Check submission")
        : needs(action) ? "Incomplete" : "Complete";
      return `<button type="button" data-workspace-action="${action}"${action === currentStep ? ' aria-current="step"' : ""}${busy || locked ? " disabled" : ""}>
        <span>${index + 1}</span> ${title}<small>${status}</small></button>`;
    }).join("")}
  </nav>`;
  const summary = activeView === "review" ? `<section class="gw-summary" aria-label="Submission summary">
    <h2>${escape(metadata.name || "Untitled game")}</h2>
    <p>${escape(metadata.description || "No description yet")}</p>
    <dl class="gw-kv">
      <div><dt>Revision</dt><dd>${escape(revision.id)}</dd></div>
      <div><dt>Category</dt><dd>${escape(metadata.category || "Not selected")}</dd></div>
      <div><dt>Media</dt><dd>${artworkComplete ? "Artwork selected" : "Incomplete"}</dd></div>
      <div><dt>Build</dt><dd>${needs("builds") ? "Check APK" : "See build details"}</dd></div>
    </dl>
  </section>` : "";
  const fixes = !readonly && ["review", "preflight"].includes(activeView) && issues.length
    ? `<section class="gw-fixes"><h2>Before submitting</h2>
       ${issues.map(({field, action, label}) => `<button type="button" data-workspace-action="${action}"
         data-fix="${field}"${busy || locked ? " disabled" : ""}>${escape(label)} →</button>`).join("")}
       </section>` : "";

  const navButtons = WORKSPACE_SECTIONS.map(
    ([key, label]) =>
      `<button type="button" class="gw-nav" data-workspace-action="${key}"${key === activeNav ? ' aria-current="page"' : ""}>${escape(label)}</button>`,
  ).join("");

  const banner = renderRecoveryBanner({
    pending,
    conflict,
    refreshRequired,
    message,
    busy,
  });

  let body;
  if (activeView === "artwork")
    body = `<div class="gw-columns">
      <section class="gw-media">${renderArtworkPicker({ revision, options, readonly, busy, locked })}</section>
      <aside>${renderStorePreview(metadata, options.categories)}</aside>
    </div>`;
  else if (activeView === "listing")
    body = renderListing({
      revision,
      options,
      readonly,
      busy,
      locked,
      dirty,
      pending,
      saveState,
    });
  else if (activeView === "pricing") body = renderPricing({ pricing, revenue });
  else if (activeView === "builds")
    body = renderBuilds({
      revision,
      publishedRevision,
      liveUnverified,
      readonly,
      apkUpload,
    });
  else if (activeView === "builds-upload") body = renderBuildsUploadRef();
  else if (activeView === "builds-security")
    body = renderBuildsSecurityRef({ revision });
  else if (activeView === "sdk") body = renderSdk({ game });
  else if (activeView === "preflight")
    body = renderPreflight({
      revision,
      publishedRevision,
      liveUnverified,
      detailsComplete,
      artworkComplete,
      submitReady: !busy && !locked && !dirty && !pending && !refreshRequired && canSubmitR2(revision, game, options),
    });
  else if (activeView === "review")
    body = renderReview({
      submitReady: !busy && !locked && !dirty && !pending && !refreshRequired && canSubmitR2(revision, game, options),
      game,
      revision,
      publishedRevision,
      revisions,
      history,
      readonly,
      busy,
      locked,
    });
  else if (activeView === "publication")
    body = renderPublication({ revision, publishedRevision, liveUnverified });
  else if (activeView === "settings")
    body = renderSettings({ game, revision, publishedRevision, ownerWallet });
  else
    body = renderOverview({
      game,
      revision,
      publishedRevision,
      liveUnverified,
      detailsComplete,
      artworkComplete,
      readonly,
      apkUpload,
    });

  return `<div class="gw-shell game-workspace st-light"><aside class="gw-sidebar"><button type="button" class="gw-back" data-workspace-action="back">&larr; My games</button><div class="gw-game-id">${iconHref ? `<img class="gw-game-thumb" src="${escape(iconHref)}" alt="" referrerpolicy="no-referrer">` : '<span class="gw-game-thumb-empty" aria-hidden="true"></span>'}<div><p class="gw-game-title">${escape(metadata.name || game.slug || "Untitled")}</p><p class="gw-game-sub">${escape(stateLabel)} · ${escape(revision.id)}</p></div></div><div class="gw-desktop-nav"><nav class="gw-nav-list" aria-label="Game workspace">${navButtons}</nav></div><details class="gw-mobile-nav"><summary>Game menu (${escape(NAV_MAP[activeNav] ?? "Overview")})</summary><nav class="gw-nav-list" aria-label="Game workspace mobile">${navButtons}</nav></details><div class="gw-sidebar-foot">${publishedRevision ? dot(`Live · ${publishedRevision.artifact?.versionName || publishedRevision.id}`, "success") : liveUnverified ? dot("Live status unverified", "neutral") : dot("Not published", "neutral")}</div></aside><main id="main" tabindex="-1" class="gw-main">${banner}${progress}${summary}${fixes}${body}</main></div>`;
}
