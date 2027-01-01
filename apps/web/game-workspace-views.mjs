// Secondary section views for Clean Studio v2 Game Workspace.
// Rendering only: no network calls, no simulated mutations, no raw internal logs.

export const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export const dot = (label, tone = "neutral") =>
  `<span class="gw-dot gw-dot-${tone}">${escape(label)}</span>`;

export const button = (
  label,
  action,
  { disabled = false, primary = false, danger = false } = {},
) =>
  `<button type="button" class="gw-button${primary ? " gw-primary" : ""}${danger ? " gw-danger" : ""}" data-workspace-action="${escape(action)}"${disabled ? " disabled" : ""}>${escape(label)}</button>`;

const SHA256_RE = /^[0-9a-f]{64}$/;
export const SOLANA_WALLET_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const DISTRIBUTION_TIERS = Object.freeze({
  standard: {
    id: "standard",
    title: "15% Standard",
    split: "85% Dev / 15% AZCADE",
    summary: "Self-serve R2 hosting, catalog listing, and Seed Vault checkout.",
  },
  fullService: {
    id: "fullService",
    title: "30% Full-Service Publishing",
    split: "70% Dev / 30% AZCADE",
    summary: "Includes UA, Seeker store featuring, localization, and growth support.",
  },
});

export function isValidSolanaWallet(value) {
  if (typeof value !== "string") return false;
  return SOLANA_WALLET_RE.test(value.trim());
}

const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;
const isPositiveSafeInteger = (value) =>
  Number.isSafeInteger(value) && value > 0;
const isSha256Hex = (value) =>
  typeof value === "string" && SHA256_RE.test(value);

export function hasConfirmedR2(artifact) {
  return Boolean(artifact && typeof artifact === "object" &&
    isNonEmptyString(artifact.id) && artifact.status === "uploaded" &&
    isPositiveSafeInteger(artifact.byteLength) && artifact.byteLength <= 512 * 1024 * 1024 &&
    isSha256Hex(artifact.sha256) && typeof artifact.confirmedAt === "string" &&
    Number.isFinite(Date.parse(artifact.confirmedAt)));
}

export function canSubmitR2(revision, game, options) {
  const m = revision?.metadata;
  if (!m || !hasConfirmedR2(revision.r2Artifact) || revision.submittedAt !== null ||
      revision.review?.state !== "draft" || game?.draftRevisionId !== revision.id) return false;
  return revisionIssues(revision, options).length === 0;
}

export function revisionIssues(revision, options) {
  const m = revision.metadata;
  const text = value => typeof value === "string" ? value.trim() : "";
  const approved = (image, kind) => image?.kind === "url" && options?.assets?.some(
    asset => asset.kind === kind && asset.url === image.url);
  const issues = [];
  function requireField(ok, action, field, label) {
    if (!ok) issues.push({ action, field, label });
  }
  const valid = (v, max) => text(v) && [...text(v)].length <= max;
  requireField(valid(m.name, 80), "listing", "name", "Game name (1-80 characters)");
  requireField(valid(m.description, 4000), "listing", "description", "Description (1-4000 characters)");
  requireField(m.maker === null || valid(m.maker, 80), "listing", "maker", "Maker (clear or enter 1-80 characters)");
  requireField(options?.categories?.some(c => c.id === m.category), "listing", "category", "Choose a category");
  requireField(options?.themeKeys?.includes(m.themeKey), "listing", "themeKey", "Choose a store theme");
  requireField(approved(m.icon, "icon"), "artwork", "icon", "Choose an approved icon");
  requireField(approved(m.keyArt, "keyArt"), "artwork", "keyArt", "Choose approved key art");
  requireField(Array.isArray(m.screenshots) && m.screenshots.length >= 1 && m.screenshots.length <= 8 &&
    new Set(m.screenshots.map(i => i?.url)).size === m.screenshots.length &&
    m.screenshots.every(i => approved(i, "screenshot")), "artwork", "screenshots", "Choose 1-8 distinct approved screenshots");
  requireField(hasConfirmedR2(revision.r2Artifact), "builds", "apk", "Confirm the APK upload");
  return issues;
}

export function revisionStorageStatus(revision) {
  return hasConfirmedR2(revision?.r2Artifact)
    ? { label: "R2 uploaded", tone: "info" }
    : artifactStatusInfo(revision?.artifact);
}

export function hasValidPassedArtifact(artifact) {
  if (!artifact || typeof artifact !== "object") return false;
  return (
    artifact.validationStatus === "passed" &&
    isNonEmptyString(artifact.id) &&
    isPositiveSafeInteger(artifact.byteLength) &&
    isSha256Hex(artifact.sha256) &&
    isSha256Hex(artifact.signingCertificateSha256) &&
    isNonEmptyString(artifact.packageName) &&
    isNonEmptyString(artifact.versionName) &&
    isPositiveSafeInteger(artifact.versionCode) &&
    artifact.failure == null
  );
}

export function hasValidLiveDestination(
  destination,
  revisionId,
  artifactId = null,
) {
  if (!destination || typeof destination !== "object") return false;
  if (destination.kind !== "azcadeApk") return false;
  if (
    !isNonEmptyString(revisionId) ||
    destination.publishedRevisionId !== revisionId
  )
    return false;
  if (!isNonEmptyString(destination.artifactId)) return false;
  if (artifactId !== null && destination.artifactId !== artifactId)
    return false;
  return true;
}

