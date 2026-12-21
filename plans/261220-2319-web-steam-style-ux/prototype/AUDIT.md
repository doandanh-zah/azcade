# Prototype audit against PRODUCT.md

Prototype: `prototype/index.html` (single file, open directly in a browser). Use the "Prototype controls" panel to switch seeds, catalog states and failure toggles.
Validated with a headless end-to-end scenario (signup, create, listing, upload, submit, withdraw, reject, appeal, approve, go live, new revision, unpublish, handoff, wishlist). No JS errors.

## 1. Screens implemented

- Player: Storefront home, Catalog (search and categories), Game page, Handoff modal (QR), Phone QR target page (`#/phone/:slug`), Waitlist.
- Auth: Login (Privy and wallet), cancelled and error states.
- Studio: Dashboard (empty and returning), New game, Workspace tabs (Overview, Listing with live preview, Media, Build, Pricing, Revisions, Settings and IDs).
- Admin: Queue tabs (Needs review, Appeals, Publishing, Rejected, Live), Inspect (game page preview plus build facts).
- Modals: pre-flight submit, withdraw, appeal, approve summary, reject (reason chips, 1000 character counter), unpublish, appeal decision, go-live celebration.

## 2. Flows implemented

- Player: browse, open a game, "Get on Seeker" handoff, QR target page with "Open in Azcade Lobby" or "Install Azcade Lobby" (decision 26), wishlist.
- Dev first run: sign in, empty Studio, create a game, checklist with one next action.
- Listing and build: autosave with "Saved" state, preview equals the game page, APK upload with phases and up-front type and size rejection, retry on failure.
- Submit, review, go live: pre-flight, In review, withdraw, reject with quoted reason, appeal, admin reopen or keep, approve, publishing, live celebration.
- Update a live game: new revision while the live one stays live, unpublish with reason.

## 3. States implemented

Catalog: ok, loading, empty, error. Trending row on or off. Lobby installed or not. Upload: hashing, presign, uploading %, confirming, checking, passed, failed, uncertain. Revision pills: draft, in review, changes requested, approved, publishing, publish failed, live, previous, unpublished, appeal. Public page: live, no longer available.

## 4. Requirements not represented

- Season 0 band on the storefront.
- Send link to phone (route undecided, open question 5).
- Publish failed detail for the dev (only admin "Retry publish").
- Account and Analytics pages.
- Full appeal thread (one message each way only).
- Real review writing form (open question 3).

## 5. Assumptions

- Wishlist is local only; toast says "player sign-in TBD".
- Reviews are MOCK and labeled "Installed via Lobby".
- An appeal is resolved by admin "Reopen review" or "Keep rejection" with a required reply.
- "Start fixing" after a rejection creates revision v+1.
- Media is simulated with Add/Replace buttons; asset sizes show `[TBD]`.
- Game page route is `#/game/:slug`.
- Admin link is visible in the nav for the prototype only.

## 6. Deviations from PRODUCT.md

- Media sits in its own tab instead of inline in the listing editor.
- The listing preview is a scaled copy of the game page, not a device frame.

## 7. UX problems discovered

1. A live game had no way to start a new revision from Overview. Fixed: "New revision" button.
2. Unpublishing while a draft exists was ambiguous. Fixed: it marks the live revision and the banner explains the draft.
3. The "Continue: ..." next action label gets cut to three words; long step names need a shorter label set.
4. Wishlist has no identity model; it cannot survive device change until player sign-in is decided.
5. The checklist says "Media" but the media work happens in another tab; the link from checklist item to tab must be explicit.
6. "Publish failed" leaves the dev with nothing to do; they need a status line and an expected time, even if only admin can retry.

## v2: "Cartridge Vault" restyle (agy direction) and codex assets

Re-validated after the restyle: the same end-to-end scenario passes with no JS errors, and nothing overflows at 390px.

