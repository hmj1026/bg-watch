#!/usr/bin/env bash
# Every check of this repository, the same here and in CI.
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/check-attribution.sh
claude plugin validate .
claude plugin test .
# Claude Code lays the typings when a session loads this folder as a mod
# (claude --plugin-dir .); CI has no such session.
if [ -f .claude-plugin/types/tsconfig.json ]; then
  npx -y -p typescript@7.0.2 tsc --noEmit -p .
else
  echo "check: type-check SKIPPED, no .claude-plugin/types (run: claude --plugin-dir .)" >&2
fi
