# Design exports

`tokens.json` holds the AZCADE design tokens for Figma v4.1 (approved by Zah on 14/12/2026, #45, #46, #47). It mirrors the [AZCADE Figma file](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE) 1:1:

- the variable collection `AZCADE color` (one mode, 220 colors)
- the variable collection `AZCADE dimension (dp)` (one mode, spacing and radius)
- the local text styles and effect styles

The app reads tokens from here. Never edit a value by hand: change it in Figma first, then update this file in the same PR and run the check below. The check fails when the file and its recorded Figma checksum drift apart.

## Format

The file follows the shape of the W3C Design Tokens Community Group draft:

- Top level: five original mirror groups, `color`, `type`, `spacing`, `radius`, `effect`, and the separate `web` handoff namespace, plus root `$description` and `$extensions`.
- A token is an object with `$type` and `$value`, and an optional `$description` (how to use it) and `$extensions.azcade` (extra data). A group may carry a `$description` too.
- `$type` is one of `color`, `dimension`, `fontFamily`, `fontWeight`, `typography`, `effect`. The check rejects any other value.
- Colors are sRGB hex: `#RRGGBB`, or `#RRGGBBAA` when the Figma variable has opacity (tints, glass, scrims, ambient glows). Figma variables cannot carry a separate opacity, so every translucent color is its own token.
- An alias points to another token in braces: `"$value": "{color.paint.accent}"`. Resolve aliases before use.
- `dimension` values are plain numbers in **dp**. The Seeker density, frame width, status bar, navigation bar and safe areas are not measured yet. They are listed as `[TBD]` under `$extensions.azcade.tbd` and must not be guessed.
- `typography` values hold:
  - `fontFamily`: an alias to `type.family.*`
  - `fontWeight`: an alias to `type.weight.*`
  - `fontSize` and `lineHeight`, in dp
  - `letterSpacing`: percent of font size, as in Figma
  - `textCase`: `uppercase` or `none`
- `effect` values hold `backgroundBlur` (dp or `null`) and `shadows`, a list of drop shadows with `color` (hex or alias), `offsetX`, `offsetY`, `blur` and `spread`. `$extensions.azcade.figmaStyle` keeps the Figma style name.

Token paths are the Figma names with `.` instead of `/`. For example, the Figma variable `color/game/cometCourier/card` is `color.game.cometCourier.card`, and the text style `ui/sectionTitle` is `type.ui.sectionTitle`.

## Groups

| Group | Contents |
|---|---|
| `color.base`, `color.surface` | Page background and surface levels: `default` (1), `raised` (2), `elevated` (3), `overlay` (dialogs), `glassControl` (floating glass), `glass` (legacy) |
| `color.text` | `primary`, `muted`, `onAccent` (on light fills), `onArt` and `onArtMuted` (on art and colored cards), `onColorSecondary` |
| `color.action` | Blue: `primary` (button fill), `pressed`, `text` (links), `glow`, `onTint` |
| `color.paint` | Red is for paint moments only, never a button. `accent`, `text`, `onAccent`, and the aliases `earned` and `spray` |
| `color.status` | `success`, `warning`, `error` (always with an icon and text) |
| `color.border`, `color.progress` | `default` hairline, `strong` (inputs), `glassEdge`; the progress `track` |
| `color.tint` | Translucent fills: status and paint tints, `action`, `onColor` (pill on art), `selected`, `pressed`, `cover`, `dotInactive` |
| `color.control` | Toggle, segmented control, selected tab, secondary button fills |
| `color.scrim`, `color.material` | Art scrim stops, modal dim, sticky header tint |
| `color.canvas` | `empty` pixel, the 32 `palette` colors (`00` to `31`) and `swatchEdge`. `$extensions.azcade.outline: true` marks the 10 colors under 3:1 that need the swatch edge |
| `color.map` | Our own vector map style: `land`, `water`, `park`, `road`, `roadMajor`, `label`, `grid`. Provider `[TBD]` |
| `color.game.<slug>` | Per game colors for the 6 MOCK games: art `base`, `mid`, `highlight`; ambient glow `ambient`, `ambientSoft`, `ambientClear`; Game detail header `header`, `deep`; Ranked chart card `card`, `cardTop`, `cardNumeral`, `cardText`; media bar `bar`, `barText`. Plus `ambientEnd` and the legacy aliases `accentMock1` to `accentMock6` |
| `color.category.<slug>` | `card` and `cardTop` for the 12 categories, GameFi first |
| `color.achievement` | `gold`, `goldDeep`, `onGold`, `text` |
| `color.faction`, `color.tint.faction*` | Deprecated (decision 0007, #48). Still in Figma for archived frames only. Never use them in app code |
| `type.family`, `type.weight` | Unbounded (display and wordmark), Be Vietnam Pro (UI), JetBrains Mono (numbers and addresses only); weights 400 to 900 |
| `type.wordmark`, `type.display`, `type.ui`, `type.mono`, `type.web` | Every Figma text style. `type.mono.label`, `labelStrong` and `eyebrow` are legacy v2 styles; new UI uses `type.ui.eyebrow` and `type.ui.eyebrowCaps` |
| `spacing` | 4 dp based scale, `spacing.0` to `spacing.11`, plus `touchTargetMin` (44) |
| `radius` | `none`, `chip` (legacy), `button`, `card`, `sheet`, `cardLarge`, `full` (capsules) |
| `effect` | `surface.glassBlur`, `v3.glow.primary`, `v3.elevation.card`, `v3.elevation.sheet`, `v3.material.sheet`, `v3.material.header` |

## Check

```bash
node docs/design/check-tokens.mjs --report
```

Plain Node, standard modules only, nothing to install. It is not in CI yet; run it on every change to `tokens.json`. It fails when:

- the file does not parse, or a group is missing or extra
- a token has a `$type` outside the list above, a color is not hex, or an alias does not resolve (also inside typography and effect values)
- the Figma mirror drifts: the count of color and dimension tokens, the count of text styles and effect styles, or the checksum over their names and values differs from `$extensions.azcade.figma`
- a text pair drops below 4.5:1 or a non-text pair below 3:1 (WCAG 2.x), after compositing translucent colors over the layers under them. Pairs cover every surface level, glass, buttons, tints, status, map labels, every game card and media bar, every category tile and the achievement badge
- a palette color without the outline flag drops below 3:1 on the empty canvas or the surface

## Re-export from Figma

Run this in the Figma plugin console (or through the Figma MCP `use_figma` tool) on the AZCADE file. It prints the counts and the checksum that `check-tokens.mjs` recomputes from `tokens.json`. If they differ, the file is out of date.

```js
const vars = await figma.variables.getLocalVariablesAsync();
const cols = await figma.variables.getLocalVariableCollectionsAsync();
const keep = cols.filter((c) => c.name === "AZCADE color" || c.name === "AZCADE dimension (dp)").map((c) => c.id);
const byId = Object.fromEntries(vars.map((v) => [v.id, v]));
const hex = (c) => "#" + [c.r, c.g, c.b].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("").toUpperCase()
  + (c.a !== undefined && Math.round(c.a * 255) < 255 ? Math.round(c.a * 255).toString(16).padStart(2, "0").toUpperCase() : "");
const lines = vars.filter((v) => keep.includes(v.variableCollectionId)).map((v) => {
  const raw = Object.values(v.valuesByMode)[0];
  const val = raw && raw.type === "VARIABLE_ALIAS" ? "{" + byId[raw.id].name + "}" : v.resolvedType === "COLOR" ? hex(raw) : String(raw);
  return v.name + "=" + val;
}).sort();
const styles = (await figma.getLocalTextStylesAsync()).map((s) =>
  `${s.name}=${s.fontName.family}/${s.fontName.style}/${s.fontSize}/${s.lineHeight.value}/${Math.round(s.letterSpacing.value * 100) / 100}/${s.textCase}`).sort();
const all = lines.concat(styles).join("\n");
let h = 0x811c9dc5;
for (let i = 0; i < all.length; i++) { h ^= all.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
console.log({ variables: lines.length, textStyles: styles.length, effectStyles: (await figma.getLocalEffectStylesAsync()).length, checksum: h.toString(16) });
```

The draft collections `DRAFT D1 Clean air` and `DRAFT D2 Blue room` are explorations, not tokens, and are left out on purpose.

## Separate web handoff namespace

`web` contains only `color`, `type` (font-family aliases) and `dimension`. It is sourced from the Zah-approved Clean Studio v2 handoff for page `2750:2`, not the v4.1 variable export. The rule to change Figma before exported values still applies to the five original mirror groups. The checker validates web types and aliases independently and excludes `web` from the legacy mirror checksum/counts. It retains all mobile contrast checks and checks primary/secondary web text and action/admin labels. Muted web text and the red accent are restricted as documented in DESIGN.md, not asserted to pass body-text contrast. Build tooling already traverses namespaced tokens; no runtime consumer changes here.

## Mobile Lean provenance (#393)

The original mirror remains 240 variables (220 colors and 20 dimensions), checksum `4bc21265`. PR #367 added 13 `color.mobileLean` entries and four `spacing.lean*` frame dimensions outside those original collections. Counting them as legacy exports caused the 257/240 failure.

`mobile-lean-source.json` records the 13 color mappings to the separate `Mobile Lean v1 / Red` collection. The authenticated Figma Variables UI was checked on 21/12/2026 (issue #393); this is a subset of its 19 colors, not a complete export. Frame geometry retains the approved #366/#367 handoff values and is explicitly not a variable export or a new device measurement. No token path or value changed in this repair.

The checker excludes only the 17 explicit source-record paths from the legacy checksum, validates their types and values against that record, and still checks every token's types and aliases plus all existing contrast pairs. New unrecorded colors or dimensions still enter the legacy checksum and fail on drift. Update the relevant Figma source first, then its reviewed source record and tokens together. The old export snippet above intentionally continues to select only the two original collections.

Run `node --test docs/design/check-tokens.test.mjs` for baseline and mutation regressions. Tests create and remove isolated copies on the same SSD as this checkout.
