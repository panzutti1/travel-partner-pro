#!/usr/bin/env bash
# Valley X — TypeScript gate for staging: fails on any NEW error. The 41 errors that exist on main today
# (ops/ci/tsc-baseline.csv, file,count) are tolerated per file; a file with more errors than its baseline fails.
# Lower the baseline when old errors are fixed (bash ops/ci/tsc-gate.sh --update).
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
base="$here/tsc-baseline.csv"
log=$(mktemp); trap 'rm -f "$log"' EXIT
bunx tsc --noEmit > "$log" 2>&1 || true
now=$(grep "error TS" "$log" | sed -E 's/\(.*//' | sort | uniq -c | awk '{print $2","$1}')
if [ "${1:-}" = "--update" ]; then printf '%s\n' "$now" | sed '/^$/d' > "$base"; echo "baseline updated"; exit 0; fi
fail=0
while IFS=, read -r file n; do
  [ -n "$file" ] || continue
  allowed=$(grep -F "$file," "$base" | cut -d, -f2); allowed=${allowed:-0}
  if [ "$n" -gt "$allowed" ]; then
    echo "::error file=$file::$n TypeScript error(s), baseline $allowed"; grep -F "$file(" "$log"; fail=1
  fi
done <<< "$now"
total=$(grep -c "error TS" "$log" || true)
echo "TypeScript: $total error(s), baseline $(awk -F, '{s+=$2} END {print s+0}' "$base")"
exit "$fail"
