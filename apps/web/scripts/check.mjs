import { readFile, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const root = fileURLToPath(new URL("..", import.meta.url));
const tokenCheck = spawnSync(process.execPath, [resolve(root, "../../docs/design/check-tokens.mjs")], {stdio:"inherit"});
if (tokenCheck.status) process.exit(tokenCheck.status);
// Unversioned module graphs must revalidate together after a deployment.
const builtHeaders = await readFile(resolve(root, "dist/_headers"), "utf8");
const headerBlocks = new Map(builtHeaders.trim().split(/\n\s*\n/).map(block => {
  const [path, ...lines] = block.split("\n");
  return [path.trim(), lines.join("\n")];
}));
for (const path of ["/*.mjs", "/bundle.css"]) {
  const policy = headerBlocks.get(path)?.match(/Cache-Control:\s*([^\n]+)/i)?.[1];
  const directives = policy?.toLowerCase().split(",").map(value => value.trim());
  if (!directives?.includes("no-cache") || !directives.includes("must-revalidate") ||
      directives.some(value => /^(?:max-age|s-maxage|stale-while-revalidate|stale-if-error|immutable)(?:=|$)/.test(value))) {
    throw new Error(`Unsafe cache policy for unversioned ${path}`);
  }
}
for (const file of [
  "qr.mjs",
  "public-pages.mjs", "apk-upload.mjs", "draft-workspace.mjs", "game-workspace.mjs", "game-workspace-views.mjs",
  "studio.mjs",
  "admin-client.mjs",
  "admin-console.mjs",
  "owned-games.mjs",
  "app.mjs",
  "state.mjs",
  "builder-client.mjs",
  "builder-wallet.mjs",
  "dist/privy-auth.mjs",
  "scripts/build.mjs",
  "scripts/serve.mjs",
  "scripts/check.mjs",
]) {
  const result = spawnSync(process.execPath, ["--check", resolve(root, file)], {
    stdio: "inherit",
  });
  if (result.status) process.exit(result.status);
}
const css = await readFile(resolve(root, "styles.css"), "utf8") + await readFile(resolve(root, "public.css"), "utf8") + await readFile(resolve(root, "studio.css"), "utf8") + await readFile(resolve(root, "workspace.css"), "utf8") + await readFile(resolve(root, "admin.css"), "utf8");
const tokenCSS = await readFile(resolve(root, "dist/tokens.css"), "utf8");
for (const match of css.matchAll(/var\((--[\w-]+)\)/g))
  if (!tokenCSS.includes(`${match[1]}:`))
    throw new Error(`Unknown token ${match[1]}`);
if (/#[0-9a-f]{3,8}\b/i.test(css)) throw new Error("Use color tokens");
for (const file of ["index.html", "app.mjs", "styles.css", "qr.mjs", "public-pages.mjs", "public.css", "studio.mjs", "workspace.css", "apk-upload.mjs", "game-workspace.mjs", "game-workspace-views.mjs", "draft-workspace.mjs", "admin-client.mjs", "admin-console.mjs", "admin.css", "owned-games.mjs", "studio.css", "state.mjs", "privy-browser-entry.jsx"]) {
  if (/[\u2013\u2014]/.test(await readFile(resolve(root, file), "utf8")))
    throw new Error(`Long dash in ${file}`);
}
for (const file of [
  "assets/brand/azcade-logo.webp",
  "assets/brand/favicon-32.png",
  "assets/brand/favicon-192.png",
  "assets/brand/apple-touch-icon.png",
  "assets/fonts/OFL-Unbounded.txt",
  "assets/fonts/OFL-BeVietnamPro.txt",
  "assets/fonts/OFL-JetBrainsMono.txt",
  "assets/store/comet-courier-keyArt.png",
  "assets/store/block-bloom-icon.png",
  "assets/admin/5502b1f39635e81d.png",
  "bundle.css",
  "_headers",
  "qr.mjs",
  "admin-client.mjs",
  "admin-console.mjs",
  "admin.css",
  "workspace.css",
  "apk-upload.mjs",
  "game-workspace-views.mjs",
  "icons.mjs",
  "privy-auth.mjs",
])
  await access(resolve(root, "dist", file));
const result = spawnSync(
  process.execPath,
  ["--test", resolve(root,"studio.test.mjs"), resolve(root,"admin-client.test.mjs"), resolve(root,"admin-console.test.mjs"), resolve(root,"owned-games.test.mjs"), resolve(root,"public-pages.test.mjs"), resolve(root, "apk-upload.test.mjs"), resolve(root, "draft-workspace.test.mjs"), resolve(root, "game-workspace.test.mjs"), resolve(root, "state.test.mjs"), resolve(root, "server.test.mjs"), resolve(root, "builder-client.test.mjs"), resolve(root, "builder-wallet.test.mjs"), resolve(root, "app-auth.test.mjs")],
  { stdio: "inherit" },
);
if (result.status) process.exit(result.status);
console.log(
  "Syntax, token references, local assets, licenses and state tests passed",
);
