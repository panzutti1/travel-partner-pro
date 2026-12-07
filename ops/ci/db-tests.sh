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
# The checked copy then runs as  BEGIN → statements → end marker → ROLLBACK, each statement passed as its own -c, which
# psql sends to the server unchanged (no meta-commands, no :variable substitution, no client-side reading of the file),
# with ON_ERROR_ROLLBACK=on (each statement in its own savepoint, so every block runs), -X (no psqlrc) and the client
# encoding fixed to UTF-8.
# Detection: the transaction id is printed before the file and again after it (with a random end marker); a COMMIT
# anywhere — even one hidden from the file check — ends that transaction, the ids differ and the file FAILS.
# Containment: refused unless the role is not a superuser, has no CREATE on the database, is in no server-program /
# server-file role, cannot SET ROLE into a role that could, cannot create roles, and no dblink-like extension is
# installed (dynamic SQL cannot be read by a file check). The start / end queries are schema-qualified and use no
# operator, so a file cannot shadow them through search_path.
# Verdict (vxguard verdict): PASS only with matching ids, no NOTICE / WARNING reporting a skip / FAIL / broken
# transaction, and every error the file raised an explicit success report: exactly R:ok · a results list whose lines
# ALL start with PASS · tokens that ALL are n:ok. A file that raises nothing passes only by running to the end
# without a single error. Anything else fails — including skipped tests and diagnostic-only output.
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

# Containment: dynamic SQL (EXECUTE '…' || '…') cannot be read by any file check, so the ROLE must be unable to do
# damage outside the transaction: not a superuser, no CREATE on the database (no CREATE EXTENSION at run time), not
# in the server-program / server-file roles, and no cross-connection or file extension installed.
pre=$(PGPASSWORD="$STAGING_PASS" PGOPTIONS='-c default_transaction_read_only=on' psql "$STAGING_URL" -X -A -t -q -c "
  select concat_ws(',',
    (select rolsuper::int from pg_roles where rolname = current_user),
    has_database_privilege(current_database(), 'CREATE')::int,
    (pg_has_role(current_user, 'pg_execute_server_program', 'USAGE') or pg_has_role(current_user, 'pg_read_server_files', 'USAGE')
       or pg_has_role(current_user, 'pg_write_server_files', 'USAGE'))::int,
    (select count(*) from pg_extension where extname in ('dblink', 'pg_background', 'postgres_fdw', 'file_fdw', 'adminpack',
       'plpython3u', 'plperlu', 'pltclu', 'http', 'pgsql-http', 'wrappers', 'mysql_fdw', 'oracle_fdw', 'multicorn')),
    (select count(*) from pg_roles r where r.rolname <> current_user and pg_has_role(current_user, r.oid, 'MEMBER')
       and (r.rolsuper or r.rolcreaterole or has_database_privilege(r.oid, current_database(), 'CREATE')
            or r.rolname in ('pg_execute_server_program', 'pg_read_server_files', 'pg_write_server_files'))),
    (select rolcreaterole::int from pg_roles where rolname = current_user))" 2>/dev/null || true)
[ "$pre" = "0,0,0,0,0,0" ] || die "the staging role is too powerful for rollback-only tests (superuser, CREATE on the database, server-program / file roles, or dblink-like extensions installed: $pre). Use a dedicated test role — see ops/README.md"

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
    # every statement is its own -c: psql sends it to the server unchanged — no meta-commands, no :variables, no
    # client-side lexing (so nothing depends on this check reading the file exactly as psql would)
    stmts=(); while IFS= read -r -d '' st; do stmts+=(-c "$st"); done < "$run"
    # the transaction id is printed before and after the file: any COMMIT, however it was hidden, changes it
    out=$(PGPASSWORD="$STAGING_PASS" PGCLIENTENCODING=UTF8 \
          PGOPTIONS='-c vx.env=staging -c statement_timeout=120s -c standard_conforming_strings=on -c client_encoding=UTF8 -c client_min_messages=notice' \
          psql "$STAGING_URL" -X -q -A -t -v ON_ERROR_ROLLBACK=on \
          -c 'BEGIN' -c "SELECT pg_catalog.format('VX-TX-START %s', pg_catalog.txid_current())" "${stmts[@]}" \
          -c "SELECT pg_catalog.format('$sentinel %s', pg_catalog.txid_current())" -c 'ROLLBACK' 2>&1 || true)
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
