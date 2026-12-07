#!/usr/bin/env bash
# Valley X ops — offline tests for the database test runner's file check and verdict (ops/lib/vxguard.py).
# No database needed; the end-to-end attack runs against a real PostgreSQL are in test-local-pg.sh.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
G="$here/../lib/vxguard.py"
root="$here/../.."
pass=0; fail=0
ok() { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; }
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT

# ---- file check ----------------------------------------------------------------------------------------------
refused() { printf '%s' "$2" > "$t/f.sql"; python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" > /dev/null 2>&1 \
  && no "refused: $1" || ok "refused: $1"; }
accepted() { printf '%s' "$2" > "$t/f.sql"; python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" > "$t/err" 2>&1 \
  && ok "accepted: $1" || { no "accepted: $1"; cat "$t/err"; }; }
OK="DO \$\$ BEGIN RAISE EXCEPTION 'R:ok'; END \$\$;"
refused '\c reconnect'               $'\\c postgresql://x@h/db\ninsert into leak values (1);\n'"$OK"
refused '\gexec'                     $'select \'commit\' \\gexec\n'"$OK"
refused '\! shell'                   $'\\! id > /tmp/x\n'"$OK"
refused '\i include'                 $'\\i /etc/passwd\n'"$OK"
refused '\set ON_ERROR_ROLLBACK off' $'\\set ON_ERROR_ROLLBACK off\n'"$OK"
refused 'meta-command mid-line'      $'select 1; \\o /tmp/x\n'"$OK"
refused "E'' escaped quote hiding COMMIT"  $'select E\'\\\' \' ; commit; insert into leak values (1); select \' \';\n'"$OK"
refused '$ inside an identifier hiding COMMIT' $'select 1 as x$a$; commit; insert into leak values (1); select 1 as y$a$;\n'"$OK"
refused 'top-level COMMIT'           $'insert into leak values (1);\nCOMMIT;\n'"$OK"
refused 'top-level END'              $'insert into leak values (1);\nEND;\n'"$OK"
refused 'SAVEPOINT / RELEASE'        $'savepoint a;\nrelease a;\n'"$OK"
refused 'PREPARE TRANSACTION'        $'prepare transaction \'x\';\n'
refused 'CALL (procedure may commit)' $'call public.p();\n'"$OK"
refused 'COPY'                       $'copy leak to stdout;\n'"$OK"
refused 'COPY … PROGRAM in dynamic SQL' $'DO $$ BEGIN EXECUTE \'copy leak to program \'\'id\'\'\'; END $$;\n'
refused 'dblink'                     $'DO $$ BEGIN PERFORM dblink_exec(\'x\', \'insert\'); END $$;\n'
refused 'pg_read_file'               $'select pg_read_file(\'/etc/passwd\');\n'
refused 'BEGIN without final ROLLBACK' $'BEGIN;\ninsert into leak values (1);\n'"$OK"
refused 'second BEGIN'               $'BEGIN;\nselect 1;\nBEGIN;\nROLLBACK;\n'
refused 'BEGIN ATOMIC body'          $'create function f() returns int language sql begin atomic select 1; end;\n'
refused 'unterminated string'        $'select \'abc;\n'
refused 'unterminated comment'       $'/* never closed\nselect 1;\n'
refused 'unterminated dollar body'   $'DO $x$ BEGIN NULL; END $y$;\n'
printf 'select 1;\000\n' > "$t/f.sql"; python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" > /dev/null 2>&1 && no "refused: NUL byte" || ok "refused: NUL byte"
refused 'statement outside the BEGIN … ROLLBACK sections' $'BEGIN;\nselect 1;\nROLLBACK;\ninsert into leak values (1);\n'
refused 'COMMIT inside a section'    $'BEGIN;\ninsert into leak values (1);\nCOMMIT;\nROLLBACK;\n'
refused 'empty file'                 $'-- nothing\n'
accepted 'R:ok block'                "$OK"
accepted 'leading BEGIN + final ROLLBACK' $'BEGIN;\ninsert into t values (1);\n'"$OK"$'\nROLLBACK;\n'
accepted 'END inside DO, COMMIT in comment / string' $'DO $$ BEGIN IF true THEN NULL; END IF; END $$;\n-- COMMIT;\nselect \'begin; commit;\';\n/* /* nested */ COMMIT; */ select 1;\n'
accepted "backslash inside strings"  $'select E\'a\\\\b\', \'c\\d\', $$\\x$$;\n'
accepted 'two BEGIN … ROLLBACK sections' $'BEGIN;\nselect 1;\nROLLBACK;\n-- second\nBEGIN;\nselect 2;\nROLLBACK;\n'
accepted 'positional $1 and quoted ident' $'prepare q(int) as select $1; select 1 as "we""ird";\n'

printf 'BEGIN;\nselect 1;\nROLLBACK;\n' > "$t/f.sql"; python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" > /dev/null 2>&1
if grep -qiE '^\s*(BEGIN|ROLLBACK);' "$t/o.sql"; then no "wrapper removed from the copy that runs"; else ok "wrapper removed from the copy that runs"; fi
printf 'BEGIN;\nselect 11;\nROLLBACK;\nBEGIN;\nselect 22;\nROLLBACK;\n' > "$t/f.sql"
n=$(python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" 2>/dev/null)
[ "$n" = 2 ] && grep -q 'select 11' "$t/o.sql" && ! grep -q 'select 22' "$t/o.sql" && grep -q 'select 22' "$t/o.sql.2" && ! grep -qiE 'begin|rollback' "$t/o.sql" "$t/o.sql.2" \
  && ok "two sections become two separate runs, wrappers removed" || no "two sections become two separate runs, wrappers removed"

# every existing test file: refused ones are listed (they need a fix, the runner will not run them)
n=0; bad=0
for f in "$root"/supabase/tests/*.sql; do
  n=$((n + 1))
  python3 -I "$G" sql-check "$f" "$t/o.sql" > "$t/why" 2>&1 || { bad=$((bad + 1)); printf 'note %s refused: %s\n' "$(basename "$f")" "$(cat "$t/why")"; }
done
printf 'note existing test files: %d checked, %d refused by the file check\n' "$n" "$bad"

# ---- verdict -------------------------------------------------------------------------------------------------
S=VX-END-0123456789abcdef
v() { printf '%s\n' "$2" | python3 -I "$G" verdict "$S"; }
expect() { got=$(v "$2" "$3"); [ "$got" = "$1" ] && ok "verdict $1: $2" || no "verdict $1 expected, got $got: $2"; }
expect pass 'R:ok'                       $'psql:x.sql:3: ERROR:  R:ok\nCONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE\n'"$S"
expect pass 'R:ok with detail'           $'ERROR:  R:ok tax 1 -> 2, refund 3\n'"$S"
expect pass 'RESULTS all PASS'           $'ERROR:  RESULTS:\nPASS 1 one\nPASS 2 two (info)\nCONTEXT:  PL/pgSQL\n'"$S"
expect pass 'PHASE1 RESULTS all PASS'    $'ERROR:  PHASE1 RESULTS (rolled back):\nPASS a\n'"$S"
expect pass 'n:ok tokens'                $'ERROR:  R:1:ok 2:ok 3:ok \n'"$S"
expect pass 'silent file, no error, reached the end' "$S"
expect pass 'several R:ok blocks'        $'ERROR:  R:ok\nERROR:  R:ok\n'"$S"
expect fail 'R:1 no reason: NO ERROR (diagnostic)' $'ERROR:  R:1 no reason: NO ERROR\n'"$S"
expect fail 'R:{"a": false}'             $'ERROR:  R:{"a": false}\n'"$S"
expect fail 'R:{"a": true} (not an explicit form)' $'ERROR:  R:{"a": true}\n'"$S"
expect fail 'R:sales should be refused (failure written with R:)' $'ERROR:  R:sales should be refused\n'"$S"
expect fail 'RESULTS with one FAIL'      $'ERROR:  RESULTS:\nPASS 1\nFAIL 2 (x)\n'"$S"
expect fail 'RESULTS empty'              $'ERROR:  RESULTS:\n'"$S"
expect fail 'tokens with a FAIL'         $'ERROR:  R:1:ok 2:FAIL 3:ok\n'"$S"
expect fail 'R:ok then a real error'     $'ERROR:  R:ok\npsql:x.sql:9: ERROR:  permission denied for function x\n'"$S"
expect fail 'R:ok with FAIL in it'       $'ERROR:  R:ok but FAIL 3\n'"$S"
expect fail 'R:okay (not ok)'            $'ERROR:  R:okay\n'"$S"
expect fail 'plain error'                $'ERROR:  function ops_private.nope(uuid) does not exist\n'"$S"
expect fail 'end marker missing'         $'ERROR:  R:ok\n'
expect fail 'end marker printed by the file (wrong nonce)' $'ERROR:  R:ok\nVX-END-ffffffffffffffff\n'
expect fail 'FATAL connection loss'      $'FATAL:  terminating connection\n'"$S"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
