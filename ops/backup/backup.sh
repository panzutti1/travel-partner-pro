#!/usr/bin/env bash
# Valley X — production backup (READ-ONLY against production). Run by the owner on his own machine.
#
#   ops/backup/backup.sh [backup_root]          default backup_root: ~/vx-backups
#
# Needs: Supabase CLI 3.x + Docker (for `supabase db dump`), PostgreSQL client tools >= the server's major version
# (production is 17), jq. Optional: SB_PAT (personal access token with auth_config_read) for the Auth settings.
# Asks for PROD_DB_URL (session pooler connection string) without echoing it; never writes it to disk.
# Every psql / pg_dump session is forced read-only (default_transaction_read_only=on); pg_dump only reads anyway.
# `supabase db dump` runs its own pg_dump (read-only by nature) and cannot take that option.
# The password: psql and pg_dump get it through PGPASSWORD set for that one command only (never in an argument
# list, never in the environment of other programs; PROD_DB_URL and SB_PAT are un-exported). UNAVOIDABLE: the CLI's
# `supabase db dump --remote=<url>` takes the full URL, password included, as an argument (and hands it to the
# Docker container it starts), so while those three dumps run it can be seen in the process list by other users of
# this machine. Run this on your own single-user computer, and change the database password afterwards if in doubt.
# Writes nothing to production. Output: <backup_root>/<UTC stamp>/ with MANIFEST.txt and SHA256SUMS.
# A backup EXISTS only after ops/backup/verify.sh passes, and is RESTORABLE only after ops/restore/restore-local.sh.
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"

root=${1:-"$HOME/vx-backups"}
umask 077
require_outside_git "$root"        # checked BEFORE anything is created
mkdir -p "$root"
require_outside_git "$root"        # and again once it exists (symlinks resolved)
stamp=$(date -u +%Y%m%dT%H%M%SZ)
BK="$root/$stamp"
mkdir -p "$BK"
cd "$BK"
manifest="$BK/MANIFEST.txt"
: > "$manifest"
log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$manifest" >&2; }
step_ok() { log "OK   $1"; }
step_skip() { log "SKIP $1 — $2"; }
trap 'log "FAILED at line $LINENO (exit $?) — this folder is NOT a backup"; exit 1' ERR

read_secret PROD_DB_URL "Production DB URL (session pooler)"
is_prod_target "$PROD_DB_URL" || die "PROD_DB_URL does not look like the production project ($VX_PROD_REF)"
split_db_url PROD_DB_URL          # sets PROD_DB_URL_PASS (not exported) and PROD_DB_URL_NOPW; strict URL check

ro='-c default_transaction_read_only=on -c statement_timeout=0'
prod_psql() { PGPASSWORD="$PROD_DB_URL_PASS" PGOPTIONS="$ro" psql "$PROD_DB_URL_NOPW" -X -v ON_ERROR_STOP=1 "$@"; }

# ---- 0. tools -------------------------------------------------------------------------------------------
for t in psql pg_dump pg_restore jq sha256sum; do command -v "$t" >/dev/null || die "missing tool: $t"; done
command -v supabase >/dev/null || die "missing tool: supabase (CLI 3.x)"
server_major=$(prod_psql -A -t -c "select current_setting('server_version_num')::int / 10000")
client_major=$(pg_major pg_dump)
[ "$client_major" -ge "$server_major" ] || die "pg_dump $client_major is older than the server ($server_major) — install PostgreSQL $server_major client tools"
log "server PostgreSQL $server_major · pg_dump $client_major · $(supabase --version 2>/dev/null | head -1 | sed 's/^/supabase CLI /')"
docker info >/dev/null 2>&1 || die "Docker is not running (supabase db dump needs it)"
read_only=$(prod_psql -A -t -c "show default_transaction_read_only")
[ "$read_only" = "on" ] || die "could not force a read-only session"
step_ok "tools and read-only session"

# Data fingerprint BEFORE the dumps. Taken again after them (step 4): a table whose hash changed in between was
# written to during the backup, so the restore check accepts either value for it (see ops/restore/compare.sh).
fingerprint() { PGPASSWORD="$PROD_DB_URL_PASS" PGOPTIONS="$ro -c TimeZone=UTC" psql "$PROD_DB_URL_NOPW" -X -v ON_ERROR_STOP=1 --csv -t -f "$here/fingerprint.sql"; }
fingerprint > prod_fingerprint_before.csv
step_ok "data fingerprint before the dumps"

# ---- 1. roles, schema, data (CLI) ------------------------------------------------------------------------
supabase db dump --remote="$PROD_DB_URL" -f roles.sql --role-only
supabase db dump --remote="$PROD_DB_URL" -f schema.sql
supabase db dump --remote="$PROD_DB_URL" -f data.sql --data-only --use-copy
for s in auth storage cron supabase_migrations; do
  printf 'data.sql COPY blocks for schema %s: %s\n' "$s" "$(grep -c "^COPY \"$s\"\." data.sql || true)" >> "$manifest"
done
step_ok "CLI dumps (roles.sql, schema.sql, data.sql)"

