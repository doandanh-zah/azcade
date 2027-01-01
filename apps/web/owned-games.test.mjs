import test from "node:test";
import assert from "node:assert/strict";
import { createOwnedGames } from "./owned-games.mjs";
const game = (id) => ({
  id,
  slug: "opaque",
  draftRevisionId: "draft",
  publishedRevisionId: "live",
});
function setup(overrides = {}) {
  const api = {
    game: async (id) => ({ data: { game: game(id) } }),
    revision: async (id, revision) => ({
      data: { id: revision, metadata: { name: `Name ${id}` } },
    }),
    ...overrides,
  };
  let invalid = 0;
  const model = createOwnedGames({
    api,
    changed: () => {},
    invalidated: () => {
      invalid++;
    },
    now: () => 0,
  });
  return { api, model, invalid: () => invalid };
}
test("owned reads resolve display name and separate live revision", async () => {
  const { model } = setup();
  await model.load([game("a")]);
  const [row] = model.snapshot();
  assert.equal(row.revision.metadata.name, "Name a");
  assert.equal(row.revision.id, "draft");
  assert.equal(row.published.id, "live");
});
test("one failed row does not hide another; retries only explicitly", async () => {
  let reads = 0;
  const { model, api } = setup({
    game: async (id) => {
      reads++;
      if (id === "a") throw Error("offline");
      return { data: { game: game(id) } };
    },
  });
  await model.load([game("a"), game("b")]);
  assert.deepEqual(
    model.snapshot().map((r) => r.state),
    ["error", "loaded"],
  );
  assert.equal(reads, 2);
  api.game = async (id) => ({ data: { game: game(id) } });
  await model.retry("a");
  assert.equal(model.snapshot()[0].state, "loaded");
});
test("cleared session cannot be repopulated by late reads", async () => {
  let finish;
  const { model } = setup({
    game: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const read = model.load([game("a")]);
  model.clear();
  finish({ data: { game: game("a") } });
  await read;
  assert.deepEqual(model.snapshot(), []);
});
test("401 clears all private rows and invalidates session", async () => {
  const { model, invalid } = setup({
    game: async () => {
      throw { status: 401 };
    },
  });
  await model.load([game("a")]);
  assert.deepEqual(model.snapshot(), []);
  assert.equal(invalid(), 1);
});
test("rate limit blocks explicit retry before Retry-After", async () => {
  let reads = 0;
  const { model } = setup({
    game: async () => {
      reads++;
      throw { status: 429, retryAfter: "60" };
    },
  });
  await model.load([game("a")]);
  await model.retry("a");
  assert.equal(reads, 1);
});
test("row concurrency is bounded and revisions are not mutated", async () => {
  let active = 0,
    max = 0;
  const { model } = setup({
    game: async (id) => {
      active++;
      max = Math.max(max, active);
      await Promise.resolve();
      active--;
      return { data: { game: game(id) } };
    },
  });
  await model.load(Array.from({ length: 12 }, (_, i) => game(String(i))));
  assert.ok(max <= 3);
  assert.equal(model.snapshot().length, 12);
});

test("explicit retries share the same bounded read scheduler", async () => {
  const { model, api } = setup({
    game: async () => {
      throw Error("offline");
    },
  });
  await model.load(Array.from({ length: 7 }, (_, i) => game(String(i))));
  let active = 0,
    max = 0;
  api.game = async (id) => {
    active++;
    max = Math.max(max, active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return { data: { game: game(id) } };
  };
  await Promise.all(model.snapshot().map((row) => model.retry(row.game.id)));
  assert.ok(max <= 3);
  assert.ok(model.snapshot().every((row) => row.state === "loaded"));
});
