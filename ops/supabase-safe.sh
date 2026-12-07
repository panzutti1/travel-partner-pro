#!/usr/bin/env bash
# Valley X — run the Supabase CLI through a guard for the PRODUCTION project. Use it instead of `supabase` here:
#
#   ops/supabase-safe.sh <supabase arguments…>
#
# When the target is production (the linked project, --project-ref / --remote / --db-url / --linked naming it in any
# letter case, or no explicit target while supabase/.temp/project-ref holds it) ONLY these read-only commands run:
#   db dump · migration list · functions list · functions download · secrets list · storage ls ·
#   storage cp FROM ss:/// TO a local path (download) · inspect … · --version / --help
# Everything else is refused on production — db push / pull / reset, migration up / down / repair / squash / fetch,
# config push, seed, test db, functions deploy / delete, secrets set / unset, storage rm / mv / uploads, link,
# projects / branches / postgres-config / sso / domains / network-* changes, and any command added to the CLI later.
# Why: production's migration history does not match the repo's file versions (174 files differ), so `db push`
# would re-run old function definitions over newer ones. See AGENTS.md «Production database».
# Targets other than production (local stack, staging) pass through unchanged.
# Limit: a connection string that reaches production by a raw IP address cannot be recognised by its text.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib/common.sh
. "$here/lib/common.sh"
[ $# -gt 0 ] || die "usage: ops/supabase-safe.sh <supabase arguments…>"

args="$*"
targets_prod=0
is_prod_target "$args" && targets_prod=1
case " $args " in *" --linked"*) targets_prod=1 ;; esac
explicit=0
case " $args " in *" --local"*|*" --db-url"*|*" --remote"*|*" --project-ref"*|*" --stack"*|*" --linked"*) explicit=1 ;; esac
linked_ref=""
[ -f "$here/../supabase/.temp/project-ref" ] && linked_ref=$(cat "$here/../supabase/.temp/project-ref")
if [ "$explicit" -eq 0 ] && [ -n "$linked_ref" ] && is_prod_target "$linked_ref"; then targets_prod=1; fi

[ "$targets_prod" -eq 1 ] || exec supabase "$@"

# ---- production: allowlist ------------------------------------------------------------------------------------
# Positional words, skipping the values of flags known to take one. An unknown flag is assumed to take none; if it
# does take one, the words come out wrong and the allowlist refuses (it fails closed).
pos=(); skip=0
for a in "$@"; do
  if [ "$skip" -eq 1 ]; then skip=0; continue; fi
  case "$a" in
    --*=*) ;;
    --workdir|--profile|--project-ref|--db-url|--remote|--stack|--output|-o|--jobs|-j|--file|-f|--schema|-s|\
    --password|-p|--dns-resolver|--network-id|--cache-control|--content-type|--role|--level|--query|--format)
      skip=1 ;;
    -*) ;;
    *) pos+=("$a") ;;
  esac
done
cmd="${pos[0]:-} ${pos[1]:-}"
ok=0
case "$cmd" in
  " ") ok=1 ;;                                   # supabase --version / --help
  "db dump"|"migration list"|"functions list"|"functions download"|"secrets list"|"storage ls") ok=1 ;;
  inspect\ *) ok=1 ;;                            # read-only database reports
  "storage cp")
    # download only: exactly one argument anywhere names ss://, and it is the SOURCE (first word after "cp")
    n_ss=0; for a in "$@"; do case "$a" in *ss://*) n_ss=$((n_ss + 1)) ;; esac; done
    case "${pos[2]:-}" in ss://*) [ "$n_ss" -eq 1 ] && ok=1 ;; esac ;;
esac
[ "$ok" -eq 1 ] || die "refused: 'supabase $cmd …' against PRODUCTION (only read-only commands run there). Production changes go through a reviewed, approved migration applied once — see AGENTS.md «Production database»."
exec supabase "$@"