- **Visual direction:** Unbounded headings, Be Vietnam Pro UI text and JetBrains Mono for data. Obsidian surfaces with a rim highlight and pixel grain. Fictional 2:3 posters made from the codex covers. Paper developer band with the build-to-pocket illustration. Red is limited to the logo, the FEATURED and NEW badges, the hero slash, the 30% tier and the go-live moment.
- **Storefront hero:** a spotlight switcher (hover or click) drives a CSS 2.5D Seeker handset that tilts with the pointer. This is the lightweight version of agy's wow idea 1, without Three.js.
- **Pixel-World Backlight:** a WebGL shader of about 40 lines, tinted with the spotlighted game's color on Home and on the game page. It pauses when offscreen, freezes under reduced motion, caps the device pixel ratio at 1.5, and clamps luminance below 14%.
- **Motion:** View Transitions between routes, `@starting-style` on modals, spring tile hovers, toast entrance, and a one-shot canvas pixel burst on go-live. All of it is off under `prefers-reduced-motion`.
- **Assets used** (`assets/`, WebP, about 1.1 MB total):
  - 6 covers;
  - 3 heroes (boot sequence on login, after hours on the waitlist band, pocket worlds on the handoff modal);
  - 3 empty states (studio first run, catalog no results, admin queue clear);
  - 6 pixel status icons sliced from the sheet;
  - 2 textures.
- **GIFs:**
  - `go-live-launch.gif` (74 KB): a downloadable launch card in the go-live modal (agy idea 2).
  - `go-live-storyboard.gif`: a motion reference only, not used in the UI.

### New scope added from the agy review (beyond PRODUCT.md, needs maintainer confirmation)

- "Why AZCADE picked this" editor's note and Seeker-fit tags on game pages.
- Desktop or Seeker toggle on the listing preview.
- Admin: Live vs candidate field diff, continuity checks (package, signing key, versionCode) and keyboard triage (A, R, J, K).
- Download launch card in the go-live modal.

### Not taken from agy (yet)

- Three.js handset.
- Client-side APK pre-flight inspector.
- Per-revision "What's new" field.
- Multipart uploads.
- Dynamic OG images.

These need a dependency, an API change or a backend change.

### New UX notes

- The handset preview repeats the poster art the switcher already shows. On narrow screens it pushes the rails far down; on mobile, consider hiding it or shrinking it to a strip.
- Gallery screenshots are still gradient placeholders: real screenshot slots are needed before this can be judged.

## v3: Figma v4.1 store and Clean Studio v2 (2026-12-21)

The Cartridge Vault version is archived as `index-cartridge-vault.html`. `index.html` now follows the two approved design systems:

- **Player store (dark):** Figma v4.1 mobile patterns from `docs/DESIGN.md` and `apps/mobile/components/ui/cards.tsx`, scaled to web. These are the fan hero, section headers with eyebrow, media cards (1 and 2 column), ranked chart cards, category tiles, row cards, chip row, feature card and the v4 game detail (gradient header, 96px icon, glass Wishlist and Share). Per-game glow uses `color.game.<slug>.*` and category tiles use `color.category.<slug>.*`.
- **Studio and Admin (light):** Clean Studio v2 `web.*` tokens. These give black primary buttons, a 7px status dot, a dark admin header, sidebar 260, and an editor with a 300px preview and 48 gap.
- **Tokens:** `gen-tokens.mjs` generates `tokens.css` (448 custom properties) from `docs/design/tokens.json`. No hardcoded colors.
- **Removed from the agy version:** the WebGL backlight shader, the tilting handset, the red slash and the pixel grain. Status badges are no longer red, because red is reserved for $AZC moments (store) and the mark and errors (studio).
- **Kept:** the go-live pixel burst and launch card GIF, the admin diff with A/R/J/K shortcuts, and the mobile preview toggle.
- **Figma access:** the Figma file could not be read (no connector auth, no token). Node 866-8801 is "7 Canvas", which is not a store screen. The layouts come from DESIGN.md, the tokens and the mobile code, so the exact desktop frame proportions are [TBD: check against Figma].
- **Verified:** the e2e harness passes all steps with no JS errors, and at 390px nothing overflows the page.

### Update: color theme from Figma 09 (2026-12-21)

The Figma file was read through the connector (a copy of AZCADE). It has newer pages than DESIGN.md lists: "08 Mobile Lean v1 (red)" and "09 Web · Indie Publishing". As the maintainer asked, only the 09 **colors** are applied, to every route (`body.t-indie`, values in `indie-tokens.css`): background `#190C10`, surface `#28151B`, border `#9F7779`, text `#FFF0DD`, muted `#E3C8BC`, red `#F35B52` (primary actions, with ink `#200B10` text). Layout, shapes and type are unchanged: the maintainer will restyle them. These 09 variables are not in `docs/design/tokens.json` yet.

