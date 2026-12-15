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
export function parseRoute(hash, games = initialGames) {
  const [path, anchor] = hash.replace(/^#\/?/, "").split("?section=");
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
