// Owner-scoped presentation reads; never writes or retries implicitly.
export function createOwnedGames({
  api,
  changed,
  invalidated,
  rateLimited = () => {},
  concurrency = 3,
  now = Date.now,
}) {
  let generation = 0,
    retryAt = 0;
  let rows = [];
  let active = 0;
  const waiting = [];
  const emit = () => changed();
  function clear() {
    generation++;
    rows = [];
    retryAt = 0;
  }
  async function hydrateNow(row, captured) {
    if (now() < retryAt) {
      row.state = "error";
      emit();
      return;
    }
    try {
      const { data: detail } = await api.game(row.game.id);
      if (captured !== generation) return;
      const id = detail.game.draftRevisionId || detail.game.publishedRevisionId;
      const liveId = detail.game.publishedRevisionId;
      const [current, live] = await Promise.all([
        id ? api.revision(row.game.id, id) : null,
        liveId && liveId !== id ? api.revision(row.game.id, liveId) : null,
      ]);
      if (captured !== generation) return;
      row.game = detail.game;
      row.revision = current?.data ?? null;
      row.published = live?.data ?? (liveId === id ? current?.data : null);
      row.state = "loaded";
    } catch (error) {
      if (captured !== generation) return;
      if (
        error.status === 401 ||
        ["signed-out", "session-changed"].includes(error.kind)
      ) {
        clear();
        invalidated(error);
        emit();
        return;
      }
      if (error.status === 429) {
        const delay = /^\d+$/.test(error.retryAfter ?? "")
          ? Number(error.retryAfter) * 1000
          : Date.parse(error.retryAfter) - now();
        retryAt =
          Number.isFinite(delay) && delay >= 0 ? now() + delay : Infinity;
      }
      if (error.status === 429) rateLimited(retryAt);
      row.state = "error";
    }
    if (captured === generation) emit();
  }
  async function hydrate(row, captured) {
    if (active >= concurrency)
      await new Promise((resolve) => waiting.push(resolve));
    else active++;
    try {
      if (captured === generation) await hydrateNow(row, captured);
    } finally {
      if (waiting.length) waiting.shift()();
      else active--;
    }
  }
  return {
    clear,
    async load(games) {
      const captured = ++generation;
      rows = games.map((game) => ({
        game,
        state: "loading",
        revision: null,
        published: null,
      }));
      emit();
      const queue = [...rows];
      await Promise.all(
        Array.from(
          { length: Math.min(concurrency, queue.length) },
          async () => {
            while (queue.length && captured === generation)
              await hydrate(queue.shift(), captured);
          },
        ),
      );
    },
    async retry(id) {
      const row = rows.find((item) => item.game.id === id);
      if (!row || row.state !== "error" || now() < retryAt) return;
      row.state = "loading";
      emit();
      await hydrate(row, generation);
    },
    snapshot: () => structuredClone(rows),
  };
}
