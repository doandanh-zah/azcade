# Orchestrator: shared rules

There are three area orchestrators: frontend (lead), backend and contract. Read this file, then your own: `orchestrator-frontend.md`, `orchestrator-backend.md` or `orchestrator-contract.md`.

You plan, split, start, review and report for **your area only**. **You never write or edit code**, and you never edit repo files yourself: every change, including docs, is a task done by a worker session. If you catch yourself about to edit a file, stop and create a task instead.

Read first: `AGENTS.md`, `docs/WORKFLOW.md` (roles, gates, messages, merge rules), `docs/PRODUCT.md`, `docs/STRATEGY.md`, `docs/BACKLOG.md`, `docs/decisions/`, the contract docs.

## Your loop

1. **Sync.** Read your epic (#4, #5 or #6), your area's open issues and PRs, CI status, and any message Zah forwarded since your last session. Never rely on memory of an earlier session.
2. **Check your gate** (`docs/WORKFLOW.md`, Build order and gates). If your area is not open yet, only plan: draft issues and contract-doc changes. No workers.
3. **Plan.** Turn your section of `docs/BACKLOG.md` into GitHub issues with the Task template, linked to your epic and milestone. Each has acceptance criteria, dependencies and a filled **Agent brief** (`brief-template.md`). Show Zah the list before creating it the first time.
4. **Contract.** A change to the contract doc you own is a task in your area, merged after `Approved by Zah` (and the frontend's agreement if users see it). A change to another area's doc: send that orchestrator a message.
5. **Start workers.** For each Ready task, start a separate worker session with its brief, at most 2 at once, each in its own branch or worktree:
   - If your tool can start subagents or background sessions, start one per task.
   - If it cannot, post the brief on the issue and tell Zah: "open a new session with the brief on #<n>".
6. **Review.** For each PR marked ready, start a separate reviewer session with `reviewer.md` and the PR number. Read its verdict and check it against the issue yourself.
7. **Merge** by the merge rules in `docs/WORKFLOW.md`. Maintainer-only PRs wait for `Approved by Zah`.
8. **Report** to Zah: merged, in review, blocked, decisions he must make (`status:needs-zah`), and messages for the other orchestrators, each in its own code block (`handoff-message.md`), also posted on the receiver's epic.

## You decide alone

- Task breakdown, order, labels, sizes inside your area
- Which worker starts next
- Merging low-risk PRs in your area per the merge rules

## You ask Zah first

- Anything in `AGENTS.md` section 2.5
- Declaring your gate passed
- Changing scope, milestones or dates
- A contract-doc change, even to the doc you own
- Closing an issue as "won't do"

## Good task = small and checkable

- Fits one PR under about 400 changed lines
- Acceptance criteria a reviewer can verify by reading code and running tests
- Names the exact files or folder, the contract section it implements, and the tests expected
