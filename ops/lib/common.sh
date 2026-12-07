# shellcheck shell=bash
# Valley X ops — shared guards. Sourced by every script under ops/.
# Nothing here prints a URL, password, key or token.

VX_PROD_REF="${VX_PROD_REF:-xdirzjppdtluoovzhnul}"

die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*" >&2; }

# True when a connection string or URL points at the production project.
# Matches the direct host (db.<ref>.supabase.co), the pooler user (postgres.<ref>@…pooler.supabase.com)
# and the API URL (<ref>.supabase.co).
is_prod_target() {
  case "$1" in
    *"$VX_PROD_REF"*) return 0 ;;
  esac
  return 1
}

# Only the local Supabase stack (supabase start) may receive restores or writes from these scripts.
require_local_target() {
  local url="$1"
  [ -n "$url" ] || die "no target database given"
  is_prod_target "$url" && die "target is the PRODUCTION project — refusing (restores and writes never run on production)"
  case "$url" in
    *supabase.co*|*supabase.com*) die "target is a hosted Supabase database — this script only writes to the local stack" ;;
    *@127.0.0.1:54322/*|*@localhost:54322/*) return 0 ;;
    *) die "target is not the local Supabase stack (127.0.0.1:54322)" ;;
  esac
}

# A staging target: hosted, but never production. Used by the staging DB-test job.
require_staging_target() {
  local url="$1"
  [ -n "$url" ] || die "no staging database given"
  is_prod_target "$url" && die "STAGING_DB_URL points at PRODUCTION — refusing"
  return 0
}

# Backups and exports must never land inside a git work tree (they hold customer data and password hashes).
require_outside_git() {
  local dir="$1" top
  top=$(cd "$dir" 2>/dev/null && git rev-parse --show-toplevel 2>/dev/null) || return 0
  die "$dir is inside the git repository $top — choose a folder outside any repository"
}

# Read a secret into a variable without echoing it, unless it is already set in the environment.
read_secret() {
  local name="$1" prompt="$2"
  if [ -z "${!name:-}" ]; then
    read -rs -p "$prompt: " "${name?}"; printf '\n' >&2
    export "${name?}"
  fi
  [ -n "${!name:-}" ] || die "$name is empty"
}

pg_major() { "$1" --version | sed -E 's/[^0-9]*([0-9]+).*/\1/'; }
