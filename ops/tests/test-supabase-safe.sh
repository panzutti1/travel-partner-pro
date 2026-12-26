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
# reviewer's bypasses (2026-12-07): each ran through the old blocklist
blocked migration down --linked && ok "migration down --linked refused" || no "migration down --linked refused"
blocked config push --project-ref "$P" && ok "config push refused" || no "config push refused"
blocked db pull --linked && ok "db pull --linked refused" || no "db pull --linked refused"
blocked seed buckets --linked && ok "seed buckets refused" || no "seed buckets refused"
blocked test db --linked && ok "test db --linked refused" || no "test db --linked refused"
blocked projects delete "$P" && ok "projects delete refused" || no "projects delete refused"
blocked postgres-config update --config max_connections=10 --project-ref "$P" && ok "postgres-config update refused" || no "postgres-config update refused"
blocked storage cp ./x --workdir /tmp ss:///b/x --remote="$P" --experimental && ok "upload with --workdir between refused" || no "upload with --workdir between refused"
blocked storage cp --unknown-flag ./x ss:///b/x --remote="$P" && ok "upload behind an unknown flag refused" || no "upload behind an unknown flag refused"
blocked storage cp ss:///a ./x ss:///b --remote="$P" && ok "two ss:// paths refused" || no "two ss:// paths refused"
blocked db push --project-ref "$(printf %s "$P" | tr a-z A-Z)" && ok "production ref in upper case refused" || no "production ref in upper case refused"
blocked some-future-command --linked && ok "unknown command on production refused" || no "unknown command on production refused"
allowed migration list --linked && ok "migration list on production allowed" || no "migration list on production allowed"
allowed secrets list --project-ref "$P" && ok "secrets list on production allowed" || no "secrets list on production allowed"
allowed --version && ok "--version allowed" || no "--version allowed"
# pre-merge review (2026-12-07, second round): each of these reached the CLI before
lk=$(mktemp -d); mkdir -p "$lk/linked/supabase/.temp" "$lk/plain" "$lk/repo/ops/lib"
printf '%s\n' "$P" > "$lk/linked/supabase/.temp/project-ref"; ln -s "$lk/linked" "$lk/symlinked"
cp "$here/../supabase-safe.sh" "$lk/repo/ops/"; cp "$here/../lib/common.sh" "$here/../lib/vxguard.py" "$lk/repo/ops/lib/"
cp -r "$lk/linked/supabase" "$lk/repo/"            # a copy of this repository linked to production
runin() { local d="$1"; shift; (cd "$d" && bash "$lk/repo/ops/supabase-safe.sh" "$@" 2>&1); }
copy_blocked() { ! runin "$@" | grep -q FAKE-SUPABASE-RAN; }
copy_allowed() { runin "$@" | grep -q FAKE-SUPABASE-RAN; }
copy_blocked "$lk/plain" db push --local=false && ok "--local=false with the repo linked to production refused" || no "--local=false with the repo linked to production refused"
copy_blocked "$lk/plain" db push --local=0 && ok "--local=0 refused" || no "--local=0 refused"
copy_blocked "$lk/plain" db push --local=maybe && ok "unreadable --local value refused" || no "unreadable --local value refused"
copy_blocked "$lk/plain" db push && ok "linked production, no flags: db push refused" || no "linked production, no flags: db push refused"
copy_allowed "$lk/plain" db push --local && ok "explicit --local allowed though linked to production" || no "explicit --local allowed though linked to production"
rm -rf "$lk/repo/supabase"                          # the guard's own repository no longer linked …
blocked db push --db-url "postgresql://postgres.%78dirzjppdtluoovzhnul:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" \
  && ok "percent-encoded production ref in a pooler URL refused" || no "percent-encoded production ref in a pooler URL refused"
blocked db push --db-url "postgresql://postgres.%2578dirzjppdtluoovzhnul:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" \
  && ok "double-encoded production ref refused" || no "double-encoded production ref refused"
