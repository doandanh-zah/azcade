export const initialGames = [
  {
    id: "comet",
    name: "Comet Courier",
    status: "live",
    paint: 8920,
    updated: "2 days ago",
    icon: "comet-courier-icon.png",
  },
  {
    id: "bloom",
    name: "Block Bloom",
    status: "changes",
    paint: 3560,
    updated: "Today",
    icon: "block-bloom-icon.png",
  },
  {
    id: "untitled",
    name: "Untitled game",
    status: "draft",
    paint: 0,
    updated: "5 days ago",
    icon: null,
  },
];
export const statusLabels = {
  live: "Live",
  changes: "Changes needed",
  draft: "Draft",
  review: "In review",
};
export const previewStates = [
  "normal",
  "empty",
  "loading",
  "error",
  "signed-out",
];
export function createState() {
  return {
    signedIn: false,
    games: initialGames.map((game) => ({ ...game })),
    preview: "normal",
  };
}
export function submitGame(state, id) {
  const game = state.games.find((item) => item.id === id);
  if (!game || !["draft", "changes"].includes(game.status)) return state;
  return {
    ...state,
    games: state.games.map((item) =>
      item.id === id ? { ...item, status: "review", updated: "Today" } : item,
    ),
  };
}
export function metrics(games) {
  return {
    live: games.filter((game) => game.status === "live").length,
    review: games.filter((game) => ["review", "changes"].includes(game.status))
      .length,
    paint: games.reduce((total, game) => total + game.paint, 0),
  };
}
export function parseRoute(hash = "/", games = initialGames) {
  const [path, anchor] = String(hash ?? "/")
    .replace(/^#/, "")
    .replace(/^\/+/, "")
    .split("?section=");
  const parts = path.split("/");
  if (parts[0] === "quickstart")
    return {
      page: "quickstart",
      anchor: ["pick", "rounds", "sandbox", "submit", "published"].includes(
        anchor,
      )
        ? anchor
        : "",
    };
  if (parts[0] === "submission" && games.some((game) => game.id === parts[1]))
    return { page: "submission", id: parts[1] };
  if (parts[0] === "dashboard") return { page: "dashboard" };
  return { page: "landing" };
}
export const examples = {
  skill: "[TBD: skill install command]",
  mcp: '{ "mcpServers": { "azcade": "[TBD]" } }',
  unity: "[TBD: Unity package id]\n\n// [TBD: sample follows the SDK API]",
  round: "// [TBD: sample from sdk/unity once its API is set]",
  sandbox: "[TBD: sandbox command]",
};

export function newDraft(state) {
  const existing = state.games.find((game) => game.status === "draft");
  if (existing)
    return { state: { ...state, preview: "normal" }, id: existing.id };
  const draft = {
    id: `draft-${state.games.length + 1}`,
    name: "Untitled game",
    status: "draft",
    paint: 0,
    updated: "Today",
    icon: null,
  };
  return {
    state: { ...state, preview: "normal", games: [...state.games, draft] },
    id: draft.id,
  };
}

// MOCK fixtures, separate from the legacy four-state demo and its metrics.
export const publicationExamples = [
  ["approved", "approved", null],
  ["publishing", "approved", "publishing"],
  ["failed", "approved", "failed"],
  ["rejected", "rejected", null],
  ["withdrawn", "approved", "withdrawn"],
].map(([id, review, publication]) => ({
  id: `pilot-${id}`, name: "Block Bloom", icon: "block-bloom-icon.png",
  revisionId: `mock-${id}`, review: { state: review },
  publication: publication ? { state: publication, revisionId: `mock-${id}` } : null,
  publishedRevisionId: id === "withdrawn" ? null : "mock-prior",
}));
export function publicationState(game) {
  const review = game.review?.state, publication = game.publication;
  if (review === "rejected" && !publication) return "rejected";
  if (review !== "approved") throw new Error("Unsupported mock review state");
  if (!publication) return "approved";
  if (publication.revisionId !== game.revisionId) throw new Error("Revision mismatch");
  if (["publishing", "failed", "withdrawn"].includes(publication.state)) return publication.state;
  if (publication.state === "live" && game.publishedRevisionId === game.revisionId) return "live";
  throw new Error("Publication is not current");
}
export const publicationLabels = {
  approved: "Approved awaiting publication", publishing: "Publishing",
  failed: "Publication failed", rejected: "Rejected", withdrawn: "Withdrawn",
};
export const publicationMessages = {
  approved: "Approved. Waiting for an authorized publisher to validate the destination and publish this revision.",
  publishing: "Approved. Publication is pending. Recover the same publication operation before retrying; do not create a second attempt while confirmation is uncertain.",
  failed: "Approved. Publication did not complete. MOCK failure: destination validation failed. An authorized publisher may retry after fixing the cause.",
  rejected: "Rejected. MOCK reason: required artifact or listing checks did not pass. Create a new revision to address feedback; this rejected snapshot remains unchanged.",
  withdrawn: "Withdrawn. This revision is no longer in the active catalog. New download resolutions stop; previously issued signed URLs may remain valid until expiry.",
};
