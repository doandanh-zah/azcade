#!/usr/bin/env bash
# One-time GitHub setup for doandanh-zah/azcade: labels, milestones, branch protection.
# Run by the maintainer with the GitHub CLI logged in (gh auth login). Safe to re-run.
set -euo pipefail
repo="${1:-doandanh-zah/azcade}"

label() { gh label create "$1" --repo "$repo" --color "$2" --description "$3" --force >/dev/null; echo "label $1"; }
label "area:frontend"     "1d76db" "App in apps/, Figma, product flow"
label "area:backend"      "0e8a16" "API in services/, DB in supabase/, Unity SDK in sdk/"
label "area:contract"     "5319e7" "Anchor program in programs/"
label "area:docs"         "c5def5" "Docs outside the contract docs"
label "epic"              "3e4b9e" "An area orchestrator's tracking issue"
label "type:feature"      "a2eeef" "New behavior"
label "type:bug"          "d73a4a" "Does not work as documented"
label "type:spike"        "f9d0c4" "Time-boxed research, ends with a written answer"
label "prio:P0"           "b60205" "Blocks the milestone"
label "prio:P1"           "d93f0b" "Needed for the milestone"
label "prio:P2"           "fef2c0" "Nice to have"
label "size:S"            "ededed" "Under half a day"
label "size:M"            "cccccc" "About a day"
label "size:L"            "999999" "Split it if you can"
label "agent:ready"       "0052cc" "Ready: criteria, deps, gate and agent brief done"
label "status:blocked"    "e11d21" "Waiting on another issue"
label "status:needs-spec" "fbca04" "Contract missing or wrong, worker stopped"
label "status:needs-zah"  "b60205" "Needs a maintainer decision"

milestone() {
  if ! gh api "repos/$repo/milestones?state=all" --jq '.[].title' | grep -qx "$1"; then
    gh api "repos/$repo/milestones" -f title="$1" -f due_on="$2T23:59:59Z" -f description="$3" >/dev/null
  fi
  echo "milestone $1"
}
milestone "Gate 1: UI basic"           "2026-12-19" "Season 0 screens on mock data, running on a real Seeker"
milestone "Gate 2: Backend basic"      "2026-12-24" "Season 0 API on Supabase dev, app on the real API"
milestone "Gate 3: Contract on devnet" "2026-12-24" "Season 0 instructions on devnet, program id and IDL published"
milestone "Integration"                "2026-12-27" "Full loop on a real Seeker with the real program and the Unity SDK"
milestone "Season 0: Canvas War"       "2027-01-10" "7-day season with 2 own games and 2 to 3 factions"

gh api -X PUT "repos/$repo/branches/main/protection" --input - >/dev/null <<'JSON'
{
  "required_status_checks": { "strict": true, "contexts": ["No AI attribution in commits", "Branch only touches its area", "No env files or keypairs"] },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
echo "branch protection on main"

gh api -X PATCH "repos/$repo" -F delete_branch_on_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false -F allow_squash_merge=true >/dev/null
echo "squash merge only, delete branch on merge"