blocked db push --project-ref=%58DIRZJPPDTLUOOVZHNUL && ok "--project-ref= encoded upper case refused" || no "--project-ref= encoded upper case refused"
blocked db push "--db-url=postgresql://postgres.$P:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" && ok "--db-url= form refused" || no "--db-url= form refused"
copy_blocked "$lk/plain" db push --workdir "$lk/linked" && ok "--workdir pointing at a folder linked to production refused" || no "--workdir pointing at a folder linked to production refused"
copy_blocked "$lk/plain" db push "--workdir=$lk/symlinked" && ok "--workdir= through a symlink refused" || no "--workdir= through a symlink refused"
copy_blocked "$lk/linked" db push && ok "run from another checkout linked to production refused" || no "run from another checkout linked to production refused"
copy_blocked "$lk/symlinked" db push && ok "run from a symlinked linked checkout refused" || no "run from a symlinked linked checkout refused"
(export SUPABASE_WORKDIR="$lk/linked"; copy_blocked "$lk/plain" db push) && ok "SUPABASE_WORKDIR linked to production refused" || no "SUPABASE_WORKDIR linked to production refused"
(export SUPABASE_PROJECT_REF="$P"; copy_blocked "$lk/plain" db push) && ok "SUPABASE_PROJECT_REF=production refused" || no "SUPABASE_PROJECT_REF=production refused"
(export SUPABASE_PROJECT_ID="$(printf %s "$P" | tr a-z A-Z)"; copy_blocked "$lk/plain" db push) && ok "SUPABASE_PROJECT_ID=production (upper case) refused" || no "SUPABASE_PROJECT_ID=production (upper case) refused"
(export SUPABASE_DB_URL="postgresql://postgres.$P:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"; copy_blocked "$lk/plain" db push) && ok "SUPABASE_DB_URL=production refused" || no "SUPABASE_DB_URL=production refused"
(export DATABASE_URL="postgresql://postgres:x@db.$P.supabase.co:5432/postgres"; copy_blocked "$lk/plain" db push --db-url postgresql://postgres:x@127.0.0.1:54322/postgres) && ok "DATABASE_URL naming production refused" || no "DATABASE_URL naming production refused"
copy_blocked "$lk/plain" db push --db-url "postgresql://postgres:x@10.11.12.13:5432/postgres" && ok "raw IP target: write refused" || no "raw IP target: write refused"
copy_blocked "$lk/plain" db push --db-url "host=10.1.1.1 user=postgres" && ok "key=value target: write refused" || no "key=value target: write refused"
copy_blocked "$lk/plain" db push --linked && ok "--linked with no readable link refused" || no "--linked with no readable link refused"
copy_allowed "$lk/plain" migration list --db-url "postgresql://postgres:x@10.11.12.13:5432/postgres" && ok "raw IP target: read-only allowed" || no "raw IP target: read-only allowed"
copy_allowed "$lk/plain" db push --project-ref abcdefghijabcdefghij && ok "another project (identified, not production) allowed" || no "another project (identified, not production) allowed"
copy_allowed "$lk/plain" db push --db-url "postgresql://postgres.abcdefghijabcdefghij:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres" && ok "another project's pooler URL allowed" || no "another project's pooler URL allowed"
copy_allowed "$lk/plain" db push --db-url "postgresql://postgres:postgres@127.0.0.1:54322/postgres" && ok "local stack URL allowed" || no "local stack URL allowed"
copy_allowed "$lk/plain" start && ok "no project anywhere (supabase start) allowed" || no "no project anywhere (supabase start) allowed"
# third review (2026-12-07): environment variables never unlock, unknown flags refused, nested links, no project
cp -r "$lk/linked/supabase" "$lk/repo/"            # this repository linked to production again
(export DATABASE_URL="postgresql://u@127.0.0.1:5432/dev"; copy_blocked "$lk/plain" db push) && ok "DATABASE_URL (local) does not unlock a production link" || no "DATABASE_URL (local) does not unlock a production link"
(export SUPABASE_PROJECT_ID=aaaaaaaaaaaaaaaaaaaa; copy_blocked "$lk/plain" db push) && ok "SUPABASE_PROJECT_ID (other) does not unlock a production link" || no "SUPABASE_PROJECT_ID (other) does not unlock a production link"
(export SUPABASE_PROJECT_REF=aaaaaaaaaaaaaaaaaaaa; copy_blocked "$lk/plain" db push) && ok "SUPABASE_PROJECT_REF (other) does not unlock a production link" || no "SUPABASE_PROJECT_REF (other) does not unlock a production link"
(export SUPABASE_DB_URL="postgresql://postgres:postgres@localhost:54322/postgres"; copy_blocked "$lk/plain" migration repair --status applied 1) && ok "SUPABASE_DB_URL (local) does not unlock migration repair" || no "SUPABASE_DB_URL (local) does not unlock migration repair"
copy_blocked "$lk/plain" --last inspect db reset --linked && ok "unknown flag hiding 'db reset' behind 'inspect' refused" || no "unknown flag hiding 'db reset' behind 'inspect' refused"
copy_blocked "$lk/plain" --import-map inspect functions deploy x && ok "unknown flag hiding 'functions deploy' refused" || no "unknown flag hiding 'functions deploy' refused"
copy_blocked "$lk/plain" --desired-subdomain inspect vanity-subdomains activate && ok "unknown flag hiding 'vanity-subdomains activate' refused" || no "unknown flag hiding 'vanity-subdomains activate' refused"
copy_blocked "$lk/plain" inspect functions deploy x && ok "'inspect' other than db / report refused" || no "'inspect' other than db / report refused"
copy_allowed "$lk/plain" inspect db bloat --linked && ok "inspect db … on production allowed" || no "inspect db … on production allowed"
copy_allowed "$lk/plain" db dump -- --linked && ok "'db dump -- --linked': words after -- are positional, still a read-only dump" || no "'db dump -- --linked': words after -- are positional, still a read-only dump"
rm -rf "$lk/repo/supabase"
mkdir -p "$lk/p/supabase/.temp" "$lk/p/sub/supabase/.temp"; : > "$lk/p/supabase/config.toml"
printf '%s\n' "$P" > "$lk/p/supabase/.temp/project-ref"; printf 'bbbbbbbbbbbbbbbbbbbb\n' > "$lk/p/sub/supabase/.temp/project-ref"
copy_blocked "$lk/p/sub" db push && ok "nested folder with a stale link, production linked above: refused" || no "nested folder with a stale link, production linked above: refused"
copy_blocked "$lk/plain" secrets set FOO=bar && ok "no project anywhere: secrets set refused (the CLI may prompt for one)" || no "no project anywhere: secrets set refused (the CLI may prompt for one)"
copy_blocked "$lk/plain" db push && ok "no project anywhere: db push refused" || no "no project anywhere: db push refused"
copy_allowed "$lk/plain" stop && ok "no project anywhere: supabase stop allowed" || no "no project anywhere: supabase stop allowed"
copy_allowed "$lk/plain" migration new add_x && ok "no project anywhere: migration new allowed" || no "no project anywhere: migration new allowed"
# fourth review: "--" ends the flags, unknown flags refused whatever the target
cp -r "$lk/linked/supabase" "$lk/repo/"            # this repository linked to production again
copy_blocked "$lk/plain" db push -- --local && ok "'db push -- --local' refused (after -- it is not a flag)" || no "'db push -- --local' refused (after -- it is not a flag)"
copy_blocked "$lk/plain" db push -- --db-url postgresql://postgres@127.0.0.1:54322/postgres && ok "'-- --db-url local' refused" || no "'-- --db-url local' refused"
copy_blocked "$lk/plain" db push -- --project-ref abcdefghijabcdefghij && ok "'-- --project-ref other' refused" || no "'-- --project-ref other' refused"
copy_blocked "$lk/plain" secrets set A=b -- --local && ok "'secrets set A=b -- --local' refused" || no "'secrets set A=b -- --local' refused"
copy_blocked "$lk/plain" db push --totally-unknown-flag --local && ok "unknown flag + --local refused" || no "unknown flag + --local refused"
copy_blocked "$lk/plain" functions deploy fn --import-map --local && ok "'--import-map --local' (value flag eats --local) refused" || no "'--import-map --local' (value flag eats --local) refused"
copy_allowed "$lk/plain" db push --local && ok "plain --local still allowed" || no "plain --local still allowed"
rm -rf "$lk/repo/supabase"
cp -r "$lk/linked/supabase" "$lk/repo/"
(export VX_PROD_REF=zzzzzzzzzzzzzzzzzzzz; copy_blocked "$lk/plain" db push --linked) && ok "VX_PROD_REF in the environment cannot change which project is production (fifth review)" || no "VX_PROD_REF in the environment cannot change which project is production (fifth review)"
rm -rf "$lk/repo/supabase"
rm -rf "$lk"
allowed db push --local && ok "db push --local allowed" || no "db push --local allowed"
allowed db push --db-url "postgresql://postgres:postgres@127.0.0.1:54322/postgres" && ok "db push to the local stack allowed" || no "db push to the local stack allowed"
allowed functions deploy x --project-ref abcdefghijabcdefghij && ok "functions deploy to another project allowed" || no "functions deploy to another project allowed"
blocked functions deploy x --project-ref stagingref && ok "malformed project ref (unidentified) refused" || no "malformed project ref (unidentified) refused"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
