import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { renderPublic as sourcePublic } from "./public-pages.mjs";
import { renderPublic as builtPublic } from "./dist/public-pages.mjs";
import { studioHeader as builtStudioHeader, studioLogin as builtStudioLogin } from "./dist/studio.mjs";
import { renderAdminConsole as sourceAdmin, adminPages } from "./admin-console.mjs";
import { renderAdminConsole as builtAdmin } from "./dist/admin-console.mjs";

async function verifyArtworkOnly(original, built) {
  assert.equal(built.replace(/([a-f0-9]+)\.webp/g, "$1.png"), original);
  for (const [, path] of built.matchAll(/src="(\/assets\/[^" ]+\.webp)"/g)) {
    const file = new URL(`./dist${path}`, import.meta.url);
    const bytes = await readFile(file);
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    if (!path.startsWith("/assets/brand/")) {
      const png = new URL(`./dist${path.replace(/\.webp$/, ".png")}`, import.meta.url);
      assert.ok(bytes.length < (await stat(png)).size / 2, path);
    }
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

test("dist/index.html wires single bundle.css, root-absolute assets, and Cloudflare Pages _headers/SPA rules", async () => {
  const html = await readFile(new URL("./dist/index.html", import.meta.url), "utf8");
  for (const href of [
    "/assets/brand/favicon-32.png",
    "/assets/brand/favicon-192.png",
    "/assets/brand/apple-touch-icon.png",
    "/bundle.css",
  ]) {
    assert.ok(html.includes(`href="${href}"`), `missing root-absolute link: ${href}`);
  }
  const stylesheets = [...html.matchAll(/<link\s+rel="stylesheet"[^>]*>/g)];
  assert.equal(stylesheets.length, 1, "index.html must load only one stylesheet (/bundle.css)");
  assert.ok(html.includes('src="/app.mjs"'), "index.html must load /app.mjs with root-absolute path");

  const bundleCss = await readFile(new URL("./dist/bundle.css", import.meta.url), "utf8");
  assert.match(bundleCss, /url\("\/assets\/fonts\/BeVietnamPro-Regular\.ttf"\)/);
  assert.doesNotMatch(bundleCss, /url\("assets\/fonts\//);

  const sourceHeaders = await readFile(new URL("./_headers", import.meta.url), "utf8");
  const distHeaders = await readFile(new URL("./dist/_headers", import.meta.url), "utf8");
  assert.equal(distHeaders, sourceHeaders, "dist/_headers must match apps/web/_headers");
  assert.match(distHeaders, /^\/assets\/\*\r?\n\s+Cache-Control:\s*public, max-age=31536000, immutable$/m);
  assert.match(distHeaders, /^\/\*\.mjs\r?\n\s+Cache-Control:\s*public, max-age=300, stale-while-revalidate=86400$/m);
  assert.match(distHeaders, /^\/bundle\.css\r?\n\s+Cache-Control:\s*public, max-age=300, stale-while-revalidate=86400$/m);
  await assert.rejects(
    stat(new URL("./dist/404.html", import.meta.url)),
    { code: "ENOENT" },
    "dist/404.html must not exist so Cloudflare Pages automatic SPA fallback serves index.html on clean /URL routes",
  );
  await assert.rejects(
    stat(new URL("./dist/vercel.json", import.meta.url)),
    { code: "ENOENT" },
    "dist/vercel.json must not exist after migrating hosting to Cloudflare Pages",
  );

  for (const file of [
    "assets/brand/azcade-logo.webp",
    "assets/brand/favicon-32.png",
    "assets/brand/favicon-192.png",
    "assets/brand/apple-touch-icon.png",
  ]) {
    const info = await stat(new URL(`./dist/${file}`, import.meta.url));
    assert.ok(info.size > 0, `empty brand asset: ${file}`);
  }
  const logoBytes = await readFile(new URL("./dist/assets/brand/azcade-logo.webp", import.meta.url));
  assert.equal(logoBytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(logoBytes.toString("ascii", 8, 12), "WEBP");
});

test("rendered Public, Studio, and Admin headers include the official brand logo with root-absolute paths", () => {
  assert.match(builtPublic("home"), /src="\/assets\/brand\/azcade-logo\.webp"[^>]*decoding="async"[^>]*>AZCADE/);
  assert.match(builtStudioHeader(), /src="\/assets\/brand\/azcade-logo\.webp"[^>]*decoding="async"[^>]*>AZCADE/);
  assert.match(builtStudioLogin(), /src="\/assets\/brand\/azcade-logo\.webp"/);
  assert.match(builtAdmin("login"), /src="\/assets\/brand\/azcade-logo\.webp"[^>]*decoding="async"[^>]*>AZCADE/);
  assert.match(builtAdmin("control"), /src="\/assets\/brand\/azcade-logo\.webp"[^>]*decoding="async"[^>]*>AZCADE/);
});

test("static host delivers WebP bytes with an image MIME type", async () => {
  const { staticServer } = await import("./scripts/serve.mjs");
  const server = staticServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    for (const path of [
      "assets/clean-studio/c43b0ca823c51c68.webp",
      "assets/brand/azcade-logo.webp",
    ]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/${path}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "image/webp");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),
        await readFile(new URL(`./dist/${path}`, import.meta.url)));
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
