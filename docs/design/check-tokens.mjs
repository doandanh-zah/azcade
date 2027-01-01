#!/usr/bin/env node
// Checks docs/design/tokens.json. Node standard modules only, no dependencies.
//
// 1. The file parses as JSON and has the five original mirror groups and a separate web handoff namespace.
// 2. Every token has an allowed $type and a $value; colors are #RRGGBB or #RRGGBBAA; every {alias}
//    resolves, including the aliases inside typography and effect values.
// 3. The Figma mirror holds: the number of color and dimension tokens and text styles, and a checksum
//    over their names and values, match $extensions.azcade.figma (the same checksum the Figma export
//    snippet in docs/design/README.md prints). Separate Lean paths are checked against their source record.
// 4. Every pair in PAIRS meets its WCAG 2.x contrast minimum. Translucent colors are composited over
//    the layers under them first.
// 5. Every palette color without $extensions.azcade.outline is at least 3:1 on the empty canvas and
//    on the surface, and the swatch edge is at least 3:1 on both.
//
// Usage: node docs/design/check-tokens.mjs [--report]
import { readFileSync } from "node:fs";

const TOKENS = new URL("./tokens.json", import.meta.url);
const LEAN_SOURCE = JSON.parse(readFileSync(new URL("./mobile-lean-source.json", import.meta.url), "utf8"));
const LEAN_PATHS = new Set([...Object.keys(LEAN_SOURCE.colors), ...Object.keys(LEAN_SOURCE.geometry)]);
const GROUPS = ["color", "effect", "radius", "spacing", "type", "web"];
const TYPES = new Set(["color", "dimension", "effect", "fontFamily", "fontWeight", "typography"]);
const HEX = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/;
const GAMES = ["cometCourier", "blockBloom", "orbitHop", "emberRun", "tideTiles", "runeRunner"];
const CATEGORIES = ["gameFi", "action", "racing", "casual", "sports", "puzzle", "adventure", "strategy", "multiplayer", "card", "board", "retro"];

