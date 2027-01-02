# Design

**Design first, code second.** No app screen is built before its Figma frame is approved by the maintainer. Figma is the source of truth for UI and UX. Code follows Figma, the same way code follows `docs/API.md`.

The mobile sections from [Figma](#figma) to [Accessibility](#accessibility) describe **Figma v4.1**, approved by Zah on 14/12/2026 (#45 theme, #46 Apple Games patterns, #47 device games, achievements and categories). Product rules, like store first, no factions, paint, achievement paint and device games, live in decision 0007 (`docs/decisions/0007-*.md`, #48) and `docs/PRODUCT.md`. This file does not repeat them. Web sections (Builder publication states, Clean Studio v2, Store draft preview polish) are not v4.1 and carry their own approvals.

For the mobile Lobby, the refresh sections directly below win over v4.1 wherever they differ. The v4.1 text stays as history and for screens that were not redesigned.

## Mobile Lobby refresh (#440, #445)

The approved [mobile prototype](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3298-2)
is the source for Lobby on Android: [Returning](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3303-277),
[New player](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3303-462) and
[Offline](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3324-626).
The `mobileLobby` tokens capture frame-only layout and typography alongside the existing
`mobileLean` palette. They are not part of the historical v4.1 variable checksum.

The active Lobby flows use three colors (#484, PRs #489 and #497): red `#D61723`, paper `#F2F1EE` and ink `#121212`, plus opacity variants of them.
Ink is the page background, paper is text and light fills, and red is the accent, including action buttons, selection and the active tab icon.
Status text, errors included, uses paper, so always pair it with clear words and never rely on color. Game art, illustrations and brand artwork keep their own colors.
Exception: the theme does not override `tint.success`, `tint.warning`, `tint.error` or `tint.neutral`. Shared status chips and toasts outside the linked Lobby flows, such as on the hidden Rewards route, still use those v4.1 green, yellow, orange and gray fills. Paint chips there also keep the v4.1 `tint.paint`.
Values live in `mobileLobby` in `docs/design/tokens.json` and are mapped in `apps/mobile/theme/index.ts`. Use the tokens, not the hex values.

- The AZCADE wordmark and navigation artwork are bundled exports from the frame. The device renders status and gesture chrome.
- The Lobby uses Search and Profile in the header and three tabs: Lobby, Discover, and Library. Rewards is hidden in the redesigned Lobby by direction from the maintainer.
- The revised returning/offline frames put art, a fade, title and the compact Play/Open control on one card. The header shows a real cached profile initial when available, or a guest initial.
- The new-player hero uses live published titles. Returning and offline cards use the installed-game tracker and any catalog data available in the current app session. A cold offline start can still open tracked packages without invented names or artwork.
- Weekend picks, Watch, guest instant play, and studio story are optional rendering slots. The live route does not provide unsupported product data or callbacks. Test fixtures exercise the slots without entering the runtime catalog.

Foundation tokens in the `mobileLobby` namespace also capture verified measurements and colors
from [foundations](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3349-3),
[actions](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3350-11),
[Discover](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3303-619)
and [Search](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3305-3559).

## Mobile Profile and Sign in (#448)

[Profile and settings](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3308-2),
[Achievements](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3308-590)
and [Sign in](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3308-726)
use the refreshed mobile profile tokens. Sign in uses the exact Figma artwork and wordmark, and preserves MWA/SIWS and guest browsing.
Profile keeps supported wallet, Game Preferences, Library and license actions; the Settings route, opened from Manage in Library, reuses the same settings group and works for guests. The device games toggle and consent sheet are no longer in active flows (#505, PR #508).
Profile activity, badges, aggregate play time and achievement completion rates require data providers before being shown live.
Achievements uses real game and achievement data and the existing tracked-package Open action.

## Mobile onboarding (#449)

The five revised [onboarding frames](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3303-2)
cover Welcome, Taste, Player pass, Verified and No SGT. The `/onboarding` route uses the existing MWA/SIWS
flow and renders completion only from a real player response. Guests can enter the existing public Lobby directly.
On a fresh install the entry resumes Welcome → Taste → Wallet from versioned local storage. Taste stores
only supported preference IDs and does not claim live recommendations. Guests, Verified and No SGT users
finish when they enter Lobby. Reopening a pending wallet result requires a current player response; without
a live session, wallet connection is shown again. An explicit Lobby exit during an unavailable profile response leaves onboarding unfinished; it does not infer a verification outcome. Completion and preferences survive an app update and are
independent of wallet sign-out. A failed completion save leaves the user on the current step to retry. Onboarding
does not interrupt the result or Lobby with the legacy device-discovery prompt. Game Preferences is a row in Settings
and Profile (#487, PR #493). It reopens Taste to edit the local choices: Continue saves, Skip and Android Back discard.
Live recommendation mapping is still pending. For QA, run the Expo dev server with `EXPO_PUBLIC_INTERNAL_QA=1`, then select **Reset AZCADE onboarding** in the React Native developer menu. This clears only the onboarding record and reloads the app. Release builds have no reset route or control.
Prototype copy about instant play, playtime and linked reviews does not appear as a production capability.

## Figma

- File: [AZCADE on Figma](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE)
- Mobile Lobby source: [11 Mobile · Prototype](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3298-2) and [12 Mobile · Components](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=3349-2). Build redesigned mobile screens from these two pages. The v4.1 pages and boards below are history for those screens.
- v4.1 pages: `01 Foundations`, `02 Components`, `03 Screens`, `04 Prototype`, `05 Web` (builder web), `v4 Mock art (MOCK)`. `00 Brief`, `v3 Final theme`, `v3 Fresh directions` and `99 Archive` are history; never build from them.
- Boards: [v4 patterns](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2217-6408) and [v4.1 parts](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2250-57340) on `02 Components`. Previews: [v4 preview board](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2243-24734) and [v4.1 preview board](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2277-31936) on `03 Screens`.
- Tokens: every color, text style, spacing, radius and effect is in `docs/design/tokens.json` (format and check: `docs/design/README.md`). Never hardcode a color, size or font that is not a token.
- Frames are 412 dp wide with 16 dp side margins (380 dp content). The real Seeker density, width and safe areas are `[TBD: measure on a real Seeker]`.
- All game names, art, prices, counts and player data in Figma are **MOCK**. Numbers we do not have are shown as `[TBD]`.

## Theme

The mobile app has one dark theme. There is no mobile light mode: do not build a theme switch or light tokens. The Figma color collection `AZCADE color` has a single mode.

> **Superseded for the mobile Lobby (#484, PR #489).** The Page, Surface, Text, Action, Paint and Tints rows below record the v4.1 palette. In the mobile app, red leads actions instead of blue, and errors use paper text instead of orange. See [Mobile Lobby refresh](#mobile-lobby-refresh-440-445). This also replaces later mentions in this file of mobile red being only for paint or mobile errors being orange. Web rules are unchanged.

| Layer | Tokens | Use |
|---|---|---|
| Page | `color.base.bg` | Every page background |
| Surface levels | `color.surface.default` (1), `raised` (2), `elevated` (3), `overlay` | Cards and rows; wells and locked badges; sheets, pressed rows and solid toasts; dialogs and menus |
| Text | `color.text.primary`, `muted`, `onAccent`, `onArt`, `onArtMuted` | Main, secondary, on light fills, on art and colored cards |
| Action | `color.action.primary`, `pressed`, `text`, `onTint`, `glow` | Blue leads every action. Links use `action.text` |
| Paint | `color.paint.accent`, `text`, `onAccent` | Red is for paint moments only (earn, spray, balance). Never a button fill |
| Tints | `color.tint.*`, `color.control.*` | Translucent fills for selected, pressed, tinted and secondary buttons, toggles, segments |
| Glass material | `color.surface.glassControl` + `effect.surface.glassBlur` + `color.border.glassEdge` | Floating controls: tab bar, search button, map buttons, glass pill |
| Sticky header | `color.material.header` + `effect.v3.material.header` + `color.border.default` | Large title header after scroll |
| Elevation | `effect.v3.elevation.card`, `effect.v3.elevation.sheet`, `effect.v3.glow.primary` | Cards on bg, sheets, primary button glow |
| Scrims | `color.scrim.artClear` to `color.scrim.art`, `color.scrim.modal` | Text over art, dim behind sheets |

**Ambient glow per game.** Game detail and the feature card take their glow from the game: a radial gradient `color.game.<slug>.ambient` to `ambientSoft` to `ambientClear`, ending in `color.game.ambientEnd`. The Game detail header is a vertical gradient `header` to `deep` to the page. Ranked chart cards use `card`, `cardTop`, `cardNumeral`, `cardText`. Media cards use `bar` and `barText`. Today these exist for the 6 MOCK games; real games get theirs from their art, source `[TBD API]`.

**Categories** have their own `color.category.<slug>.card` and `cardTop` (12, GameFi first). **Achievements** use `color.achievement.gold`, `goldDeep`, `onGold` and `text`.

**Map.** The canvas is drawn over our own vector map style: `color.map.land`, `water`, `park`, `road`, `roadMajor`, `label`, `grid`. Player pixels are the only loud color on the map. The tile provider is `[TBD]` (decision 0007).

**Palette.** The 32 pixel colors are `color.canvas.palette.00` to `31`. The 10 colors marked `outline` are under 3:1 on the empty canvas; their swatch gets a 1 dp `color.canvas.swatchEdge` outline.

**Deprecated.** `color.faction.*` and `color.tint.faction*` stay in Figma only so archived frames render. Never use them.

## Type

Three families, all SIL OFL 1.1 with the Vietnamese subset:

- **Unbounded**: display titles and the wordmark only.
- **Be Vietnam Pro**: all UI text, including buttons.
- **JetBrains Mono**: numbers, wallet addresses, mints and coordinates only. Never for words.

Every text style token (size / line height in dp, tracking in percent):

| Token | Font | Size / line | Tracking, case | Use |
|---|---|---|---|---|
| `type.wordmark` | Unbounded Black | 28 / 32 | +12%, caps | AZCADE wordmark with the red pixel mark |
| `type.display.hero` | Unbounded Bold | 26 / 32 | -1% | Hero titles on art, max 2 lines |
| `type.display.xl` | Unbounded Black | 32 / 36 | -2%, caps | Large display titles |
| `type.display.lg` | Unbounded Bold | 24 / 28 | -1%, caps | Display section titles |
| `type.display.md` | Unbounded Bold | 20 / 24 | 0 | Display numbers and short titles |
| `type.display.rank` | Unbounded Bold | 112 / 112 | -4% | Rank numeral on the Ranked chart card |
| `type.ui.largeTitle` | Be Vietnam Pro Bold | 34 / 40 | -1% | Page large title |
| `type.ui.sectionTitle` | Be Vietnam Pro Bold | 22 / 28 | -0.5% | Section title with chevron |
| `type.ui.title` | Be Vietnam Pro SemiBold | 17 / 24 | 0 | Card, row, sheet and toast titles |
| `type.ui.body` | Be Vietnam Pro Regular | 15 / 22 | 0 | Body and subtitles |
| `type.ui.bodyStrong` | Be Vietnam Pro Medium | 15 / 22 | 0 | Emphasis, meta over art |
| `type.ui.caption` | Be Vietnam Pro Regular | 13 / 18 | 0 | Helper text, meta, chip counts |
| `type.ui.eyebrow` | Be Vietnam Pro SemiBold | 13 / 18 | 0 | Sentence case eyebrow, field labels |
| `type.ui.eyebrowCaps` | Be Vietnam Pro SemiBold | 13 / 18 | +6%, caps | Caps eyebrow over hero titles and section headers |
| `type.ui.pill` | Be Vietnam Pro Bold | 15 / 20 | 0 | Pill button label (Get, View, Play, Open) |
| `type.ui.button` | Be Vietnam Pro Bold | 17 / 22 | 0 | Full width button label |
| `type.ui.action` | Be Vietnam Pro Bold | 17 / 24 | 0 | Secondary action row label |
| `type.ui.micro` | Be Vietnam Pro Regular | 11 / 14 | 0 | Map attribution and legal only, never smaller |
| `type.mono.numberXl` | JetBrains Mono Bold | 28 / 32 | 0 | Paint balance |
| `type.mono.numberLg` | JetBrains Mono Bold | 20 / 24 | 0 | Rank, pixel count, paint today |
| `type.mono.numberMd` | JetBrains Mono Medium | 15 / 20 | 0 | Inline numbers and coordinates |
| `type.mono.value` | JetBrains Mono Medium | 15 / 20 | 0, no case change | Wallet addresses, mints |
| `type.mono.label` | JetBrains Mono Medium | 12 / 16 | +8%, caps | Legacy v2 |
| `type.mono.labelStrong` | JetBrains Mono Bold | 12 / 16 | +8%, caps | Legacy v2 |
| `type.mono.eyebrow` | JetBrains Mono Medium | 11 / 14 | +8%, caps | Legacy v2 |
| `type.web.display` | Unbounded Black | 56 / 64 | -1% | Builder web (05 Web, #44) |
| `type.web.h1` | Unbounded Bold | 40 / 48 | -1% | Builder web |
| `type.web.h2` | Unbounded Bold | 28 / 36 | 0 | Builder web |
| `type.web.h3` | Be Vietnam Pro Bold | 20 / 28 | 0 | Builder web |
| `type.web.lead` | Be Vietnam Pro Regular | 20 / 32 | 0 | Builder web |
| `type.web.body` | Be Vietnam Pro Regular | 17 / 28 | 0 | Builder web |
| `type.web.code` | JetBrains Mono Medium | 14 / 22 | 0 | Builder web |

Spacing is a 4 dp based scale (`spacing.0` to `spacing.11`: 0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64). Radius: `radius.card` (16) for rows and small cards, `radius.cardLarge` (24) for image-first cards, `radius.sheet` (24) for sheet tops, `radius.button` (12) for full width buttons, `radius.full` for capsules.

## Patterns (v4)

The store follows Apple Games patterns, in our own colors, art and type. Each pattern is a component on `02 Components`; build from the component, not from a screenshot.

| Pattern | Component | Notes |
|---|---|---|
| Full bleed fan hero | [Fan hero](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2218-6550), [Glass pill button](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2218-6478) | Top of Home, under the status bar, no inset card. Three fanned key art panels, a `type.display.hero` title and one wide glass pill. The large title and avatar sit on top |
| Section header with eyebrow | [Section header v4](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2228-6503) | Optional colored eyebrow with icon, `type.ui.sectionTitle` title, chevron when it opens a page |
| Big icon row | [Big icon row](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2228-6504) | Continue playing. 96 dp icons, no labels, scrolls sideways, last icon cut at the edge on purpose. Device games carry the On device badge |
| Feature card | [Feature card](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2229-6497) | Glowing illustration, centered title and body |
| Category tiles | [Category tile](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2229-6540), [Category list row](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2250-57451) | 12 categories in this order: GameFi, Action, Puzzle, Adventure, Casual, Strategy, Racing, Sports, Card, Board, Multiplayer, Retro. Two row grid that scrolls sideways on Home; list rows on the Categories page |
| Live card | [Live card](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2229-6541) | Canvas live on Home: a map crop with player art, with the title and chip under it |
| Ranked chart card | [Ranked chart card](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2217-6542) | Top charts and Top paid. Two per row, huge `type.display.rank` numeral behind a tilted icon |
| Media card and row card | [Media card](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2217-6743), [Row card](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2217-6746) | Screenshot over an art tinted bar, with row cards stacked under it. The whole card is the target |
| 2 column media card | [Media card 2 column](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2217-6749) | Two per row. Bottom row: icon on the left, View on the right, bottom aligned |
| Floating capsule tab bar (superseded) | [Tab bar v4](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2217-6479) | Superseded for the mobile Lobby by three tabs: Lobby, Discover, Library, with Search and Profile in the header (#440). v4.1 history: glass capsule over content with 4 tabs: Home, Canvas, Library, Search. Search is a tab, not a separate button |
| Chip row | [Chip row](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2228-6530), [Category chip](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2228-6529) | Under the Search hero and on category pages. Scrolls sideways, exactly one chip selected |

v4.1 parts: [On device badge](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2254-6674), [Row card device](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2254-6761), [Library filter](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2254-6812), [Paint note](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2254-6813), [Device games sheet](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2255-6725), [Device games state](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2255-6787), [Achievement badge](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2265-6755), [Achievement row](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2265-6789), [Achievement toast](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2266-6782) (In app or SDK overlay, Reward or Cap reached), [SDK overlay spec](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2266-6783), [Game achievements card](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2266-6793), [Profile achievements](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2266-6834).

## Rules

- **Small buttons sit on the right.** Pills like Get, View, Play and Open go at the end of their row or card.
- **Icon left, button right.** In a bottom row with an icon and a button, the icon goes left and the button right.
- **Full width stays full width.** Full width primary buttons (`Button`, Hierarchy=Primary) keep the full content width.
- **Primary on the right.** In a button pair, the primary action goes on the right and the secondary (Ghost) on the left.
- **Touch targets** are at least 44 x 44 dp (`spacing.touchTargetMin`). Small visuals get a larger hit area.
- **Contrast:** text at least 4.5:1, icons and control edges at least 3:1. `node docs/design/check-tokens.mjs` checks the token pairs.
- **No dashes in copy.** No em dash or en dash in any user facing text. Use commas, colons, parentheses or periods.
- **Tokens only.** No raw colors, sizes, fonts or effects in code. If a value is missing, add it in Figma first, then to `tokens.json`.
- **Paint red is never a button (v4.1, superseded for the mobile Lobby by #484).** Mobile actions use the red accent. v4.1 errors are orange (`color.status.error`) with an icon and text; mobile errors now use paper and still need clear text.
- **Numbers in mono,** words in Be Vietnam Pro. Unknown numbers show `[TBD]` in design and never a made up value in code.

## Screens and states

Every screen lives on `03 Screens` in its own section; the frame codes below match the frame names. The clickable flow is on [04 Prototype](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=1-5). **Data source** says where the content comes from: MOCK means Figma mock data with no backend yet. Endpoints named here exist in `docs/API.md` today but were written before decision 0007; the backend area (#5) owns their changes. `[TBD]` means no contract exists yet.

| Screen | Figma | States | Data source |
|---|---|---|---|
| Sign in | [1 Sign in](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=859-3494) | 1a Idle, 1b Connecting, 1f Wallet cancelled, 1g No compatible wallet, 1h Connected, 1i Waiting for signature, 1j Checking your Seeker, 1c Create player account, 1d Not a Seeker, 1e Error | Mobile Wallet Adapter; `POST /v1/auth/challenge`, `POST /v1/auth/verify` (SGT check) |
| Home | [2 Home](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=863-4471) | 2a Default, 2b Full scroll, 2c Loading, 2d Error, 2e First visit, 2f Paint chip sheet, 2g Scrolled (sticky glass header) | MOCK. Games from `GET /v1/games`; hero, picks, charts, live card and categories API `[TBD]`; paint from `GET /v1/me` |
| Game detail | [3 Game detail](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=870-10423) | Free: 3a Not installed (Get on dApp Store), 3b Installed (Play). Paid: 3d Not bought (price), 3i Purchased (Play). 3c Offline, 3k Scrolled. Achievements card on 3b, 3i, 3k | MOCK. `GET /v1/games/:slug`; price and owned state API `[TBD]`; installed state read on the device `[TBD]` |
| Purchase sheet | [3 Game detail](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=870-10423), component [Purchase sheet](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2043-29561) | 3e Review, 3f Approve in wallet, 3g Purchase complete. Edge cases: 3h Not enough balance, 3j Payment failed | MOCK price. Currency `[TBD: USDC or SOL]` (decision 0007); purchase endpoint `[TBD]`; signing through Mobile Wallet Adapter |
| Play and paint earned | [4 Play and paint earned](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=869-9558) | 4a Mock round, 4b Checking your round, 4c Paint earned, 4d Daily cap reached, 4e Round not verified, 4f Could not check, 4g Toast on Home. Paint pending: no frame yet, see [Paint pending](#paint-pending) | `POST /v1/sdk/sessions`, `POST /v1/sdk/sessions/:id/result`; `PAINT_CAP_REACHED` from `docs/API.md`; pending (HTTP 202) from open PR #36, not in `docs/API.md` yet; other codes `[TBD]` (backend #5) |
| Library | [5 Library](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=1367-15916) | 5a Default, 5b Sort menu, 5c Loading, 5d Empty, 5e Scrolled. Device games: 5f All, 5g On device filter, 5h None found, 5i Device games off (Turn on) | MOCK. Played and owned games API `[TBD]`; device games from the phone only (opt in, never uploaded) |
| Search | [6 Search](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=1367-16294) | 6a Categories (no query), 6b Results, 6c No results | MOCK. Search and `games[].category` API `[TBD]` |
| Categories | [10 Categories](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2274-34375) | 10a All (12 list rows) | MOCK. Category list and counts API `[TBD]` |
| Canvas map | [7 Canvas](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=866-8801) | Zooms: 7w World (heat dots, pixels hidden), 7a City (pixels visible), 7c Spray zoom. Spray: 7d 3 pixels selected, 7e Approve in wallet, 7f Signing 2 of 3, 7g Partial success, 7h Not enough paint, 7i Sprayed. Pixel info: 7j Painted (color, last sprayed by, when), 7k Empty. 7m Loading tiles, 7n Offline | MOCK map and pixels. `GET /v1/canvas/:seasonId/snapshot`, `POST /v1/spray/build` (to change for the world map, backend #5 and contract #4); map tiles provider `[TBD]` |
| Ranks | [7 Canvas](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=866-8801) | 7o Default (player leaderboard), 7p Loading, 7q Error, 7r Empty | MOCK. Player leaderboard by pixels sprayed, API `[TBD]` |
| Profile | [8 Profile](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=865-6230) | 8a Default (with Profile achievements), 8b Loading, 8c Error, 8e Disconnect confirm, 8f Offline | `GET /v1/me`; achievements and paint from achievements `[TBD]` |
| Settings | [9 Settings](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2041-22551) | 9a Top, 9b Full scroll, 9c Open source licenses, 9d Disconnect confirm, 9e Scrolled. Achievements toggle; "Show games on this device", off by default | Local settings on the device |
| Device games | [11 Games on this device](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2274-34511) | 11a Opt in sheet after sign in, 11b Opt in sheet from Library, 11c Device game detail (Open on the right, Paint note, no paint and no achievements) | The phone's installed app list, read only after opt in, kept on the device. "Played" needs usage access `[TBD]` |
| Achievements | [12 Achievements](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2274-35296) | 12a List (unlocked, locked with progress, secret), 12b SDK overlay toast, 12c Daily cap reached (unlocks, no paint), 12d In app toast | AZCADE SDK games, API `[TBD]`. Paint per achievement and rarity `[TBD]` (decision 0007) |
| Season Pass | Not in Figma v4.1 | `[TBD]` | `[TBD]`. Cosmetic only (`docs/PRODUCT.md`) |

### Builder publication states (05 Web)

Zah approved the five additional publication states in [#92](https://github.com/doandanh-zah/azcade/issues/92#issuecomment-7742733038) on 15/12/2026. These approved frames extend the existing builder web designs; the existing Draft, In review, Changes requested and Live references remain valid. Implementation is tracked in [#103](https://github.com/doandanh-zah/azcade/issues/103).

| State | 1440 layout | 1024 layout |
|---|---|---|
| Approved awaiting publication | [Approved, 1440](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-4802) | [Approved, 1024](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5451) |
| Publishing | [Publishing, 1440](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-4931) | [Publishing, 1024](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5576) |
| Publication failed | [Failed, 1440](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5060) | [Failed, 1024](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5701) |
| Rejected | [Rejected, 1440](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5189) | [Rejected, 1024](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5826) |
| Withdrawn | [Withdrawn, 1440](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5318) | [Withdrawn, 1024](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2642-5951) |

The content order is game/header, review and publication outcome with next step, current live version, compact artifact identity, then reward context. Artifact rows show a label and one value, without duplicate `[TBD]` text or clock icons for non-time fields. Reuse the existing components, tokens and product fonts at both widths.

Review and publication remain separate. A previous live revision stays visible while its replacement is reviewed, publishing or failed; withdrawn or superseded versions must not appear as currently live. Artifact identity covers revision, package, version, SHA-256, signing certificate and destination. Unknown values remain `[TBD]`; sample data and art remain **MOCK**. Builder views grant no admin publication or retry capability.

Frame approval permits UI implementation, not a declaration of complete action/prototype coverage, backend deployment or a working MVP. Follow the [APK catalog pilot API contract](API.md#apk-catalog-pilot-proposal-stage-1) for runtime integration. Catalog publication establishes neither dApp Store approval nor reward eligibility, and does not authorize public APK delivery or real transactions.

### Paint pending

A round result can come back as **pending** (HTTP 202) before the paint is confirmed onchain. Source: the open backend PR #36 (`202 { "status": "pending" }`, retry the same request with backoff). It is not in `docs/API.md` yet; follow `docs/API.md` once #36 merges. No Figma frame exists for it yet, so build it by this rule until one does:

- On the paint earned screen (section 4), show "Paint pending" in place of the confirmed amount. The exact layout waits for a Figma frame.
- Do not add the paint to the paint chip or balance while it is pending.
- When the result confirms, update the paint chip (and the screen, if still open) to the confirmed amount; if it confirms as capped or rejected, show the matching state (4d, 4e).
- Pending never blocks the player: they can leave the screen, and the chip updates when the paint confirms.
- The final response shape and the retry timeout follow `docs/API.md` after #36 merges; the timeout is `[TBD]` (backend #5).

Copy on every screen is English first, plain and short. Toast copy for the cap: "Daily paint cap reached. No paint today."

## Canvas UX rules

- One shared canvas on a world map. Any player sprays any of the 32 palette colors; later sprays overwrite.
- Spraying always shows the cost before confirm, and the remaining paint after.
- Placing many pixels: select up to 32 pixels, then confirm. Pixels across map chunks may need more than one signature (7f).
- Live updates from other players get a short pulse on changed pixels, but never move the player's viewport.
- Tap a pixel: the pixel info sheet shows the color (palette name and index), "Last sprayed by" (short wallet, display name `[TBD]`) and when (`[TBD API]`). An empty cell says nobody has sprayed it yet. Never show personal data.
- At world zoom pixels are hidden and shown as heat dots; they appear from city zoom in.

## References (learn the pattern, never copy the look)

| Reference | Borrow | Do not copy |
|---|---|---|
| Apple Games app | Store structure: full bleed hero, section headers with eyebrows, big icon rows, ranked charts, media cards, floating capsule tab bar with Search as a tab | Apple colors, icons, art, SF type, exact layouts |
| gx.games | Image-first game catalog, featured banner, game rails | Their red-pink accent, logos, layouts |
| Reddit r/place | Canvas UX: zoom and pan, tap a pixel to see who placed it, a bottom bar to confirm, a visible limit | Reddit branding and their canvas images |

Rule: if a screen could be mistaken for one of these products at a glance, it is too close. Change it.

## Accessibility

- Text contrast at least 4.5:1, icons and control edges at least 3:1.
- Touch targets at least 44 x 44 dp.
- Never use color alone: status always has an icon and text, palette swatches under 3:1 get an outline.
- `type.ui.micro` (11 dp) is the smallest text, for map attribution and legal only.


## Clean Studio v2 web scope (#221, #223)

Zah approved the Clean Studio v2 implementation handoff for [07 Web Redesign v2](https://www.figma.com/design/lFb9UsHFPjcHfZy5XauZIL/AZCADE?node-id=2750-2). New web implementation uses only that page; older web pages remain reference history. This approval covers the supplied web palette and the existing AZCADE font families. It does not activate admin, social auth, APK upload, publication or transactions.

The separate `web` token namespace records the supplied handoff values, not a newly verified Figma variable export. The original mobile groups, export counts and checksum remain unchanged. Figma connection was unavailable during this token preparation; layout and assets require actual design-context reads before implementation.

| Web role | Token |
|---|---|
| Page, surface, separator | `web.color.background`, `surface`, `border` |
| Primary, secondary, muted text | `web.color.text.primary`, `secondary`, `muted` |
| Black primary action, white label | `web.color.action.primary`, `onPrimary` |
| Pixel mark and danger/error accent | `web.color.accent`, `danger` |
| Dark admin header/sidebar and text | `web.color.admin.header`, `sidebar`, `text` |
| Existing font families | `web.type.display`, `ui`, `mono` |
| Supplied 1px separator and 7px status dot | `web.dimension.hairline`, `statusDot` |

The web red/error allowance is scoped to Clean Studio only. Mobile paint red remains reserved for paint moments and mobile errors stay orange. Web primary actions use black, never the red accent. Red errors always include readable explanatory text; muted text and red are not approved as small body text on white without a contrast-safe treatment. Decorative separators do not substitute for sufficient input boundaries or focus indicators. Do not invent missing layout dimensions, status colors or typography sizes; resolve them from the approved page before adding tokens.


### Store draft preview polish (#235)

Zah explicitly requested visible theme colors and a live store appearance preview. Palette choices use the six server theme keys and scoped web aliases to the existing approved game base/card/bar colors. The original mobile mirror is unchanged. The preview uses owned metadata and approved artwork only, updates locally without saving or publishing, and preserves form focus. Missing artwork remains a placeholder. Listing geometry follows frame 2750:457: sidebar 260, columns gap 48, preview 300 with 18 padding and 264 by 165 art. On narrow screens the preview precedes form fields so it is discoverable.

## Web Round 3 · #462

Review source is page 10, node 3265-2. Landing 3285-2 uses a 1294 by 3556 reference canvas. The supplied v2.4.0 export at 61b945c supplies the arcade colors (01) and workspace colors (05 and 08). Use web.color.round3.arcade, cream, secondary and tile for public content, and workspace, panel, stroke, text and muted for Studio and review. The primary action uses action with a light label. Use existing web.type.display and web.type.ui aliases.

Studio 3270-5865 and review 3270-8296 share workspace roles. Simulated Lobby cards keep their own theme and never change the workspace palette. These are export-derived values. A fresh variable inspection, final media approval and exact type measurements remain open. No mobile mirror or current screen changes in the token slice.
