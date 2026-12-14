#!/usr/bin/env node
// Checks docs/design/tokens.json. Node standard modules only, no dependencies.
//
// 1. The file parses as JSON and has exactly the groups color, type, spacing, radius.
// 2. Every token has an allowed $type and a $value; colors are #RRGGBB; every {alias} resolves,
//    including the aliases inside typography values.
// 3. Every text and faction pair in PAIRS meets its WCAG 2.x contrast minimum.
// 4. Each faction color stays apart from the other factions, paint red, the empty canvas, the
//    action blue and every status color under normal vision and Machado 2009 protanopia,
//    deuteranopia and tritanopia (severity 1.0), as OKLab distance x 100, at least MIN_CVD_DISTANCE.
//
// Usage: node docs/design/check-tokens.mjs [--report]
import { readFileSync } from "node:fs";

const TOKENS = new URL("./tokens.json", import.meta.url);
const GROUPS = ["color", "radius", "spacing", "type"];
const TYPES = new Set(["color", "dimension", "fontFamily", "fontWeight", "typography"]);
const HEX = /^#[0-9A-Fa-f]{6}$/;
const MIN_CVD_DISTANCE = 10;

// [label, foreground token, background token, minimum ratio]. 4.5 = AA text, 3.0 = AA non-text.
const PAIRS = [
  ["Text on base", "color.text.primary", "color.base.bg", 4.5],
  ["Text on surface", "color.text.primary", "color.surface.default", 4.5],
  ["Text on raised surface", "color.text.primary", "color.surface.raised", 4.5],
  ["Muted text on base", "color.text.muted", "color.base.bg", 4.5],
  ["Muted text on surface", "color.text.muted", "color.surface.default", 4.5],
  ["Muted text on raised surface", "color.text.muted", "color.surface.raised", 4.5],
  ["Button label on blue", "color.text.onAccent", "color.action.primary", 4.5],
  ["Blue nav label on surface", "color.action.primary", "color.surface.default", 4.5],
  ["Blue icon on raised surface", "color.action.primary", "color.surface.raised", 3.0],
  ["Label on paint red", "color.paint.onAccent", "color.paint.accent", 4.5],
  ["Paint text on base", "color.paint.text", "color.base.bg", 4.5],
  ["Paint text on surface", "color.paint.text", "color.surface.default", 4.5],
  ["Paint fill on progress track", "color.paint.accent", "color.progress.track", 3.0],
  ["Success on base", "color.status.success", "color.base.bg", 4.5],
  ["Warning on base", "color.status.warning", "color.base.bg", 4.5],
  ["Error on base", "color.status.error", "color.base.bg", 4.5],
  ["Error on surface", "color.status.error", "color.surface.default", 4.5],
];
for (const f of ["a", "b", "c"]) {
  const tok = `color.faction.${f}`;
  const F = f.toUpperCase();
  PAIRS.push(
    [`Faction ${F} legend tag label on fill`, "color.text.onAccent", tok, 4.5],
    [`Faction ${F} name as text on base`, tok, "color.base.bg", 4.5],
    [`Faction ${F} name as text on surface`, tok, "color.surface.default", 4.5],
    [`Faction ${F} chip outline on surface`, tok, "color.surface.default", 3.0],
    [`Faction ${F} pixel on empty canvas`, tok, "color.canvas.empty", 3.0],
  );
}

// Colors every faction must stay apart from, besides the other factions.
const CVD_OTHERS = {
  paint: "color.paint.accent",
  "empty canvas": "color.canvas.empty",
  blue: "color.action.primary",
  success: "color.status.success",
  warning: "color.status.warning",
  error: "color.status.error",
};

const MACHADO = {
  normal: null,
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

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

function resolve(tokens, path, seen = []) {
  if (seen.includes(path)) throw new Error(`alias loop at ${path}`);
  let node = tokens;
  for (const part of path.split(".")) {
    node = node?.[part];
    if (node === undefined) throw new Error(`no token ${path}`);
  }
  if (!("$value" in node)) throw new Error(`${path} is a group, not a token`);
  const value = node.$value;
  return isAlias(value) ? resolve(tokens, value.slice(1, -1), [...seen, path]) : value;
}

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgbLinear = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
const luminance = (hex) => {
  const [r, g, b] = rgbLinear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function simulate(hex, mode) {
  const rgb = rgbLinear(hex);
  const matrix = MACHADO[mode];
  if (!matrix) return rgb;
  return matrix.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])));
}
function cvdDistance(a, b, mode) {
  const [x, y] = [oklab(simulate(a, mode)), oklab(simulate(b, mode))];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

const truncate2 = (v) => (Math.floor(v * 100) / 100).toFixed(2);

function main() {
  const report = process.argv.includes("--report");
  const tokens = JSON.parse(readFileSync(TOKENS, "utf8"));
  const errors = [];

  const groups = Object.keys(tokens).filter((k) => !k.startsWith("$")).sort();
  if (groups.join() !== GROUPS.join()) errors.push(`top-level groups are ${groups}, expected ${GROUPS}`);

  let count = 0;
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
    if (node.$type === "color" && !HEX.test(value)) errors.push(`${path}: color ${value} is not #RRGGBB`);
    if (node.$type === "dimension" && typeof value !== "number") errors.push(`${path}: dimension is not a number`);
    if (node.$type === "fontWeight" && typeof value !== "number") errors.push(`${path}: fontWeight is not a number`);
    if (node.$type === "typography") {
      for (const [key, inner] of Object.entries(value)) {
        if (!isAlias(inner)) continue;
        try {
          resolve(tokens, inner.slice(1, -1));
        } catch (err) {
          errors.push(`${path}.${key}: ${err.message}`);
        }
      }
    }
  }
  if (errors.length) return finish(errors, count, 0, 0);

  for (const [label, fg, bg, need] of PAIRS) {
    const [f, b] = [resolve(tokens, fg), resolve(tokens, bg)];
    const ratio = contrast(f, b);
    if (report) console.log(`| ${label} | ${f} on ${b} | ${truncate2(ratio)} : 1 | ${need} |`);
    if (ratio < need) errors.push(`${label}: ${truncate2(ratio)}:1 is below ${need}:1`);
  }

  const factions = Object.fromEntries(["a", "b", "c"].map((f) => [f, resolve(tokens, `color.faction.${f}`)]));
  const checks = [
    ["a", "b"],
    ["a", "c"],
    ["b", "c"],
  ].map(([x, y]) => [`faction ${x} vs faction ${y}`, factions[x], factions[y]]);
  for (const [f, color] of Object.entries(factions)) {
    for (const [name, tok] of Object.entries(CVD_OTHERS)) checks.push([`faction ${f} vs ${name}`, color, resolve(tokens, tok)]);
  }
  for (const mode of Object.keys(MACHADO)) {
    for (const [label, a, b] of checks) {
      const d = cvdDistance(a, b, mode);
      if (report) console.log(`${mode}: ${label} ${d.toFixed(1)}`);
      if (d < MIN_CVD_DISTANCE) errors.push(`${mode}: ${label} distance ${d.toFixed(1)} is below ${MIN_CVD_DISTANCE}`);
    }
  }
  return finish(errors, count, PAIRS.length, checks.length * Object.keys(MACHADO).length);
}

function finish(errors, count, pairs, cvd) {
  if (errors.length) {
    console.log(["tokens check FAILED", ...errors].join("\n  "));
    return 1;
  }
  console.log(`tokens check OK: ${count} tokens, ${pairs} contrast pairs, ${cvd} color vision checks`);
  return 0;
}

process.exitCode = main();
