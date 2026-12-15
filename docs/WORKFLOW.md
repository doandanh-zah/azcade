# Team workflow

AZCADE is built like a small senior dev team: three **area orchestrators** that plan and review but never write code, and **worker** sessions that each own one issue. Every change goes through a GitHub issue and a pull request. No exceptions, including for the orchestrators.

## Roles

| Role | Owns | Writes code? | Role file |
|---|---|---|---|
| Maintainer (Zah) | Product decisions, gates, final say on everything in `AGENTS.md` 2.5 and on contract docs. Forwards messages between orchestrators | Yes, when he wants | n/a |
| **Frontend orchestrator (lead)** | Overall product flow, priority and project check, Figma, `apps/` (mobile app and builder web portal), `docs/DESIGN.md`, tokens, Season readiness. Declares Gate 1 | **No** | `docs/agents/orchestrator-frontend.md` |
| Backend orchestrator | `services/`, `supabase/`, `sdk/unity/`, owns `docs/API.md`. Declares Gate 2 | **No** | `docs/agents/orchestrator-backend.md` |
| Contract orchestrator | `programs/`, owns `docs/ONCHAIN.md`. Declares Gate 3 | **No** | `docs/agents/orchestrator-contract.md` |
| Worker (frontend, backend, contract) | One issue in its area | Yes, its area only | `docs/agents/<area>.md` |
| Reviewer | Reviewing one PR it did not write | No | `docs/agents/reviewer.md` |

Every orchestrator follows the shared loop in `docs/agents/orchestrator.md`. Each worker and reviewer is a **separate session** (a subagent or a new session) started for one issue or one PR, working in its own branch or git worktree. A session that wrote a PR never reviews it.

Epics: one tracking issue per area. #4 contract, #5 backend, #6 frontend. Labels: `area:frontend`, `area:backend`, `area:contract`, `area:docs`, `epic`.

## Build order and gates

Frontend leads: it decides the product flow (store first, decision 0007), and its gate unlocks the backend. The contract area runs in parallel from the start (decision 0004), because the riskiest unknowns are onchain and Season 0 starts on 28/12/2026.

| Gate | Target | Declared by | Passed when | Unlocks |
|---|---|---|---|---|
| Gate 1: UI basic | No hard date (decision 0007). Set after app code starts | Frontend, confirmed by Zah | Mobile Figma and prototype approved; `apps/mobile` runs **on a real Seeker**; the store flow (connect wallet, sign in and verify Seeker, Home, game detail, mock round, paint earned, Library, Search, Profile, Settings) works on **mock data** that follows `docs/API.md` and `docs/ONCHAIN.md`; the Canvas tab is a read-only map mock; builder web portal Figma approved | Backend workers |
| Gate 2: Backend basic | 24/12/2026 | Backend, confirmed by Zah | Season 0 API routes live on a Supabase dev project, chain calls behind an interface (stub or real program), app switched from mocks to the API | Integration |
| Gate 3: Contract on devnet | 24/12/2026 | Contract, confirmed by Zah | Season 0 instructions on devnet with tests, program id and IDL published | Integration |
| Integration | 27/12/2026 | Frontend, confirmed by Zah | Backend calls the real program, app reads the canvas from the Ephemeral Rollup, Unity SDK in the 2 games, full loop on a real Seeker | Season 0 (28/12/2026) |

Rules:

- **Before its gate, an area only plans**: drafts issues, and PRs for the contract doc it owns. No workers. The contract area is open now.
- **Mocks and stubs follow the contract.** Frontend mock data and backend chain stubs use exactly the shapes in `docs/API.md` and `docs/ONCHAIN.md`, so swapping in the real thing changes no screen and no route.
- **The frontend decides what users see.** A contract change that changes anything on screen needs the frontend orchestrator's agreement before the maintainer approves it.
- Gate 2, Integration and Season 0 dates may move once the Gate 1 date is set.
- If a gate is at risk, its orchestrator tells Zah the same day, with a scope cut proposal.

## Messages between orchestrators

Orchestrators never share a session or talk directly. When one needs another (a contract change, a question, a blocker, a gate announcement), it writes the message in a code block in the format of `docs/agents/handoff-message.md` and asks Zah to forward it. It also posts the same message as a comment on the receiver's epic (#4, #5 or #6), so the decision lives in the repo.

