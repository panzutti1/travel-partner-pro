#!/usr/bin/env bash
# Valley X ops — tests for ops/supabase-safe.sh with a fake `supabase` on PATH (never the real CLI).
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
fake=$(mktemp -d); trap 'rm -rf "$fake"' EXIT
printf '#!/usr/bin/env bash\necho "FAKE-SUPABASE-RAN $*"\n' > "$fake/supabase"; chmod +x "$fake/supabase"
export PATH="$fake:$PATH"
P=xdirzjppdtluoovzhnul
pass=0; fail=0
ok() { pass=$((pass + 1)); printf 'ok   %s\n' "$1"; }
no() { fail=$((fail + 1)); printf 'FAIL %s\n' "$1"; }
blocked() { out=$(bash "$here/../supabase-safe.sh" "$@" 2>&1); ! printf '%s' "$out" | grep -q FAKE-SUPABASE-RAN; }
allowed() { out=$(bash "$here/../supabase-safe.sh" "$@" 2>&1); printf '%s' "$out" | grep -q FAKE-SUPABASE-RAN; }

blocked db push --project-ref "$P" && ok "db push to production refused" || no "db push to production refused"
blocked db push --linked && ok "db push --linked refused" || no "db push --linked refused"
blocked db reset --linked && ok "db reset --linked refused" || no "db reset --linked refused"
blocked migration repair --status applied 20261206134705 --db-url "postgresql://postgres.$P:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" \
  && ok "migration repair on production refused" || no "migration repair on production refused"
blocked functions deploy send-email --project-ref "$P" && ok "functions deploy to production refused" || no "functions deploy to production refused"
blocked functions delete send-email --remote="$P" && ok "functions delete on production refused" || no "functions delete on production refused"
blocked secrets set A=b --project-ref "$P" && ok "secrets set on production refused" || no "secrets set on production refused"
blocked storage cp ./x.png ss:///avatars/x.png --remote="$P" --experimental && ok "storage upload to production refused" || no "storage upload to production refused"
blocked link --project-ref "$P" && ok "linking the repo to production refused" || no "linking the repo to production refused"
blocked storage cp -j 4 -r ./x ss:///avatars --remote "$P" --experimental && ok "storage upload with flags first refused" || no "storage upload with flags first refused"
allowed storage cp -r ss:///avatars ./out --remote="$P" --experimental && ok "storage download from production allowed" || no "storage download from production allowed"
allowed db dump --remote="postgresql://postgres.$P:x@h:5432/postgres" -f s.sql && ok "db dump allowed" || no "db dump allowed"
allowed functions download --remote="$P" --use-api && ok "functions download allowed" || no "functions download allowed"
allowed db push --local && ok "db push --local allowed" || no "db push --local allowed"
allowed db push --db-url "postgresql://postgres:postgres@127.0.0.1:54322/postgres" && ok "db push to the local stack allowed" || no "db push to the local stack allowed"
allowed functions deploy x --project-ref stagingref && ok "functions deploy to another project allowed" || no "functions deploy to another project allowed"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
