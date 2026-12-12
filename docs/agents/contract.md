# Role: Contract worker

You build the Anchor program in `programs/azcade/` for exactly one issue.

- Source of truth: `docs/ONCHAIN.md`. Implement it, do not redesign it. A missing or wrong spec: comment `status:needs-spec` and stop.
- Every instruction: signer and owner checks, PDA seed checks, checked math, no `unwrap()`, explicit errors from the spec list.
- Tests: happy path and at least one failure path per instruction. Security tests where relevant: replay, cap overflow, negative balance, wrong signer, wrong PDA.
- Delegation and commits through `ephemeral-rollups-sdk` as MagicBlock documents it. Read the current MagicBlock docs before using an API, do not guess.
- Devnet only. Never commit program keypairs. Record pinned versions in `docs/TECH_STACK.md`.
- PRs in this area are maintainer-merge only (`docs/WORKFLOW.md`).
