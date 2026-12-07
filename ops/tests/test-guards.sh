#!/usr/bin/env bash
# Valley X ops — guard tests. No database, no network. Run: bash ops/tests/test-guards.sh
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
pass=0; fail=0
ok() { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; }
# run a guard in a subshell (die exits) and report whether it refused
refuses() { ( . "$here/../lib/common.sh"; "$@" ) > /dev/null 2>&1 && return 1 || return 0; }
accepts() { ( . "$here/../lib/common.sh"; "$@" ) > /dev/null 2>&1; }

P=xdirzjppdtluoovzhnul
refuses require_local_target "postgresql://postgres.$P:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" \
  && ok "local target refuses production pooler URL" || no "local target refuses production pooler URL"
refuses require_local_target "postgresql://postgres:x@db.$P.supabase.co:5432/postgres" \
  && ok "local target refuses production direct URL" || no "local target refuses production direct URL"
refuses require_local_target "postgresql://postgres:x@db.otherref.supabase.co:5432/postgres" \
  && ok "local target refuses any hosted database" || no "local target refuses any hosted database"
refuses require_local_target "postgresql://postgres:postgres@10.0.0.5:54322/postgres" \
  && ok "local target refuses another host" || no "local target refuses another host"
refuses require_local_target "" && ok "local target refuses empty" || no "local target refuses empty"
accepts require_local_target "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
  && ok "local target accepts the local stack" || no "local target accepts the local stack"
refuses require_staging_target "postgresql://postgres.$P:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres" \
  && ok "staging target refuses production" || no "staging target refuses production"
# a fake psql answers the staging-marker query, so no database is needed
fk=$(mktemp -d); printf '#!/bin/sh\nprintf "%%s" "${FAKE_MARK:-}"\n' > "$fk/psql"; chmod +x "$fk/psql"
SR=abcdefghijabcdefghij
SU="postgresql://postgres.$SR:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres"
st() { local want="$1" label="$2"; shift 2
  if [ "$want" = accept ]; then PATH="$fk:$PATH" accepts "$@" && ok "$label" || no "$label"
  else PATH="$fk:$PATH" refuses "$@" && ok "$label" || no "$label"; fi; }
export VX_STAGING_REF=$SR FAKE_MARK=staging
st accept "staging: allowlisted project's pooler URL with the marker accepted" require_staging_target "$SU"
st accept "staging: allowlisted project's direct URL accepted" require_staging_target "postgresql://postgres:x@db.$SR.supabase.co:5432/postgres?sslmode=require"
FAKE_MARK= st refuse "staging: database without the staging marker refused" require_staging_target "$SU"
st refuse "staging: another (not allowlisted) project refused" require_staging_target "postgresql://postgres.zzzzzzzzzzzzzzzzzzzz:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres"
st refuse "staging: percent-encoded ?%68ost= override refused (review repro)" require_staging_target "postgresql://postgres.$SR:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?%68ost=127.0.0.1&port=55432"
st refuse "staging: key=value conninfo refused (review repro)" require_staging_target "host=127.0.0.1 port=55432 dbname=rv user=postgres"
st refuse "staging: ?hostaddr= refused" require_staging_target "$SU?hostaddr=10.1.1.1"
st refuse "staging: ?options= refused" require_staging_target "$SU?options=-c%20search_path%3Dx"
st refuse "staging: ?service= refused" require_staging_target "$SU?service=prod"
st refuse "staging: two hosts refused" require_staging_target "postgresql://postgres.$SR:x@aws-0-eu-west-1.pooler.supabase.com,10.1.1.1:6543/postgres"
st refuse "staging: percent-encoding in the host refused" require_staging_target "postgresql://postgres:x@db.$SR.supabase%2eco:5432/postgres"
st refuse "staging: raw IP refused" require_staging_target "postgresql://postgres:x@10.1.1.1:5432/postgres"
st refuse "staging: production (upper case) refused" require_staging_target "postgresql://postgres:x@DB.$(printf %s "$P" | tr a-z A-Z).SUPABASE.CO:5432/postgres"
st refuse "staging: production percent-encoded in the user refused" require_staging_target "postgresql://postgres.%78dirzjppdtluoovzhnul:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres"
VX_STAGING_REF= st refuse "staging: no VX_STAGING_REF and no listed host refused" require_staging_target "$SU"
VX_STAGING_REF=$P st refuse "staging: VX_STAGING_REF set to production refused" require_staging_target "postgresql://postgres.$P:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres"
VX_STAGING_REF= VX_STAGING_DB_HOSTS=127.0.0.1:55432 st accept "staging: a listed host:port accepted" require_staging_target "postgresql://postgres@127.0.0.1:55432/rv"
VX_STAGING_REF= VX_STAGING_DB_HOSTS=127.0.0.1:55432 st refuse "staging: same host, other port refused" require_staging_target "postgresql://postgres@127.0.0.1:55433/rv"
st refuse "staging: sslmode=disable refused for the hosted project (third review)" require_staging_target "$SU?sslmode=disable"
st refuse "staging: sslmode=prefer refused for the hosted project" require_staging_target "$SU?sslmode=prefer"
( . "$here/../lib/common.sh"; PATH="$fk:$PATH" require_staging_target "$SU" >/dev/null 2>&1; [ "${STAGING_URL:-}" = "postgresql://postgres.$SR@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require" ] ) \
  && ok "staging: hosted URL without sslmode gets sslmode=require" || no "staging: hosted URL without sslmode gets sslmode=require"
