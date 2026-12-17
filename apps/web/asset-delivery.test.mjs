import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { renderPublic as sourcePublic } from "./public-pages.mjs";
import { renderPublic as builtPublic } from "./dist/public-pages.mjs";
import { renderAdminConsole as sourceAdmin, adminPages } from "./admin-console.mjs";
import { renderAdminConsole as builtAdmin } from "./dist/admin-console.mjs";

async function verifyArtworkOnly(original, built) {
  assert.equal(built.replace(/([a-f0-9]+)\.webp/g, "$1.png"), original);
  for (const [, path] of built.matchAll(/src="(assets\/[^" ]+\.webp)"/g)) {
    const file = new URL(`./dist/${path}`, import.meta.url);
    const bytes = await readFile(file);
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    const png = new URL(`./dist/${path.replace(/\.webp$/, ".png")}`, import.meta.url);
    assert.ok(bytes.length < (await stat(png)).size / 2, path);
  }
}

test("built public pages retain identical markup with smaller bundled artwork", async () => {
  for (const page of ["home", "catalog", "guide", "tools", "reference"])
    await verifyArtworkOnly(sourcePublic(page), builtPublic(page));
});

test("built admin previews retain all context and actions with smaller artwork", async () => {
  for (const page of [...Object.keys(adminPages), "inspect/tide", "publications/bloom", "withdraw/comet"])
    await verifyArtworkOnly(sourceAdmin(page), builtAdmin(page));
});

test("static host delivers WebP bytes with an image MIME type", async () => {
  const { staticServer } = await import("./scripts/serve.mjs");
  const server = staticServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const path = "assets/clean-studio/c43b0ca823c51c68.webp";
    const response = await fetch(`http://127.0.0.1:${server.address().port}/${path}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),
      await readFile(new URL(`./dist/${path}`, import.meta.url)));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