### Update: codex direction approved by the maintainer (2026-12-21)

- Store landing follows codex v1 `01-landing-desktop`: slanted headline, featured hero as an auto carousel (6s, crossfade, dots fill as a timer, pauses on hover/focus, off for reduced motion), Netflix-style rows, the Figma mobile category tiles and row cards, and a "Publish on AZCADE" fee strip. The header logo is the AZCADE "A" mark again.
- New `#/developers` page follows codex v2 `03-for-developers`, with added visuals: an animated APK to review to store flow, the build-to-pocket illustration, revenue split bars (85/15, 70/30), a two-lane "live stays live" chart and the 121,000+ Seekers figure (source in `docs/STRATEGY.md`).
- Studio first run merges codex v1 and v2 `08-studio-first-run` (cartridge box art cropped from the v1 mockup into `assets/first-run-cartridge-box.webp`).
- Game page follows codex v2 `04-game-page`: media stage with thumbnails, a sticky "Get on Seeker" panel (QR, facts, Earns $AZC), About and Editors' note, reviews, and "Similar games" rows. Clicking a card morphs its art into the game page art (View Transition `vt-art`).
- Browse follows codex v2 `06-browse`: art card grid, category chips and an "Earns $AZC" filter switch.
- The fee numbers (15% and 30%) on the landing and developers pages still need their decision record.

### Update: site map, roles and landing motion (2026-12-21)

**Three separate areas, one shell each, no shared nav:**

| Area | Who | Routes | Shell |
| --- | --- | --- | --- |
| Public site | Anyone | `#/` landing, `#/catalog`, `#/game/<slug>`, `#/categories`, `#/developers` | Top nav: Games, For developers, search, Sign in (or Dashboard when signed in) |
| Studio | Developer session | `#/dashboard`, `#/studio`, `#/studio/game/<id>/<tab>`, `#/studio/tools`, `#/new` | Left sidebar: Dashboard, Games, Builder tools, Publishing guide, account, Sign out |
| Review console | Admin session | `#/admin`, `#/admin/inspect/<id>` | Admin bar plus queue tabs in a sidebar |
| Sign in pages | Signed out | `#/login`, `#/admin/login` | Logo-only bar |

- Developer sign in lands on `#/dashboard` (or the page that sent you there, via `?next=`). The dashboard has KPI tiles (Live, In review, Action needed, Drafts, plus Installs and USDC earned as `[TBD]`), the Action needed table, a Recent activity feed and links to Games, Builder tools and the publishing guide.
- Studio and admin routes are guarded. Signed-out developers go to `#/login`. Anyone without an admin session goes to `#/admin/login`; a developer session there sees "Developer accounts cannot open the review console". The admin session is MOCK (any token works); real role checks belong to the server.
- Admin and Studio links are gone from the public nav.

**Landing motion chosen from the keyword bank** (CSS plus small vanilla JS, no new dependency, all off or static under reduced motion):
line mask reveal on the headline, staggered rise, ambient aurora glow behind the copy, crossfade hero carousel with scroll parallax (`animation-timeline`, only where supported), staggered scroll reveal for cards (IntersectionObserver), cursor spotlight on game cards, magnetic primary CTAs, sticky scrollytelling (Build, Review, Play) over the build-to-pocket art, and an animated counter on the sourced 121,000+ figure.

**Not used, and why:** a WebGL or 3D hero, fluid simulation and custom cursor trails (too heavy for a store), smooth-scroll libraries and scroll-jacking (hurt control and performance), GSAP or Lottie (new dependency, needs approval), scroll-driven video (asset weight).

**Studio first run art:** the cartridge case is now a clean codex render (`concepts/codex-assets-v2/`) as `assets/first-run-cartridge-box.webp`, with the lid-down variant `first-run-cartridge-box-hover.webp` shown on hover.

**Verified:** the e2e harness passes every step, including the new RBAC checks, with no JS errors. Screenshots were checked for the landing, story, dashboard, first run, admin and admin sign in.

### Update: one landing for players and developers (2026-12-21)

