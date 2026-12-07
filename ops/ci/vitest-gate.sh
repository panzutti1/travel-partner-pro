#!/usr/bin/env bash
# Valley X — Vitest gate for staging: fails on any failing test that is not already failing on main
# (ops/ci/vitest-known-failures.txt: 25 lines = 22 tests in 13 files, recorded 2026-12-07 from main acb6e41).
# Remove a line when that test is fixed; never add one to make a new failure pass.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
known="$here/vitest-known-failures.txt"
log=$(mktemp); trap 'rm -f "$log"' EXIT
bunx vitest run > "$log" 2>&1 || true
grep -E "Test Files|Tests " "$log" || { tail -40 "$log"; echo "::error::vitest did not finish"; exit 1; }
new=$(grep -E "^ FAIL" "$log" | sed 's/^ FAIL  //' | sort -u | comm -23 - <(sort -u "$known") || true)
fixed=$(comm -13 <(grep -E "^ FAIL" "$log" | sed 's/^ FAIL  //' | sort -u) <(sort -u "$known") || true)
[ -n "$fixed" ] && printf 'now passing (remove from the known list):\n%s\n' "$fixed"
if [ -n "$new" ]; then printf '::error::new failing tests:\n%s\n' "$new"; exit 1; fi
echo "no new failing tests"