# ---- 2. managed schemas the CLI leaves out (custom format, pg_dump >= server) ----------------------------
PGPASSWORD="$PROD_DB_URL_PASS" PGOPTIONS="$ro" pg_dump "$PROD_DB_URL_NOPW" -Fc --data-only \
  -t auth.users -t auth.identities -t auth.mfa_factors -f auth_users.dump
PGPASSWORD="$PROD_DB_URL_PASS" PGOPTIONS="$ro" pg_dump "$PROD_DB_URL_NOPW" -Fc --data-only -n supabase_migrations -f migration_history.dump
PGPASSWORD="$PROD_DB_URL_PASS" PGOPTIONS="$ro" pg_dump "$PROD_DB_URL_NOPW" -Fc --data-only -t storage.buckets -t storage.objects -f storage_meta.dump
PGPASSWORD="$PROD_DB_URL_PASS" PGOPTIONS="$ro" pg_dump "$PROD_DB_URL_NOPW" -Fc --data-only -t cron.job -f cron_job.dump
step_ok "auth users / migration history / storage metadata / cron (custom-format dumps)"

# ---- 3. readable records (CSV) ---------------------------------------------------------------------------
prod_psql <<'SQL'
\copy (select jobname, schedule, command, database, username, active from cron.job order by jobname) to 'cron_jobs.csv' csv header
\copy (select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id) to 'storage_buckets.csv' csv header
\copy (select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('storage', 'cron') order by 1, 2, 3) to 'managed_policies.csv' csv header
\copy (select t.tgname, pg_get_triggerdef(t.oid) from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal order by 1) to 'auth_triggers.csv' csv header
\copy (select bucket_id, count(*), coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects group by 1 order by 1) to 'storage_expected.csv' csv header
\copy (select extname, extversion from pg_extension order by 1) to 'extensions.csv' csv header
\copy (select version, name from supabase_migrations.schema_migrations order by version) to 'migration_versions.csv' csv header
SQL
step_ok "CSV records (cron, buckets, managed policies, auth trigger, storage counts, extensions, migration versions)"

# ---- 4. fingerprints (names + hashes only) ---------------------------------------------------------------
fingerprint > prod_fingerprint.csv
moved=$(diff <(sort prod_fingerprint_before.csv) <(sort prod_fingerprint.csv) | grep -E '^>' | cut -d, -f1 | sed 's/^> //' | sort -u | tr '\n' ' ' || true)
if [ -n "$moved" ]; then log "NOTE tables written to during the backup (either fingerprint accepted on restore): $moved"; fi
prod_psql --csv -t -f "$here/schema_fingerprint.sql" > prod_schema_fingerprint.csv
step_ok "data + schema fingerprints"

# ---- 5. storage files (download direction only: ss:/// -> local) -----------------------------------------
mkdir -p storage
while IFS=, read -r bucket count _bytes; do
  [ "$bucket" = "bucket_id" ] && continue
  [ "${count:-0}" -gt 0 ] || continue
  supabase storage cp -r "ss:///$bucket" "./storage/$bucket" --remote="$VX_PROD_REF" --experimental -j 4
done < storage_expected.csv
step_ok "storage files"

# ---- 6. Edge Functions: source + settings (empty folder, never the repo) ---------------------------------
mkdir -p functions
( cd functions && supabase functions list --remote="$VX_PROD_REF" > ../functions_list.txt \
  && supabase functions download --remote="$VX_PROD_REF" --use-api )
step_ok "Edge Function source and list"

# ---- 7. Edge Function secret NAMES only --------------------------------------------------------------------
supabase secrets list --remote="$VX_PROD_REF" > secrets_raw.txt
awk -F'|' 'NR > 2 { gsub(/ /, "", $1); if ($1 != "") print $1 }' secrets_raw.txt > secret_names.txt
rm -f secrets_raw.txt
step_ok "secret names ($(wc -l < secret_names.txt) names; values never read)"

# ---- 8. Auth settings, secrets stripped inside the pipe ----------------------------------------------------
if [ -n "${SB_PAT:-}" ]; then
  export -n SB_PAT          # only curl's stdin gets it
  # the token goes to curl on stdin (-H @-), never in its argument list
  printf 'Authorization: Bearer %s\n' "$SB_PAT" \
    | curl -sSf -H @- "https://api.supabase.com/v1/projects/$VX_PROD_REF/config/auth" \
    | jq 'with_entries(select(.key | test("secret|pass|token|key|otp"; "i") | not))' > auth_config_redacted.json
  if grep -Eiq '"[^"]*(secret|pass|token|_key|otp)[^"]*"[[:space:]]*:' auth_config_redacted.json; then
    rm -f auth_config_redacted.json; die "auth config still holds a secret-looking key — removed"
  fi
  step_ok "Auth settings (redacted)"
else
  step_skip "Auth settings" "SB_PAT not set — record them by hand from the dashboard (Auth settings, URL configuration, SMTP host only)"
fi

# ---- 9. integrity manifest -----------------------------------------------------------------------------------
find . -type f ! -name SHA256SUMS ! -name MANIFEST.txt -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
step_ok "SHA256SUMS ($(wc -l < SHA256SUMS) files)"
trap - ERR
log "DONE — exports created in $BK. Not yet a verified backup: run ops/backup/verify.sh \"$BK\""
printf '%s\n' "$BK"