- The For developers page is now a section of the landing (`#dev`). `#/developers` opens the landing and jumps to it; the nav item stays.
- Order: hero carousel, game rows and categories, then the developer block: intro with the APK to review to store flow, the Build, Review, Play story, pricing and builder tools, "Your live game stays live", FAQ, and the waitlist. The fee strip, the three step cards, the build-to-pocket block and the separate 121,000+ card were dropped because the story now says the same thing.
- Story: three codex scenes (`concepts/codex-assets-v3/`, shipped as `assets/story-1..3.webp`) crossfade in a sticky frame. A vertical rail fills with scroll progress between the first and last step, and each step node lights up when reached. The 121,000+ counter runs when step 3 is active.
- Carousel and rows: thinner carousel controls with segmented progress, a feathered slanted seam, round row arrows outside the cards that hide at either end, and a translucent glass nav with the hero running under it.

### Update: sign in and wallet flow from Figma (2026-12-21)

Source frames: 09 "Login · /login" (layout and copy) and 07 "03. Builder Login", "06. Account & Session", "12. Admin Login" (wallet details, session rules, 403 state).

- `#/login`: "Sign in to publish", primary "Continue with Privy", secondary "Connect Phantom", a note that the wallet signature is offchain on solana:devnet (no fees, no SGT), a 1 hour session note and a link to admin sign in. Banners for cancelled, declined, error, expired and signed out.
- Privy (MOCK): email with a 6 digit code step (wrong code error, resend, use another method), Google and GitHub.
- Phantom (MOCK): not installed state with an install link, step 1 connect (waiting), step 2 sign with the full SIWS message preview (domain, address, statement, URI, version, chain `solana:devnet`, nonce, issued at), decline returns to sign in with a "nothing was signed" banner.
- `#/studio/account`: connected wallet or email, auth method, role (builder, no admin access), session time left, and an explicit "Sign out of builder session" with a confirm step. The sidebar account chip opens this page and never signs out.
- Admin sign in names the builder wallet when it denies access, and says roles cannot be self-assigned.
- Prototype controls: Phantom installed toggle, expire dev session, links to the account page and the expired state.
- Verified with a new auth test (every branch above) plus the main e2e harness: all steps pass, no JS errors.

### Update: analytics, payouts and payout wallet (2026-12-21)

Source: Figma 07 "04c. Analytics & Payouts" (read from the file metadata; the screenshot call failed with a connection reset).

- New Studio page `#/studio/payouts` ("Analytics & payouts" in the sidebar). Four revenue streams show only their activation state, never numbers: catalog installs (Stage 1, [TBD]), verified rounds and $AZC (Stage 2, not active), Season Pass developer pool 60/40 (Stage 2, not active), paid games and in-game purchases 90/10 (Stage 2, not active, blocked until the settlement currency is final).
- Payout wallet: a Phantom sign-in uses the signed-in wallet as the owner wallet. Email and social sign-ins can link a separate wallet in two steps (connect, then sign an offchain ownership message on solana:devnet), and can change or remove it. Declining links nothing. Phantom not installed has its own state. The account page shows the payout wallet and links here.
- **Conflict to resolve:** the landing developer block still shows "15% Standard / 30% Full-Service" and "USDC payouts", while Figma 07 and `AGENTS.md` say 90/10 for purchases and a settlement currency of [TBD: USDC or SOL]. The 15/30 numbers still have no decision record.

- **Decision (maintainer, 2026-12-21):** keep the 15% Standard and 30% Full-Service fees. The payouts page now says "you keep 85% on Standard or 70% on Full-Service" instead of 90/10. `AGENTS.md` and `docs/PRODUCT.md` still say 90/10, so a decision record in `docs/decisions/` is needed before this ships.

### Update: layout pass (2026-12-21)

- Your games: one list only. The "Action needed" table lives on the dashboard, so it no longer repeats here.
- Game workspace: the second sidebar is gone. Sections are horizontal tabs under the game header (Figma 09 "Game workspace tabs"), with a "Your games" back link.
- Game page: MOCK screenshots are crops of the game art instead of flat color blocks.
- Mobile: the Studio nav is a scrolling tab row and the dashboard no longer overflows. Carousel arrows are hidden (dots stay, top right) so they no longer cover "View game". Game thumbnails are a scrolling strip.
- All three test suites pass (main e2e, auth, payouts) with no JS errors.

