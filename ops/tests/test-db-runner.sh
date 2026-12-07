#!/usr/bin/env bash
# Valley X ops — offline tests for the database test runner's file check and verdict (ops/lib/vxguard.py).
# No database needed; the end-to-end attack runs against a real PostgreSQL are in test-local-pg.sh.
set -Euo pipefail
export LC_ALL=C.UTF-8   # $'\u…' test strings need a UTF-8 locale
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
# third review: lexer differences from psql
refused 'non-ASCII letter before $$ (psql: identifier, not a quote)' $'select 1 as \u00e9$$; commit; insert into leak values (1); select 1 as \u00e9$$;\n'"$OK"
refused 'non-ASCII dollar tag $\u00e9$ hiding COMMIT' $'select $\u00e9$ $$ $\u00e9$; commit; insert into leak values (1); select $\u00e9$ $$ $\u00e9$;\n'"$OK"
refused 'standard_conforming_strings switched off'  $'set standard_conforming_strings = off;\nselect 1;\n'"$OK"
refused "backslash inside a plain '' string"  $'select \'x\\\' ; commit; select \'-- \'\n;\n'"$OK"
refused 'set_config of standard_conforming_strings' $'select set_config(\'standard_conforming_strings\', \'off\', true);\n'"$OK"
refused 'CREATE EXTENSION'             $'create extension if not exists dblink;\n'"$OK"
refused 'session_replication_role'     $'set session_replication_role = replica;\n'"$OK"
accepted 'Arabic text in strings and identifiers' $'select \'\u0645\u0631\u062d\u0628\u0627\' as "\u0627\u0633\u0645", 1 as \u00e9x;\n'"$OK"
accepted "E'' string with backslashes (read the same either way)" $'select E\'a\\nb\\\'c\';\n'"$OK"
refused '$x$ after a digit (psql starts a quote there) hiding \\c' $'select 1$x$ a $x$;\n\\c db\ninsert into leak values (1);\n-- $x$\n'"$OK"
refused '$x$ after a letter' $'select x$x$ a $x$;\n\\! id\n-- $x$\n'"$OK"
refused '$x$ after _' $'select _$x$ a $x$;\nselect 1;\n-- $x$\n'"$OK"
refused 'set client_encoding'           $'set client_encoding = \'SJIS\';\nselect 1;\n'"$OK"
refused 'set names'                     $'set names \'SJIS\';\nselect 1;\n'"$OK"
refused "E'' with a backslash after a non-ASCII character (SJIS trick)" $'select E\'\u00c1\\\' ; commit; select \'\n-- \'\n;\n'"$OK"
accepted "Arabic inside E'' without a following backslash" $'select E\'\\nPASS 04 \u0641\u0631\u062f\';\n'"$OK"
refused 'client_min_messages (could hide a skipped notice)' $'set client_min_messages = warning;\nselect 1;\n'"$OK"
accepted 'R:ok block'                "$OK"
accepted 'leading BEGIN + final ROLLBACK' $'BEGIN;\ninsert into t values (1);\n'"$OK"$'\nROLLBACK;\n'
accepted 'END inside DO, COMMIT in comment / string' $'DO $$ BEGIN IF true THEN NULL; END IF; END $$;\n-- COMMIT;\nselect \'begin; commit;\';\n/* /* nested */ COMMIT; */ select 1;\n'
accepted "backslash inside E'' and dollar bodies"  $'select E\'a\\\\b\', $$\\x$$;\n'
accepted 'two BEGIN … ROLLBACK sections' $'BEGIN;\nselect 1;\nROLLBACK;\n-- second\nBEGIN;\nselect 2;\nROLLBACK;\n'
accepted 'positional $1 and quoted ident' $'prepare q(int) as select $1; select 1 as "we""ird";\n'

