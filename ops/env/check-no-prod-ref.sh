#!/usr/bin/env bash
# Valley X — fail when any file under <path> mentions the production Supabase project.
# Used on staging builds (the bundle) and staging env files. Prints file names only, never the matching text.
#   ops/env/check-no-prod-ref.sh <path> [<path> …]
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
[ $# -gt 0 ] || die "usage: check-no-prod-ref.sh <path> [<path> …]"
hits=$(grep -rlF -- "$VX_PROD_REF" "$@" 2>/dev/null || true)
# production's publishable key (from the tracked .env at HEAD) — compared, never printed
root=$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || true)
if [ -n "$root" ]; then
  key=$(git -C "$root" show HEAD:.env 2>/dev/null | sed -n 's/^VITE_SUPABASE_PUBLISHABLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' | head -1)
  if [ -n "$key" ]; then
    khits=$(grep -rlF -- "$key" "$@" 2>/dev/null || true)
    [ -n "$khits" ] && hits=$(printf '%s\n%s' "$hits" "$khits" | sed '/^$/d' | sort -u)
  fi
fi
if [ -n "$hits" ]; then
  printf 'STOP: a production reference (project ref or publishable key) appears in:\n%s\n' "$hits" >&2
  exit 1
fi
printf 'no production reference in: %s\n' "$*"