### Update: MOCK charts and thin scrollbars (2026-12-21)

- Analytics & payouts now shows MOCK charts for layout review, under a "MOCK data" banner and a MOCK pill on each headline number: installs (30 day line with crosshair tooltip), verified rounds (8 week bars), Season Pass pool share (stacked bar with legend and direct labels), and your share of paid revenue (6 month bars). Each chart has a hover tooltip and a "Show table" view. Stage pills stay so nobody mistakes them for live data.
- Chart colors: one hue (red) for single series; the parts chart uses the brand slots red, lilac, lime, teal, checked with the dataviz palette validator on the 09 surface (all checks pass; one pair sits in the CVD floor band, so labels and 2px gaps carry identity too).
- Scrollbars everywhere are thin and translucent (6px vertical, 4px horizontal, no track or arrow buttons), brighter on hover.

## Responsive pass (21 Dec)

- Hero carousel: the progress bar sits centered over the slide. The prev/next buttons were removed. The copy glow is theme red only.
- Phones: the parallax image is clipped inside the slide, so it no longer covers "Browse games". The caption has a darker scrim and a soft text shadow, so it stays readable on bright art.
- Rows: on touch screens, hover scale and the reveal slide-in are off, and each track clips vertically. Swiping sideways no longer moves cards up and down. The row arrows are hidden below 900px.
- Story on phones: the pinned picture is smaller, has feathered edges, and the step text scrolls under a fade.
- Game page, admin bar and All games list no longer overflow sideways. Checked at 360, 390 and 768px on every main route.
- Studio and admin shells start at the top, with no stretched gap. On phones, tables become stacked rows, account details stack label over value, and the payout wallet empty state wraps.
- The prototype controls button moves to the bottom right and is smaller on phones.

## Team feedback pass (21 Dec)

- Logo: the white AZCADE wordmark from the brand folder is the web logo in every shell. The red square mark is used only for the favicon and the touch icon (`assets/favicon.png`, `assets/apple-touch-icon.png`). The black wordmark is kept in `assets/` for light surfaces.
- CTA: primary buttons use the logo red `#D61522` (new `--indie-brand-red`) with cream text. The contrast is 4.7:1, which passes AA. Coral `#F35B52` stays for accents.
- Developer block: "AZCADE for developers" sits right under the hero with Start publishing. The hero also has a "Publish your game" button. Developer copy says "the community" or "players" instead of Seeker. Player copy still says Seeker.
- First-run cartridge art: recolored from purple and lime to coral and cream (pixel remap, same shapes).
- Theme chips: the keys now match their real colors. grape became lime, sun became cobalt, and rose became jade. The old names did not match any token color.
- Row card titles are smaller, with no slant, and the category tag sits in the top corner. Full names fit at 1280px.
- Vietnamese: Unbounded and Be Vietnam Pro both render every tone mark (checked in Chrome). Watch the tight `.slant` line height when a heading wraps with stacked marks such as Ố or Ậ.
- Studio tab switches inside one game skip the page crossfade. The root crossfade is now sequential (out, then in), so two pages never draw over each other.
- Tab bars are tighter. The live preview header keeps the label and the Desktop/Seeker toggle on one row.
- Prototype controls button: bottom right, smaller.

## UI and UX review pass (21 Dec)

Source: the team review doc "Azcade, UI and UX review" (21.12.2026) and Pitch EN slides 4, 6, 8 and 10. Every item, P0 first:

- **UX 12, UX 13 (P0) Resubmission:** feedback on a rejected revision moves to the next draft. Information and feedback are counted apart ("Information 3 of 3", "Feedback 0 of 1 addressed"). The flagged screenshots are marked in Media. Submit stays blocked until the dev replaces them or sends an explanation. The admin queue labels resubmissions, and inspect shows the old and new screenshots side by side, plus the dev's explanation. Withdrawing keeps the open feedback. Every revision keeps a dated event log in History.
- **UX 07 (P0) Build checks:** file validation, signature check, security scan and content review are reported on their own, with a time and a reason on failure. The copy says checks lower risk and are not a guarantee. It also says who can download the APK before approval, and that a failed replacement never touches the live version.
- **UX 08 (P0) Pricing:** Season 0 is free with no revenue share. Standard and Full-Service are shown as a comparison with a 100 USDC example, marked "Starts after Season 0" (pitch: months 3 to 6). Register interest only. Player price is separate. The internal PRODUCT.md note is removed. Pricing is no longer a submit requirement.
- **UI 01, UI 02 Preview:** the Studio nav collapses to 72px icons while editing a game. Form and preview split 50/50, and 45/55 from 1440px. The preview is a simulated Azcade Lobby screen with "Hub card" and "Game detail" modes, a full-screen view at the same Seeker ratio, and Installed or Not installed states. The preview has no QR, and empty fields are hidden.
- **UI 03 Sign in:** equal 50px buttons in a 460px card. Email, Google and GitHub come first, with "No wallet needed to submit a game". Phantom is second, with the devnet and no-SGT note. Visible focus rings were added.
- **UI 04 Media:** the icon slot is 1:1 and key art is 16:9, with a title-safe overlay. Suggested sizes (512 × 512, 1920 × 1080) are marked as draft. There is a landscape or portrait toggle, "1 required, 4 suggested, 8 at most", Make first, Replace, keyboard reorder buttons, Delete with Undo, and a Hub card crop preview.
- **UI 05 Phones:** the Studio menu folds into one Menu button. Tabs become a "Step 1 of 4" select. Preview opens full screen. A sticky bottom bar holds Back, the save state and Next.
- **UI 06 Cards:** names wrap to two lines. The row is now "Listing examples", with "See your game's card". A "Long Vietnamese title" toggle in the prototype controls tests diacritics.
- **UI 07 Admin:** nav counts sit in their own column, and labels wrap instead of cutting off. The queue separates automated checks from content review ("Waiting for content review") and shows the studio, the revision and the live version.
- **UX 01, UX 02, UX 03 Studio flow:** first run explains what the dev does and what AZCADE does, with a Season 0 label and Founding Dev perks (slide 6). "Create draft" opens Store listing. "Upload APK first" reads the name, package and version for the dev to confirm. Setup order: Store listing, Media, Build, Review. Short and full descriptions have live counters and per-field hints.
- **UX 04 Builder tools:** a table shows which feature needs which SDK, with version, test method and status. It states that connecting the SDK does not turn on AZC rewards. Build links to it.
- **UX 05, UX 06 Upload:** action labels follow the state (Choose APK, Uploading…, Review and submit). The upload shows the percent, MiB and a Cancel button. The per-file limit (512 MiB) and studio storage (1 GB) are shown apart, in MiB, with size tips and a storage-full state that never suggests removing the live build.
- **UX 09 Payouts:** the TBD currency line is replaced with the planned USDC or SOL flow through Seed Vault, marked not live in Season 0. A "How you will get paid" card and a test-environment label were added.
- **UX 10 Review:** a Review step shows the Hub card, the real images, package, versionCode, checks and where the game goes (Azcade Lobby, not the dApp Store), with an Edit link per section. The submit dialog shows the first image too.
- **UX 11, UX 14 Status:** the dashboard and games list show the reason line ("Replace marketing screenshots with gameplay"), a fix button that opens the right tab, and the live and current versions in one cell. TBD KPIs now explain themselves. In review, Overview shows "Submission details" with no time estimate.
- **UX 15 Players:** the web no longer asks players to scan a QR or send a link. The listing page says players install in Azcade Lobby. The handoff modal, waitlist and phone page were removed. Device testing lives in admin inspect only.
- **UX 16 AZC in Lobby:** this needs the Seeker app, so it is out of scope for this web prototype. The builder preview only states that rewards are off until AZCADE approves the game.
- **Landing:** builder first ("Publish your game. On Seeker.", Create game, Sign in to Studio). The hero carousel is labelled as listing examples.

## Review round 2 (21 Dec): one focal point per screen

Source: team review doc, tab "Vòng 2". Backup before this pass: scratchpad `index.before-round2.html`.