export function isVerifiedLivePublication(
  game,
  publication,
  targetRevision = null,
) {
  if (
    !game ||
    !isNonEmptyString(game.id) ||
    !isNonEmptyString(game.publishedRevisionId)
  )
    return false;
  if (!publication || typeof publication !== "object") return false;
  const liveRevisionId = game.publishedRevisionId;
  if (publication.state !== "live") return false;
  if (publication.revisionId !== liveRevisionId) return false;
  if (publication.failure != null) return false;
  if (targetRevision) {
    if (targetRevision.id !== liveRevisionId) return false;
    if (targetRevision.gameId !== game.id) return false;
    if (!hasValidPassedArtifact(targetRevision.artifact)) return false;
    return hasValidLiveDestination(
      publication.destination,
      liveRevisionId,
      targetRevision.artifact.id,
    );
  }
  return hasValidLiveDestination(publication.destination, liveRevisionId);
}

export function artifactStatusInfo(artifact) {
  if (!artifact) return { label: "No APK uploaded", tone: "neutral" };
  if (artifact.validationStatus === "pending")
    return { label: "Validating (HTTP 202)", tone: "info" };
  if (artifact.validationStatus === "passed")
    return hasValidPassedArtifact(artifact)
      ? { label: "Validation passed (HTTP 200)", tone: "success" }
      : { label: "Validation status unverified", tone: "neutral" };
  if (artifact.validationStatus === "failed")
    return { label: "Validation failed (HTTP 200)", tone: "danger" };
  return { label: "Validation status unavailable", tone: "neutral" };
}

export function derivePipelineStatus({
  revision,
  publishedRevision = null,
  liveUnverified = false,
  apkUpload = null,
}) {
  const artifact = revision?.artifact ?? null;
  const reviewState = revision?.review?.state ?? "draft";
  const isLive = Boolean(publishedRevision);

  let scan;
  if (hasConfirmedR2(revision?.r2Artifact)) {
    scan = { id: "scan", label: "R2 upload", state: "done", tone: "info", detail: "Storage confirmed, not scanned" };
  } else if (isLive || hasValidPassedArtifact(artifact)) {
    scan = { id: "scan", label: "Pending Scan", state: "done", tone: "success", detail: "Scan passed" };
  } else if (artifact?.validationStatus === "failed") {
    scan = { id: "scan", label: "Pending Scan", state: "failed", tone: "danger", detail: "Scan failed" };
  } else if (artifact?.validationStatus === "pending" || apkUpload?.phase === "uploaded") {
    scan = { id: "scan", label: "Pending Scan", state: "active", tone: "info", detail: "Pending Scan" };
  } else {
    scan = { id: "scan", label: "Pending Scan", state: "pending", tone: "neutral", detail: "Awaiting APK" };
  }

  let review;
  if (isLive || reviewState === "approved") {
    review = { id: "review", label: "In Review", state: "done", tone: "success", detail: "Approved" };
  } else if (reviewState === "inReview") {
    review = { id: "review", label: "In Review", state: "active", tone: "info", detail: "In Review" };
  } else if (reviewState === "changesRequested") {
    review = { id: "review", label: "In Review", state: "warning", tone: "warning", detail: "Changes requested" };
  } else if (reviewState === "rejected") {
    review = { id: "review", label: "In Review", state: "failed", tone: "danger", detail: "Rejected" };
  } else {
    review = { id: "review", label: "In Review", state: "pending", tone: "neutral", detail: "Not submitted" };
  }

  let live;
  if (isLive) {
    live = { id: "live", label: "Live", state: "done", tone: "success", detail: "Live" };
  } else if (liveUnverified) {
    live = { id: "live", label: "Live", state: "pending", tone: "neutral", detail: "Unverified" };
  } else {
    live = { id: "live", label: "Live", state: "pending", tone: "neutral", detail: "Not live" };
  }

  return [scan, review, live];
}

export function renderPipelineBar({
  revision,
  publishedRevision = null,
  liveUnverified = false,
  apkUpload = null,
}) {
  const steps = derivePipelineStatus({
    revision,
    publishedRevision,
    liveUnverified,
    apkUpload,
  });
  return `<ol class="gw-pipeline" aria-label="Build and release pipeline">${steps
    .map(
      (step, index) =>
        `<li class="gw-pipe-step gw-pipe-${step.state}" data-pipeline-step="${step.id}" data-pipeline-state="${step.state}"><span class="gw-pipe-head"><span class="gw-pipe-index">0${index + 1}</span><span class="gw-pipe-name">${escape(step.label)}</span></span>${dot(step.detail, step.tone)}</li>`,
    )
    .join("")}</ol>`;
}

