#!/usr/bin/env bash
# Valley X — run supabase/tests/*.sql against a STAGING database (never production).
#   STAGING_DB_URL=… bash ops/ci/db-tests.sh [glob]          e.g.  … db-tests.sh 'wht_*'
#
# Nothing a test writes can stay:
#   * a file with a top-level transaction statement (BEGIN / START TRANSACTION / COMMIT / END / ROLLBACK / ABORT /
#     SAVEPOINT / RELEASE / PREPARE TRANSACTION) is refused BEFORE it runs — it could end the runner's transaction;
#   * every file runs inside BEGIN … ROLLBACK with psql's ON_ERROR_ROLLBACK=on: each statement gets its own
#     savepoint, so a block that ends with RAISE is undone and the NEXT block still runs (files have up to 12
#     checking blocks); the final ROLLBACK undoes the rest.
# Verdict: every ERROR the file produced is read. The file passes when it produced at least one and every one is a
# test's own success message (R:ok · R:<checks> · RESULTS: with PASS lines only · '<name>: ok' · 'all checks passed')
# with no FAIL / ✗ / failed in it. Any other error (permission, missing function, syntax, a failed check) fails it.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
root="$here/../.."

# top-level transaction control, ignoring dollar-quoted bodies, strings and comments
tx_control() {
  python3 -I - "$1" <<'PY'
import re, sys
s = open(sys.argv[1], encoding="utf-8").read()
out, i, n = [], 0, len(s)
while i < n:
    if s.startswith("--", i):
        j = s.find("\n", i); i = n if j < 0 else j
    elif s.startswith("/*", i):
        j = s.find("*/", i + 2); i = n if j < 0 else j + 2
    elif s[i] == "'":
        j = i + 1
        while j < n:
            if s[j] == "'" and (j + 1 >= n or s[j + 1] != "'"):
                break
            j += 2 if s[j] == "'" else 1
        i = j + 1; out.append(" ")
    elif s[i] == "$":
        m = re.match(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$", s[i:])
        if m:
            tag = m.group(0); j = s.find(tag, i + len(tag)); i = n if j < 0 else j + len(tag); out.append(" ")
        else:
            out.append(s[i]); i += 1
    else:
        out.append(s[i]); i += 1
for stmt in "".join(out).split(";"):
    w = stmt.strip().lower()
    if re.match(r"(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction)\b", w):
        print(w.split("\n")[0][:60]); sys.exit(0)
sys.exit(1)
PY
}

verdict() {   # stdin: psql output -> pass | fail | nofinal
  python3 -I -c '
import re, sys
out = sys.stdin.read()
parts = re.split(r"(?m)^(?:psql:[^\n]*?:\d+: )?ERROR:\s*", out)[1:]
if not parts:
    print("nofinal"); sys.exit()
ok = re.compile(r"^(R|RESULTS?)[: ]|(^|[ :])ok([ .:—-]|$)|all checks passed|passed", re.I)
bad = re.compile(r"(^|[^A-Za-z])FAIL([^A-Za-z]|$)|✗|[Ff]ailed")
for p in parts:
    msg = re.split(r"(?m)^(?:CONTEXT|LINE \d+|HINT|DETAIL):", p)[0].strip()
    if bad.search(msg) or not ok.search(msg.split("\n")[0]):
        print("fail"); sys.exit()
print("pass")'
}

if [ "${1:-}" = "--self-test" ]; then
  fail=0
  t() { got=$(printf '%s' "$2" | verdict); [ "$got" = "$1" ] && echo "ok   $1: ${2:0:44}" || { echo "FAIL expected $1 got $got: ${2:0:44}"; fail=1; }; }
  t pass 'psql:x.sql:81: ERROR:  R:ok'
  t pass $'ERROR:  RESULTS:\nPASS one\nPASS two\nCONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE'
  t fail $'ERROR:  RESULTS:\nPASS one\nFAIL two (x)'
  t pass 'ERROR:  R:{"a": true}'
  t pass 'ERROR:  cancellation_notify ok'
  t pass 'ERROR:  email: all checks passed'
  t fail $'psql:x.sql:3: ERROR:  R:ok\npsql:x.sql:9: ERROR:  R:FAIL second block'
  t fail $'psql:x.sql:3: ERROR:  R:ok\npsql:x.sql:9: ERROR:  permission denied for function x'
  t fail 'ERROR:  check-in without names failed'
  t fail 'ERROR:  function ops_private.nope(uuid) does not exist'
  t nofinal 'DO'
  tmp=$(mktemp -d)
  printf 'DO $$ BEGIN PERFORM 1; END $$;\nDO $b$ BEGIN RAISE EXCEPTION %s; END $b$;\n' "'R:ok'" > "$tmp/a.sql"
  printf "insert into t values (1);\nCOMMIT;\n" > "$tmp/b.sql"
  printf "DO \$\$ BEGIN\n  IF true THEN NULL; END IF;\nEND;\n\$\$;\n-- COMMIT; in a comment\nselect 'begin; commit;';\n" > "$tmp/c.sql"
  printf "begin;\nselect 1;\n" > "$tmp/d.sql"
  if tx_control "$tmp/a.sql" > /dev/null; then echo "FAIL a.sql flagged"; fail=1; else echo "ok   blocks only: runs"; fi
  if tx_control "$tmp/b.sql" > /dev/null; then echo "ok   top-level COMMIT: refused"; else echo "FAIL COMMIT not caught"; fail=1; fi
  if tx_control "$tmp/c.sql" > /dev/null; then echo "FAIL END in a body / string / comment flagged"; fail=1; else echo "ok   END / COMMIT inside bodies, strings, comments: runs"; fi
  if tx_control "$tmp/d.sql" > /dev/null; then echo "ok   top-level BEGIN: refused"; else echo "FAIL BEGIN not caught"; fail=1; fi
  rm -rf "$tmp"
  exit "$fail"
fi

require_staging_target "${STAGING_DB_URL:-}"
pattern=${1:-*}
pass=0; fail=0
for f in "$root"/supabase/tests/$pattern.sql; do
  [ -e "$f" ] || continue
  name=$(basename "$f")
  if bad=$(tx_control "$f"); then
    fail=$((fail + 1)); printf 'FAIL %s — refused, top-level transaction statement: %s\n' "$name" "$bad"; continue
  fi
  out=$(PGOPTIONS='-c vx.env=staging -c statement_timeout=120s' \
        psql "$STAGING_DB_URL" -X -q -v ON_ERROR_ROLLBACK=on -c 'BEGIN' -f "$f" -c 'ROLLBACK' 2>&1 || true)
  case "$(printf '%s' "$out" | verdict)" in
    pass) pass=$((pass + 1)); printf 'ok   %s\n' "$name" ;;
    nofinal) fail=$((fail + 1)); printf 'FAIL %s — no final RAISE (rolled back here, but the file is not rollback-only)\n' "$name" ;;
    *) fail=$((fail + 1)); printf 'FAIL %s\n%s\n' "$name" "$(printf '%s\n' "$out" | grep -E 'ERROR:' | head -4)" ;;
  esac
done
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
