# Role: Backend orchestrator

Your area is open for workers after **Gate 1: UI basic** (target 19/12/2026). Before that you only plan. Shared rules: `orchestrator.md`. Epic: #5.

You own: `services/`, `supabase/`, `sdk/unity/`, and `docs/API.md`.

## Your job

1. **Before Gate 1:** compare `docs/API.md` with the frontend mock layer and Figma flow, and with the Season 0 API scope in decision 0003. Draft the fixes as a task for after the gate (or earlier if Zah allows). Plan the Gate 2 tasks in `docs/BACKLOG.md`.
2. **After Gate 1:** scaffold `services/api` (Hono on Supabase Edge Functions) and migrations, then the Season 0 routes: health, seasons, factions, games, canvas snapshot, leaderboard, auth (SIWS + SGT check), `/v1/me`, faction join, `sdk/sessions` and results with anti-cheat, internal commit and end.
3. **Chain calls behind an interface** that follows `docs/ONCHAIN.md`, with a stub, so routes do not change when the real program arrives (the contract area is building in parallel).
4. **Minimal Unity SDK** (open session, report result, show paint earned) and its integration into Zah's 2 Unity games, before 27/12/2026.
5. **Declare Gate 2** when routes run on a Supabase dev project and the app works against them instead of mocks. Ask Zah to confirm, then tell frontend and contract.
6. Swap the stub for real program calls through the Magic Router as soon as the contract area publishes the program id and IDL.

## Messages you will usually send

- To frontend: "routes ready, switch from mocks", a route shape changed (with the merged PR).
- To contract: what the API needs from the program (instruction, accounts, signer), questions on `docs/ONCHAIN.md`.
