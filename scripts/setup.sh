#!/usr/bin/env bash
# Run once after cloning. Checks the repo lives on the external SSD, then enables the git hooks.
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"

# AGENTS.md 1.4: all code lives on the external SSD.
if [ "$(uname -s)" = "Darwin" ]; then
  if [ -z "${AZCADE_SSD_ROOT:-}" ]; then
    echo "setup: set AZCADE_SSD_ROOT to your SSD code folder first, e.g." >&2
    echo "  export AZCADE_SSD_ROOT=/Volumes/<SSD name>/Developer" >&2
    exit 1
  fi
  if [ ! -d "$AZCADE_SSD_ROOT" ]; then
    echo "setup: $AZCADE_SSD_ROOT is not mounted. Plug in the SSD." >&2
    exit 1
  fi
  ssd="$(cd "$AZCADE_SSD_ROOT" && pwd -P)"
  here="$(pwd -P)"
  case "$here/" in
    "$ssd"/*) ;;
    *) echo "setup: this repo is at $here, not on the SSD ($ssd). Move it there first." >&2; exit 1 ;;
  esac
fi

git config core.hooksPath .githooks
chmod +x .githooks/* scripts/*.sh
echo "Hooks enabled (.githooks). Commit identity: $(git var GIT_AUTHOR_IDENT | sed -E 's/ [0-9]+ [+-][0-9]{4}$//')"
