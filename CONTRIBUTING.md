# Contributing

Read `AGENTS.md` first. It applies to humans and agents alike.

## Setup

```bash
export AZCADE_SSD_ROOT=/Volumes/<SSD name>/Developer   # all code lives on the SSD
cd "$AZCADE_SSD_ROOT"
git clone https://github.com/doandanh-zah/azcade.git
cd azcade
scripts/setup.sh
```

`scripts/setup.sh` points git at `.githooks/`, which run `scripts/check-attribution.sh` on every commit.

## Branches

- `main` is protected. No direct pushes, no force pushes, admins included.
- Branch names: `frontend/<issue>-<slug>`, `backend/<issue>-<slug>`, `contract/<issue>-<slug>` for area work; `docs/<slug>` and `chore/<slug>` otherwise. CI rejects a branch that changes another area's paths (`docs/WORKFLOW.md`).
- First setup on GitHub: the maintainer runs `scripts/setup-github.sh` once (labels, milestones, branch protection, squash merge only).

## Commits

- Conventional Commits with the area as scope: `feat(contract): add spray_pixels`
- Subject under 72 characters, imperative mood.
- Author must be a human contributor with their own git identity.
- No AI attribution of any kind: no `Co-authored-by` trailers naming an AI tool, no "Generated with ..." footers, no agent session links. The hook and CI reject these.

## Pull requests

- One task per PR, small diffs.
- Fill in the PR template.
- If you change behavior, update `docs/API.md` or `docs/ONCHAIN.md` in the same PR.
- CI must be green.
- Issues, branches, reviews and merges follow `docs/WORKFLOW.md`.

## If the guard blocks you

The guard rejected your commit because the author, committer or message names an AI tool. Fix it:

```bash
# wrong identity on the last commit
git commit --amend --reset-author --no-edit

# remove a trailer from the last commit message
git commit --amend
```

Never bypass hooks with `--no-verify`.
