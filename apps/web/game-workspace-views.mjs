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
const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;
const isPositiveSafeInteger = (value) =>
  Number.isSafeInteger(value) && value > 0;
const isSha256Hex = (value) =>
  typeof value === "string" && SHA256_RE.test(value);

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

export function renderPricing() {
  return `
    <div class="gw-header">
      <div>
        <h1>Pricing &amp; distribution</h1>
        <p class="gw-subtitle">Choose whether your game is free or paid. Paid checkout activates after currency (USDC or SOL) is finalized.</p>
      </div>
      <div class="gw-header-actions">
        ${button("Save pricing draft", "save-pricing", { disabled: true, primary: true })}
      </div>
    </div>
    <div class="gw-card-grid">
      <section class="gw-option-card gw-option-card-active">
        <div class="gw-option-head">
          <h2>Free download</h2>
          ${dot("Active in Stage 1 pilot", "success")}
        </div>
        <p>Players can download your Android APK from the AZCADE catalog at no cost.</p>
        <p class="gw-helper">Free distribution applies to all Stage 1 catalog pilot drafts. Pricing is not persisted in the draft metadata API yet.</p>
      </section>
      <section class="gw-option-card gw-option-card-muted">
        <div class="gw-option-head">
          <h2>Paid game</h2>
          ${dot("Stage 2 · Currency [TBD]", "warning")}
        </div>
        <p>Set a one-time purchase price. Unresolved paid drafts are never published as free.</p>
        <div class="gw-field-row">
          <label class="gw-field">Price<input type="text" value="[TBD]" disabled></label>
          <label class="gw-field">Currency<select disabled><option>[TBD: USDC or SOL]</option></select></label>
        </div>
        <p class="gw-helper">Revenue split (onchain at purchase): 90% Developer / 10% Platform from config. Blocked until currency (USDC or SOL) is finalized.</p>
      </section>
    </div>
    <p class="gw-eyebrow">AZCADE monetization &amp; economy rules</p>
    <div class="gw-list">
      <div class="gw-info-row">
        <p class="gw-row-title">Paid games &amp; in-game purchases</p>
        <p class="gw-row-desc">90% Developer / 10% Platform split from config. Blocked until currency (USDC or SOL) is finalized.</p>
      </div>
      <div class="gw-info-row">
        <p class="gw-row-title">Season Pass dev pool (Stage 2)</p>
        <p class="gw-row-desc">Cosmetic only (~3 USDC planned). 60% dev pool by verified round Paint / 40% platform.</p>
      </div>
      <div class="gw-info-row">
        <p class="gw-row-title">Paint policy</p>
        <p class="gw-row-desc">Paint is non-transferable and earned only from verified play. Never sold, priced, or used as currency.</p>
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
  const status = artifactStatusInfo(artifact);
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
    ${renderR2UploadPanel({ apkUpload, readonly })}
    <div class="gw-art-bar">
      <p class="gw-eyebrow">Revision ${escape(revision.id)} artifact identity</p>
      ${dot(status.label, status.tone)}
    </div>
    ${
      artifact
        ? `<dl class="gw-kv">${identityRows.map(([k, v]) => `<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join("")}</dl>`
        : `<div class="gw-callout"><div><p class="gw-callout-title">No APK attached to this revision</p><p class="gw-callout-desc">${apkUpload?.enabled && !readonly ? "Choose a signed .apk above to upload directly to Cloudflare R2." : "Uploads are unavailable for this view. You can still inspect the revision."}</p></div></div>`
    }
    ${artifact?.validationStatus === "pending" ? `<div class="gw-banner" role="status"><p>APK validation is pending (HTTP 202). Refresh after the server Retry-After window.</p></div>` : ""}
    ${artifact?.validationStatus === "failed" ? `<div class="gw-banner gw-banner-danger" role="status"><p>${artifact.failure?.code === "security" ? "APK security validation failed." : "APK validation failed."} Currently live builds remain unaffected.</p></div>` : ""}
    <div class="gw-table-wrap">
      <table class="gw-table">
        <thead><tr><th>Revision</th><th>Build</th><th>Validation</th><th>Action</th></tr></thead>
        <tbody>
          ${rows
            .map(([label, item]) => {
              const st = artifactStatusInfo(item.artifact);
              const buildLabel = hasValidPassedArtifact(item.artifact)
                ? item.artifact.versionName
                : "No verified build";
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

export function renderSdk() {
  const setupRows = [
    ["Public Game Key (X-Game-Key)", "[TBD: Issued on SDK approval]"],
    [
      "Solana / Seeker Identity",
      "solana:devnet · Mobile Wallet Adapter (MWA) + Seeker SGT verification",
    ],
    ["Unity C# SDK Package", "[TBD: UPM / Git package URL]"],
    [
      "Agent Skill & MCP Server",
      "[TBD: skill install command & mcp.json] · AI-assisted SDK integration",
    ],
  ];
  return `
    <div class="gw-header">
      <div>
        <h1>SDK, Solana &amp; AZCADE Events</h1>
        <p class="gw-subtitle">Prepare your Unity game for Solana Seeker identity, AZCADE Seasons, and non-transferable Paint flows. Optional for Stage 1 catalog pilot.</p>
      </div>
    </div>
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
