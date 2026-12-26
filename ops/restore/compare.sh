#!/usr/bin/env bash
# Valley X — compare production fingerprints with a restored copy's. Touches no database.
#   ops/restore/compare.sh <prod_data.csv> <copy_data.csv> [<prod_schema.csv> <copy_schema.csv>]
# Data rows: table,count,hash. Schema rows: kind,name,hash. Prints every mismatch; exit 1 when any.
#
# restore-local.sh fingerprints the copy BEFORE neutralize.sql runs, so there are NO expected differences:
# cron.job, auth, storage and the migration history must all match. A failed restore of any of them fails here.
# The one allowance: if prod_fingerprint_before.csv sits next to <prod_data.csv> (backup.sh writes it before the
# dumps), a table that was written to during the backup may match either the before or the after fingerprint.
set -Euo pipefail
p=${1:?prod data csv}; c=${2:?copy data csv}
before="$(dirname "$p")/prod_fingerprint_before.csv"
status=0

table() { sed -E 's/^"?([^",]*)"?,.*/\1/'; }
mismatch=""
while IFS= read -r t; do
  [ -n "$t" ] || continue
  crow=$(grep -m1 -E "^\"?${t//./\\.}\"?," "$c" || true)
  prow=$(grep -m1 -E "^\"?${t//./\\.}\"?," "$p" || true)
  [ -n "$crow" ] && [ "$crow" = "$prow" ] && continue
  if [ -n "$crow" ] && [ -f "$before" ] && [ "$crow" = "$(grep -m1 -E "^\"?${t//./\\.}\"?," "$before" || true)" ]; then
    continue
  fi
  mismatch+="$t"$'\n'
done < <({ table < "$p"; table < "$c"; } | sort -u)

if [ -z "$mismatch" ]; then
  printf 'DATA: identical (%s tables)\n' "$(wc -l < "$p")"
else
  status=1
  printf 'DATA: %s table(s) differ\n' "$(printf '%s' "$mismatch" | grep -c .)"
  while IFS= read -r t; do
    [ -n "$t" ] || continue
    printf '  %s\n    production: %s\n    copy:       %s\n' "$t" \
      "$(grep -m1 -E "^\"?${t//./\\.}\"?," "$p" || echo '(missing)')" "$(grep -m1 -E "^\"?${t//./\\.}\"?," "$c" || echo '(missing)')"
  done <<< "$mismatch"
fi

if [ $# -ge 4 ]; then
  ds=$(diff <(sort "$3") <(sort "$4") | grep -E '^[<>]' || true)
  if [ -z "$ds" ]; then printf 'SCHEMA: identical (%s objects)\n' "$(wc -l < "$3")"
  else status=1; printf 'SCHEMA: %s line(s) differ\n%s\n' "$(printf '%s\n' "$ds" | wc -l)" "$(printf '%s\n' "$ds" | sed 's/^</  production:/; s/^>/  copy:      /')"; fi
fi
exit "$status"
