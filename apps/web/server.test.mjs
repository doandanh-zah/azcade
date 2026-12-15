import test from "node:test";
import assert from "node:assert/strict";
import { staticServer } from "./scripts/serve.mjs";
test("missing files return 404 without terminating later requests", async () => {
  const server = staticServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${base}/missing.ico`)).status, 404);
    assert.equal(
      (await fetch(`${base}/assets/store/comet-courier-icon.png`)).status,
      200,
    );
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /AZCADE for builders/);
    assert.equal((await fetch(`${base}/%ZZ`)).status, 404);
    assert.equal(
      (await fetch(`${base}/state.mjs`)).headers.get("content-type"),
      "text/javascript",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
