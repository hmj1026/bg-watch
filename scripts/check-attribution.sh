#!/usr/bin/env bash
# Fails when a commit message carries an AI attribution line.
#   check-attribution.sh FILE   one message (the commit-msg hook)
#   check-attribution.sh        every commit reachable from HEAD
set -euo pipefail

PATTERN='^[[:space:]]*(Co-Authored-By:.*(claude|anthropic)|Claude-Session:|https://claude\.ai/code/session_|.*Generated with \[?Claude)'

fail() {
  echo "AI attribution in $1:" >&2
  echo "$2" >&2
  echo "Remove the line. .claude/settings.json turns it off at the source (attribution); see the rule table in CLAUDE.md." >&2
  exit 1
}

if [ $# -gt 0 ]; then
  found=$(grep -iE "$PATTERN" "$1" || true)
  [ -z "$found" ] || fail "the commit message" "$found"
  exit 0
fi

if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  echo "check-attribution: shallow clone, most commits are missing; fetch the full history" >&2
  exit 1
fi
for commit in $(git rev-list HEAD); do
  found=$(git log -1 --format=%B "$commit" | grep -iE "$PATTERN" || true)
  [ -z "$found" ] || fail "commit ${commit:0:7}" "$found"
done
