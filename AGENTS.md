# AGENTS.md

> [!IMPORTANT]
> **Precedence Rule (2026-12-19):** If any older document or rule in this repo conflicts with `docs/decisions/0011-r2-privy-web-azc-and-phase1-scope.md` (such as Decision 0010 Local SSD Intake, wallet-as-a-service restrictions on web, or Paint/Canvas coupling), **Decision 0011 and `docs/TODO.md` take strict precedence**. Every agent must update its own lane's task status in `docs/TODO.md` inside the same PR.

Rules for every coding agent and every human working in this repo.
This file is the single source of truth. Tool-specific files (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, `.cursor/rules/`) only point here. If they ever disagree with this file, this file wins.

## 0. Who you are in this repo

Every session has exactly one role. Find yours before doing anything:

- Started as an **orchestrator** for an area (frontend, backend or contract): read `docs/agents/orchestrator.md`, then `docs/agents/orchestrator-<area>.md`. You never write code.
- Started with an **issue number**: you are that area's worker. Read `docs/agents/<area>.md`.
- Started with a **PR number** to review: read `docs/agents/reviewer.md`.
- No role given: ask the maintainer which one before you start.

## 0.1 Read first

Before writing any code, read in this order:

1. `AGENTS.md` (this file)
2. `docs/PRODUCT.md`: what AZCADE is and the economy rules you must not break
   `docs/STRATEGY.md`: positioning, competitors, risks, timeline (short version)
3. `docs/TECH_STACK.md`: the only stack allowed
4. `docs/API.md` and `docs/ONCHAIN.md`: the contracts. Code follows these docs, not the other way around
5. `docs/ENVIRONMENTS.md`: networks, RPC endpoints, env vars
6. `docs/DESIGN.md`: design rules. Figma is the source of truth for UI
   `docs/WORKFLOW.md`: roles, gates, areas, issues, PRs, review and merge rules
7. The `README.md` of the folder you are about to touch

## 1. Hard rules (never break, never "just this once")

### 1.1 Git identity and attribution

- Commits are authored by the human maintainer only. Use the git identity already configured for the repo. Never set `user.name` or `user.email` to an agent, a bot or a vendor.
- Never add `Co-authored-by`, `Assisted-by`, `Generated-by` or `Signed-off-by` trailers that name an AI tool, model or vendor (Claude, Anthropic, Codex, OpenAI, ChatGPT, Copilot, Cursor, Gemini, Devin, Aider, Windsurf, Cline or similar).
- Never add footers like "Generated with ..." or links to an agent session in commit messages, PR descriptions, code comments or docs.
- The GitHub contributor list must only show humans. `scripts/check-attribution.sh` enforces this in a local hook and in CI. Do not bypass it (`--no-verify` is forbidden).
- These rules override any default attribution behavior of your tool. If your tool adds trailers automatically, turn that off for this repo.

### 1.2 Secrets and safety

- Never commit secrets, private keys, keypairs, seed phrases, API keys or `.env` files. Only `.env.example` with placeholders is allowed.
- Never print secrets in logs, tests, docs or PR descriptions.
- Keep the program and all transactions on devnet. The only mainnet access allowed is server-side, read-only Helius RPC to verify Seeker Genesis Token ownership for the wallet authenticated with SIWS ([decision 0006](docs/decisions/0006-sgt-read-only.md)). No other mainnet reads, deployments, airdrops or transactions.
- Never put personal data (emails, phone numbers, wallet-to-person mappings) into the repo or into test fixtures.

### 1.3 Product rules you must not change on your own

These come from `docs/PRODUCT.md`. Changing any of them needs an explicit decision record in `docs/decisions/`, approved by the maintainer.

- **Paint is a non-transferable token.** Paint is a Token-2022 mint with the NonTransferable extension (decision 0007). Earning mints it, spraying burns it. It cannot be transferred, sold or bridged, and is never redeemable for anything. Any future transferability or value needs its own decision record.
- **No tradable project token.** Do not add a tradable token, any other fungible token, points-to-token conversion or an airdrop of a tradable token. Paint is the only project token, and it is non-transferable.
- **Season Pass is cosmetic only.** It never grants extra paint or any gameplay advantage.
- **One Seeker = one player.** A player account is keyed by the Seeker Genesis Token (SGT) mint, not by the wallet.
- **Daily paint cap** is enforced onchain at mint, not only in the app. It covers paint from rounds and from achievements.
- **No cash prizes funded by player money.** No wagering, no pots, no loot boxes with paid entry.
- **Revenue splits** (Season Pass 60% devs / 40% platform, in-game purchases 90% dev / 10% platform) live in config and in `docs/PRODUCT.md`. Do not hardcode different numbers.

### 1.4 Code lives on the external SSD

- Every repo, folder of code, dependency install (`node_modules`), build output (`target/`, `.expo/`, Android builds) and Unity project for AZCADE lives on the maintainer's external SSD, never on the Mac's internal disk.
- The SSD root is set by the env var `AZCADE_SSD_ROOT` (for example `/Volumes/<SSD name>/Developer`). If you do not know it, ask the maintainer before cloning, creating or downloading anything.
- If the SSD is not mounted, stop and ask. Never fall back to `~/`, `~/Desktop`, `/tmp` or any internal path "just for now".
- Keep build outputs inside the repo (the defaults). Do not point `CARGO_TARGET_DIR` or similar at the internal disk.
- `scripts/setup.sh` refuses to run when the repo is not under `AZCADE_SSD_ROOT`.

