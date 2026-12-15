# Builder web mock portal

Static implementation of the approved `05 Web` designs, issue #65. No runtime or build dependencies.

## Local commands

Run from this folder using Node.js 22.13 or newer. All outputs stay in `apps/web/dist` on the external SSD.

- `node scripts/build.mjs` generates CSS from `docs/design/tokens.json`, copies bundled mobile fonts and artwork, and writes the standalone site to `dist`.
- `node scripts/serve.mjs` serves the built site at `http://127.0.0.1:8065`.
- `node scripts/check.mjs` checks syntax, source/token references, required local assets and meaningful mock navigation tests.
- `node --test state.test.mjs` runs the mock state tests directly.

The build output is ready for a static host. Set the host root to `apps/web`, build command to `node scripts/build.mjs` and output directory to `dist`. Hash routes preserve deep links on static hosts without rewrites.

## Scope

Landing, Quickstart, Dashboard and submission detail follow the revised Figma frames linked on #44. Font files and their SIL OFL licenses are copied from `apps/mobile/assets/fonts`. Artwork is the approved MOCK artwork from `apps/mobile/assets/store`. Complete UI screenshots are never used as page assets.

All wallet sign-in, game records and submission transitions are MOCK, kept in local session memory only. No wallet extension, upload, network API, payment or onchain transaction is requested. Commands, package names and API details remain `[TBD]`. Copy copies the displayed placeholder and reports clipboard failure honestly.

The Dashboard preview-state control makes loading, empty, error and signed-out states inspectable. Submitting or resubmitting changes that same mock game's status and the return list. Refresh resets the mock session. Real integrations wait for the backend contract.

Use existing design tokens for colors, font styles, spacing and radii. Web geometry is derived from token sizes and the approved 1440/1024 frame layout. No dependency, framework, root workspace or mobile code is changed.
