import test from "node:test";
import assert from "node:assert/strict";
import {
  createState,
  submitGame,
  metrics,
  parseRoute,
  examples,
} from "./state.mjs";
test("new submission retains game identity on review and return", () => {
  const state = createState(),
    next = submitGame(state, "untitled");
  assert.equal(
    next.games.find((game) => game.id === "untitled").name,
    "Untitled game",
  );
  assert.equal(
    next.games.find((game) => game.id === "untitled").status,
    "review",
  );
  assert.equal(
    next.games.find((game) => game.id === "bloom").status,
    "changes",
  );
  assert.equal(
    state.games.find((game) => game.id === "untitled").status,
    "draft",
  );
});
test("resubmission is scoped and repeat submit does not duplicate games", () => {
  const state = submitGame(createState(), "bloom"),
    repeat = submitGame(state, "bloom");
  assert.equal(state.games.length, 3);
  assert.equal(state.games[1].status, "review");
  assert.equal(state.games[0].status, "live");
  assert.equal(repeat, state);
  assert.equal(submitGame(state, "missing"), state);
});
test("dashboard metrics derive from mock games and empty state", () => {
  assert.deepEqual(metrics(createState().games), {
    live: 1,
    review: 1,
    paint: 12480,
  });
  assert.deepEqual(metrics([]), { live: 0, review: 0, paint: 0 });
});
test("hash deep links survive reload and reject unknown IDs/anchors", () => {
  assert.deepEqual(parseRoute("#/submission/bloom"), {
    page: "submission",
    id: "bloom",
  });
  assert.deepEqual(parseRoute("#/quickstart?section=published"), {
    page: "quickstart",
    anchor: "published",
  });
  assert.deepEqual(parseRoute("#/submission/<script>"), { page: "landing" });
  assert.deepEqual(parseRoute("#/quickstart?section=bad"), {
    page: "quickstart",
    anchor: "",
  });
});
test("all copied examples remain honest placeholders", () => {
  for (const value of Object.values(examples)) assert.match(value, /\[TBD/);
});

test("starting another draft preserves submitted games and reuses only drafts", async () => {
  const { newDraft } = await import("./state.mjs");
  const initial = createState();
  assert.equal(newDraft(initial).id, "untitled");
  const submitted = submitGame(initial, "untitled");
  const next = newDraft(submitted);
  assert.notEqual(next.id, "untitled");
  assert.equal(
    next.state.games.find((game) => game.id === "untitled").status,
    "review",
  );
  assert.equal(next.state.games.length, 4);
  assert.equal(newDraft(next.state).id, next.id);
  assert.deepEqual(parseRoute(`#/submission/${next.id}`, next.state.games), {
    page: "submission",
    id: next.id,
  });
});

test("publication previews preserve live pointer and reject inconsistent revision", async () => {
  const { publicationExamples, publicationState } = await import("./state.mjs");
  assert.deepEqual(publicationExamples.map(publicationState), ["approved", "publishing", "failed", "rejected", "withdrawn"]);
  for (const game of publicationExamples) {
    assert.deepEqual(parseRoute(`#/submission/${game.id}`, publicationExamples), { page: "submission", id: game.id });
    if (game.id !== "pilot-withdrawn") assert.equal(game.publishedRevisionId, "mock-prior");
    const state = { games: [game] };
    assert.equal(submitGame(state, game.id), state);
  }
  const prior = publicationExamples[0];
  assert.throws(() => publicationState({ ...prior, publication: { state: "live", revisionId: prior.revisionId } }), /not current/);
  assert.throws(() => publicationState({ ...prior, publication: { state: "failed", revisionId: "other" } }), /mismatch/);
  assert.equal(publicationExamples[4].publishedRevisionId, null);
});