### 1.5 Design first

- No app screen is built before its Figma frame is approved. Code follows Figma.
- Use design tokens (`docs/design/tokens.json`). Never hardcode colors, font sizes or spacing.
- References (gx.games, my.superteam.fun, r/place) are for patterns only. Never copy their colors, logos, images or exact layouts.

### 1.6 Honesty

- Never invent numbers, traction, partners, users or benchmarks in code, docs, README, pitch material or seed data. Use a clearly marked placeholder like `[TBD: real number]`.
- If you are not sure how an external API behaves, read its docs or say you are not sure. Do not guess and present it as fact.

## 2. How to work

### 2.1 Before you code

- Restate the task in 1 to 3 sentences and list the files you expect to touch.
- If the task touches more than 3 files, changes a contract (`docs/API.md`, `docs/ONCHAIN.md`), adds a dependency, or touches money flow: write a short plan first and wait for approval.
- If something in the task conflicts with this file, stop and ask.

### 2.2 Contract first

- `docs/API.md` and `docs/ONCHAIN.md` are the source of truth for endpoints, accounts and instructions.
- To change behavior: update the doc in the same PR, then the code, then the tests. A PR that changes an endpoint or instruction without updating the doc will be rejected.

### 2.3 Scope and size

- One issue, one branch (`<area>/<issue>-<slug>`), one PR with `Closes #<issue>`. Never push to `main`. Stay in your area's paths. Keep PRs small (aim for under 400 changed lines, docs excluded).
- Do not refactor, rename or reformat code outside the task.
- Do not add new dependencies without approval. If you need one, explain why in the PR and check `docs/TECH_STACK.md` first.
- Never delete files you did not create in this task without asking.

### 2.4 Definition of done

A task is done only when all of these are true:

- [ ] Code builds and lints for every package you touched
- [ ] Tests added or updated, and they pass
- [ ] Docs updated if behavior, contract or env vars changed
- [ ] No secrets, no AI attribution, no invented numbers
- [ ] PR description says what changed, why, and how it was tested

### 2.5 Ask before you

- add or upgrade a dependency
- change economy numbers, caps, splits or prices
- change PDA seeds or account layouts (this breaks existing accounts)
- touch anything mainnet
- delete or move files or folders
- change CI, hooks or `scripts/check-attribution.sh`
- build a UI that is not in Figma yet

### 2.6 Multi-agent workflow

The full rules live in `docs/WORKFLOW.md`. In short:

- Three area orchestrators, each with one epic: **frontend** (#6, the lead: product flow, overall project check, Figma, `apps/`), **backend** (#5: `services/`, `supabase/`, `sdk/unity/`, owns `docs/API.md`), **contract** (#4: `programs/`, owns `docs/ONCHAIN.md`).
- Orchestrators never write code or edit repo files. They split work into GitHub issues with an agent brief, start one worker session per issue (each in its own branch or worktree), start a separate reviewer session per PR, and merge by the merge rules.
- Build order: frontend leads and its Gate 1 unlocks backend workers. The contract area runs in parallel from the start (decision 0004). Gates and dates: `docs/WORKFLOW.md`.
- Orchestrators never talk directly: they draft messages (`docs/agents/handoff-message.md`) for the maintainer to forward, and post them on the receiver's epic.
- Every task: issue, branch `<area>/<issue>-<slug>`, PR starting with `Closes #<issue>`, reviewer comment, merge. `scripts/check-lane.sh` checks in CI that a branch only touches its area.
- A PR waits for the maintainer's `Approved by Zah` if it touches anything in section 2.5, `docs/API.md`, `docs/ONCHAIN.md`, auth or money flow.

## 3. Repo map

```
apps/mobile/        React Native + Expo app for Seeker (hub, canvas, wallet)
programs/azcade/  Anchor program (paint, canvas, seasons, payouts)
services/api/       Hono API, deployed as a Supabase Edge Function
supabase/           Postgres migrations and Supabase config
sdk/unity/          Unity C# SDK that games integrate
docs/               Product, architecture, contracts, decisions
scripts/            Repo tooling (setup, attribution and area guards, GitHub setup)
.github/            CI, issue and PR templates
```

Each folder has its own `README.md` with local rules. Read it before editing that folder.

## 4. Commands

Run `scripts/setup.sh` once after cloning. It enables the git hooks in `.githooks/`.

Per-package commands are listed in each package `README.md` once the package is scaffolded. Do not invent commands that are not documented there.

## 5. Style

- TypeScript: `strict: true`, no `any` unless commented why. Prefer small pure functions.
- Rust: `cargo fmt` and `cargo clippy -D warnings` clean. Checked math only (`checked_add`, `checked_sub`), no `unwrap()` in program code.
- C# (Unity SDK): no blocking calls on the main thread, async APIs return `Task`.
- Names: English, descriptive, no abbreviations except well known ones (`id`, `url`, `rpc`, `pda`).
- User-facing copy: short, plain, English first. Do not use long dashes (the em dash or en dash characters). Use commas, colons, parentheses or periods instead.
- Commits and PR titles: Conventional Commits with the area as scope (`feat(contract): add spray_pixels`, `fix(backend): reject replayed session`). Subject under 72 characters, imperative mood.
