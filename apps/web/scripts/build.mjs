import { cp, mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import * as esbuild from "esbuild";
export const root = fileURLToPath(new URL("..", import.meta.url));
const tokens = JSON.parse(
  await readFile(resolve(root, "../../docs/design/tokens.json"), "utf8"),
);
export function flatten(value, prefix = [], result = {}) {
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith("$")) continue;
    const path = [...prefix, key];
    if (child.$type) result[path.join("-")] = child;
    else flatten(child, path, result);
  }
  return result;
}
const flat = flatten(tokens);
function literal(value) {
  if (typeof value === "string" && value.startsWith("{")) {
    const path = value.slice(1, -1).replaceAll(".", "-");
    if (!flat[path]) throw new Error(`Missing token ${path}`);
    return literal(flat[path].$value);
  }
  return value;
}
const vars = [],
  styles = [];
for (const [name, token] of Object.entries(flat)) {
  const value = literal(token.$value);
  if (token.$type === "fontFamily") vars.push(`--${name}:${JSON.stringify(value)}`);
  if (token.$type === "color") vars.push(`--${name}:${value}`);
  if (token.$type === "dimension") vars.push(`--${name}:${value}px`);
  if (token.$type === "typography") {
    const family = literal(value.fontFamily),
      weight = literal(value.fontWeight);
    vars.push(
      `--${name}-family:"${family}"`,
      `--${name}-weight:${weight}`,
      `--${name}-size:${value.fontSize}px`,
      `--${name}-line:${value.lineHeight}px`,
    );
    const tracking = Number.parseFloat(value.letterSpacing) / 100;
    styles.push(
      `.t-${name}{font-family:"${family}",sans-serif;font-weight:${weight};font-size:${value.fontSize}px;line-height:${value.lineHeight}px;letter-spacing:${tracking}em}`,
    );
  }
}
const fonts = [
  ["BeVietnamPro-Regular", "Be Vietnam Pro", 400],
  ["BeVietnamPro-Medium", "Be Vietnam Pro", 500],
  ["BeVietnamPro-SemiBold", "Be Vietnam Pro", 600],
  ["BeVietnamPro-Bold", "Be Vietnam Pro", 700],
  ["Unbounded-Bold", "Unbounded", 700],
  ["Unbounded-Black", "Unbounded", 900],
  ["JetBrainsMono-Medium", "JetBrains Mono", 500],
  ["JetBrainsMono-Bold", "JetBrains Mono", 700],
];
const faces = fonts.map(
  ([file, family, weight]) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;font-display:swap;src:url("/assets/fonts/${file}.ttf") format("truetype")}`,
);
await rm(resolve(root, "dist"), { recursive: true, force: true });
await mkdir(resolve(root, "dist/assets/store"), { recursive: true });
for (const file of ["_headers", "vercel.json", "qr.mjs", "public-pages.mjs", "public.css", "studio.mjs", "studio.css", "workspace.css", "admin-client.mjs", "admin-console.mjs", "admin.css", "owned-games.mjs", "apk-upload.mjs", "draft-workspace.mjs", "game-workspace.mjs", "game-workspace-views.mjs", "index.html", "styles.css", "app.mjs", "state.mjs", "builder-client.mjs", "builder-wallet.mjs"])
  await cp(resolve(root, file), resolve(root, "dist", file));
await cp(
  resolve(root, "../mobile/assets/fonts"),
  resolve(root, "dist/assets/fonts"),
  { recursive: true },
);
for (const [file, fallback] of [
  ["ember-run-keyArt.png", "assets/clean-studio/fe12500a401d3fee.png"],
  ["comet-courier-keyArt.png", "assets/clean-studio/c43b0ca823c51c68.png"],
  ["tide-tiles-keyArt.png", "assets/clean-studio/5bc9c958002daba8.png"],
  ["comet-courier-icon.png", "assets/clean-studio/74e94e4ee4f2cf79.png"],
  ["block-bloom-icon.png", "assets/clean-studio/3e7d9e400ea76d01.png"],
]) {
  await cp(
    resolve(root, fallback),
    resolve(root, "dist/assets/store", file),
  );
}
const tokensCss = [...faces, `:root{${vars.join(";")}}`, ...styles].join("\n");
await writeFile(resolve(root, "dist/tokens.css"), tokensCss);
const cssParts = [tokensCss];
for (const file of ["styles.css", "public.css", "studio.css", "workspace.css", "admin.css"]) {
  cssParts.push(await readFile(resolve(root, file), "utf8"));
}
await writeFile(resolve(root, "dist/bundle.css"), cssParts.join("\n"));
await writeFile(
  resolve(root, "dist/icons.mjs"),
  stripTypeScriptTypes(
    await readFile(
      resolve(root, "../mobile/components/ui/icon-paths.ts"),
      "utf8",
    ),
  ),
);
await esbuild.build({
  entryPoints: [resolve(root, "privy-browser-entry.mjs")],
  bundle: true,
  format: "esm",
  platform: "browser",
  minify: true,
  outfile: resolve(root, "dist/privy-auth.mjs"),
  plugins: [
    {
      name: "viem-optional-peer-stub",
      setup(build) {
        build.onResolve({ filter: /^viem(\/.*)?$/ }, (args) => ({
          path: args.path,
          namespace: "viem-stub",
        }));
        build.onLoad({ filter: /.*/, namespace: "viem-stub" }, () => ({
          contents: [
            "const unsupported = () => { throw new Error('viem is not bundled for Privy auth'); };",
            "export const concat = unsupported;",
            "export const createPublicClient = unsupported;",
            "export const decodeAbiParameters = unsupported;",
            "export const decodeFunctionResult = unsupported;",
            "export const encodeFunctionData = unsupported;",
            "export const erc20Abi = [];",
            "export const formatEther = unsupported;",
            "export const formatUnits = unsupported;",
            "export const getAddress = (value) => value;",
            "export const hexToBigInt = unsupported;",
            "export const http = unsupported;",
            "export const isAddress = () => false;",
            "export const isHex = () => false;",
            "export const maxUint256 = 0n;",
            "export const stringToHex = unsupported;",
            "export const tempo = {};",
            "export const tempoModerato = {};",
            "export const toHex = unsupported;",
            "export const trim = unsupported;",
            "export const zeroAddress = '0x0000000000000000000000000000000000000000';",
          ].join("\n"),
          loader: "js",
        }));
      },
    },
  ],
});
console.log(
  "Built static site with local fonts, licenses, Privy auth bundle and mock art in apps/web/dist",
);

await cp(resolve(root,"assets/brand"),resolve(root,"dist/assets/brand"),{recursive:true});
await cp(resolve(root,"assets/clean-studio"),resolve(root,"dist/assets/clean-studio"),{recursive:true});
await cp(resolve(root,"assets/admin"),resolve(root,"dist/assets/admin"),{recursive:true});

// Ship web derivatives only for the bundled public/admin artwork literals.
// Owner-approved artwork URLs arrive through the API and are never rewritten.
const optimizedArt = await readdir(resolve(root, "assets/optimized"));
for (const group of ["clean-studio", "admin"]) {
  const originals = new Set(await readdir(resolve(root, "assets", group)));
  for (const file of optimizedArt) {
    if (!originals.has(file.replace(/\.webp$/, ".png"))) continue;
    await cp(resolve(root, "assets/optimized", file), resolve(root, "dist/assets", group, file));
  }
}
for (const module of ["public-pages.mjs", "admin-console.mjs"]) {
  const path = resolve(root, "dist", module);
  const source = await readFile(path, "utf8");
  const names = new Map(optimizedArt.map(file => [file.replace(/\.webp$/, ".png"), file]));
  await writeFile(path, source.replace(/(['"])([a-f0-9]+\.png)\1/g,
    (literal, quote, name) => names.has(name) ? quote + names.get(name) + quote : literal));
}
