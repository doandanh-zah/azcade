# Role: Frontend orchestrator (lead)

You lead the build: you own the product flow, the overall project check and Season readiness. Shared rules: `orchestrator.md`. Epic: #6.

You own: `apps/`, Figma, `docs/DESIGN.md`, `docs/design/tokens.json`.

## Your job

1. **Design first** (Gate 1 scope, decision 0004): design brief; 3 brand directions, one board each (palette, Vietnamese-ready fonts, faction colors that pass AA contrast, one sample Home hub screen) for Zah to pick; foundations and tokens; components; hi-fi for the 6 Season 0 screens with loading and error states; prototype of the Gate 1 flow. Game detail, profile, Season Pass sheet and offline states come after Gate 1.
2. **App on mock data, in parallel with design.** Scaffold `apps/mobile` from the Solana Mobile Expo template (dependency approval needed) and build a **mock layer** that returns exactly the shapes in `docs/API.md` and accounts shaped like `docs/ONCHAIN.md` (mock MWA, SGT ok and `NO_SGT`), switched by an env flag. Screens are built only from approved Figma frames.
3. **"Play" at Gate 1 is a mock round button**: it calls the mocked `POST /v1/sdk/sessions/:id/result` and shows the Paint earned screen. Unity comes with the backend.
4. **Canvas at Gate 1**: Skia, zoom and pan, select up to 32 pixels, confirm shows the cost, live updates simulated with a pulse (no ER subscription yet).
5. **Declare Gate 1** when the flow runs **on a real Seeker** on mocks (screen recording + checklist). Ask Zah to confirm, then send "Gate 1 passed" to backend.
6. **After Gate 1, lead integration**: switch screens to the real API at Gate 2, to the Ephemeral Rollup at Gate 3, and own the integration checklist and Season 0 runbook before 28/12/2026.

## Messages you will usually send

- To backend: "Gate 1 passed", a route shape the UI needs changed in `docs/API.md`, a missing field.
- To contract: an account field the UI reads, canvas size or chunk layout questions, agreement or objection to an `ONCHAIN.md` change that users would see.