// [label, foreground, background, minimum]. A background is one token or a list painted bottom to top.
// 4.5 = AA text, 3.0 = AA non-text (icons, glyphs, control edges).
const SURFACES = ["color.base.bg", "color.surface.default", "color.surface.raised", "color.surface.elevated", "color.surface.overlay"];
const PAIRS = [
  ["Lobby featured caption", "color.mobileLobby.ink", "color.mobileLobby.paper", 4.5],
  ["Lobby featured CTA", "color.mobileLobby.core.text", "color.mobileLobby.core.accent", 4.5],
  ["Lobby hero CTA", "color.mobileLobby.heroActionInk", "color.mobileLobby.heroAction", 4.5],
  ["Lobby active icon", "color.mobileLobby.core.accent", "color.mobileLobby.core.background", 3.0],
  ["Lobby secondary text", "color.mobileLobby.core.muted", ["color.mobileLobby.core.background", "color.mobileLobby.core.raised"], 4.5],
  ["Lobby pressed CTA", "color.mobileLobby.core.text", ["color.mobileLobby.core.background", "color.mobileLobby.actionPressed"], 4.5],
  ["Lobby toggle track", "color.mobileLobby.core.border", ["color.mobileLobby.core.background", "color.mobileLobby.core.panel"], 3.0],
  ["Lobby inactive thumb", "color.mobileLobby.core.text", ["color.mobileLobby.core.background", "color.mobileLobby.core.panel", "color.mobileLobby.core.border"], 3.0],
  ["Lobby offline notice", "color.mobileLobby.warning", "color.mobileLobby.warningBg", 4.5],
];
for (const bg of SURFACES) {
  const name = bg.split(".").pop();
  PAIRS.push(
    [`Text on ${name}`, "color.text.primary", bg, 4.5],
    [`Muted text on ${name}`, "color.text.muted", bg, 4.5],
    [`Blue text on ${name}`, "color.action.text", bg, 4.5],
    [`Paint text on ${name}`, "color.paint.text", bg, 4.5],
    [`Achievement text on ${name}`, "color.achievement.text", bg, 4.5],
  );
}
PAIRS.push(
  ["Text on glass control", "color.text.primary", ["color.base.bg", "color.surface.glassControl"], 4.5],
  ["Text on selected tab", "color.text.primary", ["color.base.bg", "color.surface.glassControl", "color.control.tabSelected"], 4.5],
  ["Muted tab label on glass control", "color.text.muted", ["color.base.bg", "color.surface.glassControl"], 4.5],
  ["Text on sticky header", "color.text.primary", ["color.base.bg", "color.material.header"], 4.5],
  ["Button label on blue", "color.text.onAccent", "color.action.primary", 4.5],
  ["Button label on pressed blue", "color.text.onAccent", "color.action.pressed", 4.5],
  ["Tinted pill label", "color.action.onTint", ["color.surface.default", "color.tint.action"], 4.5],
  ["Secondary button label", "color.text.primary", ["color.surface.default", "color.control.secondary"], 4.5],
  ["Label on paint red", "color.paint.onAccent", "color.paint.accent", 4.5],
  ["Paint fill on progress track", "color.paint.accent", "color.progress.track", 3.0],
  ["Success on base", "color.status.success", "color.base.bg", 4.5],
  ["Warning on base", "color.status.warning", "color.base.bg", 4.5],
  ["Error on base", "color.status.error", "color.base.bg", 4.5],
  ["Error on surface", "color.status.error", "color.surface.default", 4.5],
  ["Toggle off on surface", "color.control.toggleOff", "color.surface.default", 3.0],
  ["Glyph on gold badge", "color.achievement.onGold", "color.achievement.gold", 4.5],
  ["Glyph on gold badge bottom", "color.achievement.onGold", "color.achievement.goldDeep", 3.0],
);
for (const layer of ["land", "water", "park", "road", "roadMajor"]) {
  PAIRS.push([`Map label on ${layer}`, "color.map.label", `color.map.${layer}`, 4.5]);
}
for (const g of GAMES) {
  const t = `color.game.${g}`;
  PAIRS.push(
    [`${g}: text on art base`, "color.text.onArt", `${t}.base`, 4.5],
    [`${g}: text on ranked card`, "color.text.onArt", `${t}.card`, 4.5],
    [`${g}: subtitle on ranked card`, `${t}.cardText`, `${t}.card`, 4.5],
    [`${g}: pill label on ranked card`, "color.text.onArt", [`${t}.card`, "color.tint.onColor"], 4.5],
    [`${g}: text on media bar`, "color.text.onArt", `${t}.bar`, 4.5],
    [`${g}: eyebrow on media bar`, `${t}.barText`, `${t}.bar`, 4.5],
  );
}
for (const k of CATEGORIES) {
  PAIRS.push([`Category ${k}: label on tile`, "color.text.onArt", `color.category.${k}.card`, 4.5]);
}

function* leaves(node, path = "") {
  if (node && typeof node === "object" && "$value" in node) {
    yield [path, node];
    return;
  }
  if (node && typeof node === "object") {
    for (const [key, child] of Object.entries(node)) {
      if (!key.startsWith("$")) yield* leaves(child, path ? `${path}.${key}` : key);
    }
  }
}

const isAlias = (v) => typeof v === "string" && v.startsWith("{") && v.endsWith("}");

function lookup(tokens, path) {
  let node = tokens;
  for (const part of path.split(".")) {
    node = node?.[part];
    if (node === undefined) throw new Error(`no token ${path}`);
  }
  if (!("$value" in node)) throw new Error(`${path} is a group, not a token`);
  return node;
}