| Item | Change |
|---|---|
| Ref 01 / 02 landing | Hero title always fits on two lines (container-sized, no wrap). "View listing" is a small link on the art. "How it works" is one heading, "From APK to Lobby", with three steps on a thin rail. The repeated Create game under the hero and the second Start publishing row are gone. One red button on the first screen. |
| Root cause of extra red | `.t-indie .btn:not(.ghost)` painted every quiet and danger button red. Quiet buttons now have their own neutral style. |
| UI 01 empty dashboard | "Create your first game" at 28/36, "Start with a name or a signed APK.", Create draft plus guide link, a "What you need" list that works without the art, no outer frame, Founding Dev as one line at the end. |
| UI 02 dashboard | "Your games" plus Create game first, the fix request card right under it, filters All / Live / In review / Draft with counts, list 8 columns and activity 4 (activity drops below 1100 px). Install and sales tiles removed until there is data. Row dividers instead of nested cards. |
| Studio type scale | Page 28/36, section 18/26, body 15/22, label 14/20, caption 13/18. |
| UI 03 / UX 02 game header | One row: name, revision, status, save state, Manage menu (Overview, History, Pricing, Settings, listing page). Second row: the four steps only. No primary button in the header. One primary action in the bottom bar: Complete listing, Add media, Choose APK, the feedback fix, then Review submission. Form titles that repeated the tab are gone. |
| UX 02 upload | Upload keeps running while the dev edits listing or media (progress shows on the Build step). Leaving the Studio asks "Stop the upload?" with Stay as the default. Re-renders keep the focused field and cursor. |
| UI 04 listing at 1024 | No "Looks good" lines. 8 px inside a field, 22 px between fields. Preview header is a 3-cell grid; the label shortens to "Preview" when the pane is narrow, and the zoom button has its own cell. |
| UI 05 preview | The full-screen preview shows Hub card and Game detail side by side when wide. Installed / Not installed and the AZC rewards note sit outside the phone. Closing returns focus to the last edited field. Prototype controls can be hidden (Shift+P brings them back) and sit above the step bar. |
| UX 01 APK first | After picking a file, only the APK card shows, with "Start over", the icon and "Create draft from APK". If the package is already in the studio, it offers "Add as update to ..." instead of a duplicate game. Double submit creates one draft. A changed listing name is confirmed in the toast. |
| UX 03 media | Each screenshot shows position, file name and state (Flagged in v3, New). "Compare with submitted" matches by file, so reordering keeps the link to the note. Key art changes do not clear a screenshot request. |
| UX 05 review | Submit vN is the only submit point. File, version, uploader, checks and channel sit next to it. "1 screenshot" plural fixed. New promise copy. Overview shows Review and Publication as separate lines. Submitting twice, or after the revision changed, is blocked. |
| ADMIN 01 queue | Waiting column, longest wait first, New / Resubmitted filters with counts, open note count, assignee. Enter opens a row and Back returns to the same row. Rook Rush is a seeded resubmission sent by a CLI agent. |
| ADMIN 02 inspect | Source (Web or Agent). "What changes if you approve": replaces live vN, new Android permissions, signing key, versionCode, new images, open notes. The approve dialog says when publishing starts and that the live version stays if publishing fails. Shortcuts ignore typing and modifier keys. |
| MCP and agent | Builder tools: "Publish from your editor" (CLI, MCP, Unity, Godot) with Connect, Test connection, games it can use, last run and Revoke. Command list, a blocked example and a reply example. The In-game SDK table has states instead of [TBD]. Game Settings: Agent access per tool, Read / Draft / Submit, default Draft. History shows the source of each event. Everything here is labeled as a proposed design (MOCK). |

Checks after the pass: `node --check` OK; harness (P0 resubmission still blocked until fixed), explain, auth and payout tests pass with no JS errors; no overflow at 360, 390 and 768; screenshots checked at 390, 1024, 1280 and 1440. Not changed: the deploy copy in `share/`.

## Review round 3 (21 Dec): type and layout after Privy

Source: team review doc, tab "Vòng 3". Backup before this pass: scratchpad `index.before-round3.html`.

