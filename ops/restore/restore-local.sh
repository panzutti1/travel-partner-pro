#!/usr/bin/env bash
# Valley X — restore a VERIFIED backup into the local Supabase stack, neutralise it, and compare it with
# production's fingerprints. Writes only to 127.0.0.1:54322; refuses any other target.
#
#   ops/restore/restore-local.sh <backup_dir> [stack_dir]      default stack_dir: ~/vx-restore-test
#
# Needs Docker + Supabase CLI 3.x + PostgreSQL client tools. The stack folder must NOT be this repo:
# the repo's migrations do not reproduce production (see AGENTS.md «Production database»).
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
BK=$(cd "${1:?usage: restore-local.sh <backup_dir> [stack_dir]}" && pwd)
STACK=${2:-"$HOME/vx-restore-test"}
TEST_DB_URL=${TEST_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
require_local_target "$TEST_DB_URL"
"$here/../backup/verify.sh" "$BK" > /dev/null || die "verify.sh fails on $BK — restore only a verified backup"

require_outside_git "$STACK"       # before anything is created
mkdir -p "$STACK"
require_outside_git "$STACK"
cd "$STACK"
[ -f supabase/config.toml ] || supabase init > /dev/null
supabase start > /dev/null
server_major=$(psql "$TEST_DB_URL" -X -A -t -c "select current_setting('server_version_num')::int / 10000")
prod_major=$(grep -m1 -oE 'PostgreSQL [0-9]+' "$BK/MANIFEST.txt" | grep -oE '[0-9]+' || echo 17)
[ "$server_major" -ge "$prod_major" ] || die "local stack runs PostgreSQL $server_major, production $prod_major — set [db] major_version in $STACK/supabase/config.toml"

work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp "$BK"/roles.sql "$BK"/schema.sql "$BK"/data.sql "$work/"
# Known restore errors from Supabase's guide: ownership by supabase_admin, and the CLI login role.
sed -i -E 's/^(ALTER .* OWNER TO "supabase_admin";)/-- \1/' "$work/schema.sql"
sed -i -E 's/^(GRANT "postgres" TO "cli_login_postgres".*)/-- \1/' "$work/roles.sql"

say "restoring roles, schema and data into the local stack…"
psql "$TEST_DB_URL" -X --single-transaction -v ON_ERROR_STOP=1 \
  --file "$work/roles.sql" --file "$work/schema.sql" \
  --command 'SET session_replication_role = replica' --file "$work/data.sql" > "$work/restore.log"

count_copy() { grep -E "^data.sql COPY blocks for schema $1:" "$BK/MANIFEST.txt" | grep -oE '[0-9]+$' || echo 0; }
if [ "$(count_copy auth)" -eq 0 ]; then
  PGOPTIONS='-c session_replication_role=replica' pg_restore --data-only --single-transaction -d "$TEST_DB_URL" "$BK/auth_users.dump"
  say "auth users restored from auth_users.dump"
fi
if [ "$(count_copy storage)" -eq 0 ]; then
  PGOPTIONS='-c session_replication_role=replica' pg_restore --data-only --single-transaction -d "$TEST_DB_URL" "$BK/storage_meta.dump"
  say "storage metadata restored from storage_meta.dump"
fi
if [ "$(count_copy supabase_migrations)" -eq 0 ]; then
  psql "$TEST_DB_URL" -X -q -c "truncate supabase_migrations.schema_migrations" 2>/dev/null || true
  pg_restore --data-only --single-transaction -d "$TEST_DB_URL" "$BK/migration_history.dump"
fi
if [ "$(count_copy cron)" -eq 0 ]; then
  PGOPTIONS='-c session_replication_role=replica' pg_restore --data-only --single-transaction -d "$TEST_DB_URL" "$BK/cron_job.dump"
fi

# One transaction: fingerprint the copy exactly as restored, THEN neutralise it (no cron run can slip in between).
fp="$BK/../restore_fingerprint.$(basename "$BK").csv"
sfp="$BK/../restore_schema_fingerprint.$(basename "$BK").csv"
PGOPTIONS='-c vx.env=staging -c TimeZone=UTC' psql "$TEST_DB_URL" -X --single-transaction -v ON_ERROR_STOP=1 --csv -t \
  -c "\\o $fp" -f "$here/../backup/fingerprint.sql" \
  -c "\\o $sfp" -f "$here/../backup/schema_fingerprint.sql" \
  -c '\o' -f "$here/neutralize.sql"
"$here/compare.sh" "$BK/prod_fingerprint.csv" "$fp" "$BK/prod_schema_fingerprint.csv" "$sfp"
