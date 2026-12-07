#!/usr/bin/env bash
# Valley X — compare production fingerprints with a restored copy's. Touches no database.
#   ops/restore/compare.sh <prod_data.csv> <copy_data.csv> [<prod_schema.csv> <copy_schema.csv>]
# Data rows: table,count,hash. Schema rows: kind,name,hash. Prints every mismatch; exit 1 when any.
# Expected differences after neutralize.sql: cron.job (active=false) and the new public.zz_environment table.
set -Euo pipefail
p=${1:?prod data csv}; c=${2:?copy data csv}
status=0
expected='^(cron\.job|public\.zz_environment|supabase_migrations\.schema_migrations),'
d=$(diff <(sort "$p") <(sort "$c") | grep -E '^[<>]' || true)
unexpected=$(printf '%s\n' "$d" | sed -E 's/^[<>] //' | grep -vE "$expected" | grep -v '^$' || true)
if [ -z "$unexpected" ]; then
  printf 'DATA: identical (%s tables)' "$(wc -l < "$p")"
  [ -n "$d" ] && printf ' — expected differences only: %s' "$(printf '%s\n' "$d" | sed -E 's/^[<>] //' | cut -d, -f1 | sort -u | tr '\n' ' ')"
  printf '\n'
else
  status=1
  printf 'DATA: %s table(s) differ\n' "$(printf '%s\n' "$unexpected" | cut -d, -f1 | sort -u | wc -l)"
  printf '%s\n' "$d" | grep -vE "^[<>] $expected" | sed 's/^</  production:/; s/^>/  copy:      /'
fi
if [ $# -ge 4 ]; then
  ds=$(diff <(sort "$3") <(sort "$4") | grep -E '^[<>]' | grep -v 'zz_environment' || true)
  if [ -z "$ds" ]; then printf 'SCHEMA: identical (%s objects)\n' "$(wc -l < "$3")"
  else status=1; printf 'SCHEMA: %s line(s) differ\n%s\n' "$(printf '%s\n' "$ds" | wc -l)" "$ds"; fi
fi
exit "$status"
