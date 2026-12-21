// Generates tokens.css (CSS custom properties) from docs/design/tokens.json.
// Usage: node gen-tokens.mjs  (run from this folder). Never edit tokens.css by hand.
import { readFileSync, writeFileSync } from "node:fs";

const src = new URL("../../../docs/design/tokens.json", import.meta.url);
const tokens = JSON.parse(readFileSync(src, "utf8"));
const flat = new Map();

function walk(node, path) {
  if (node && typeof node === "object" && "$value" in node) { flat.set(path.join("."), node); return; }
  for (const [k, v] of Object.entries(node || {})) if (!k.startsWith("$") && v && typeof v === "object") walk(v, [...path, k]);
}
walk(tokens, []);

const resolve = (v, depth = 0) => {
  if (typeof v !== "string") return v;
  const m = v.match(/^\{(.+)\}$/);
  if (!m || depth > 8) return v;
  const t = flat.get(m[1]);
  return t ? resolve(t.$value, depth + 1) : v;
};
const name = (path) => "--" + path.replace(/\./g, "-").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const px = (n) => (typeof n === "number" ? `${n}px` : n);

const lines = [];
for (const [path, t] of flat) {
  const v = resolve(t.$value);
  switch (t.$type) {
    case "color": lines.push(`${name(path)}:${v};`); break;
    case "dimension": lines.push(`${name(path)}:${px(v)};`); break;
    case "fontFamily": lines.push(`${name(path)}:"${v}";`); break;
    case "fontWeight": case "number": lines.push(`${name(path)}:${v};`); break;
    case "typography": {
      const fam = resolve(v.fontFamily), w = resolve(v.fontWeight);
      const track = String(v.letterSpacing || "0%").replace("%", "") / 100;
      lines.push(`${name(path)}:${w} ${px(v.fontSize)}/${px(v.lineHeight)} "${fam}";`);
      lines.push(`${name(path)}-tracking:${track}em;`);
      if (v.textCase === "upper") lines.push(`${name(path)}-case:uppercase;`);
      break;
    }
    case "effect": {
      const sh = (v.shadows || []).map((s) => `${s.offsetX}px ${s.offsetY}px ${s.blur}px ${s.spread || 0}px ${resolve(s.color)}`).join(",");
      if (sh) lines.push(`${name(path)}:${sh};`);
      if (v.backgroundBlur) lines.push(`${name(path)}-blur:blur(${v.backgroundBlur}px);`);
      break;
    }
    default: break;
  }
}
writeFileSync(new URL("./tokens.css", import.meta.url),
  `/* Generated from docs/design/tokens.json by gen-tokens.mjs. Do not edit. */\n:root{\n${lines.join("\n")}\n}\n`);
console.log(`tokens.css: ${lines.length} properties`);