function renderRevenue(revenue) {
  const retry = '<button class="gw-button" data-workspace-action="reload">Discard edits and refresh revenue</button>';
  if (revenue?.status !== "ready") return `<section class="gw-payout-card" aria-label="Live revenue"><h2>Live revenue</h2><p role="status">${escape(revenue?.status === "loading" ? "Loading revenue..." : revenue?.message ?? "Revenue is not loaded.")}</p>${retry}</section>`;
  const data = revenue.data;
  if (!data || !data.totals || !Array.isArray(data.receipts) || data.receipts.some((r) => !r || typeof r !== "object")) return `<p role="status">Revenue response unavailable.</p>${retry}`;
  const amount = (value) => typeof value === "string" && /^\d+$/.test(value) ? value : "Unavailable";
  const receipts = data.receipts.map((receipt) => {
    const signature = typeof receipt.txSignature === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(receipt.txSignature) ? receipt.txSignature : null;
    const link = signature ? `https://solscan.io/tx/${signature}?cluster=devnet` : null;
    return `<li>${escape(receipt.confirmedAt)} · ${escape(receipt.currency)} · Total ${amount(receipt.totalBaseUnits)}, Dev ${amount(receipt.devBaseUnits)}, Platform ${amount(receipt.platformBaseUnits)} base units · ${escape(receipt.feeBps)} bps ${link ? `<a href="${link}" target="_blank" rel="noopener noreferrer">View receipt on Solscan</a>` : "Receipt link unavailable"}</li>`;
  }).join("");
  const totals = Object.entries(data.totals.byCurrency ?? {}).map(([currency, values]) => `<li>${escape(currency)}: Total ${amount(values?.totalBaseUnits)}, Dev ${amount(values?.devBaseUnits)}, Platform ${amount(values?.platformBaseUnits)} base units</li>`).join("");
  return `<section class="gw-payout-card" aria-label="Live revenue"><h2>Live revenue</h2><p>Active publishing tier: ${escape(data.publishingTier)} · Platform fee: ${escape(data.feeBps)} bps</p><p>Payout wallet: ${escape(data.payoutWallet ?? "Not configured")}</p><p>Confirmed sales: ${escape(data.totals.salesCount)}</p><ul>${totals}</ul><h3>Confirmed receipts</h3>${receipts ? `<ul>${receipts}</ul>` : "<p>No confirmed receipts yet.</p>"}${retry}</section>`;
}

export function renderPricing({ pricing = null, revenue = null } = {}) {
  const selectedTier =
    pricing?.tier === "fullService" ? "fullService" : "standard";
  const walletValue = typeof pricing?.payoutWallet === "string" ? pricing.payoutWallet : "";
  const trimmedWallet = walletValue.trim();
  const walletValid = !trimmedWallet || isValidSolanaWallet(trimmedWallet);
  const savedLocally = Boolean(pricing?.savedLocally);
  const walletFeedback = !trimmedWallet
    ? '<span class="gw-helper" data-wallet-feedback>Optional for now. Enter a Base58 Solana wallet address (32-44 characters) for Phase 2 payouts.</span>'
    : walletValid
      ? `<span class="gw-helper" data-wallet-feedback>${dot("Valid Base58 Solana address", "success")}</span>`
      : `<span class="gw-helper" data-wallet-feedback role="alert">${dot("Invalid Solana wallet address. Must be 32-44 Base58 characters.", "danger")}</span>`;

  const tierCards = [DISTRIBUTION_TIERS.standard, DISTRIBUTION_TIERS.fullService]
    .map((tier) => {
      const active = selectedTier === tier.id;
      return `<label class="gw-option-card gw-tier-card${active ? " gw-option-card-active" : ""}" data-tier-card="${tier.id}">
        <div class="gw-option-head">
          <span class="gw-tier-radio">
            <input type="radio" name="distributionTier" value="${tier.id}"${active ? " checked" : ""}>
            <strong>${escape(tier.title)}</strong>
          </span>
          ${dot(tier.split, active ? "success" : "neutral")}
        </div>
        <p>${escape(tier.summary)}</p>
        <p class="gw-helper">$0 upfront listing fee. Direct R2 hosting included.</p>
      </label>`;
    })
    .join("");

  return `
    ${renderRevenue(revenue)}
    <form data-workspace-form="pricing">
      <div class="gw-header">
        <div>
          <h1>Pricing &amp; distribution</h1>
          <p class="gw-subtitle">$0 upfront listing fee. Choose your publishing tier and optional Solana payout wallet.</p>
        </div>
        <div class="gw-header-actions">
          <button class="gw-button gw-primary" type="submit" data-workspace-action="save-pricing"${!walletValid ? " disabled" : ""}>Save local preferences</button>
        </div>
      </div>
      <div class="gw-promo-banner" role="note">
        <div>
          <p class="gw-promo-title">${dot("0% platform fee for Season 0 Founding Developers", "success")}</p>
          <p class="gw-callout-desc">$0 upfront listing fee for every game. Founding Developers keep 100% of net platform share during Season 0.</p>
        </div>
        <span class="gw-promo-pill">$0 Upfront</span>
      </div>
      <p class="gw-eyebrow">Select distribution tier</p>
      <div class="gw-card-grid">
        ${tierCards}
      </div>
      <section class="gw-payout-card" aria-label="Solana payout wallet">
        <div class="gw-art-bar">
          <h2>Solana payout wallet</h2>
          ${savedLocally ? dot("Saved locally", "success") : dot("Local draft only", "neutral")}
        </div>
        <label class="gw-field">Solana Payout Wallet (Base58)
          <input name="payoutWallet" type="text" value="${escape(walletValue)}" placeholder="e.g. 7Gm4...Qx9P (32-44 Base58 characters)" autocomplete="off" spellcheck="false" data-payout-wallet>
          ${walletFeedback}
        </label>
        <p class="gw-helper">${
          savedLocally
            ? "Saved locally in this browser tab for this game. Backend payout persistence arrives in Phase 2; store listing PATCH remains 8 metadata fields only."
            : "Tier selection and payout wallet stay in local workspace state until the Phase 2 payout endpoint launches. Never added to the 8-field store listing PATCH."
        }</p>
      </section>
    </form>
    <p class="gw-eyebrow">AZCADE monetization &amp; economy rules</p>
    <div class="gw-list">
      <div class="gw-info-row">
        <p class="gw-row-title">Listing &amp; hosting fee</p>
        <p class="gw-row-desc">$0 upfront listing fee. Direct Cloudflare R2 APK hosting with $0 egress.</p>
      </div>
      <div class="gw-info-row">
        <p class="gw-row-title">Distribution tiers</p>
        <p class="gw-row-desc">15% Standard (85% Dev / 15% AZCADE) or 30% Full-Service Publishing (70% Dev / 30% AZCADE). 0% platform fee for Season 0 Founding Developers.</p>
      </div>
      <div class="gw-info-row">
        <p class="gw-row-title">Season Pass dev pool (Phase 2)</p>
        <p class="gw-row-desc">Cosmetic only. 60% dev pool by verified round play / 40% platform.</p>
      </div>
      <div class="gw-info-row">
        <p class="gw-row-title">Non-transferable $AZC policy</p>
        <p class="gw-row-desc">$AZC rewards are non-transferable and earned only from verified play. Never sold, priced, or used as currency.</p>
      </div>
    </div>`;
}

