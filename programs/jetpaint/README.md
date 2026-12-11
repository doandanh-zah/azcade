# programs/jetpaint

Anchor 1.0 program with MagicBlock Ephemeral Rollups. Contract: `docs/ONCHAIN.md`.

Status: not scaffolded yet.

## Local rules

- `docs/ONCHAIN.md` first, code second. Same PR.
- Checked math only, no `unwrap()`.
- PDA seeds are final once deployed to devnet with real users.
- Every instruction has a test (happy path + at least one failure path).
- Devnet only. Program keypairs never go in the repo.
