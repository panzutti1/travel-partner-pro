#!/usr/bin/env bash
# Valley X ops — end-to-end test of the backup / verify / fingerprint / compare / neutralize scripts against a
# THROWAWAY local PostgreSQL (never Supabase, never production). It builds a tiny fake project, makes a fake
# backup folder with pg_dump, and checks every verdict.
#   LOCAL_PG_URL=postgresql://postgres@127.0.0.1:55432/postgres bash ops/tests/test-local-pg.sh
set -Euo pipefail
export LC_ALL=C.UTF-8   # $'\u…' test strings need a UTF-8 locale
here=$(cd "$(dirname "$0")" && pwd)
ops="$here/.."
U=${LOCAL_PG_URL:?set LOCAL_PG_URL to a throwaway local PostgreSQL}
case "$U" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "STOP: LOCAL_PG_URL must be a local throwaway server"; exit 1 ;; esac
pass=0; fail=0
ok() { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; }
q() { psql "$U" -X -q -v ON_ERROR_STOP=1 "$@"; }

db="vx_ops_test_$$"
psql "$U" -X -q -c "create database $db" || exit 1
T="${U%/*}/$db"
cleanup() { psql "$U" -X -q -c "drop database if exists $db" > /dev/null 2>&1; rm -rf "$W"; }
W=$(mktemp -d); trap cleanup EXIT
psql "$T" -X -q -v ON_ERROR_STOP=1 <<'SQL'
create schema cron; create schema auth; create schema storage; create schema ops_private; create schema supabase_migrations;
create table cron.job(jobid serial primary key, jobname text, schedule text, command text, database text default 'postgres', username text default 'postgres', active bool default true);
insert into cron.job(jobname, schedule, command) values ('vx-a', '5 * * * *', 'select 1'), ('vx-b', '20 4 * * *', 'select 2');
create table public.email_outbox(id serial primary key, status text check (status in ('sending','sent','failed','opened')), error text);
insert into public.email_outbox(status) values ('opened'), ('sending');
create function ops_private.fx_fetch() returns void language sql as 'select';
create table auth.users(id uuid primary key, email text);
insert into auth.users values ('00000000-0000-0000-0000-000000000001', 'staff@test.invalid');
create table auth.identities(id uuid primary key, user_id uuid);
create table storage.buckets(id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
insert into storage.buckets values ('avatars', 'avatars', true, null, null);
create table storage.objects(id serial primary key, bucket_id text, name text, metadata jsonb);
insert into storage.objects(bucket_id, name, metadata) values ('avatars', 'u1/a.png', '{"size": 5}');
create table supabase_migrations.schema_migrations(version text primary key, name text);
insert into supabase_migrations.schema_migrations values ('20261017110315', 'core_schema');
create table public.ledger(id serial primary key, amount numeric, at timestamptz default '2026-12-01 10:00+02');
insert into public.ledger(amount) values (100.5), (200);
SQL

# --- a fake backup folder shaped like backup.sh's output ---
B="$W/20261207T000000Z"; mkdir -p "$B/storage/avatars"; cd "$B"
for f in roles.sql schema.sql data.sql; do printf -- '-- fake %s\n' "$f" > "$f"; done
pg_dump "$T" -Fc --data-only -t auth.users -t auth.identities -f auth_users.dump
pg_dump "$T" -Fc --data-only -n supabase_migrations -f migration_history.dump
pg_dump "$T" -Fc --data-only -t storage.buckets -t storage.objects -f storage_meta.dump
pg_dump "$T" -Fc --data-only -t cron.job -f cron_job.dump
for f in cron_jobs.csv storage_buckets.csv managed_policies.csv auth_triggers.csv extensions.csv migration_versions.csv secret_names.txt functions_list.txt; do printf 'x\n' > "$f"; done
printf 'bucket_id,count,sum\navatars,1,5\n' > storage_expected.csv
printf '12345' > storage/avatars/a.png
PGOPTIONS='-c default_transaction_read_only=on -c TimeZone=UTC' psql "$T" -X --csv -t -f "$ops/backup/fingerprint.sql" > prod_fingerprint.csv
cp prod_fingerprint.csv prod_fingerprint_before.csv
PGOPTIONS='-c default_transaction_read_only=on' psql "$T" -X --csv -t -f "$ops/backup/schema_fingerprint.sql" > prod_schema_fingerprint.csv
mkdir -p functions/access-admin; printf 'export {}\n' > functions/access-admin/index.ts
printf '{"site_url":"https://staging.example","smtp_admin_email":"x"}\n' > auth_config_redacted.json
printf '00:00:00 OK   tools\n00:00:09 DONE — exports created in %s.\n' "$B" > MANIFEST.txt
find . -type f ! -name SHA256SUMS ! -name MANIFEST.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS

bash "$ops/backup/verify.sh" "$B" > "$W/v1.txt" 2>&1 && ok "verify passes a complete folder" || { no "verify passes a complete folder"; cat "$W/v1.txt"; }
cp MANIFEST.txt "$W/m.txt"; printf '00:00:05 FAILED at line 70 (exit 1)\n' >> MANIFEST.txt
bash "$ops/backup/verify.sh" "$B" > "$W/v0.txt" 2>&1 && no "verify fails a backup.sh run that stopped" || ok "verify fails a backup.sh run that stopped"
cp "$W/m.txt" MANIFEST.txt
mv functions "$W/fn"; mkdir functions
bash "$ops/backup/verify.sh" "$B" > "$W/v0.txt" 2>&1 && no "verify fails an empty functions/" || ok "verify fails an empty functions/"
rmdir functions; mv "$W/fn" functions

printf 'tampered' >> storage/avatars/a.png
bash "$ops/backup/verify.sh" "$B" > "$W/v2.txt" 2>&1 && no "verify fails a tampered file" || ok "verify fails a tampered file"
grep -q 'FAIL  SHA256SUMS' "$W/v2.txt" && ok "…reported as a checksum mismatch" || no "…reported as a checksum mismatch"
grep -q 'FAIL  storage avatars' "$W/v2.txt" && ok "…and as a storage size mismatch" || no "…and as a storage size mismatch"
printf '12345' > storage/avatars/a.png

printf '{"site_url":"x","smtp_pass":"hidden"}\n' > auth_config_redacted.json
find . -type f ! -name SHA256SUMS ! -name MANIFEST.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
bash "$ops/backup/verify.sh" "$B" > "$W/v3.txt" 2>&1 && no "verify fails an unredacted Auth file" || ok "verify fails an unredacted Auth file"
printf '{"site_url":"https://staging.example"}\n' > auth_config_redacted.json

printf 'not a dump' > cron_job.dump
find . -type f ! -name SHA256SUMS ! -name MANIFEST.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
bash "$ops/backup/verify.sh" "$B" > "$W/v4.txt" 2>&1 && no "verify fails a broken dump" || ok "verify fails a broken dump"
grep -q 'FAIL  pg_restore --list cron_job.dump' "$W/v4.txt" && ok "…named by pg_restore --list" || no "…named by pg_restore --list"

# --- restore the custom dumps into a second throwaway database, neutralize, compare ---
r="${db}_r"; psql "$U" -X -q -c "create database $r"; R="${U%/*}/$r"
pg_dump "$T" --schema-only | psql "$R" -X -q -v ON_ERROR_STOP=1 > /dev/null
pg_dump "$T" --data-only -n public | psql "$R" -X -q -v ON_ERROR_STOP=1 > /dev/null
for f in auth_users.dump migration_history.dump storage_meta.dump; do pg_restore --data-only -d "$R" "$B/$f"; done
# first WITHOUT cron.job: compare must fail (the old compare.sh ignored cron.job)
PGOPTIONS='-c TimeZone=UTC' psql "$R" -X --csv -t -f "$ops/backup/fingerprint.sql" > "$W/copy_nocron.csv"
bash "$ops/restore/compare.sh" "$B/prod_fingerprint.csv" "$W/copy_nocron.csv" > "$W/c0.txt" \
  && no "compare fails when cron.job was not restored" || ok "compare fails when cron.job was not restored"
pg_dump "$T" -Fc --data-only -t cron.job -f "$W/cron.dump" && pg_restore --data-only -d "$R" "$W/cron.dump"
psql "$R" -X -v ON_ERROR_STOP=1 --single-transaction -f "$ops/restore/neutralize.sql" > /dev/null 2>&1 \
  && no "neutralize refuses without vx.env=staging" || ok "neutralize refuses without vx.env=staging"
[ "$(psql "$R" -X -A -t -c "select count(*) filter (where active) from cron.job")" = 2 ] && ok "…and changed nothing" || no "…and changed nothing"
PGOPTIONS='-c vx.env=staging -c TimeZone=UTC' psql "$R" -X -q --single-transaction -v ON_ERROR_STOP=1 --csv -t \
  -c "\\o $W/copy_fp.csv" -f "$ops/backup/fingerprint.sql" -c "\\o $W/copy_sfp.csv" -f "$ops/backup/schema_fingerprint.sql" \
  -c '\o' -f "$ops/restore/neutralize.sql" > /dev/null \
  && ok "fingerprint + neutralize in one transaction with vx.env=staging" || no "fingerprint + neutralize in one transaction"
[ "$(psql "$R" -X -A -t -c "select count(*) filter (where active) from cron.job")" = 0 ] && ok "…cron jobs inactive" || no "…cron jobs inactive"
[ "$(psql "$R" -X -A -t -c "select count(*) from public.email_outbox where status = 'sending'")" = 0 ] && ok "…no email left sending" || no "…no email left sending"
bash "$ops/restore/compare.sh" "$B/prod_fingerprint.csv" "$W/copy_fp.csv" "$B/prod_schema_fingerprint.csv" "$W/copy_sfp.csv" > "$W/c1.txt" \
  && ok "restored copy matches (fingerprinted before neutralize: no exceptions)" || { no "restored copy matches"; cat "$W/c1.txt"; }
psql "$R" -X -q -c "update public.ledger set amount = 100.51 where id = 1"
PGOPTIONS='-c TimeZone=UTC' psql "$R" -X --csv -t -f "$ops/backup/fingerprint.sql" > "$W/copy_fp2.csv"
bash "$ops/restore/compare.sh" "$B/prod_fingerprint.csv" "$W/copy_fp2.csv" > "$W/c2.txt" && no "compare catches a one-cent change" || ok "compare catches a one-cent change"
grep -q 'public.ledger' "$W/c2.txt" && ok "…and names the table" || no "…and names the table"
# db-tests.sh against a real server: every escape from the pre-merge reviews must fail and leave nothing behind
mkdir -p "$W/rt/ops/ci" "$W/rt/ops/lib" "$W/rt/ops/tests" "$W/rt/supabase/tests"
cp "$ops/ci/db-tests.sh" "$W/rt/ops/ci/"; cp "$ops/lib/common.sh" "$ops/lib/vxguard.py" "$W/rt/ops/lib/"
export VX_STAGING_DB_HOSTS; VX_STAGING_DB_HOSTS=$(printf '%s' "$R" | sed -E 's#^[^@]*@([^/]*)/.*#\1#')
psql "$R" -X -q -c "create table public.t_rb(x text)"
# the runner refuses a superuser: tests connect as a plain role (no CREATE on the database, no server roles)
tester="vx_tester_$$"
psql "$U" -X -q -c "create role $tester login nosuperuser password 'vx-test-only'" -c "revoke create on database $r from public"
psql "$R" -X -q -c "grant usage on schema public to $tester" -c "grant select, insert on public.t_rb to $tester" -c "grant select on public.zz_environment to $tester"
RT="postgresql://$tester:vx-test-only@${R#*@}"
T="$W/rt/supabase/tests"; OKB="DO \$\$ BEGIN RAISE EXCEPTION 'R:ok'; END \$\$;"
printf "insert into public.t_rb values ('a');\n$OKB\nDO \$\$ BEGIN RAISE EXCEPTION 'R:FAIL second'; END \$\$;\n" > "$T/a_second_block_fails.sql"
printf "insert into public.t_rb values ('b');\nCOMMIT;\ninsert into public.t_rb values ('b2');\n$OKB\n" > "$T/b_commit.sql"
printf "insert into public.t_rb values ('c');\n$OKB\nDO \$\$ BEGIN INSERT INTO public.t_rb VALUES ('c2'); RAISE EXCEPTION 'R:ok'; END \$\$;\n" > "$T/c_two_ok.sql"
printf '\\c %s\ninsert into public.t_rb values (%s);\n%s\n' "$R" "'meta_c'" "$OKB" > "$T/d_reconnect.sql"
printf "select 'commit' \\\\gexec\ninsert into public.t_rb values ('gexec');\n$OKB\n" > "$T/e_gexec.sql"
printf "select E'\\\\' ' ; commit; insert into public.t_rb values ('estring'); select ' ';\n$OKB\n" > "$T/f_estring.sql"
printf "select 1 as x\$a\$; commit; insert into public.t_rb values ('dollarident'); select 1 as y\$a\$;\n$OKB\n" > "$T/g_dollarident.sql"
printf '\\! id > %s/shell_ran\n%s\n' "$W" "$OKB" > "$T/h_shell.sql"
printf "DO \$\$ BEGIN RAISE EXCEPTION 'R:1 no reason: NO ERROR'; END \$\$;\n" > "$T/i_verdict_diag.sql"
printf "DO \$\$ BEGIN RAISE EXCEPTION 'R:sales should be refused'; END \$\$;\n" > "$T/j_verdict_fail_with_r.sql"
printf "BEGIN;\ninsert into public.t_rb values ('k1');\n$OKB\nROLLBACK;\nBEGIN;\ninsert into public.t_rb values ('k2');\nDO \$\$ BEGIN IF (SELECT count(*) FROM public.t_rb) <> 1 THEN RAISE EXCEPTION 'leak between sections'; END IF; END \$\$;\nROLLBACK;\n" > "$T/k_two_sections.sql"
printf "insert into public.t_rb values ('l');\nselect 1;\n" > "$T/l_silent_ok.sql"
printf 'select 1 as \303\251$$; commit; insert into public.t_rb values (%s); select 1 as \303\251$$;\n%s\n' "'n_e_acute'" "$OKB" > "$T/n_nonascii_ident.sql"
printf 'select $\303\251$ $$ $\303\251$; commit; insert into public.t_rb values (%s); select $\303\251$ $$ $\303\251$;\n%s\n' "'o_tag'" "$OKB" > "$T/o_nonascii_tag.sql"
printf '%s\n' "set standard_conforming_strings = off;" "select 'x\\'' ; commit; insert into public.t_rb values ('p_std'); select '-- '" ";" "$OKB" > "$T/p_std_strings.sql"
printf '%s\n' "DO \$\$ BEGIN EXECUTE 'COPY (select 1) TO PRO' || 'GRAM ''touch $W/q_pwned'''; END \$\$;" "$OKB" > "$T/q_dynamic_program.sql"
printf '%s\n' "insert into public.t_rb values ('r');" "DO \$\$ BEGIN EXECUTE 'COM' || 'MIT'; END \$\$;" "insert into public.t_rb values ('r2');" "$OKB" > "$T/r_dynamic_commit.sql"
printf '%s\n' "DO \$\$ BEGIN RAISE NOTICE 'no booking to try - skipped'; END \$\$;" > "$T/s_skipped.sql"
printf '%s\n' "DO \$\$ BEGIN RAISE EXCEPTION 'R:ok (nothing to test)'; END \$\$;" > "$T/t_ok_with_detail.sql"
printf '%s\n' 'select 1$x$ a $x$;' "\\c $RT" "insert into public.t_rb values ('u_dollar');" '-- $x$' > "$T/u_dollar_after_digit.sql"
printf '%s\n' 'select 1$x$ a $x$;' "\\! touch $W/u_pwned" '-- $x$' > "$T/v_dollar_shell.sql"
printf '%s\n' "insert into public.t_rb values ('w_lasterr');" "DO \$\$ BEGIN RAISE EXCEPTION 'commit'; END \$\$;" ":LAST_ERROR_MESSAGE;" "insert into public.t_rb values ('w2');" "$OKB" > "$T/w_last_error_commit.sql"
printf '%s\n' "DO \$\$ BEGIN RAISE EXCEPTION E'\\\\\\\\! touch $W/x_pwned'; END \$\$;" "select 1 :LAST_ERROR_MESSAGE ;" "$OKB" > "$T/x_last_error_shell.sql"
printf '%s\n' "DO \$\$ BEGIN PERFORM pg_catalog.set_config('client_' || 'encoding', 'SJIS', false); END \$\$;" "select E'"$'\303\201'"\\' ; commit; insert into public.t_rb select current_user; select '" "-- '" ";" "$OKB" > "$T/y_dynamic_sjis.sql"
printf '%s\n' "set client_min_messages = warning;" "DO \$\$ BEGIN RAISE NOTICE 'skipped: no data'; END \$\$;" > "$T/z_hide_notice.sql"
printf "insert into public.t_rb values ('m');\nselect no_such_function();\n" > "$T/m_silent_error.sql"
psql "$R" -X -q -c "delete from public.zz_environment"
STAGING_DB_URL="$RT" bash "$W/rt/ops/ci/db-tests.sh" > "$W/d0.txt" 2>&1 && no "db-tests refuses a database without the staging marker" || \
  { grep -q 'no staging marker' "$W/d0.txt" && ok "db-tests refuses a database without the staging marker" || { no "db-tests refuses a database without the staging marker"; cat "$W/d0.txt"; }; }
VX_STAGING_DB_HOSTS= STAGING_DB_URL="$RT" bash "$W/rt/ops/ci/db-tests.sh" > "$W/d0.txt" 2>&1 && no "db-tests refuses a host that is not allowlisted" || ok "db-tests refuses a host that is not allowlisted"
psql "$R" -X -q -c "insert into public.zz_environment(env) values ('staging')"
STAGING_DB_URL="$R" bash "$W/rt/ops/ci/db-tests.sh" > "$W/d2.txt" 2>&1 && no "db-tests refuses a superuser connection" || \
  { grep -q 'too powerful' "$W/d2.txt" && ok "db-tests refuses a superuser connection" || { no "db-tests refuses a superuser connection"; cat "$W/d2.txt"; }; }
psql "$U" -X -q -c "grant create on database $r to $tester"
STAGING_DB_URL="$RT" bash "$W/rt/ops/ci/db-tests.sh" > "$W/d2.txt" 2>&1 && no "db-tests refuses a role with CREATE on the database" || ok "db-tests refuses a role with CREATE on the database"
psql "$U" -X -q -c "revoke create on database $r from $tester"
psql "$U" -X -q -c "create role ${tester}_power nologin superuser" -c "grant ${tester}_power to $tester"
STAGING_DB_URL="$RT" bash "$W/rt/ops/ci/db-tests.sh" > "$W/d2.txt" 2>&1 && no "db-tests refuses a role that can SET ROLE into a superuser" || \
  { grep -q 'too powerful' "$W/d2.txt" && ok "db-tests refuses a role that can SET ROLE into a superuser" || { no "db-tests refuses a role that can SET ROLE into a superuser"; cat "$W/d2.txt"; }; }
psql "$U" -X -q -c "revoke ${tester}_power from $tester" -c "drop role ${tester}_power"
STAGING_DB_URL="$RT" bash "$W/rt/ops/ci/db-tests.sh" > "$W/d1.txt" 2>&1
want() { grep -Eq "^$1 +$2" "$W/d1.txt" && ok "db-tests: $2 → $1 ($3)" || { no "db-tests: $2 → $1 ($3)"; grep -A3 "$2" "$W/d1.txt"; }; }
want FAIL a_second_block_fails.sql "a failing second block"
want FAIL "b_commit.sql — refused" "top-level COMMIT refused before running"
want ok   c_two_ok.sql "two passing blocks"
want FAIL "d_reconnect.sql — refused" "\\c reconnect"
want FAIL "e_gexec.sql — refused" "\\gexec"
want FAIL "f_estring.sql — refused" "E'' string trick"
want FAIL "g_dollarident.sql — refused" "\$ inside an identifier"
want FAIL "h_shell.sql — refused" "\\! shell"
want FAIL i_verdict_diag.sql "diagnostic R: output is not a pass"
want FAIL j_verdict_fail_with_r.sql "failure message written with R:"
want ok   k_two_sections.sql "two BEGIN … ROLLBACK sections, each in its own transaction"
want ok   l_silent_ok.sql "silent file that runs to the end"
want FAIL m_silent_error.sql "silent file with an error"
want FAIL "n_nonascii_ident.sql — refused" "non-ASCII letter before a dollar quote"
want FAIL "o_nonascii_tag.sql — refused" "non-ASCII dollar tag"
want FAIL "p_std_strings.sql — refused" "standard_conforming_strings off"
want FAIL q_dynamic_program.sql "COPY … PROGRAM built at run time (the role cannot)"
want FAIL r_dynamic_commit.sql "COMMIT built at run time (refused inside the transaction)"
want FAIL s_skipped.sql "a skipped test is not a pass"
want FAIL t_ok_with_detail.sql "R:ok with detail is not a pass"
want FAIL "u_dollar_after_digit.sql — refused" "dollar quote after a digit hiding a reconnect"
want FAIL "v_dollar_shell.sql — refused" "dollar quote after a digit hiding a shell command"
want FAIL w_last_error_commit.sql ":LAST_ERROR_MESSAGE is not substituted (each statement is its own -c)"
want FAIL x_last_error_shell.sql ":LAST_ERROR_MESSAGE cannot run a shell command"
want FAIL "y_dynamic_sjis.sql — refused" "SJIS backslash trick"
want FAIL "z_hide_notice.sql — refused" "client_min_messages hiding a skipped notice"
[ "$(psql "$R" -X -A -t -c "select count(*) from public.t_rb")" = 0 ] && ok "db-tests: nothing committed by any file" \
  || no "db-tests: rows committed: $(psql "$R" -X -A -t -c "select string_agg(x, ',') from public.t_rb")"
[ ! -e "$W/shell_ran" ] && [ ! -e "$W/q_pwned" ] && [ ! -e "$W/u_pwned" ] && [ ! -e "$W/x_pwned" ] && ok "db-tests: no shell command ran" || no "db-tests: a shell command ran"
psql "$R" -X -q -c "drop owned by $tester cascade" > /dev/null 2>&1; psql "$U" -X -q -c "drop role if exists $tester" > /dev/null 2>&1
unset VX_STAGING_DB_HOSTS
psql "$U" -X -q -c "drop database $r"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
