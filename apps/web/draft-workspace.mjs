import {
  draftMetadata,
  renderCreateGame,
  renderGameWorkspace,
} from "./game-workspace.mjs";
import { createOwnedGames } from "./owned-games.mjs";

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
  if (!a || !b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createDraftWorkspace({
  api,
  changed,
  key = () => crypto.randomUUID(),
  now = Date.now,
}) {
  let epoch = 0,
    pending = null,
    cooldown = 0;
  let state = {
    games: [],
    busy: false,
    saving: false,
    conflict: false,
    message: "",
    section: "overview",
  };
  const emit = () => changed();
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
    const [result, history, published, revisionsResult] = await Promise.all([
      api.revision(gameId, id),
      api.review(gameId, id),
      detail.game.publishedRevisionId && detail.game.publishedRevisionId !== id
        ? api.revision(gameId, detail.game.publishedRevisionId)
        : null,
      typeof api.revisions === "function"
        ? api.revisions(gameId).catch(() => null)
        : null,
    ]);
    guard();
    if (!/^"[^"\r\n]+"$/.test(result.etag ?? ""))
      throw new Error("Missing revision validator");
    const revision = { ...result.data, review: history.data.review };
    state = {
      ...state,
      message: "",
      conflict: false,
      game: detail.game,
      revision,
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
            : await api.mutate("patch", {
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
      op.type === "create" ? result.data.revision.id : result.data.id;
    state.game = { ...state.game, id: gameId };
    state.revision = op.type === "create" ? result.data.revision : result.data;
    state.message = "Saved. Refreshing the authoritative revision.";
    await load(gameId, revisionId, guard);
  }

  return {
    clear,
    presentation: () => ({ pending: Boolean(pending) }),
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
        state.creating = false;
        state.game = null;
        state.artOpen = false;
        state.createName = "";
        emit();
        return;
      }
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
          locked: Boolean(pending || state.refreshRequired),
          dirty,
          saveState,
          conflict: Boolean(state.conflict),
          pending: Boolean(pending),
          refreshRequired: Boolean(state.refreshRequired),
          message: state.message,
          artOpen: Boolean(state.artOpen),
          ownerWallet,
        });
      }
      return `<main id="main" class="content"><h1>My games</h1>${notice}<button class="gw-button gw-primary" data-workspace-action="new"${state.busy ? " disabled" : ""}>Create game</button>${state.busy ? '<p role="status">Loading games...</p>' : state.games.length ? `<ul>${state.games.map((game) => `<li><button class="gw-button" data-owned-game="${escape(game.id)}">${escape(game.slug)}</button></li>`).join("")}</ul>` : "<p>No games yet.</p>"}</main>`;
    },
    destination: () =>
      state.creating
        ? "#/new"
        : state.game && state.revision
          ? `#/game/${encodeURIComponent(state.game.id)}/${encodeURIComponent(state.revision.id)}/${ROUTE_SECTION[state.section] ?? state.section}`
          : "#/dashboard",
    snapshot: () => structuredClone(state),
  };
}
