#!/usr/bin/env bash
# Valley X — run supabase/tests/*.sql against a STAGING database (never production).
#   VX_STAGING_REF=<staging project ref> STAGING_DB_URL=… bash ops/ci/db-tests.sh [name-glob]   e.g. 'wht_*'
#
# Target (ops/lib/common.sh require_staging_target): a strict postgresql:// URL of the allowlisted staging project
# (or a host:port in VX_STAGING_DB_HOSTS), then the staging marker on that same connection. The password reaches psql
# through PGPASSWORD for that one command only.
#
# Before a file runs, ops/lib/vxguard.py (sql-check) reads a private copy of it and REFUSES the file when it has:
#   * any backslash outside a string / comment / dollar-quoted body — psql meta-commands (\c reconnect, \gexec,
#     \! shell, \i, \o, \set ON_ERROR_ROLLBACK off …) cannot run at all;
#   * a top-level BEGIN / COMMIT / END / ROLLBACK / ABORT / SAVEPOINT / RELEASE / PREPARE TRANSACTION, CALL, COPY,
#     LOAD, ALTER SYSTEM … — except one leading BEGIN with one final ROLLBACK, which are removed (the runner provides
#     its own); a file made of several BEGIN … ROLLBACK sections runs each section in its own transaction;
#   * dblink / pg_background / server-file / backend-control functions or COPY … PROGRAM anywhere;
#   * anything it cannot parse (unterminated string, comment or body).
# The checked copy then runs as  BEGIN → file → sentinel → ROLLBACK  with ON_ERROR_ROLLBACK=on (each statement in its
# own savepoint, so every block runs) and -X (no psqlrc).
# Verdict (vxguard verdict): PASS only when the run reached its random end marker AND every error the file raised is
# an explicit success report: R:ok… · a results list whose lines ALL start with PASS · tokens that ALL are n:ok.
# A file that raises nothing passes only by running to the end without a single error. Anything else fails —
# including diagnostic-only output such as amend_waits_for_gm.sql's.
# Defence in depth, not a substitute: run it on a disposable staging copy that nobody else uses.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
root="$here/../.."

if [ "${1:-}" = "--self-test" ]; then
  exec bash "$here/../tests/test-db-runner.sh"
fi

pattern=${1:-*}
printf '%s' "$pattern" | grep -Eq '^[A-Za-z0-9_*?-]{1,80}$' || die "the name pattern may only hold letters, digits, _ - * ?"
require_staging_target "${STAGING_DB_URL:-}"      # sets STAGING_URL (no password) and STAGING_PASS

work=$(mktemp -d); chmod 700 "$work"; trap 'rm -rf "$work"' EXIT
pass=0; fail=0
for f in "$root"/supabase/tests/$pattern.sql; do
  [ -e "$f" ] || continue
  name=$(basename "$f")
  cp -- "$f" "$work/in.sql"
  rm -f "$work"/run.sql*
  if ! sections=$(vxguard sql-check "$work/in.sql" "$work/run.sql" 2>"$work/why"); then
    fail=$((fail + 1)); printf 'FAIL %s — refused before running: %s\n' "$name" "$(sed 's/^STOP: //' "$work/why")"; continue
  fi
  verdict=pass; errs=""
  for i in $(seq 1 "$sections"); do                 # each BEGIN … ROLLBACK section in its own transaction
    run="$work/run.sql"; [ "$i" -eq 1 ] || run="$work/run.sql.$i"
    sentinel="VX-END-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
    out=$(PGPASSWORD="$STAGING_PASS" PGOPTIONS='-c vx.env=staging -c statement_timeout=120s' \
          psql "$STAGING_URL" -X -q -A -t -v ON_ERROR_ROLLBACK=on \
          -c 'BEGIN' -f "$run" -c "SELECT '$sentinel'" -c 'ROLLBACK' 2>&1 || true)
    if [ "$(printf '%s\n' "$out" | vxguard verdict "$sentinel")" != pass ]; then
      verdict=fail; errs+="$(printf '%s\n' "$out" | grep -E 'ERROR:|FATAL:' | head -4)"$'\n'
    fi
  done
  if [ "$verdict" = pass ]; then
    pass=$((pass + 1)); printf 'ok   %s\n' "$name"
  else
    fail=$((fail + 1)); printf 'FAIL %s\n%s' "$name" "$errs"
  fi
done
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
