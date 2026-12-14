# Design exports

`tokens.json` holds the AZCADE design tokens (color, type, spacing, radius). They are exported from the Figma page `01 Foundations` of the [AZCADE file](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE), brand direction D "Blackout Blue" with Unbounded as display font. The app reads tokens from here. Do not edit values by hand: change them in Figma first, then update this file in the same PR and run the check below.

## Format

The file follows the shape of the W3C Design Tokens Community Group draft:

- Top level: exactly four groups, `color`, `type`, `spacing`, `radius`, plus root `$description` and `$extensions`.
- A token is an object with `$type` and `$value`, and an optional `$description` (how to use it) and `$extensions.azcade` (extra data such as a faction shape).
- `$type` is one of `color`, `fontFamily`, `fontWeight`, `typography`, `dimension`. The check rejects any other value.
- Colors are 6-digit sRGB hex (`#RRGGBB`), no alpha.
- An alias points to another token in braces: `"$value": "{color.paint.accent}"`. Resolve aliases before use.
- `dimension` values are plain numbers in **dp** (density-independent pixels). The dp density of the Seeker, frame width, status bar, navigation bar and safe areas are not measured yet; they are listed as `[TBD]` under `$extensions.azcade.tbd` and must not be guessed.
- `typography` values hold `fontFamily` (an alias to `type.family.*`), `fontWeight` (an alias to `type.weight.*`), `fontSize` (dp), `lineHeight` (dp), `letterSpacing` (percent of font size, as in Figma) and `textCase` (`uppercase` or `none`).

Token paths, for example `color.faction.a` or `type.role.monoLabel`, are the names to use in code and in Figma variables (Figma uses `/` instead of `.`).

## Groups

| Group | Contents |
|---|---|
| `color.base`, `color.surface`, `color.text` | Background, surface and raised surface, primary, muted and on-accent text |
| `color.border`, `color.progress` | Decorative 1 dp border; empty part of a progress bar |
| `color.action` | Blue, the only button fill |
| `color.paint.*` | Semantic paint tokens (`accent`, `earned`, `spray`, `text`, `onAccent`). Red is for paint moments only, never for buttons |
| `color.status` | Success, warning, error (orange-red, always with icon and text) |
| `color.canvas.empty` | Unpainted pixel |
| `color.faction.a/b/c` | Faction colors (orchid, lilac, pale lime); `$extensions.azcade.shape` is the shape that always goes with the color (square, circle, triangle) |
| `type.family`, `type.weight`, `type.role` | Three roles: display (Unbounded), UI (Be Vietnam Pro), mono (JetBrains Mono, every number; Bold for hero numbers). Roles alias `type.weight.*`. `type.role.wordmark` is the wordmark treatment |
| `spacing` | 4 dp based scale, `spacing.0` to `spacing.11`, plus `touchTargetMin` |
| `radius` | `chip` (2), `button` (12), `card`, `sheet`, `full`, `none`. A chip never uses the button radius |

## Check

```bash
node docs/design/check-tokens.mjs --report
```

Plain Node, standard modules only, nothing to install. It fails when the file does not parse, a group is missing or extra, a token has a `$type` outside the list above, a color is not `#RRGGBB`, an alias (also inside typography values) does not resolve, a text or faction pair drops below WCAG AA (4.5:1 text, 3:1 non-text), or a faction color comes closer than 10 OKLab x 100 to another faction, paint red, the empty canvas, the action blue or any status color, under normal vision or Machado 2009 protanopia, deuteranopia or tritanopia (severity 1.0). Run it on every change to `tokens.json`. It is not in CI yet.