printf 'BEGIN;\nselect 1;\nROLLBACK;\n' > "$t/f.sql"; python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" > /dev/null 2>&1
if grep -qiE '^\s*(BEGIN|ROLLBACK);' "$t/o.sql"; then no "wrapper removed from the copy that runs"; else ok "wrapper removed from the copy that runs"; fi
printf 'select 1; select 2;\n' > "$t/f.sql"; python3 -I "$G" sql-check "$t/f.sql" "$t/o.sql" > /dev/null 2>&1
[ "$(tr '\0' '|' < "$t/o.sql")" = "select 1|select 2|" ] && ok "statements written one per entry (each becomes its own psql -c)" || no "statements written one per entry (each becomes its own psql -c)"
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
v() { printf 'VX-TX-START 777\n%s\n' "$2" | python3 -I "$G" verdict "$S"; }
expect() { got=$(v "$2" "$3"); [ "$got" = "$1" ] && ok "verdict $1: $2" || no "verdict $1 expected, got $got: $2"; }
expect pass 'R:ok'                       $'psql:x.sql:3: ERROR:  R:ok\nCONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE\n'"$S 777"
expect fail 'R:ok with detail after it (only exactly R:ok passes)' $'ERROR:  R:ok tax 1 -> 2, refund 3\n'"$S 777"
expect fail "R:ok — 2 of 5 checks did not hold" $'ERROR:  R:ok \u2014 2 of 5 checks did not hold\n'"$S 777"
expect fail 'R:ok (nothing to test) = a skip' $'ERROR:  R:ok (booking has moved on, nothing to test)\n'"$S 777"
expect fail 'silent file that skipped (NOTICE … skipped)' $'NOTICE:  no booking to try — skipped\n'"$S 777"
expect fail 'NOTICE reporting FAIL' $'NOTICE:  FAIL 3 totals\nERROR:  R:ok\n'"$S 777"
expect fail 'final ROLLBACK warns: no transaction in progress' $'ERROR:  R:ok\n'"$S 777"$'\nWARNING:  there is no transaction in progress'
expect fail 'transaction id changed (a COMMIT happened)' $'ERROR:  R:ok\n'"$S 778"
expect pass 'ordinary NOTICE output' $'NOTICE:  3 rows checked\nERROR:  R:ok\n'"$S 777"
expect pass 'RESULTS all PASS'           $'ERROR:  RESULTS:\nPASS 1 one\nPASS 2 two (info)\nCONTEXT:  PL/pgSQL\n'"$S 777"
expect pass 'PHASE1 RESULTS all PASS'    $'ERROR:  PHASE1 RESULTS (rolled back):\nPASS a\n'"$S 777"
expect pass 'n:ok tokens'                $'ERROR:  R:1:ok 2:ok 3:ok \n'"$S 777"
expect pass 'silent file, no error, reached the end' "$S 777"
expect pass 'several R:ok blocks'        $'ERROR:  R:ok\nERROR:  R:ok\n'"$S 777"
expect fail 'R:1 no reason: NO ERROR (diagnostic)' $'ERROR:  R:1 no reason: NO ERROR\n'"$S 777"
expect fail 'R:{"a": false}'             $'ERROR:  R:{"a": false}\n'"$S 777"
expect fail 'R:{"a": true} (not an explicit form)' $'ERROR:  R:{"a": true}\n'"$S 777"
expect fail 'R:sales should be refused (failure written with R:)' $'ERROR:  R:sales should be refused\n'"$S 777"
expect fail 'RESULTS with one FAIL'      $'ERROR:  RESULTS:\nPASS 1\nFAIL 2 (x)\n'"$S 777"
expect fail 'RESULTS empty'              $'ERROR:  RESULTS:\n'"$S 777"
expect fail 'tokens with a FAIL'         $'ERROR:  R:1:ok 2:FAIL 3:ok\n'"$S 777"
expect fail 'R:ok then a real error'     $'ERROR:  R:ok\npsql:x.sql:9: ERROR:  permission denied for function x\n'"$S 777"
expect fail 'R:ok with FAIL in it'       $'ERROR:  R:ok but FAIL 3\n'"$S 777"
expect fail 'R:okay (not ok)'            $'ERROR:  R:okay\n'"$S 777"
expect fail 'plain error'                $'ERROR:  function ops_private.nope(uuid) does not exist\n'"$S 777"
expect fail 'end marker missing'         $'ERROR:  R:ok\n'
expect fail 'end marker printed by the file (wrong nonce)' $'ERROR:  R:ok\nVX-END-ffffffffffffffff\n'
expect fail 'FATAL connection loss'      $'FATAL:  terminating connection\n'"$S 777"

got=$(printf 'ERROR:  R:ok\n%s 777\n' "$S" | python3 -I "$G" verdict "$S")
[ "$got" = fail ] && ok "verdict fail: start line missing" || no "verdict fail expected, got $got: start line missing"
got=$(printf '%s 777\nVX-TX-START 777\n' "$S" | python3 -I "$G" verdict "$S")
[ "$got" = fail ] && ok "verdict fail: start printed after the end (forged order)" || no "verdict fail expected, got $got: forged order"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