## Areas and branches

| Area | Branch | May change | May not change |
|---|---|---|---|
| frontend | `frontend/<issue>-<slug>` | `apps/**`, `docs/DESIGN.md`, `docs/design/**` | other areas' code, `docs/API.md`, `docs/ONCHAIN.md` |
| backend | `backend/<issue>-<slug>` | `services/**`, `supabase/**`, `sdk/**`, `docs/API.md` | other areas' code, `docs/ONCHAIN.md` |
| contract | `contract/<issue>-<slug>` | `programs/**`, `docs/ONCHAIN.md` | other areas' code, `docs/API.md` |
| docs | `docs/<slug>` | other docs and root markdown | any code folder, contract docs |
| chore | `chore/<slug>` | `.github/**`, `scripts/**`, `.githooks/**`, root config, docs | any code folder, contract docs |

Every area may also change `docs/TECH_STACK.md` (pinned versions), `docs/decisions/**` and its own folder README. `scripts/check-lane.sh` enforces this table on every pull request.

## Contract first

Areas only talk to each other through `docs/API.md` (owned by backend) and `docs/ONCHAIN.md` (owned by contract).

1. A cross-area feature starts with a change to the owning contract doc, in a PR from the owning area.
2. The maintainer approves (plus the frontend for anything users see) and the PR merges.
3. Only then do dependent issues in other areas become Ready.
4. A worker that finds the contract wrong or missing does not change it: it comments on its issue with label `status:needs-spec` and stops.

## Issue lifecycle

```
Backlog -> Ready -> In progress -> In review -> Approved -> Merged -> Done
                         ^              |
                         +-- changes requested
```

| State | Means | Who moves it |
|---|---|---|
| Backlog | Not specified yet | anyone |
| Ready | Acceptance criteria, area label, dependencies merged, gate open, filled agent brief (label `agent:ready`) | area orchestrator |
| In progress | Worker took it, branch pushed, draft PR open | worker |
| In review | PR ready, CI green | worker |
| Approved | Reviewer session wrote `Review: APPROVE`, orchestrator agrees | area orchestrator |
| Merged | Squash-merged, issue closed by `Closes #<n>` | area orchestrator or maintainer (merge rules) |

## Issues and pull requests

- Templates in `.github/ISSUE_TEMPLATE/`: Task and Bug. Each Task has one area label, acceptance criteria as checkboxes, dependencies (`Blocked by #n`), a milestone, and an **Agent brief** (`docs/agents/brief-template.md`), which is the full prompt for the worker session.
- Each Task links to its area epic. One Task = one PR, under about 400 changed lines (docs excluded).
- Draft PR early, `Closes #<issue>` on the first line, title in Conventional Commits with the area as scope: `feat(contract): add spray_pixels`.
- Ready for review only when CI is green and every acceptance criterion is checked. Squash merge only.

## Review

- The area orchestrator starts a **reviewer session** for every PR (`docs/agents/reviewer.md`).
- The reviewer posts one comment starting with `Review: APPROVE` or `Review: CHANGES REQUESTED`, with numbered findings (file, line, blocking or nit).
- Every session pushes as the maintainer's GitHub account, and GitHub does not let an account approve its own PR, so the review lives in that comment.

## Merge rules

| PR touches | Who merges |
|---|---|
| Area code with nothing from `AGENTS.md` 2.5, docs other than contract docs | Area orchestrator, after `Review: APPROVE` and green CI |
| Anything in `AGENTS.md` 2.5 (deps, economy numbers, PDA seeds or account layouts, mainnet, deleting or moving files, CI or hooks, UI not in Figma), `docs/API.md`, `docs/ONCHAIN.md`, auth or money flow | Maintainer only, after his comment `Approved by Zah` |

Branch protection on `main`: PR required, the guard checks required, no direct or force push, admins included. Required approvals stay at 0 because there is one human account.

## Parallel work and reporting

- Each orchestrator runs at most 2 workers at once, only when its area is open. Two issues that touch the same files never run at the same time.
- After each working session, each orchestrator reports to Zah: merged, in review, blocked, decisions needed (label `status:needs-zah`), and messages to forward, each in its own code block.
