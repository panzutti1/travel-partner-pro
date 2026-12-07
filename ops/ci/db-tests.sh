#!/usr/bin/env bash
# Valley X — run supabase/tests/*.sql against a STAGING database (never production).
#   STAGING_DB_URL=… bash ops/ci/db-tests.sh [glob]          e.g.  … db-tests.sh 'wht_*'
#
# Every test file is rollback-only: it ends with RAISE EXCEPTION, and it runs here inside BEGIN … ROLLBACK, so
# NOTHING it writes is committed — even a file with several statements, or one that forgot its final RAISE. The verdict is read from the final
# RAISE message, in the styles the files use:
#   'R:ok' · 'R:<checks>' · 'RESULTS:<lines PASS/FAIL>' · '<name>: ok' · '… all checks passed'
# A file passes when its message has one of those shapes and no FAIL / ✗ / failed in it. Any other error
# (permission denied, missing function, syntax) is a failure. A file that ends without an error is rolled back
# too, and reported as a failure: it is not written as a rollback-only test.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
require_staging_target "${STAGING_DB_URL:-}"
pattern=${1:-*}
root="$here/../.."
pass=0; fail=0

verdict() {   # stdin: psql output -> prints pass|fail|nofinal
  local out msg
  out=$(cat)
  msg=$(printf '%s\n' "$out" | grep -m1 -E '^(psql:[^:]*:[0-9]+: )?ERROR:' | sed -E 's/^(psql:[^:]*:[0-9]+: )?ERROR:[[:space:]]*//' || true)
  if [ -z "$msg" ]; then echo nofinal; return; fi
  # the full message can span lines (RESULTS: lists): look at everything after the first ERROR line too
  full=$(printf '%s\n' "$out" | sed -n '/ERROR:/,$p')
  if printf '%s' "$full" | grep -Eq '(^|[^A-Za-z])FAIL([^A-Za-z]|$)|✗|[Ff]ailed'; then echo fail; return; fi
  if printf '%s' "$msg" | grep -Eiq '^(R|RESULTS?)[: ]|(^|[ :])ok([ .:—-]|$)|all checks passed|passed'; then echo pass; return; fi
  echo fail
}

if [ "${1:-}" = "--self-test" ]; then
  t() { got=$(printf '%s' "$2" | verdict); [ "$got" = "$1" ] && echo "ok   $1: ${2:0:40}" || { echo "FAIL expected $1 got $got: ${2:0:40}"; fail=1; }; }
  fail=0
  t pass 'psql:x.sql:81: ERROR:  R:ok'
  t pass $'ERROR:  RESULTS:\nPASS one\nPASS two'
  t fail $'ERROR:  RESULTS:\nPASS one\nFAIL two (x)'
  t pass 'ERROR:  R:{"a": true}'
  t pass 'ERROR:  cancellation_notify ok'
  t pass 'ERROR:  email: all checks passed'
  t fail 'ERROR:  permission denied for function x'
  t fail 'ERROR:  check-in without names failed'
  t fail 'ERROR:  function ops_private.nope(uuid) does not exist'
  t nofinal 'DO'
  exit "$fail"
fi

for f in "$root"/supabase/tests/$pattern.sql; do
  [ -e "$f" ] || continue
  out=$(PGOPTIONS='-c vx.env=staging -c statement_timeout=120s' \
        psql "$STAGING_DB_URL" -X -q -v ON_ERROR_STOP=1 -c 'BEGIN' -f "$f" -c 'ROLLBACK' 2>&1 || true)
  v=$(printf '%s' "$out" | verdict)
  name=$(basename "$f")
  case "$v" in
    pass) pass=$((pass + 1)); printf 'ok   %s\n' "$name" ;;
    nofinal) fail=$((fail + 1)); printf 'FAIL %s — ended without its final RAISE (rolled back here, but the file is not rollback-only)\n' "$name" ;;
    *) fail=$((fail + 1)); printf 'FAIL %s\n%s\n' "$name" "$(printf '%s\n' "$out" | sed -n '/ERROR:/,$p' | head -6)" ;;
  esac
done
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
