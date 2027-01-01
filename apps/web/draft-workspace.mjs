import { canSubmitR2 } from "./game-workspace-views.mjs";
import { createR2ApkUpload, MAX_APK_BYTES } from "./apk-upload.mjs";
import {
  draftMetadata,
  isValidSolanaWallet,
  renderCreateGame,
  renderGameWorkspace,
} from "./game-workspace.mjs";

const PRICING_STORAGE_PREFIX = "azcade.builder.pricing.v1:";
import { createOwnedGames } from "./owned-games.mjs";

const DEFAULT_R2_ORIGINS = [/^https:\/\/[a-z0-9-]{1,64}\.r2\.cloudflarestorage\.com$/];

const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const SECTIONS = new Set([
  "overview",
  "listing",
  "artwork",
  "pricing",
  "builds",
  "builds-upload",
  "builds-security",
  "sdk",
  "review",
  "preflight",
  "publication",
  "settings",
]);

const ROUTE_SECTION = {
  artwork: "listing",
  "builds-upload": "builds",
  "builds-security": "builds",
  preflight: "review",
};

function metadataEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== b.length) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key =>
    Object.hasOwn(b, key) && metadataEqual(a[key], b[key]));
}

export function createDraftWorkspace({
  api,
  changed,
  key = () => crypto.randomUUID(),
  now = Date.now,
  r2Enabled = false,
  uploadFetch = null,
  uploadXhr = null,
  storage = null,
  allowedR2Origins = DEFAULT_R2_ORIGINS,
  digest = (bytes) => crypto.subtle.digest("SHA-256", bytes),
}) {
  const canUploadR2 = Boolean(
    r2Enabled &&
      typeof uploadFetch === "function" &&
      typeof api?.presignR2ApkUpload === "function" &&
      typeof api?.confirmR2ApkUpload === "function",
  );
  function initialPricing() {
    return {
      tier: "standard",
      payoutWallet: "",
      savedLocally: false,
      savedAt: null,
    };
  }
  function loadStoredPricing(gameId) {
    if (!gameId || !storage || typeof storage.getItem !== "function") {
      return initialPricing();
    }
    try {
      const raw = storage.getItem(`${PRICING_STORAGE_PREFIX}${gameId}`);
      if (!raw) return initialPricing();
      const parsed = JSON.parse(raw);
      const tier = parsed?.tier === "fullService" ? "fullService" : "standard";
      const payoutWallet =
        typeof parsed?.payoutWallet === "string" ? parsed.payoutWallet.trim() : "";
      if (payoutWallet && !isValidSolanaWallet(payoutWallet)) {
        return { ...initialPricing(), tier };
      }
      return {
        tier,
        payoutWallet,
        savedLocally: Boolean(parsed?.savedLocally),
        savedAt: typeof parsed?.savedAt === "string" ? parsed.savedAt : null,
      };
    } catch {
      return initialPricing();
    }
  }
  function saveStoredPricing(gameId, pricing) {
    if (!gameId || !storage || typeof storage.setItem !== "function") return false;
    try {
      storage.setItem(
        `${PRICING_STORAGE_PREFIX}${gameId}`,
        JSON.stringify({
          tier: pricing.tier,
          payoutWallet: pricing.payoutWallet,
          savedLocally: pricing.savedLocally,
          savedAt: pricing.savedAt,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
  function initialApkUpload() {
    return {
      enabled: canUploadR2,
      phase: "idle",
      fileName: "",
      byteLength: 0,
      sha256: null,
      artifact: null,
      error: "",
      canRetryConfirm: false,
      canRetryUpload: false,
      uncertainPut: false,
      progress: { loaded: 0, total: 0, percent: 0 },
    };
  }
  let epoch = 0,
    pending = null,
    cooldown = 0,
    selectedFile = null,
    lastApiError = null,
    lastPutStatus = null,
    lastPutNetworkError = false;
  let state = {
    games: [],
    busy: false,
    saving: false,
    conflict: false,
    message: "",
    section: "overview",
    apkUpload: initialApkUpload(),
    pricing: initialPricing(),
  };
  const r2Upload = canUploadR2
    ? createR2ApkUpload({
        api: {
          async presignR2ApkUpload(args) {
            try {
              return await api.presignR2ApkUpload(args);
            } catch (error) {
              lastApiError = error;
              throw error;
            }
          },
          async confirmR2ApkUpload(artifactId) {
            try {
              return await api.confirmR2ApkUpload(artifactId);
            } catch (error) {
              lastApiError = error;
              throw error;
            }
          },
        },
        fetch: async (url, init) => {
          try {
            const response = await uploadFetch(url, init);
            if (!response?.ok) lastPutStatus = response?.status ?? null;
            return response;
          } catch (error) {
            lastPutNetworkError = true;
            throw error;
          }
        },
        xhr: uploadXhr,
        allowedOrigins: allowedR2Origins,
        enabled: true,
        now,
        digest,
      })
    : null;
  const emit = () => changed();
  function resetUpload(nextOwner = null) {
    r2Upload?.clear(nextOwner);
    selectedFile = null;
    lastApiError = null;
    lastPutStatus = null;
    lastPutNetworkError = false;
    state.apkUpload = initialApkUpload();
  }
  const owned = createOwnedGames({
    api,
    changed: emit,
    now,
    rateLimited: (at) => {
      cooldown = Math.max(cooldown, at);
    },
    invalidated: () => {
      clear();
      state.message = "Your session ended. Sign in again.";
    },
  });

  function clear() {
    owned.clear();
    r2Upload?.clear(null);
    selectedFile = null;
    lastApiError = null;
    lastPutStatus = null;
    lastPutNetworkError = false;
    epoch++;
    pending = null;
    cooldown = 0;
    state = {
      games: [],
      busy: false,
      saving: false,
      conflict: false,
      message: "",
      section: "overview",
      apkUpload: initialApkUpload(),
      pricing: initialPricing(),
    };
  }

  async function run(work) {
    if (state.busy || now() < cooldown) return;
    const captured = epoch;
    state.busy = true;
    state.message = "";
    state.writeFailure = false;
    emit();
    try {
      await work(() => {
        if (captured !== epoch) throw new Error("Session changed");
      });
    } catch (error) {
      if (captured !== epoch) return;
      if (
        error.status === 401 ||
        error.kind === "signed-out" ||
        error.kind === "session-changed"
      ) {
        clear();
        state.message = "Your session ended. Sign in again.";
        emit();
      } else {
        if (error.status === 429) {
          const value = error.retryAfter;
          const delay = /^\d+$/.test(value ?? "")
            ? Number(value) * 1000
            : Date.parse(value) - now();
          cooldown =
            Number.isFinite(delay) && delay >= 0 ? now() + delay : Infinity;
        }
        const isConflict = error.status === 409 || error.status === 412;
        state.conflict = isConflict;
        state.message = isConflict
          ? "This revision changed elsewhere. Your edits are preserved. Discard edits and reload to load the latest revision."
          : state.refreshRequired
            ? "Saved, but the latest revision could not be loaded. Retry the read before editing again."
            : pending
              ? "The result could not be confirmed. Your input is preserved. Retry the same save before making another change."
              : state.revision
                ? "Could not save or refresh this revision. Your input is preserved. Check the fields and try again."
                : "Could not load your games. Try again.";
      }
    } finally {
      if (captured === epoch) {
        state.busy = false;
        state.saving = false;
        emit();
      }
    }
  }

  async function load(gameId, revisionId, guard) {
    const [{ data: detail }, { data: options }] = await Promise.all([
      api.game(gameId),
      api.metadataOptions(),
    ]);
    guard();
    const id =
      revisionId ||
      detail.game.draftRevisionId ||
      detail.game.publishedRevisionId;
    if (!id) throw new Error("No revision");
    state.revenue = { status: "loading" };
    emit();
    const [result, history, published, revisionsResult, revenueResult] = await Promise.all([
      api.revision(gameId, id),
      api.review(gameId, id),
      detail.game.publishedRevisionId && detail.game.publishedRevisionId !== id
        ? api.revision(gameId, detail.game.publishedRevisionId)
        : null,
      typeof api.revisions === "function"
        ? api.revisions(gameId).catch(() => null)
        : null,
      typeof api.getGameRevenue === "function"
        ? api.getGameRevenue(gameId).then((result) => ({ status: "ready", data: result.data })).catch((error) => {
            if (error.status === 401 || error.kind === "session-changed" || error.kind === "signed-out") throw error;
            return { status: "error", message: error.status === 503 ? "Revenue is currently unavailable (503)." : "Could not load revenue." };
          })
        : { status: "unavailable" },
    ]);
    guard();
    if (!/^"[^"\r\n]+"$/.test(result.etag ?? ""))
      throw new Error("Missing revision validator");
    const revision = { ...result.data, review: history.data.review };
    const sameTarget =
      state.game?.id === detail.game.id && state.revision?.id === revision.id;
    const sameGame = state.game?.id === detail.game.id;
    if (!sameTarget) {
      resetUpload(`${detail.game.id}:${revision.id}`);
    }
    state = {
      ...state,
      message: "",
      conflict: false,
      game: detail.game,
      revenue: revenueResult,
      revision,
      pricing: sameGame ? state.pricing : loadStoredPricing(detail.game.id),
      savedMetadata: structuredClone(revision.metadata),
      revisions: Array.isArray(revisionsResult?.data)
        ? revisionsResult.data
        : [],
      history: history.data.decisions,
      etag: result.etag,
      options,
      artOpen: false,
      refreshRequired: false,
      published:
        published?.data ??
        (detail.game.publishedRevisionId === id ? result.data : null),
      creating: false,
    };
  }

  async function mutate(operation, guard) {
    pending ??= { ...operation, key: key() };
    const op = pending;
    if (op.type === "patch") state.saving = true;
    let result;
    try {
      result =
        op.type === "create"
          ? await api.createGame(op.body, op.key)
          : op.type === "successor"
            ? await api.createRevision(op.game, op.body, op.key)
            : await api.mutate(op.type === "submit" ? "submit" : "patch", {
                game: op.game,
                revision: op.revision,
                body: op.body,
                etag: op.etag,
                idempotencyKey: op.key,
              });
    } catch (error) {
      if (error.status && error.status !== 429 && error.status < 500) {
        pending = null;
        state.writeFailure = true;
      }
      throw error;
    }
    guard();
    pending = null;
    state.conflict = false;
    if (op.type === "create") state.createName = "";
    state.creating = false;
    state.refreshRequired = true;
    // A successful mutation is final even if the subsequent read fails.
    const gameId = op.type === "create" ? result.data.game.id : op.game;
    const revisionId =
      op.type === "create" ? result.data.revision.id : op.type === "submit" ? op.revision : result.data.id;
    state.game = { ...state.game, id: gameId };
    state.revision = op.type === "create" ? result.data.revision : op.type === "submit" ? state.revision : result.data;
    state.message = "Saved. Refreshing the authoritative revision.";
    await load(gameId, revisionId, guard);
  }

  function isUploadBusy() {
    return ["hashing", "presigning", "uploading", "confirming"].includes(
      state.apkUpload.phase,
    );
  }

  function isEditableDraft() {
    return Boolean(
      state.game &&
        state.revision &&
        state.revision.submittedAt === null &&
        state.revision.review?.state === "draft",
    );
  }

  function selectApkFile(file) {
    if (!canUploadR2 || isUploadBusy() || !state.game || !state.revision) return;
    if (!isEditableDraft()) {
      state.apkUpload = {
        ...initialApkUpload(),
        phase: "error",
        error: "Only editable draft revisions accept APK uploads.",
      };
      emit();
      return;
    }
    if (!file) {
      resetUpload(`${state.game.id}:${state.revision.id}`);
      emit();
      return;
    }
    const fileName = typeof file.name === "string" && file.name ? file.name : "build.apk";
    if (!(file instanceof Blob) || !Number.isSafeInteger(file.size) || file.size < 1) {
      resetUpload(`${state.game.id}:${state.revision.id}`);
      state.apkUpload = {
        ...initialApkUpload(),
        phase: "error",
        fileName,
        error: "Select a non-empty .apk file.",
      };
      emit();
      return;
    }
    if (file.size > MAX_APK_BYTES) {
      resetUpload(`${state.game.id}:${state.revision.id}`);
      state.apkUpload = {
        ...initialApkUpload(),
        phase: "error",
        fileName,
        byteLength: file.size,
        error: "APK file exceeds the 512 MiB maximum size limit.",
      };
      emit();
      return;
    }
    resetUpload(`${state.game.id}:${state.revision.id}`);
    selectedFile = file;
    state.apkUpload = {
      ...initialApkUpload(),
      phase: "selected",
      fileName,
      byteLength: file.size,
    };
    emit();
  }

  async function uploadApk({ retryConfirmOnly = false } = {}) {
    if (!canUploadR2) {
      state.apkUpload = {
        ...state.apkUpload,
        phase: "error",
        error: "Direct R2 APK upload is unavailable on this origin.",
      };
      emit();
      return;
    }
    if (!state.game || !state.revision || isUploadBusy()) return;
    if (!isEditableDraft()) {
      state.apkUpload = {
        ...initialApkUpload(),
        phase: "error",
        error: "Only editable draft revisions accept APK uploads.",
      };
      emit();
      return;
    }
    if (!retryConfirmOnly) {
      if (!selectedFile) {
        state.apkUpload = {
          ...state.apkUpload,
          phase: "error",
          error: "Select an .apk file before uploading.",
        };
        emit();
        return;
      }
      if (selectedFile.size > MAX_APK_BYTES) {
        state.apkUpload = {
          ...initialApkUpload(),
          phase: "error",
          fileName: state.apkUpload.fileName,
          byteLength: selectedFile.size,
          error: "APK file exceeds the 512 MiB maximum size limit.",
        };
        selectedFile = null;
        emit();
        return;
      }
    } else if (!state.apkUpload.canRetryConfirm) {
      return;
    }

    const capturedEpoch = epoch;
    const gameId = state.game.id;
    const revisionId = state.revision.id;
    const stale = () =>
      capturedEpoch !== epoch ||
      state.game?.id !== gameId ||
      state.revision?.id !== revisionId;
    let activeStep = retryConfirmOnly ? "confirming" : "hashing";
    lastApiError = null;
    lastPutStatus = null;
    lastPutNetworkError = false;

    try {
      if (!retryConfirmOnly) {
        r2Upload.clear(`${gameId}:${revisionId}`);
        activeStep = "hashing";
        state.apkUpload = {
          ...state.apkUpload,
          phase: "hashing",
          error: "",
          artifact: null,
          canRetryConfirm: false,
          canRetryUpload: false,
          uncertainPut: false,
        };
        emit();
        await r2Upload.prepare({ gameId, revisionId, file: selectedFile });
        if (stale()) return;

        activeStep = "presigning";
        state.apkUpload = { ...state.apkUpload, phase: "presigning", error: "" };
        emit();
        await r2Upload.presign();
        if (stale()) return;

        activeStep = "uploading";
        state.apkUpload = {
          ...state.apkUpload,
          phase: "uploading",
          error: "",
          progress: { loaded: 0, total: selectedFile.size, percent: 0 },
        };
        emit();
        await r2Upload.put({
          onProgress: ({ loaded, total, percent }) => {
            if (stale()) return;
            const prev = state.apkUpload.progress;
            state.apkUpload = {
              ...state.apkUpload,
              progress: { loaded, total, percent },
            };
            if (
              !prev ||
              prev.percent !== percent ||
              loaded === total
            ) {
              emit();
            }
          },
        });
        if (stale()) return;
      }

      activeStep = "confirming";
      state.apkUpload = {
        ...state.apkUpload,
        phase: "confirming",
        error: "",
        canRetryConfirm: false,
      };
      emit();
      await r2Upload.confirm();
      if (stale()) return;

      const confirmed = r2Upload.snapshot().artifact;
      selectedFile = null;
      state.apkUpload = {
        ...state.apkUpload,
        phase: "uploaded",
        artifact: confirmed,
        sha256: confirmed.sha256,
        byteLength: confirmed.byteLength,
        error: "",
        canRetryConfirm: false,
        canRetryUpload: false,
        uncertainPut: false,
      };
      emit();

      try {
        await load(gameId, revisionId, () => {
          if (stale()) throw new Error("Session changed");
        });
        if (!stale()) emit();
      } catch (refreshError) {
        if (stale()) return;
        if (
          refreshError.status === 401 ||
          refreshError.kind === "signed-out" ||
          refreshError.kind === "session-changed"
        ) {
          clear();
          state.message = "Your session ended. Sign in again.";
          emit();
        }
      }
    } catch {
      if (stale()) return;
      if (
        lastApiError?.status === 401 ||
        lastApiError?.kind === "signed-out" ||
        lastApiError?.kind === "session-changed"
      ) {
        clear();
        state.message = "Your session ended. Sign in again.";
        emit();
        return;
      }
      const serverMsg =
        typeof lastApiError?.payload?.error?.message === "string" &&
        lastApiError.payload.error.message.trim()
          ? lastApiError.payload.error.message.trim()
          : "";
      let errorText;
      let uncertainPut = false;
      if (activeStep === "hashing") {
        errorText =
          "Could not read or hash the selected APK file. Check the file and try again.";
      } else if (activeStep === "presigning") {
        if (serverMsg) errorText = serverMsg;
        else if (lastApiError?.kind === "uncertain")
          errorText = "Network error while requesting upload URL. Try again.";
        else if (lastApiError?.status)
          errorText = `Server rejected upload presign request (HTTP ${lastApiError.status}).`;
        else
          errorText =
            "Upload URL failed security validation (untrusted origin or invalid upload grant).";
      } else if (activeStep === "uploading") {
        uncertainPut =
          lastPutNetworkError ||
          r2Upload.snapshot().phase === "uploading-uncertain";
        if (uncertainPut)
          errorText =
            "Network error during direct R2 upload. Outcome is uncertain and was not retried automatically. Start a new upload attempt to retry.";
        else if (lastPutStatus)
          errorText = `R2 storage rejected the APK upload (HTTP ${lastPutStatus}). Start a new upload attempt.`;
        else
          errorText =
            "Direct R2 upload failed. Start a new upload attempt.";
      } else {
        if (serverMsg) errorText = serverMsg;
        else if (lastApiError?.kind === "uncertain")
          errorText =
            "Network error while confirming upload. Click Retry confirm to verify.";
        else if (lastApiError?.status)
          errorText = `Server rejected upload confirmation (HTTP ${lastApiError.status}).`;
        else
          errorText =
            "Upload confirmation response was invalid. Click Retry confirm to try again.";
      }
      state.apkUpload = {
        ...state.apkUpload,
        phase: "error",
        error: errorText,
        canRetryConfirm: activeStep === "confirming",
        canRetryUpload: activeStep !== "confirming" && Boolean(selectedFile),
        uncertainPut,
      };
      emit();
    }
  }

  return {
    clear,
    presentation: () => ({ pending: Boolean(pending) }),
    selectApkFile,
    uploadApk,
    capturePricing({ tier, payoutWallet } = {}) {
      if (!state.game) return;
      const nextTier = tier === "fullService" ? "fullService" : "standard";
      const nextWallet = typeof payoutWallet === "string" ? payoutWallet : "";
      const changedValues =
        nextTier !== state.pricing.tier ||
        nextWallet.trim() !== state.pricing.payoutWallet.trim();
      state.pricing = {
        ...state.pricing,
        tier: nextTier,
        payoutWallet: nextWallet,
        savedLocally: changedValues ? false : state.pricing.savedLocally,
      };
    },
    savePricing({ tier, payoutWallet } = {}) {
      if (!state.game) return false;
      const nextTier = tier === "fullService" ? "fullService" : "standard";
      const trimmedWallet =
        typeof payoutWallet === "string" ? payoutWallet.trim() : "";
      if (trimmedWallet && !isValidSolanaWallet(trimmedWallet)) {
        state.pricing = {
          ...state.pricing,
          tier: nextTier,
          storageError: "",
          payoutWallet: typeof payoutWallet === "string" ? payoutWallet : "",
          savedLocally: false,
        };
        emit();
        return false;
      }
      state.pricing = {
        tier: nextTier,
        payoutWallet: trimmedWallet,
        savedLocally: true,
        savedAt: new Date(now()).toISOString(),
      };
      if (!saveStoredPricing(state.game.id, state.pricing)) {
        state.pricing.savedLocally = false;
        state.pricing.savedAt = null;
        state.pricing.storageError = "Browser storage unavailable. Pricing was not saved.";
        emit();
        return false;
      }
      emit();
      return true;
    },
    loadOptions: () =>
      run(async (guard) => {
        const { data } = await api.metadataOptions();
        guard();
        state.options = data;
      }),
    ownedRows: () => owned.snapshot(),
    retryGame: (id) => owned.retry(id),
    capture(values) {
      if (
        state.revision?.submittedAt === null &&
        state.revision.review.state === "draft" &&
        !state.busy &&
        !pending &&
        !state.refreshRequired
      )
        state.revision = {
          ...state.revision,
          metadata: draftMetadata(values, state.revision.metadata),
        };
    },
    list: () =>
      run(async (guard) => {
        const { data } = await api.games();
        guard();
        resetUpload(null);
        state.games = data;
        state.game = null;
        state.creating = false;
        await owned.load(data);
        guard();
      }),
    open: (id, revision) => run((guard) => load(id, revision, guard)),
    create: (name) => {
      if (pending) return Promise.resolve();
      state.createName = name;
      return run((guard) => mutate({ type: "create", body: { name } }, guard));
    },
    captureName(name) {
      if (!pending && !state.busy) state.createName = name;
    },
    save: (values) => {
      if (pending) return Promise.resolve();
      return run((guard) => {
        if (state.refreshRequired) throw Error("Reload required");
        if (
          state.revision?.submittedAt !== null ||
          state.revision.review.state !== "draft"
        )
          throw Error("Readonly revision");
        state.revision = {
          ...state.revision,
          metadata: draftMetadata(values, state.revision.metadata),
        };
        return mutate(
          {
            type: "patch",
            game: state.game.id,
            revision: state.revision.id,
            etag: state.etag,
            body: { metadata: state.revision.metadata },
          },
          guard,
        );
      });
    },
    action(action) {
      if ((action === "cancel" || action === "back") && !pending && !state.busy) {
        resetUpload(null);
        state.creating = false;
        state.game = null;
        state.artOpen = false;
        state.createName = "";
        emit();
        return;
      }
      if (action === "submit") {
        if (pending || state.busy || isUploadBusy() || state.refreshRequired ||
            !metadataEqual(state.revision?.metadata, state.savedMetadata) ||
            !canSubmitR2(state.revision, state.game, state.options)) return;
        return run(guard => mutate({ type: "submit", game: state.game.id,
          revision: state.revision.id, body: { revisionId: state.revision.id },
          etag: state.etag }, guard));
      }
      if (action === "apk-upload") return uploadApk();
      if (action === "apk-retry-confirm")
        return uploadApk({ retryConfirmOnly: true });
      if (action === "artwork") {
        if (
          !state.busy &&
          !pending &&
          state.revision?.submittedAt === null &&
          state.revision.review.state === "draft"
        ) {
          state.artOpen = !state.artOpen;
          state.section = state.artOpen ? "artwork" : "listing";
          emit();
        }
        return;
      }
      if (SECTIONS.has(action)) {
        state.section = action;
        state.artOpen = false;
        emit();
        return;
      }
      if (action === "new" && !pending && !state.busy) {
        resetUpload(null);
        state.creating = true;
        state.game = null;
        emit();
        return;
      }
      if (
        action === "discard" &&
        !pending &&
        !state.busy &&
        state.savedMetadata &&
        state.revision?.submittedAt === null &&
        state.revision.review.state === "draft"
      ) {
        state.revision = {
          ...state.revision,
          metadata: structuredClone(state.savedMetadata),
        };
        state.conflict = false;
        state.message = "";
        emit();
        return;
      }
      if (
        action.startsWith("asset:") &&
        (state.artOpen || state.section === "artwork") &&
        !state.busy &&
        !pending &&
        state.revision?.submittedAt === null &&
        state.revision.review.state === "draft"
      ) {
        const asset = state.options.assets.find(
          (item) => item.id === action.slice(6),
        );
        if (asset) {
          const metadata = { ...state.revision.metadata };
          const image = { kind: "url", url: asset.url };
          if (asset.kind === "screenshot")
            metadata.screenshots = metadata.screenshots.some(
              (item) => item.url === asset.url,
            )
              ? metadata.screenshots.filter((item) => item.url !== asset.url)
              : [...metadata.screenshots, image].slice(0, 8);
          else if (["icon", "keyArt"].includes(asset.kind))
            metadata[asset.kind] = image;
          state.revision = { ...state.revision, metadata };
          emit();
        }
        return;
      }
      if (
        action === "successor" &&
        !pending &&
        !state.busy &&
        !state.game.draftRevisionId &&
        ["approved", "rejected", "changesRequested"].includes(
          state.revision.review.state,
        )
      )
        return run((guard) =>
          mutate(
            {
              type: "successor",
              game: state.game.id,
              body: { baseRevisionId: state.revision.id },
            },
            guard,
          ),
        );
      if (action.startsWith("revision:"))
        return this.open(state.game.id, action.slice(9));
      if (action === "reload" && !pending)
        return this.open(state.game.id, state.revision.id);
      if (action === "retry")
        return pending
          ? run((guard) => mutate(pending, guard))
          : state.game
            ? this.open(state.game.id, state.revision.id)
            : this.list();
    },
    render(ownerWallet = "") {
      const message = pending
        ? "An earlier write is unconfirmed. Retry that same attempt before making another change."
        : state.message;
      const notice = message
        ? `<p role="status">${escape(message)}</p>${!state.writeFailure || pending ? `<button class="gw-button" data-workspace-action="retry"${state.busy ? " disabled" : ""}>${pending ? "Retry same save" : "Retry"}</button>` : ""}${state.game && !pending ? '<button class="gw-button" data-workspace-action="reload">Discard edits and reload</button>' : ""}`
        : "";
      if (state.creating)
        return `<main id="main" tabindex="-1" class="content">${notice}<fieldset class="gw-lock"${pending ? " disabled" : ""}>${renderCreateGame({ name: state.createName ?? "", busy: state.busy })}</fieldset></main>`;
      if (state.game) {
        const dirty = !metadataEqual(
          state.revision?.metadata,
          state.savedMetadata,
        );
        const saveState = state.saving
          ? "saving"
          : dirty || Boolean(pending)
            ? "unsaved"
            : "saved";
        return renderGameWorkspace({
          game: state.game,
          revision: state.revision,
          publishedRevision: state.published,
          revisions: state.revisions,
          history: state.history,
          options: state.options,
          section: state.section,
          busy: Boolean(state.busy),
          locked: Boolean(pending || state.refreshRequired || isUploadBusy()),
          dirty,
          saveState,
          conflict: Boolean(state.conflict),
          pending: Boolean(pending),
          refreshRequired: Boolean(state.refreshRequired),
          message: state.message,
          artOpen: Boolean(state.artOpen),
          ownerWallet,
          apkUpload: state.apkUpload,
          pricing: state.pricing,
          revenue: state.revenue,
        });
      }
      return `<main id="main" class="content"><h1>My games</h1>${notice}<button class="gw-button gw-primary" data-workspace-action="new"${state.busy ? " disabled" : ""}>Create game</button>${state.busy ? '<p role="status">Loading games...</p>' : state.games.length ? `<ul>${state.games.map((game) => `<li><button class="gw-button" data-owned-game="${escape(game.id)}">${escape(game.slug)}</button></li>`).join("")}</ul>` : "<p>No games yet.</p>"}</main>`;
    },
    destination: () =>
      state.creating
        ? "/new"
        : state.game && state.revision
          ? `/game/${encodeURIComponent(state.game.id)}/${encodeURIComponent(state.revision.id)}/${ROUTE_SECTION[state.section] ?? state.section}`
          : "/dashboard",
    snapshot: () => structuredClone(state),
  };
}
