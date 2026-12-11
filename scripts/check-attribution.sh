#!/usr/bin/env bash
# Rejects commits whose author, committer or message credits an AI tool.
# Rules: AGENTS.md section 1.1.
#
# Usage:
#   scripts/check-attribution.sh --message <file>   check a commit message (commit-msg hook)
#   scripts/check-attribution.sh --ident            check the current author and committer (pre-commit hook)
#   scripts/check-attribution.sh --range <revs>     check every commit in a range (CI)

set -euo pipefail

NAMES='claude|anthropic|codex|openai|chatgpt|copilot|cursoragent|cursor agent|gemini|devin|aider|windsurf|cline'
# Whole words only, so names like "Incline" do not match.
AI_NAMES="(^|[^[:alnum:]])(${NAMES})([^[:alnum:]]|\$)"
TRAILER_RE="^[[:space:]]*(co-authored-by|assisted-by|generated-by|signed-off-by)[[:space:]]*:.*${AI_NAMES}"
FOOTER_RE="generated (with|by) .*${AI_NAMES}|claude\.(ai|com)/code|chatgpt\.com/codex|🤖 generated"

fail=0

report() {
  echo "attribution guard: $1" >&2
  fail=1
}

check_ident() {
  local who="$1" ident="$2"
  if printf '%s' "$ident" | grep -Eiq "$AI_NAMES"; then
    report "$who '$ident' looks like an AI tool. Use the human maintainer's git identity."
  fi
}

check_message() {
  local label="$1" text="$2"
  local hit
  hit=$(printf '%s\n' "$text" | grep -Ei "$TRAILER_RE" || true)
  if [ -n "$hit" ]; then
    report "$label has an AI attribution trailer: $hit"
  fi
  hit=$(printf '%s\n' "$text" | grep -Ei "$FOOTER_RE" || true)
  if [ -n "$hit" ]; then
    report "$label has an AI attribution footer: $hit"
  fi
}

ident_of() {
  # "Name <email> 1700000000 +0700" -> "Name <email>"
  git var "$1" | sed -E 's/ [0-9]+ [+-][0-9]{4}$//'
}

case "${1:-}" in
  --message)
    [ -f "${2:-}" ] || { echo "usage: $0 --message <file>" >&2; exit 2; }
    check_message "commit message" "$(grep -v '^#' "$2")"
    ;;
  --ident)
    check_ident "author" "$(ident_of GIT_AUTHOR_IDENT)"
    check_ident "committer" "$(ident_of GIT_COMMITTER_IDENT)"
    ;;
  --range)
    [ -n "${2:-}" ] || { echo "usage: $0 --range <revs>" >&2; exit 2; }
    for sha in $(git rev-list "$2"); do
      short=$(git rev-parse --short "$sha")
      check_ident "commit $short author" "$(git log -1 --format='%an <%ae>' "$sha")"
      committer=$(git log -1 --format='%cn <%ce>' "$sha")
      # Merges made in the GitHub web UI are committed by GitHub itself.
      if [ "$committer" != "GitHub <noreply@github.com>" ]; then
        check_ident "commit $short committer" "$committer"
      fi
      check_message "commit $short message" "$(git log -1 --format='%B' "$sha")"
    done
    ;;
  *)
    echo "usage: $0 --message <file> | --ident | --range <revs>" >&2
    exit 2
    ;;
esac

if [ "$fail" -ne 0 ]; then
  echo "See AGENTS.md section 1.1 and CONTRIBUTING.md." >&2
  exit 1
fi