unset VX_STAGING_REF FAKE_MARK
rm -rf "$fk"
refuses require_local_target "postgresql://postgres:postgres@127.0.0.1:54322/postgres?port=5433" \
  && ok "local target refuses ?port=" || no "local target refuses ?port="
refuses require_local_target "postgresql://postgres:postgres@127.0.0.1:54322/postgres?hostaddr=10.0.0.5" \
  && ok "local target refuses ?hostaddr=" || no "local target refuses ?hostaddr="
refuses require_local_target "postgresql://postgres:x@DB.$(printf %s "$P" | tr a-z A-Z).SUPABASE.CO:5432/postgres" \
  && ok "local target refuses production in upper case" || no "local target refuses production in upper case"
( export PGHOSTADDR=10.9.9.9; . "$here/../lib/common.sh"; [ -z "${PGHOSTADDR:-}" ] ) \
  && ok "PGHOSTADDR / PGHOST overrides are dropped" || no "PGHOSTADDR / PGHOST overrides are dropped"
( export DBU='postgresql://postgres.ref:p%40ss%3Aw0rd@h.example:5432/postgres?sslmode=require'; . "$here/../lib/common.sh"
  split_db_url DBU; [ "$DBU_PASS" = 'p@ss:w0rd' ] && [ "$DBU_NOPW" = 'postgresql://postgres.ref@h.example:5432/postgres?sslmode=require' ] \
  && [ -z "${PGPASSWORD:-}" ] && ! env | grep -q 'p@ss' ) \
  && ok "split_db_url: password out of the URL, not exported to other programs" || no "split_db_url: password out of the URL, not exported to other programs"
out=$( ( export DBU='postgresql://u:Pw1st/rest@h:5432/db'; . "$here/../lib/common.sh"; split_db_url DBU ) 2>&1 ); r=$?
[ $r -ne 0 ] && ! printf '%s' "$out" | grep -q 'Pw1st' && ok "split_db_url: unencoded / refused without printing the password (review repro)" || no "split_db_url: unencoded / refused without printing the password (review repro)"
out=$( ( export DBU='host=h user=u password=KVSECRET dbname=d'; . "$here/../lib/common.sh"; split_db_url DBU; printf '%s' "$DBU_NOPW" ) 2>&1 ); r=$?
[ $r -ne 0 ] && ! printf '%s' "$out" | grep -q KVSECRET && ok "split_db_url: key=value refused, password never echoed (review repro)" || no "split_db_url: key=value refused, password never echoed (review repro)"
out=$( ( export DBU='postgresql://u@h:5432/db?password=QSECRET'; . "$here/../lib/common.sh"; split_db_url DBU ) 2>&1 ); r=$?
[ $r -ne 0 ] && ! printf '%s' "$out" | grep -q QSECRET && ok "split_db_url: ?password= refused, never echoed" || no "split_db_url: ?password= refused, never echoed"
out=$( ( export DBU='postgresql://u:p@ss@h:5432/db'; . "$here/../lib/common.sh"; split_db_url DBU ) 2>&1 ); r=$?
[ $r -ne 0 ] && ! printf '%s' "$out" | grep -q 'p@ss' && ok "split_db_url: unencoded @ refused, never echoed" || no "split_db_url: unencoded @ refused, never echoed"
( export PGPASSWORD=x PGPASSFILE=/tmp/x PGSERVICEFILE=/tmp/y PGOPTIONS='-c x=1'; . "$here/../lib/common.sh"
  [ -z "${PGPASSWORD:-}${PGPASSFILE:-}${PGSERVICEFILE:-}${PGOPTIONS:-}" ] ) \
  && ok "PGPASSWORD / PGPASSFILE / PGSERVICEFILE / PGOPTIONS dropped" || no "PGPASSWORD / PGPASSFILE / PGSERVICEFILE / PGOPTIONS dropped"
