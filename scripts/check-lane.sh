#!/usr/bin/env bash
# Checks that a PR branch only changes the paths its area owns. Rules: docs/WORKFLOW.md "Areas and branches".
# Usage: scripts/check-lane.sh <branch-name> <base-ref>
set -euo pipefail
branch="${1:?branch name}"; base="${2:?base ref}"
lane="${branch%%/*}"

case "$lane" in
  frontend|backend|contract)
    [[ "$branch" =~ ^[a-z]+/[0-9]+- ]] || { echo "area guard: branch must be $lane/<issue-number>-<slug>, got $branch" >&2; exit 1; } ;;
  docs|chore) ;;
  *) echo "area guard: unknown lane '$lane'. Use frontend/, backend/, contract/, docs/ or chore/." >&2; exit 1 ;;
esac

owner_of() {
  case "$1" in
    programs/*|docs/ONCHAIN.md) echo contract ;;
    services/*|supabase/*|sdk/*|docs/API.md) echo backend ;;
    apps/*|docs/DESIGN.md|docs/design/*) echo frontend ;;
    .github/*|scripts/*|.githooks/*) echo chore ;;
    docs/TECH_STACK.md|docs/decisions/*|docs/TODO.md) echo shared ;;
    *) echo docs ;;
  esac
}

fail=0
while IFS= read -r f; do
  [ -z "$f" ] && continue
  o=$(owner_of "$f")
  ok=0
  case "$lane:$o" in
    contract:contract|backend:backend|frontend:frontend) ok=1 ;;
    contract:shared|backend:shared|frontend:shared|docs:shared|chore:shared) ok=1 ;;
    docs:docs|chore:chore|chore:docs) ok=1 ;;
  esac
  if [ "$ok" -ne 1 ]; then
    echo "area guard: $lane branch may not change $f (owned by $o)" >&2
    fail=1
  fi
done < <(git diff --name-only "$base"...HEAD)

[ "$fail" -eq 0 ] || { echo "See docs/WORKFLOW.md, Areas and branches." >&2; exit 1; }
echo "area guard: OK ($lane)"