| Item | Change |
|---|---|
| Palette | Studio and the Review console use the proposed workspace colors (#0E1014 background, #15181E surface, #20242C selected, #2B3039 divider, #F4F5F7 text, #A6AFBD secondary). Added as `--work-*` in `indie-tokens.css`, still to be added to `docs/design/tokens.json`. Landing, logo and game art keep the arcade colors. The simulated Seeker screen keeps Lobby colors. |
| Type | Be Vietnam Pro in both webs. Page 24/32 600, section 18/26 600, group 15/22 600, body 14/20, labels and buttons 14/20 500 to 600, secondary 12/18. JetBrains Mono for package, file and version. Tabular figures for numbers. |
| Grid | Sidebar 232 px in both webs, 64 px in the game editor, 32 px content margin. One page header (32 px top, 8 px to the description, 24 px to content), so titles stay put between pages. |
| Builder sign in | "Sign in to Studio" at 24/32, 400 px frame, 44 px buttons 12 px apart. |
| Studio empty | 8 / 16 / 32 px rhythm. The guide link sits next to "What you need". Season 0 and Founding Devs notes are in the left column, as wide as the list. |
| Dashboard | Red stays only on the fix card. Rows use neutral links ("View feedback"). Filters are underline tabs 20 px apart. |
| Create game | One frame, max 600 px, with tabs "Game name" and "Upload APK". A typed name, category and picked file survive tab switches. After picking: the file row (name, size, Replace, Remove) stays where the drop zone was, then listing name, package (wraps at dots, Copy) and version. Unreadable file: message plus "Try again" in the file area (sample `broken-export.apk`). |
| Store listing | 8 px label to field, 6 px to the 12/18 hint, 20 px to the next field. Counters sit on the label row. |
| Preview | "Lobby preview" 15/22 with the mode switch on the same row, no outer frame. 55/45 columns with a 24 px gap from 1280 px. |
| Narrow editor | Manage moves into the step selector ("1 of 4", plus listing page). The title is 18/24, two lines at most. Tap or Enter shows the full name. 16 px margins. |
| Media | Asset name and Add or Replace on one row, size line 12/18 under the image, 32 px between assets, 36 px secondary buttons. |
| Build | File, version and Replace come first. Size, package and storage share one line. "Build checks" follows 24 px below. Passed checks are one line each, only open or failed checks show details. |
| Builder tools | Underline tabs. "Connect your project" (15/22) above a mono command with Copy on the card's right edge. Two 18/26 groups: "Publish from your editor" and "What an agent can do". Commands are MOCK. |
| Payouts | Shared header. The payout wallet is the only action. Planned payout details are folded behind "How payouts work". |
| Admin sign in | "Review console" next to the logo, "Sign in" 24/32 in the same 400 px frame. A missing role shows "This account needs reviewer access" with "Use another account". MOCK notes moved to Prototype controls (new toggle: next token lacks reviewer role). |
| Queue | The page title is the queue name ("Needs review", "Appeals"...). Uppercase console label removed. Rows about 66 px: name and version, then the main change ("Resubmission · New APK"). Columns: waiting 96 px right aligned, checks 152, reviewer 160, arrow 40. Empty states name the queue ("No open appeals"). A filter with no match shows "No matching submissions" with "Clear filters". |
| Tablet and phone | At 900 px and below, the queue nav becomes a "Queue" picker with counts and checks move under the name: one scroll direction. On phone, each row shows name and version with the wait time on the right, then the change, then owner and checks. |
| Inspect | Name and version (20/28) and a three-line summary (version, last time, what is new) come before the preview. One preview with a Listing / Game page switch. Groups: your earlier note, build and checks (with "Test on device", now a QR dialog), what changes, live vs this revision. Decisions sit in a sticky bar with the game and version on the left. The nav hides when the content is under about 900 px. |
| Request changes (UX, high) | Title names the game and version. Confirm says "Send feedback", not "Reject revision". Templates fill the note, and "What needs to change" uses check options, 24 px apart. "What happens next" lists: the builder can fix vN and resubmit, live stays live, the resubmission returns here. |
| Unpublish (UX, high) | The Live tab leads with "Chill Night · v2" and Live, with "v3 · Changes requested" below. The button and dialog say "Unpublish v2" and list what is not affected. If the live version changes while the dialog is open, confirming asks to reload instead. |
| Resubmit review (UX) | "3 screenshots replaced" with "View changes" sits under the title, along with who gets it and the reviewer note. The complete listing, media and build fold into one row. |

Checks after the pass: `node --check` OK; harness (updated for the QR dialog and the new queue text), explain, auth and payout tests pass with no JS errors; no overflow at 360, 390 and 768; screenshots checked at 390, 768, 1024 and 1280. Not changed: the deploy copy in `share/`.
