#!/usr/bin/env bash
# Valley X — run the Supabase CLI through a guard that refuses commands which can change the PRODUCTION database
# from the repo's migration history. Use it instead of `supabase` in this repo:
#
#   ops/supabase-safe.sh <supabase arguments…>
#
# Refused when the target is production (the linked project, --project-ref / --remote / --db-url / --linked naming
# it, or no explicit target while supabase/.temp/project-ref holds it):
#   db push · db reset · migration up · migration repair · migration squash · db pull --linked
#   functions deploy · functions delete · secrets set · secrets unset · storage rm / mv / cp to ss:///
# Why: production's migration history does not match the repo's file versions (174 files differ), so `db push`
# would re-run old function definitions over newer ones. See AGENTS.md «Production database».
# Everything else (dump, list, download, functions list, local stack) passes through unchanged.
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
case " $args " in *" --local"*|*" --db-url"*|*" --remote"*|*" --project-ref"*|*" --stack"*) explicit=1 ;; esac
linked_ref=""
[ -f "$here/../supabase/.temp/project-ref" ] && linked_ref=$(cat "$here/../supabase/.temp/project-ref")
if [ "$explicit" -eq 0 ] && [ "$linked_ref" = "$VX_PROD_REF" ]; then targets_prod=1; fi

danger=0
case " $args " in
  *" db push"*|*" db reset"*|*" migration up"*|*" migration repair"*|*" migration squash"*) danger=1 ;;
  *" functions deploy"*|*" functions delete"*|*" secrets set"*|*" secrets unset"*) danger=1 ;;
  *" storage rm"*|*" storage mv"*) danger=1 ;;
esac
case " $args " in
  *" storage cp "*)   # upload direction = the destination (2nd positional after "cp") is ss:///…
    seen_cp=0; skip=0; pos=()
    for a in "$@"; do
      if [ "$skip" -eq 1 ]; then skip=0; continue; fi
      if [ "$seen_cp" -eq 1 ]; then
        case "$a" in -j|--jobs|--cache-control|--content-type|--remote|--stack) skip=1 ;; -*) ;; *) pos+=("$a") ;; esac
      fi
      [ "$a" = "cp" ] && seen_cp=1
    done
    case "${pos[1]:-}" in ss://*) danger=1 ;; esac ;;
esac
case " $args " in *" link "*|*" link") is_prod_target "$args" && danger=1 ;; esac

if [ "$danger" -eq 1 ] && [ "$targets_prod" -eq 1 ]; then
  die "refused: '$1 $2 …' against PRODUCTION. Production changes go through a reviewed, approved migration applied once — see AGENTS.md «Production database»."
fi
if [ "$danger" -eq 1 ] && [ "$explicit" -eq 0 ] && [ -z "$linked_ref" ]; then
  say "note: no explicit target and no linked project — the CLI will use the local stack."
fi
exec supabase "$@"
