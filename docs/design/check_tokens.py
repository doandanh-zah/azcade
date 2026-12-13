#!/usr/bin/env python3
"""Checks docs/design/tokens.json. Standard library only.

1. The file parses as JSON and has exactly the groups color, type, spacing, radius.
2. Every token has $type and $value, and every {alias} resolves.
3. Every text and faction pair in PAIRS meets its WCAG 2.x contrast minimum.
4. Faction colors stay apart from each other, paint red and empty canvas under
   normal vision and Machado 2009 protanopia, deuteranopia, tritanopia (severity 1.0),
   measured as OKLab distance x 100, minimum MIN_CVD_DISTANCE.

Usage: python3 docs/design/check_tokens.py [--report]
"""
import json
import math
import pathlib
import sys

TOKENS = pathlib.Path(__file__).with_name("tokens.json")
GROUPS = {"color", "type", "spacing", "radius"}
MIN_CVD_DISTANCE = 10.0

# (label, foreground token, background token, minimum ratio). 4.5 = AA text, 3.0 = AA non-text.
PAIRS = [
    ("Text on base", "color.text.primary", "color.base.bg", 4.5),
    ("Text on surface", "color.text.primary", "color.surface.default", 4.5),
    ("Muted text on base", "color.text.muted", "color.base.bg", 4.5),
    ("Muted text on surface", "color.text.muted", "color.surface.default", 4.5),
    ("Button label on blue", "color.text.onAccent", "color.action.primary", 4.5),
    ("Blue nav label on surface", "color.action.primary", "color.surface.default", 4.5),
    ("Label on paint red", "color.paint.onAccent", "color.paint.accent", 4.5),
    ("Paint text on base", "color.paint.text", "color.base.bg", 4.5),
    ("Paint text on surface", "color.paint.text", "color.surface.default", 4.5),
    ("Success on base", "color.status.success", "color.base.bg", 4.5),
    ("Warning on base", "color.status.warning", "color.base.bg", 4.5),
    ("Error on base", "color.status.error", "color.base.bg", 4.5),
    ("Error on surface", "color.status.error", "color.surface.default", 4.5),
]
for f in ("a", "b", "c"):
    tok = f"color.faction.{f}"
    PAIRS += [
        (f"Faction {f.upper()} legend tag label on fill", "color.text.onAccent", tok, 4.5),
        (f"Faction {f.upper()} name as text on base", tok, "color.base.bg", 4.5),
        (f"Faction {f.upper()} name as text on surface", tok, "color.surface.default", 4.5),
        (f"Faction {f.upper()} chip outline on surface", tok, "color.surface.default", 3.0),
        (f"Faction {f.upper()} pixel on empty canvas", tok, "color.canvas.empty", 3.0),
    ]

MACHADO = {
    "normal": None,
    "protanopia": [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    "deuteranopia": [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    "tritanopia": [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
}


def leaves(node, path=""):
    if isinstance(node, dict) and "$value" in node:
        yield path, node
        return
    if isinstance(node, dict):
        for key, child in node.items():
            if not key.startswith("$"):
                yield from leaves(child, f"{path}.{key}" if path else key)


def resolve(tokens, path, seen=()):
    if path in seen:
        raise ValueError(f"alias loop at {path}")
    node = tokens
    for part in path.split("."):
        node = node[part]
    value = node["$value"]
    if isinstance(value, str) and value.startswith("{") and value.endswith("}"):
        return resolve(tokens, value[1:-1], seen + (path,))
    return value


def linear(channel):
    return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4


def rgb_linear(hex_color):
    h = hex_color.lstrip("#")
    return [linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]


def contrast(fg, bg):
    lum = [0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in (rgb_linear(fg), rgb_linear(bg))]
    hi, lo = max(lum), min(lum)
    return (hi + 0.05) / (lo + 0.05)


def oklab(rgb):
    r, g, b = rgb
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def simulate(hex_color, mode):
    rgb = rgb_linear(hex_color)
    matrix = MACHADO[mode]
    if matrix is None:
        return rgb
    return [min(1.0, max(0.0, sum(matrix[i][j] * rgb[j] for j in range(3)))) for i in range(3)]


def cvd_distance(a, b, mode):
    return 100 * math.dist(oklab(simulate(a, mode)), oklab(simulate(b, mode)))


def main():
    report = "--report" in sys.argv
    tokens = json.loads(TOKENS.read_text(encoding="utf-8"))
    errors = []
    groups = {k for k in tokens if not k.startswith("$")}
    if groups != GROUPS:
        errors.append(f"top-level groups are {sorted(groups)}, expected {sorted(GROUPS)}")
    count = 0
    for path, node in leaves(tokens):
        count += 1
        if "$type" not in node:
            errors.append(f"{path}: missing $type")
        try:
            resolve(tokens, path)
        except (KeyError, ValueError) as exc:
            errors.append(f"{path}: alias does not resolve ({exc})")

    for label, fg, bg, need in PAIRS:
        ratio = contrast(resolve(tokens, fg), resolve(tokens, bg))
        shown = math.floor(ratio * 100) / 100
        if report:
            print(f"| {label} | {resolve(tokens, fg)} on {resolve(tokens, bg)} | {shown:.2f} : 1 | {need} |")
        if ratio < need:
            errors.append(f"{label}: {shown:.2f}:1 is below {need}:1")

    factions = {f: resolve(tokens, f"color.faction.{f}") for f in ("a", "b", "c")}
    checks = [(f"faction {x} vs {y}", factions[x], factions[y]) for x, y in (("a", "b"), ("a", "c"), ("b", "c"))]
    checks += [(f"faction {f} vs paint", c, resolve(tokens, "color.paint.accent")) for f, c in factions.items()]
    checks += [(f"faction {f} vs empty canvas", c, resolve(tokens, "color.canvas.empty")) for f, c in factions.items()]
    for mode in MACHADO:
        for label, a, b in checks:
            d = cvd_distance(a, b, mode)
            if report:
                print(f"{mode}: {label} {d:.1f}")
            if d < MIN_CVD_DISTANCE:
                errors.append(f"{mode}: {label} distance {d:.1f} is below {MIN_CVD_DISTANCE}")

    if errors:
        print("tokens check FAILED", *errors, sep="\n  ")
        return 1
    print(f"tokens check OK: {count} tokens, {len(PAIRS)} contrast pairs, {len(checks) * len(MACHADO)} color vision checks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
