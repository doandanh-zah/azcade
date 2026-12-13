# Design

**Design first, code second.** No app screen is built before its Figma frame is approved by the maintainer. Figma is the source of truth for UI and UX. Code follows Figma, the same way code follows `docs/API.md`.

## Figma

- File: [AZCADE on Figma](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE)
- Pages: `00 Brief`, `01 Foundations` (color, type, spacing, radius, icons), `02 Components`, `03 Screens`, `04 Prototype`, `99 Archive`
- Tokens: color, type scale, spacing and radius are exported to `docs/design/tokens.json` and used by the app. Never hardcode a color or size that is not a token.
- Frame size: design for the Seeker screen. Take the exact resolution and safe areas from Solana Mobile docs before creating frames.

## References (learn the pattern, never copy the look)

| Reference | Borrow | Do not copy |
|---|---|---|
| gx.games (Opera GX Games) | Image-first game catalog: big cover art cards, a featured banner, horizontal game rails, sort tabs like Updated / Trending / New | Their red-pink accent and dark GX look, logos, layouts pixel for pixel |
| my.superteam.fun (Superteam Malaysia) | Community energy: bold uppercase section headings, numbered pillar cards, live stat counters, dark theme | Their colors, photos, map art, Superteam branding (factions may show chapter names and logos only with permission) |
| Reddit r/place | Canvas UX: pinch to zoom and pan, tap a pixel to see who placed it, a bottom bar to confirm the placement, a visible timer or limit, an overview of the whole canvas | Reddit branding and their canvas images |

Rule: if a screen could be mistaken for one of these products at a glance, it is too close. Change it.

## Chosen direction

**Board D "Blackout Blue"**, display font **Unbounded** (picked by Zah on 13/12/2026, see #21). Board D: [node 35-2](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=35-2), Home hub D reference: [node 39-59](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=39-59). Foundations live on page `01 Foundations` and in `docs/design/tokens.json` (format: `docs/design/README.md`).

- Color: near-black base, blue leads every action, true red is the paint accent (paint moments only, never a button), error is orange-red and always comes with an icon and text.
- Type, 3 roles: Unbounded (display and wordmark), Be Vietnam Pro (UI and body), JetBrains Mono (labels and every number).
- Factions: A orchid square, B lilac circle, C pale lime triangle. The shape always travels with the color.
- A faction name shown in its faction color always has its shape glyph right before it. Some faction name vs text color pairs come close under color vision simulation, so the glyph is the second cue.
- Chips are not buttons: chips have near-square corners, an outline and a surface fill; buttons are solid blue with a rounded corner.
- Wordmark: Unbounded Black with wide tracking plus a red pixel mark, never plain Unbounded caps.

## Brand direction brief (input to the 00 Brief exploration)

- Name and slogan: **AZCADE**, "Many games. One world." App name: **Azcade Lobby**.
- Mood: arcade energy plus a territory war: many games feeding one shared world. Playful, competitive, mobile game feel.
- Palette: our own. Present 3 palette options to the maintainer before building components. Avoid red-pink as the main accent (too close to GX) and avoid the Solana purple-green gradient as the main identity (every Solana app uses it).
- Faction colors: the canvas needs a set of clearly different faction colors that stay readable on the canvas background and pass contrast for labels. Design these together with the palette.
- Type: one display face for headings, one readable face for UI. Both must support Vietnamese diacritics.

## Screens for the Canvas War MVP

1. Onboarding and sign-in (connect wallet, SGT check result, "not a Seeker" state)
2. Pick your faction (season info, faction cards with live pixel counts)
3. Home hub (featured game banner, game rails, your paint balance, season countdown)
4. Game detail (cover, "Made by <Dev> · Published by AZCADE", play button, paint you can earn)
5. Canvas (zoom and pan, faction territories, spray mode, paint left today, pixel info sheet, overview map)
6. Paint earned toast or sheet (after a game session reports a result)
7. Faction leaderboard (pixels, players, rank)
8. Profile (faction, paint stats, badges, Season Pass status)
9. Season Pass sheet (cosmetics only, price, buy with USDC)
10. Empty, loading, error and offline states for each screen above

All 10 are designed in Figma. Season 0 builds only screens 1, 2, 3, 5, 6 and 7 with their states; 4, 8 and 9 are built in Season 1 (decision 0003). Until then the home hub launches a game directly.

## Canvas UX rules

- Pixel color = the player's faction color for Season 1. No free palette.
- Spraying always shows the cost before confirm, and the remaining paint after.
- Placing many pixels: let the player select up to 32 pixels, then confirm once (one transaction).
- Live updates from other players must feel alive (a short pulse on changed pixels), but never move the player's viewport.
- Tap a pixel: show faction, time, and the player (short wallet or display name), never personal data.

## Accessibility

- Text contrast at least WCAG AA.
- Touch targets at least 44 x 44 px.
- Do not rely on color alone to tell factions apart in lists (add the name or an icon).