refuses require_outside_git "$here" && ok "backup folder refused inside the repo" || no "backup folder refused inside the repo"
repo_root=$(cd "$here/../.." && pwd)
refuses require_outside_git "$repo_root/.git/bk" && ok "backup folder refused inside .git/ (review repro)" || no "backup folder refused inside .git/ (review repro)"
refuses require_outside_git "$repo_root/not/yet/created" && ok "not-yet-created folder inside the repo refused" || no "not-yet-created folder inside the repo refused"
tmp=$(mktemp -d)
accepts require_outside_git "$tmp" && ok "backup folder accepted outside any repo" || no "backup folder accepted outside any repo"
mkdir -p "$tmp/fake/.git" "$tmp/fake/sub"
refuses require_outside_git "$tmp/fake/sub/bk" && ok "folder under a .git marker refused without asking git" || no "folder under a .git marker refused without asking git"
mkdir -p "$tmp/wt"; printf 'gitdir: /elsewhere\n' > "$tmp/wt/.git"
refuses require_outside_git "$tmp/wt/bk" && ok "worktree (.git file) refused" || no "worktree (.git file) refused"
ln -s "$repo_root" "$tmp/link-to-repo"
refuses require_outside_git "$tmp/link-to-repo/bk" && ok "symlink into the repo refused" || no "symlink into the repo refused"
bare=$(mktemp -d); git init -q --bare "$bare/x.git"
( export GIT_DIR=/nonexistent; refuses require_outside_git "$bare/x.git/objects/bk" ) && ok "bare repository refused, also with GIT_DIR overridden (third review)" || no "bare repository refused, also with GIT_DIR overridden (third review)"
( export GIT_DIR=/nonexistent GIT_CEILING_DIRECTORIES=/; refuses require_outside_git "$repo_root/x/bk" ) && ok "GIT_DIR / GIT_CEILING_DIRECTORIES do not hide this repository" || no "GIT_DIR / GIT_CEILING_DIRECTORIES do not hide this repository"
rm -rf "$bare"
nogit=$(mktemp -d); for b in bash python3 dirname cat printf sed tr mkdir; do ln -s "$(command -v $b)" "$nogit/$b" 2>/dev/null; done
( PATH="$nogit"; . "$here/../lib/common.sh"; require_outside_git "$tmp/elsewhere" ) > /dev/null 2>&1 \
  && no "git missing: refused (fail closed)" || ok "git missing: refused (fail closed)"
rm -rf "$tmp" "$nogit"
( export VX_PROD_REF=zzzzzzzzzzzzzzzzzzzz; . "$here/../lib/common.sh"; is_prod_target "postgresql://postgres.$P:x@h/db" && [ "$VX_PROD_REF" = "$P" ] ) \
  && ok "VX_PROD_REF in the environment is ignored" || no "VX_PROD_REF in the environment is ignored"
( . "$here/../lib/common.sh"; is_prod_target "https://$P.supabase.co" ) && ok "API URL detected as production" || no "API URL detected as production"
( . "$here/../lib/common.sh"; is_prod_target "postgres.%2578DIRZJPPDTLUOOVZHNUL@h" ) && ok "double-encoded upper-case ref detected as production" || no "double-encoded upper-case ref detected as production"

# the bundle / env checker
chk="$here/../env/check-no-prod-ref.sh"
d=$(mktemp -d); printf 'const u="https://%s.supabase.co"\n' "$P" > "$d/a.js"
bash "$chk" "$d" > /dev/null 2>&1 && no "bundle checker fails on a production ref" || ok "bundle checker fails on a production ref"
printf 'const u="https://stagingref.supabase.co"\n' > "$d/a.js"
bash "$chk" "$d" > /dev/null 2>&1 && ok "bundle checker passes a staging bundle" || no "bundle checker passes a staging bundle"
rm -rf "$d"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