function resolve(tokens, path, seen = []) {
  if (seen.includes(path)) throw new Error(`alias loop at ${path}`);
  const value = lookup(tokens, path).$value;
  return isAlias(value) ? resolve(tokens, value.slice(1, -1), [...seen, path]) : value;
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const alpha = (hex) => (hex.length === 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1);
// Paint `top` over an opaque `under`, both as hex; returns opaque #RRGGBB.
function over(top, under) {
  const a = alpha(top);
  const [t, u] = [channels(top), channels(under)];
  return "#" + t.map((c, i) => Math.round((c * a + u[i] * (1 - a)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function luminance(hex) {
  const [r, g, b] = channels(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const truncate2 = (v) => (Math.floor(v * 100) / 100).toFixed(2);

// Same line format and FNV-1a 32 bit hash as the Figma export snippet in README.md.
const FIGMA_WEIGHT = { regular: "Regular", medium: "Medium", semiBold: "SemiBold", bold: "Bold", black: "Black" };
function figmaMirror(tokens) {
  const vars = [];
  const styles = [];
  for (const [path, node] of leaves(tokens)) {
    const group = path.split(".")[0];
    // Lobby frame values are separate from the historical v4.1 variable export.
    if (group === "web" || LEAN_PATHS.has(path) || path.split(".")[1] === "mobileLobby") continue;
    if (group === "color" || group === "spacing" || group === "radius") {
      const v = isAlias(node.$value) ? `{${node.$value.slice(1, -1).replaceAll(".", "/")}}` : String(node.$value).toUpperCase();
      vars.push(`${path.replaceAll(".", "/")}=${v}`);
    }
    if (node.$type === "typography") {
      const t = node.$value;
      const family = resolve(tokens, t.fontFamily.slice(1, -1));
      const weight = FIGMA_WEIGHT[t.fontWeight.slice(1, -1).split(".").pop()];
      const tracking = Math.round(parseFloat(t.letterSpacing) * 100) / 100;
      const textCase = t.textCase === "uppercase" ? "UPPER" : "ORIGINAL";
      styles.push(`${path.slice("type.".length).replaceAll(".", "/")}=${family}/${weight}/${t.fontSize}/${t.lineHeight}/${tracking}/${textCase}`);
    }
  }
  const sortCodeUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const all = [...vars.sort(sortCodeUnits), ...styles.sort(sortCodeUnits)].join("\n");
  let h = 0x811c9dc5;
  for (let i = 0; i < all.length; i++) {
    h ^= all.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return { variables: vars.length, textStyles: styles.length, checksum: h.toString(16) };
}

function main() {
  const report = process.argv.includes("--report");
  const tokens = JSON.parse(readFileSync(TOKENS, "utf8"));
  const errors = [];
  if (tokens.$extensions?.azcade?.mobileLeanSource !== "docs/design/mobile-lean-source.json") {
    errors.push("Mobile Lean source record is missing");
  }
  for (const [path, source] of Object.entries(LEAN_SOURCE.colors)) {
    try {
      const token = lookup(tokens, path);
      if (token.$type !== "color" || token.$value !== source.value) errors.push(`${path}: differs from verified ${source.variable}`);
    } catch (error) { errors.push(error.message); }
  }
  for (const [path, value] of Object.entries(LEAN_SOURCE.geometry)) {
    try {
      const token = lookup(tokens, path);
      if (token.$type !== "dimension" || token.$value !== value) errors.push(`${path}: differs from approved frame geometry`);
    } catch (error) { errors.push(error.message); }
  }

  const groups = Object.keys(tokens).filter((k) => !k.startsWith("$")).sort();
  if (groups.join() !== GROUPS.join()) errors.push(`top-level groups are ${groups}, expected ${GROUPS}`);

  const webGroups = Object.keys(tokens.web ?? {}).filter(k => !k.startsWith("$")).sort();
  if (webGroups.join() !== "color,dimension,type") errors.push("web requires color, dimension and type groups");
  for (const [path, token] of leaves(tokens.web, "web")) {
    const group = path.split(".")[1];
    const expectedType = {color: "color", dimension: "dimension", type: "fontFamily"}[group];
    if (token.$type !== expectedType) errors.push(`${path}: expected ${expectedType}`);
    if (group === "dimension" && (!Number.isFinite(token.$value) || token.$value < 0)) errors.push(`${path}: invalid web dimension`);
    if (group === "type" && !/^\{type\.family\.(display|ui|mono)\}$/.test(token.$value)) errors.push(`${path}: use an existing font-family alias`);
  }

  let count = 0;
  let effects = 0;
  for (const [path, node] of leaves(tokens)) {
    count += 1;
    if (!TYPES.has(node.$type)) errors.push(`${path}: $type ${JSON.stringify(node.$type)} is not one of ${[...TYPES]}`);
    let value;
    try {
      value = resolve(tokens, path);
    } catch (err) {
      errors.push(`${path}: ${err.message}`);
      continue;
    }
    if (node.$type === "color" && !HEX.test(value)) errors.push(`${path}: color ${value} is not #RRGGBB or #RRGGBBAA`);
    if (node.$type === "dimension" && typeof value !== "number") errors.push(`${path}: dimension is not a number`);
    if (node.$type === "fontWeight" && typeof value !== "number") errors.push(`${path}: fontWeight is not a number`);
    if (node.$type === "typography") {
      for (const key of ["fontSize", "lineHeight"]) {
        if (typeof value[key] !== "number") errors.push(`${path}.${key} is not a number`);
      }
      for (const key of ["fontFamily", "fontWeight"]) {
        try {
          resolve(tokens, String(value[key]).slice(1, -1));
        } catch (err) {
          errors.push(`${path}.${key}: ${err.message}`);
        }
      }
    }
    if (node.$type === "effect") {
      effects += 1;
      for (const [i, s] of (value.shadows ?? []).entries()) {
        try {
          const col = isAlias(s.color) ? resolve(tokens, s.color.slice(1, -1)) : s.color;
          if (!HEX.test(col)) errors.push(`${path}.shadows[${i}]: color ${col} is not hex`);
        } catch (err) {
          errors.push(`${path}.shadows[${i}]: ${err.message}`);
        }
      }
    }
  }
  if (errors.length) return finish(errors, count, 0);

  const expected = tokens.$extensions?.azcade?.figma ?? {};
  const mirror = figmaMirror(tokens);
  if (report) console.log(`Figma mirror: ${mirror.variables} variables, ${mirror.textStyles} text styles, ${effects} effect styles, checksum ${mirror.checksum}`);
  for (const key of ["variables", "textStyles", "checksum"]) {
    if (mirror[key] !== expected[key]) errors.push(`Figma mirror: ${key} is ${mirror[key]}, $extensions.azcade.figma says ${expected[key]}`);
  }
  if (effects !== expected.effectStyles) errors.push(`Figma mirror: effectStyles is ${effects}, $extensions.azcade.figma says ${expected.effectStyles}`);

  const pairs = [...PAIRS];
  for (const [fg,bg] of [["cream","arcade"],["secondary","tile"],["text","workspace"],["muted","panel"],["cream","action"]]) {
    pairs.push([`Round 3 ${fg} on ${bg}`, `web.color.round3.${fg}`, `web.color.round3.${bg}`, 4.5]);
  }
  for (const bg of ["web.color.background", "web.color.surface"]) {
    for (const fg of ["web.color.text.primary", "web.color.text.secondary"]) pairs.push([`${fg} on ${bg}`, fg, bg, 4.5]);
  }
  pairs.push(["Web primary action label", "web.color.action.onPrimary", "web.color.action.primary", 4.5]);
  for (const bg of ["web.color.admin.header", "web.color.admin.sidebar"]) pairs.push([`Admin label on ${bg}`, "web.color.admin.text", bg, 4.5]);
  const palette = tokens.color.canvas.palette;
  for (const [key, node] of Object.entries(palette)) {
    if (node.$extensions?.azcade?.outline) continue;
    pairs.push([`Palette ${key} on empty canvas`, `color.canvas.palette.${key}`, "color.canvas.empty", 3.0]);
    pairs.push([`Palette ${key} on surface`, `color.canvas.palette.${key}`, "color.surface.default", 3.0]);
  }
  pairs.push(["Swatch edge on empty canvas", "color.canvas.swatchEdge", "color.canvas.empty", 3.0]);
  pairs.push(["Swatch edge on surface", "color.canvas.swatchEdge", "color.surface.default", 3.0]);

  for (const [label, fgPath, bgPaths, need] of pairs) {
    const layers = (Array.isArray(bgPaths) ? bgPaths : [bgPaths]).map((p) => resolve(tokens, p));
    let bg = layers[0];
    if (alpha(bg) < 1) bg = over(bg, resolve(tokens, "color.base.bg"));
    for (const layer of layers.slice(1)) bg = over(layer, bg);
    const fg = over(resolve(tokens, fgPath), bg);
    const ratio = contrast(fg, bg);
    if (report) console.log(`| ${label} | ${fg} on ${bg} | ${truncate2(ratio)} : 1 | ${need} |`);
    if (ratio < need) errors.push(`${label}: ${truncate2(ratio)}:1 is below ${need}:1`);
  }
  return finish(errors, count, pairs.length);
}

function finish(errors, count, pairs) {
  if (errors.length) {
    console.log(["tokens check FAILED", ...errors].join("\n  "));
    return 1;
  }
  console.log(`tokens check OK: ${count} tokens, Figma mirror matches, ${pairs} contrast pairs`);
  return 0;
}

process.exitCode = main();