function formatApkBytes(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function renderR2UploadPanel({ apkUpload, readonly }) {
  const enabled = Boolean(apkUpload?.enabled);
  const phase = apkUpload?.phase ?? "idle";
  const uploadBusy = ["hashing", "presigning", "uploading", "confirming"].includes(phase);
  const hasFile = phase === "selected" || (phase === "error" && Boolean(apkUpload?.canRetryUpload));
  const inputDisabled = !enabled || readonly || uploadBusy;
  const statusMap = {
    idle: { label: "Idle", tone: "neutral" },
    selected: {
      label: `Selected (${formatApkBytes(apkUpload?.byteLength ?? 0)})`,
      tone: "info",
    },
    hashing: { label: "Hashing SHA-256...", tone: "info" },
    presigning: { label: "Requesting upload URL...", tone: "info" },
    uploading: { label: "Uploading to R2...", tone: "info" },
    confirming: { label: "Confirming upload...", tone: "info" },
    uploaded: { label: "Uploaded", tone: "success" },
    error: { label: "Error", tone: "danger" },
  };
  const statusInfo = statusMap[phase] ?? statusMap.idle;
  let actionButton;
  if (!enabled || readonly) {
    actionButton = button("Upload APK to R2", "upload", {
      disabled: true,
      primary: true,
    });
  } else if (phase === "error" && apkUpload?.canRetryConfirm) {
    actionButton = button("Retry confirm", "apk-retry-confirm", {
      primary: true,
    });
  } else if (phase === "error" && apkUpload?.canRetryUpload) {
    actionButton = button(
      apkUpload.uncertainPut ? "Start new upload attempt" : "Retry upload",
      "apk-upload",
      { primary: true },
    );
  } else {
    actionButton = button(
      uploadBusy ? statusInfo.label : "Upload APK to R2",
      "apk-upload",
      { disabled: uploadBusy || !hasFile, primary: true },
    );
  }
  const reasonNote = readonly
    ? "This revision is immutable. Create a new draft revision to upload an APK."
    : !enabled
      ? "Direct R2 APK upload is available only on the signed-in canonical Builder Portal."
      : "Direct browser upload to Cloudflare R2 via presigned PUT (max 512 MiB). SHA-256 is verified before upload.";
  const confirmed = phase === "uploaded" ? apkUpload?.artifact : null;
  const progress = apkUpload?.progress ?? null;
  const progressTotal =
    Number.isSafeInteger(progress?.total) && progress.total > 0
      ? progress.total
      : apkUpload?.byteLength ?? 0;
  const progressLoaded =
    Number.isFinite(progress?.loaded) && progress.loaded >= 0
      ? Math.min(Math.round(progress.loaded), progressTotal || Math.round(progress.loaded))
      : 0;
  const progressPercent =
    Number.isFinite(progress?.percent)
      ? Math.min(100, Math.max(0, Math.round(progress.percent)))
      : progressTotal > 0
        ? Math.min(100, Math.round((progressLoaded / progressTotal) * 100))
        : 0;
  const progressHtml =
    phase === "uploading"
      ? `<div class="gw-progress-wrap" data-apk-progress>
          <div class="gw-progress-meta">
            <span>Uploading to R2...</span>
            <span class="gw-mono">${progressPercent}% (${escape(formatApkBytes(progressLoaded))} / ${escape(formatApkBytes(progressTotal))})</span>
          </div>
          <div class="gw-progress-track" role="progressbar" aria-label="APK upload progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPercent}">
            <div class="gw-progress-fill" style="width:${progressPercent}%"></div>
          </div>
        </div>`
      : "";
  return `
    <section class="gw-upload-card" aria-label="Direct R2 APK upload">
      <div class="gw-art-bar">
        <h2>Direct R2 APK upload</h2>
        <span role="status">${dot(statusInfo.label, statusInfo.tone)}</span>
      </div>
      <p class="gw-row-desc">${escape(reasonNote)}</p>
      <div class="gw-upload-controls">
        <label class="gw-field">Signed Android APK (.apk)
          <input type="file" accept=".apk,application/vnd.android.package-archive" data-apk-file${inputDisabled ? " disabled" : ""}>
          <span class="gw-helper">${apkUpload?.fileName ? `${escape(apkUpload.fileName)} · ${escape(formatApkBytes(apkUpload.byteLength))}` : "Select a signed .apk file up to 512 MiB."}</span>
        </label>
        <div class="gw-header-actions">${actionButton}</div>
      </div>
      ${progressHtml}
      ${
        phase === "error" && apkUpload?.error
          ? `<div class="gw-banner gw-banner-danger" role="status"><p>${escape(apkUpload.error)}</p></div>`
          : ""
      }
      ${
        confirmed
          ? `<dl class="gw-kv">
              <div><dt>Artifact ID</dt><dd>${escape(confirmed.artifactId)}</dd></div>
              <div><dt>Bytes</dt><dd>${escape(confirmed.byteLength)}</dd></div>
              <div><dt>SHA-256</dt><dd>${escape(confirmed.sha256)}</dd></div>
              <div><dt>Confirmed at</dt><dd>${escape(confirmed.confirmedAt)}</dd></div>
            </dl>`
          : ""
      }
    </section>`;
}

export function renderBuilds({
  revision,
  publishedRevision,
  liveUnverified = false,
  readonly,
  apkUpload = null,
}) {
  const artifact = revision.artifact;
  const status = revisionStorageStatus(revision);
  const rows = [
    [readonly ? "Selected revision" : "Current draft", revision],
    ...(publishedRevision &&
    !publishedRevision._summaryOnly &&
    publishedRevision.id !== revision.id
      ? [["Published revision", publishedRevision]]
      : []),
  ];
  const versionValue = isNonEmptyString(artifact?.versionName)
    ? isPositiveSafeInteger(artifact?.versionCode)
      ? `${artifact.versionName} (versionCode ${artifact.versionCode})`
      : artifact.versionName
    : "[TBD]";
  const identityRows = [
    [
      "Package name",
      isNonEmptyString(artifact?.packageName) ? artifact.packageName : "[TBD]",
    ],
    ["Version", versionValue],
    [
      "Bytes",
      isPositiveSafeInteger(artifact?.byteLength)
        ? artifact.byteLength
        : "[TBD]",
    ],
    ["APK SHA-256", isSha256Hex(artifact?.sha256) ? artifact.sha256 : "[TBD]"],
    [
      "Signing cert SHA-256",
      isSha256Hex(artifact?.signingCertificateSha256)
        ? artifact.signingCertificateSha256
        : "[TBD]",
    ],
  ];
  return `
    <div class="gw-header">
      <div>
        <h1>Builds &amp; Android APK</h1>
        <p class="gw-subtitle">Upload a signed .apk directly to Cloudflare R2 (max 512 MiB). Each submitted revision keeps its own immutable APK.</p>
      </div>
    </div>
    ${renderPipelineBar({ revision, publishedRevision, liveUnverified, apkUpload })}
    <section class="gw-build-card" aria-label="Selected APK">
      <h2>${readonly ? "Selected build" : "Candidate build"}</h2>
      <p class="gw-helper">Revision ${escape(revision.id)} · ${escape(status.label)}</p>
      ${renderR2UploadPanel({ apkUpload, readonly })}
    </section>
    <div class="gw-art-bar">
      <p class="gw-eyebrow">Revision ${escape(revision.id)} artifact identity</p>
      ${dot(status.label, status.tone)}
    </div>
    ${hasConfirmedR2(revision.r2Artifact) ? `<dl class="gw-kv"><div><dt>Bytes</dt><dd>${escape(revision.r2Artifact.byteLength)}</dd></div><div><dt>APK SHA-256</dt><dd>${escape(revision.r2Artifact.sha256)}</dd></div></dl><p class="gw-helper">Storage confirmed. Manual Admin review required. No scan result is available.</p>` : ""}
    ${
      artifact
        ? `<dl class="gw-kv">${identityRows.map(([k, v]) => `<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join("")}</dl>`
        : hasConfirmedR2(revision.r2Artifact) ? "" : `<div class="gw-callout"><div><p class="gw-callout-title">No APK attached to this revision</p><p class="gw-callout-desc">${apkUpload?.enabled && !readonly ? "Choose a signed .apk above to upload directly to Cloudflare R2." : "Uploads are unavailable for this view. You can still inspect the revision."}</p></div></div>`
    }
    ${artifact?.validationStatus === "pending" ? `<div class="gw-banner" role="status"><p>APK validation is pending (HTTP 202). Refresh after the server Retry-After window.</p></div>` : ""}
    ${artifact?.validationStatus === "failed" ? `<div class="gw-banner gw-banner-danger" role="status"><p>${artifact.failure?.code === "security" ? "APK security validation failed." : "APK validation failed."} Currently live builds remain unaffected.</p></div>` : ""}
    <div class="gw-table-wrap">
      <table class="gw-table">
        <thead><tr><th>Revision</th><th>Build</th><th>Validation</th><th>Action</th></tr></thead>
        <tbody>
          ${rows
            .map(([label, item]) => {
              const st = revisionStorageStatus(item);
              const buildLabel = hasValidPassedArtifact(item.artifact)
                ? item.artifact.versionName
                : hasConfirmedR2(item.r2Artifact) ? "Confirmed R2 bytes" : "No verified build";
              return `<tr><td>${escape(label)} (${escape(item.id)})</td><td class="gw-mono">${escape(buildLabel)}</td><td>${dot(st.label, st.tone)}</td><td>${button("View", `revision:${item.id}`)}</td></tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>
    ${
      publishedRevision
        ? `<p class="gw-note">${dot(`Protected live build: Revision ${publishedRevision.id} stays live while this revision is tested or reviewed.`, "success")}</p>`
        : liveUnverified
          ? `<p class="gw-note">${dot("Live build status could not be verified.", "neutral")}</p>`
          : ""
    }
    <div class="gw-actions-bar">
      ${button("Upload & validation reference", "builds-upload")}
      ${button("Security scan reference", "builds-security")}
    </div>`;
}

export function renderBuildsUploadRef() {
  return `
    <button type="button" class="gw-back" data-workspace-action="builds">&larr; Back to Builds</button>
    <div class="gw-header">
      <div>
        <h1>Upload &amp; validate signed APK (Target reference)</h1>
        <p class="gw-subtitle">Uploads are not active yet. Target workflow follows the server API contract: pending (HTTP 202) and terminal passed or failed (HTTP 200).</p>
      </div>
    </div>
    <div class="gw-stage-list">
      <section class="gw-stage-card">
        <div>
          <p class="gw-row-title">1. Select signed Android APK (.apk)</p>
          <p class="gw-row-desc">Direct upload to private staging. Signing keys never leave your machine. Pilot file limits remain [TBD].</p>
        </div>
        ${button("Choose .apk file", "upload", { disabled: true, primary: true })}
      </section>
      <section class="gw-stage-card">
        <div>
          <p class="gw-row-title">${dot("2. Validating APK (HTTP 202 Pending)", "info")}</p>
          <p class="gw-row-desc">Server checks manifest, SHA-256, and apksigner certificate asynchronously while honoring Retry-After.</p>
        </div>
        ${button("Check status now", "check-upload", { disabled: true })}
      </section>
      <section class="gw-stage-card gw-stage-card-danger">
        <div>
          <p class="gw-row-title">${dot("3. Terminal validation failure (HTTP 200 Failed)", "danger")}</p>
          <p class="gw-row-desc">Failed validation returns HTTP 200 with a sanitized reason. Currently live builds remain unaffected.</p>
        </div>
        ${button("Start new upload attempt", "retry-upload", { disabled: true, danger: true })}
      </section>
    </div>`;
}

export function renderBuildsSecurityRef({ revision }) {
  const status = artifactStatusInfo(revision.artifact);
  return `
    <button type="button" class="gw-back" data-workspace-action="builds">&larr; Back to Builds</button>
    <div class="gw-header">
      <div>
        <h1>APK security &amp; malware scan (Target reference)</h1>
        <p class="gw-subtitle">Isolated static analysis (no app execution). Scanner engine: [TBD]. Not active in Stage 1 yet.</p>
      </div>
      <div class="gw-header-actions">
        ${button("Check scan status", "check-scan", { disabled: true })}
      </div>
    </div>
    <div class="gw-list">
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">1. File size &amp; SHA-256 integrity</p><p class="gw-row-desc">Matches reserved upload digest against server-extracted bytes.</p></div><div class="gw-row-side">${dot(status.label, status.tone)}</div></div>
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">2. Android manifest &amp; package</p><p class="gw-row-desc">Server extracts packageName, versionName, and monotonic versionCode.</p></div><div class="gw-row-side">${dot(status.label, status.tone)}</div></div>
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">3. APK signature (apksigner)</p><p class="gw-row-desc">Single signing certificate continuity policy verified against live builds.</p></div><div class="gw-row-side">${dot(status.label, status.tone)}</div></div>
      <div class="gw-row"><div class="gw-row-main"><p class="gw-row-title">4. Static security analysis (Isolated)</p><p class="gw-row-desc">Scanner engine and retention policy remain [TBD].</p></div><div class="gw-row-side">${dot("Stage 1 [TBD]", "neutral")}</div></div>
    </div>
    <p class="gw-eyebrow">Server artifact response states</p>
    <div class="gw-card-grid gw-card-grid-3">
      <section class="gw-option-card">
        ${dot("Pending · HTTP 202", "info")}
        <h2>Validation in progress</h2>
        <p>Artifact is being checked asynchronously. Submit stays locked until validation finishes.</p>
        ${button("Check status now", "check-scan", { disabled: true })}
      </section>
      <section class="gw-option-card">
        ${dot("Passed · HTTP 200", "success")}
        <h2>Validation passed</h2>
        <p>Integrity, manifest, and signer checks passed. Revision is ready for review pre-flight.</p>
        ${button("Proceed to Submit", "submit", { disabled: true, primary: true })}
      </section>
      <section class="gw-option-card gw-stage-card-danger">
        ${dot("Failed · HTTP 200", "danger")}
        <h2>Validation failed</h2>
        <p>Artifact failed terminal validation. Currently live builds stay unaffected. Rebuild and upload a new APK.</p>
        ${button("Upload new APK", "upload", { disabled: true, danger: true })}
      </section>
    </div>`;
}

export function renderSdk({ game = null } = {}) {
  const gameId = isNonEmptyString(game?.id) ? game.id : "";
  const snippetGameId = gameId || "YOUR_GAME_ID";
  const quickstartSnippet = [
    `var client = new AzcadeClient("${snippetGameId}");`,
    `var round = await client.StartRoundAsync();`,
    `await client.SubmitRoundAsync(round.SessionId, score: 1200, durationMs: 45000);`,
  ].join("\n");
  const setupRows = [
    ["Public Game Key (X-Game-Key)", "[TBD: Issued on SDK approval]"],
    [
      "Solana / Seeker Identity",
      "solana:devnet · Mobile Wallet Adapter (MWA) + Seeker SGT verification",
    ],
    ["Unity C# SDK Package", "AZCADE Unity SDK v1 (.unitypackage) - Coming with SDK v1"],
    [
      "Agent Skill & MCP Server",
      "[TBD: skill install command & mcp.json] · AI-assisted SDK integration",
    ],
  ];
  return `
    <div class="gw-header">
      <div>
        <h1>SDK, Solana &amp; AZCADE Events</h1>
        <p class="gw-subtitle">Prepare your Unity game for Solana Seeker identity, AZCADE Seasons, and non-transferable $AZC flows. Optional for Phase 1 catalog listing.</p>
      </div>
    </div>
    <section class="gw-tools" aria-label="Builder tools">
      <div><h2>Publish without an SDK</h2><p>A signed Android APK is enough to start your submission.</p><a href="/guide">Publishing guide</a></div>
      <div><h2>Optional integration</h2><p>Use the quickstart below to prepare your game. Copying a snippet does not activate events.</p></div>
    </section>
    <section class="gw-sdk-quickstart" aria-label="SDK Quickstart">
      <div class="gw-art-bar">
        <h2>SDK Quickstart</h2>
        ${dot("Unity C# SDK v1", "info")}
      </div>
      <div class="gw-sdk-grid">
        <div class="gw-sdk-item">
          <p class="gw-eyebrow">1. GameID</p>
          <div class="gw-copy-row gw-copy-row-start">
            <code class="gw-mono" data-sdk-game-id>${escape(gameId || "[TBD]")}</code>
            ${
              gameId
                ? `<button type="button" class="gw-button gw-copy-btn" data-copy-value="${escape(gameId)}" data-copy-label="Game ID" aria-label="Copy Game ID">Copy</button>`
                : `<button type="button" class="gw-button gw-copy-btn" disabled>Copy</button>`
            }
          </div>
          <p class="gw-helper">Use this opaque GameID when initializing the AZCADE Unity SDK.</p>
        </div>
        <div class="gw-sdk-item">
          <p class="gw-eyebrow">2. Unity SDK Package</p>
          <p class="gw-row-desc">AZCADE Unity SDK v1 (.unitypackage) - Coming with SDK v1</p>
          <div class="gw-actions-bar gw-actions-compact">
            <button type="button" class="gw-button" data-workspace-action="sdk-download" disabled>Download .unitypackage (Coming with SDK v1)</button>
          </div>
        </div>
      </div>
      <div class="gw-sdk-code-head">
        <p class="gw-eyebrow">3. 3-line C# quickstart snippet</p>
        <button type="button" class="gw-button gw-copy-btn" data-copy-value="${escape(quickstartSnippet)}" data-copy-label="C# quickstart snippet" aria-label="Copy C# quickstart snippet">Copy snippet</button>
      </div>
      <pre class="gw-code-block"><code>${escape(quickstartSnippet)}</code></pre>
    </section>
    <p class="gw-eyebrow">Solana &amp; Unity SDK setup (Stage 2 readiness)</p>
    <dl class="gw-kv">
      ${setupRows.map(([k, v]) => `<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join("")}
    </dl>
    <p class="gw-eyebrow">Stage 2 capabilities (Not active in pilot)</p>
    <div class="gw-card-grid gw-card-grid-3">
      <section class="gw-option-card">
        ${dot("Stage 2 · Token-2022", "danger")}
        <h2>Verified rounds &amp; Paint</h2>
        <p>Report round results to server. Confirmed play mints non-transferable Paint up to the onchain daily cap.</p>
        <p class="gw-mono">POST /v1/sdk/sessions/:id/result</p>
        <p class="gw-helper">Paint is never sold or transferred.</p>
      </section>
      <section class="gw-option-card">
        ${dot("Stage 2 · Config rewards", "warning")}
        <h2>Achievements &amp; overlays</h2>
        <p>Define unlocked, progressive, and secret achievements. Paint rewards are configured by AZCADE.</p>
        <p class="gw-mono">POST /v1/sdk/achievements/:id/unlock</p>
        <p class="gw-helper">No achievements registered yet.</p>
      </section>
      <section class="gw-option-card">
        ${dot("Stage 2 · Roster freeze", "info")}
        <h2>AZCADE Seasons &amp; Events</h2>
        <p>Enroll into Season 0 &amp; community canvas events. Verified round Paint drives the 60% Season Pass dev pool.</p>
        <p class="gw-mono">Season 0: Pending · Roster open [TBD]</p>
        <p class="gw-helper">Catalog membership does not grant reward eligibility.</p>
      </section>
    </div>
    <div class="gw-callout">
      <div>
        <p class="gw-callout-title">Devnet SDK Sandbox Tester (Stage 2 · [TBD])</p>
        <p class="gw-callout-desc">Test round evidence envelopes and verify 200 Confirmed, 202 Pending, 429 PAINT_CAP_REACHED, and 422 SESSION_REJECTED handling.</p>
      </div>
      ${button("Run sandbox check (Later)", "sdk-sandbox", { disabled: true })}
    </div>`;
}

export function renderPublication({
  revision,
  publishedRevision,
  liveUnverified = false,
}) {
  const attempt = revision.publication;
  const matchesRevision = attempt?.revisionId === revision.id;
  const currentPub = matchesRevision ? attempt.state : null;
  const pubStateLabel =
    attempt && !matchesRevision
      ? "Unavailable, revision mismatch"
      : currentPub === "live" && liveUnverified
        ? "Unverified, destination or artifact mismatch"
        : (currentPub ?? "Not started");
  const states = [
    [
      "live",
      "Live on AZCADE",
      "success",
      publishedRevision
        ? `Revision ${publishedRevision.id} · Active catalog pointer`
        : "No revision is live in the AZCADE catalog yet.",
    ],
    [
      "approved",
      "Approved awaiting publication",
      "info",
      "Review passed. Waiting for AZCADE Ops to publish. Any existing live version stays active.",
    ],
    [
      "publishing",
      "Publishing",
      "info",
      "Catalog pointer switch in progress. Any existing live version stays active until verified.",
    ],
    [
      "failed",
      "Publication failed",
      "danger",
      "Attempt failed. Any existing live version remains untouched while AZCADE Ops resolves.",
    ],
    [
      "withdrawn",
      "Withdrawn",
      "neutral",
      "Removed from catalog with audit reason. New downloads stopped; history kept.",
    ],
  ];
  return `
    <div class="gw-header">
      <div>
        <h1>Publication status</h1>
        <p class="gw-subtitle">Review approval and catalog publication are separate. AZCADE Ops triggers publication and retries; builders view status read-only.</p>
      </div>
    </div>
    <div class="gw-callout">
      <div>
        <p class="gw-callout-title">${publishedRevision ? dot(`Currently live on AZCADE: Revision ${publishedRevision.id}`, "success") : liveUnverified ? dot("Live catalog status unverified", "neutral") : dot("No live catalog version", "neutral")}</p>
        <p class="gw-callout-desc">Selected revision (${escape(revision.id)}) review state: ${escape(revision.review.state)}. Publication state: ${escape(pubStateLabel)}.${matchesRevision ? ` Attempt: ${escape(attempt.id)}.` : ""}</p>
      </div>
    </div>
    <p class="gw-eyebrow">Publication lifecycle reference</p>
    <div class="gw-list">
      ${states
        .map(([key, title, tone, desc]) => {
          const active =
            (key === "live" && Boolean(publishedRevision)) ||
            (key === "approved" &&
              revision.review.state === "approved" &&
              !attempt) ||
            (currentPub === key &&
              (key !== "live" || publishedRevision?.id === revision.id));
          return `<div class="gw-info-row"><div>${dot(title, tone)}</div><p class="gw-row-desc">${escape(desc)}${active ? " (Current)" : ""}</p></div>`;
        })
        .join("")}
    </div>
    <p class="gw-note">Note: AZCADE catalog publication does not establish Solana dApp Store approval or Stage 2 Paint reward eligibility.</p>`;
}

export function renderSettings({ game, revision, publishedRevision, ownerWallet }) {
  const pkg =
    (isNonEmptyString(revision.artifact?.packageName)
      ? revision.artifact.packageName
      : null) ??
    (isNonEmptyString(publishedRevision?.artifact?.packageName)
      ? publishedRevision.artifact.packageName
      : null) ??
    "[TBD] (Locked after first accepted build)";
  const cert =
    (isSha256Hex(revision.artifact?.signingCertificateSha256)
      ? revision.artifact.signingCertificateSha256
      : null) ??
    (isSha256Hex(publishedRevision?.artifact?.signingCertificateSha256)
      ? publishedRevision.artifact.signingCertificateSha256
      : null) ??
    "[TBD] (Single signer policy)";
  const gameKey = isNonEmptyString(game.gameKey)
    ? game.gameKey
    : isNonEmptyString(game.publicKey)
      ? game.publicKey
      : null;
  const rows = [
    ["Game ID (opaque)", game.id ?? "[TBD]", isNonEmptyString(game.id) ? { value: game.id, label: "Game ID" } : null],
    ["Public Game Key (X-Game-Key)", gameKey ?? "[TBD: Issued on SDK approval]", gameKey ? { value: gameKey, label: "Game Key" } : null],
    ["Catalog slug", `${game.slug ?? "[TBD]"} (server-controlled)`, null],
    [
      "Owner wallet",
      ownerWallet || game.ownerId || "[TBD] (Single owner · No transfer in pilot)",
      null,
    ],
    ["Bound Android package", pkg, null],
    ["Signing cert SHA-256", cert, null],
    ["Owner distribution consent", "[TBD] · Backend verification required", null],
    [
      "Stage 2 SDK / Paint status",
      "Not activated in Stage 1 pilot (eligible: false)",
      null,
    ],
  ];
  return `
    <div class="gw-header">
      <div>
        <h1>Settings &amp; technical identity</h1>
        <p class="gw-subtitle">Read-only server identifiers, package binding, and pilot consent status. Separated from creative Store Listing fields.</p>
      </div>
    </div>
    <dl class="gw-kv">
      ${rows
        .map(
          ([k, v, copy]) =>
            `<div><dt>${escape(k)}</dt><dd>${
              copy
                ? `<span class="gw-copy-row"><span>${escape(v)}</span><button type="button" class="gw-button gw-copy-btn" data-copy-value="${escape(copy.value)}" data-copy-label="${escape(copy.label)}" aria-label="Copy ${escape(copy.label)}">Copy</button></span>`
                : escape(v)
            }</dd></div>`,
        )
        .join("")}
    </dl>`;
}
