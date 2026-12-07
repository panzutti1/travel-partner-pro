# shellcheck shell=bash
# Valley X ops — shared guards. Sourced by every script under ops/.
# Nothing here prints a URL, password, key or token.

VX_PROD_REF="${VX_PROD_REF:-xdirzjppdtluoovzhnul}"

die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*" >&2; }

# libpq settings that can send a connection somewhere other than the host written in the URL. Every script that
# sources this file drops them, so the URL alone decides the target.
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGSERVICEFILE PGDATABASE

# True when a connection string or URL points at the production project (any letter case).
# Matches the direct host (db.<ref>.supabase.co), the pooler user (postgres.<ref>@…pooler.supabase.com)
# and the API URL (<ref>.supabase.co).
is_prod_target() {
  local v ref
  v=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')
  ref=$(printf '%s' "$VX_PROD_REF" | tr '[:upper:]' '[:lower:]')
  case "$v" in
    *"$ref"*) return 0 ;;
  esac
  return 1
}

# Only the local Supabase stack (supabase start) may receive restores or writes from these scripts.
# The URL must be exactly postgres(ql)://user[:pw]@127.0.0.1|localhost:54322/<db> — no query string, because
# ?host= / ?hostaddr= / ?port= / ?service= override the host and port written before them.
require_local_target() {
  local url="$1" v
  [ -n "$url" ] || die "no target database given"
  is_prod_target "$url" && die "target is the PRODUCTION project — refusing (restores and writes never run on production)"
  v=$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')
  case "$v" in
    *supabase.co*|*supabase.com*) die "target is a hosted Supabase database — this script only writes to the local stack" ;;
  esac
  printf '%s' "$v" | grep -Eq '^postgres(ql)?://[^@/?#]+@(127\.0\.0\.1|localhost):54322/[a-z0-9_]+$' \
    || die "target is not the local Supabase stack (postgresql://…@127.0.0.1:54322/<db>, no ?options)"
}

# A staging target: hosted, but never production.
#   * the URL may not name production in any letter case, nor carry host / hostaddr / service overrides;
#   * once connected, the database must hold the staging marker (public.zz_environment = 'staging', written only by
#     ops/restore/neutralize.sql). Production has no such table, so a URL that reaches production by IP still stops.
require_staging_target() {
  local url="$1" v mark
  [ -n "$url" ] || die "no staging database given"
  is_prod_target "$url" && die "STAGING_DB_URL points at PRODUCTION — refusing"
  v=$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')
  case "$v" in
    *\?*host=*|*\?*hostaddr=*|*\?*service=*|*\&host=*|*\&hostaddr=*|*\&service=*)
      die "STAGING_DB_URL carries a host / hostaddr / service option — refusing" ;;
  esac
  mark=$(PGOPTIONS='-c default_transaction_read_only=on' psql "$url" -X -A -t -q -c \
    "select env from public.zz_environment where env = 'staging'" 2>/dev/null || true)
  [ "$mark" = "staging" ] || die "the database has no staging marker (public.zz_environment) — not a staging copy, refusing"
}

# Split a database URL so the password is never in a process argument list:
#   split_db_url VAR  ->  exports PGPASSWORD (decoded) and sets VAR_NOPW to the URL without the password.
# The URL is read from the variable (environment), not from argv; Python reads it from stdin.
split_db_url() {
  local name="$1" out
  out=$(printf '%s' "${!name}" | python3 -I -c '
import sys, urllib.parse as u
p = u.urlsplit(sys.stdin.read().strip())
pw = u.unquote(p.password or "")
host = p.hostname or ""
if ":" in host: host = "[" + host + "]"
net = (u.quote(u.unquote(p.username or ""), safe="") + "@" if p.username else "") + host + (":" + str(p.port) if p.port else "")
print(pw); print(u.urlunsplit((p.scheme, net, p.path, p.query, p.fragment)))')
  export PGPASSWORD="${out%%$'\n'*}"
  printf -v "${name}_NOPW" '%s' "${out#*$'\n'}"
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
