#!/usr/bin/env bash
# Valley X — verify a backup folder made by ops/backup/backup.sh. Touches no database.
#   ops/backup/verify.sh <backup_dir>
# Checks (each printed PASS / FAIL; exit 1 on any FAIL):
#   files present and non-empty · every .dump lists with pg_restore --list · SHA256SUMS matches ·
#   storage files per bucket = storage_expected.csv (count and bytes) · Auth settings file has no secret-looking key ·
#   fingerprints present. Checkpoint 5 (restore test) is ops/restore/restore-local.sh.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
BK=${1:?usage: verify.sh <backup_dir>}
cd "$BK" || die "no such folder"
fail=0
pass() { printf 'PASS  %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; fail=1; }

for f in roles.sql schema.sql data.sql auth_users.dump migration_history.dump storage_meta.dump cron_job.dump \
         cron_jobs.csv storage_buckets.csv managed_policies.csv auth_triggers.csv storage_expected.csv \
         extensions.csv migration_versions.csv prod_fingerprint_before.csv prod_fingerprint.csv prod_schema_fingerprint.csv \
         secret_names.txt functions_list.txt SHA256SUMS MANIFEST.txt; do
  if [ -s "$f" ]; then pass "present: $f"; else bad "missing or empty: $f"; fi
done
# backup.sh writes "DONE" as its very last line and "FAILED at line …" when any step stops
if grep -q ' DONE — exports created' MANIFEST.txt 2>/dev/null && ! grep -q 'FAILED' MANIFEST.txt; then
  pass "MANIFEST: backup.sh finished (DONE, no FAILED step)"
else
  bad "MANIFEST: backup.sh did not finish (no DONE line, or a FAILED step)"
fi
nfn=$(find functions -type f 2>/dev/null | wc -l)
[ "$nfn" -gt 0 ] && pass "Edge Function source: $nfn file(s) in functions/" || bad "functions/ is empty — Edge Function source not downloaded"
empty=$(find . -type f -size 0 ! -path './storage/*' | wc -l)
[ "$empty" -eq 0 ] && pass "no empty files outside storage/" || bad "$empty empty file(s) outside storage/"

for f in *.dump; do
  [ -e "$f" ] || continue
  if pg_restore --list "$f" > /dev/null 2>&1; then pass "pg_restore --list $f"; else bad "pg_restore --list $f"; fi
done

if sha256sum -c --quiet SHA256SUMS > /dev/null 2>&1; then pass "SHA256SUMS ($(wc -l < SHA256SUMS) files)"; else bad "SHA256SUMS mismatch"; fi

if [ -s storage_expected.csv ]; then
  while IFS=, read -r bucket count bytes; do
    [ "$bucket" = "bucket_id" ] && continue
    got_n=0; got_b=0
    if [ -d "storage/$bucket" ]; then
      got_n=$(find "storage/$bucket" -type f | wc -l)
      got_b=$(find "storage/$bucket" -type f -printf '%s\n' | awk '{s += $1} END {print s + 0}')
    fi
    if [ "$got_n" -eq "$count" ] && [ "$got_b" -eq "$bytes" ]; then pass "storage $bucket: $got_n files, $got_b bytes"
    else bad "storage $bucket: expected $count files / $bytes bytes, got $got_n / $got_b"; fi
  done < storage_expected.csv
fi

if [ -f auth_config_redacted.json ]; then
  if grep -Eiq '"[^"]*(secret|pass|token|_key|otp)[^"]*"[[:space:]]*:' auth_config_redacted.json; then bad "auth_config_redacted.json holds a secret-looking key"
  else pass "Auth settings redacted"; fi
elif [ -s auth_settings_manual.md ]; then
  pass "Auth settings recorded by hand (auth_settings_manual.md)"
else
  bad "Auth settings missing: set SB_PAT and re-run backup.sh, or write auth_settings_manual.md (no secrets)"
fi

grep -E '^data.sql COPY blocks' MANIFEST.txt || true
if [ "$fail" -eq 0 ]; then
  printf '\nCHECKPOINTS 1-3 PASSED for %s\nNext: encrypt (ops/backup/encrypt.sh) and run the restore test (ops/restore/restore-local.sh).\n' "$BK"
else
  printf '\nNOT VERIFIED — fix the FAIL lines above. This folder is not a backup yet.\n'
fi
exit "$fail"
