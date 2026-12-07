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
accepts require_staging_target "postgresql://postgres.stagingref:x@aws-0-eu-west-1.pooler.supabase.com:6543/postgres" \
  && ok "staging target accepts another project" || no "staging target accepts another project"
refuses require_outside_git "$here" && ok "backup folder refused inside the repo" || no "backup folder refused inside the repo"
tmp=$(mktemp -d)
accepts require_outside_git "$tmp" && ok "backup folder accepted outside any repo" || no "backup folder accepted outside any repo"
rm -rf "$tmp"
( . "$here/../lib/common.sh"; is_prod_target "https://$P.supabase.co" ) && ok "API URL detected as production" || no "API URL detected as production"

# the bundle / env checker
chk="$here/../env/check-no-prod-ref.sh"
d=$(mktemp -d); printf 'const u="https://%s.supabase.co"\n' "$P" > "$d/a.js"
bash "$chk" "$d" > /dev/null 2>&1 && no "bundle checker fails on a production ref" || ok "bundle checker fails on a production ref"
printf 'const u="https://stagingref.supabase.co"\n' > "$d/a.js"
bash "$chk" "$d" > /dev/null 2>&1 && ok "bundle checker passes a staging bundle" || no "bundle checker passes a staging bundle"
rm -rf "$d"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
