# shellcheck shell=bash
# Valley X ops — shared guards. Sourced by every script under ops/.
# Nothing here prints a URL, password, key or token.

# Fixed here on purpose: an environment variable must never be able to change which project counts as production.
VX_PROD_REF=xdirzjppdtluoovzhnul

die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*" >&2; }

VX_OPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VX_REPO_DIR="$(cd "$VX_OPS_DIR/.." && pwd)"
vxguard() { python3 -I "$VX_OPS_DIR/lib/vxguard.py" "$@"; }

# libpq settings that can send a connection somewhere other than the URL, or supply other credentials: dropped, so the
# validated URL alone decides the target. (Service files and ~/.pgpass are only read when these point at them.)
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGSERVICEFILE PGDATABASE PGUSER PGPASSFILE PGPASSWORD PGOPTIONS \
      PGSSLMODE PGREQUIRESSL PGTARGETSESSIONATTRS PGLOADBALANCEHOSTS

# True when a value names the production project — any letter case, percent-encoded (also twice) or not.
is_prod_target() { [ -n "$1" ] && printf '%s' "$1" | VX_PROD_REF_FIXED="$VX_PROD_REF" python3 -I -c '
import sys, urllib.parse as u, os
s = sys.stdin.read()
for _ in range(6):
    t = u.unquote(s)
    if t == s: break
    s = t
sys.exit(0 if os.environ["VX_PROD_REF_FIXED"].lower() in s.lower() else 1)'; }

# Only the local Supabase stack (supabase start) may receive restores or writes from these scripts.
# The URL must be exactly postgres(ql)://user[:pw]@127.0.0.1|localhost:54322/<db> — no query string, no % in the host.
require_local_target() {
  local url="$1" v
  [ -n "$url" ] || die "no target database given"
  is_prod_target "$url" && die "target is the PRODUCTION project — refusing (restores and writes never run on production)"
  v=$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')
  case "$v" in
    *supabase.co*|*supabase.com*) die "target is a hosted Supabase database — this script only writes to the local stack" ;;
  esac
  printf '%s' "$v" | grep -Eq '^postgres(ql)?://[^@/?#%]+(:[^@/?#]*)?@(127\.0\.0\.1|localhost):54322/[a-z0-9_]+$' \
    || die "target is not the local Supabase stack (postgresql://…@127.0.0.1:54322/<db>, no ?options)"
}

# Split a database URL so the password is never in a process argument list or the environment of other programs:
#   split_db_url VAR  ->  VAR_PASS (not exported) and VAR_NOPW (the URL without the password).
# Strict: postgresql:// URLs only (key=value strings, ?password=, several hosts, % in the host… are refused) and the
# error never repeats the input. Pass the password per command:  PGPASSWORD="$VAR_PASS" psql "$VAR_NOPW" …
split_db_url() {
  local name="$1" out
  out=$(printf '%s' "${!name}" | vxguard db-url) || die "$name is not a valid postgresql:// connection string"
  printf -v "${name}_PASS" '%s' "${out%%$'\n'*}"
  printf -v "${name}_NOPW" '%s' "${out#*$'\n'}"
}

# A staging target: the URL must name the allowlisted staging project (VX_STAGING_REF: db.<ref>.supabase.co, or the
# pooler with user postgres.<ref>) or a host:port listed in VX_STAGING_DB_HOSTS; strict URL rules as above. Then the
# database must hold the staging marker (public.zz_environment = 'staging', written only by ops/restore/neutralize.sql),
# checked on the SAME canonical URL the caller then uses. Sets STAGING_PASS and STAGING_URL (without the password).
require_staging_target() {
  local url="$1" out mark
  [ -n "$url" ] || die "no staging database given"
  is_prod_target "$url" && die "the staging connection names the PRODUCTION project — refusing"
  out=$(printf '%s' "$url" | VX_STAGING_REF="${VX_STAGING_REF:-}" VX_STAGING_DB_HOSTS="${VX_STAGING_DB_HOSTS:-}" \
        vxguard staging-url) || die "the staging connection was refused (see the reason above)"
  STAGING_PASS="${out%%$'\n'*}"
  STAGING_URL="${out#*$'\n'}"
  mark=$(PGPASSWORD="$STAGING_PASS" PGOPTIONS='-c default_transaction_read_only=on' psql "$STAGING_URL" -X -A -t -q \
    -c "select env from public.zz_environment where env = 'staging'" 2>/dev/null || true)
  [ "$mark" = "staging" ] || die "the database has no staging marker (public.zz_environment) — not a staging copy, refusing"
}

vx_git() { env -u GIT_DIR -u GIT_WORK_TREE -u GIT_CEILING_DIRECTORIES -u GIT_COMMON_DIR -u GIT_INDEX_FILE \
  -u GIT_DISCOVERY_ACROSS_FILESYSTEM -u GIT_OBJECT_DIRECTORY -u GIT_CONFIG_GLOBAL -u GIT_CONFIG_SYSTEM git "$@"; }

# Backups and exports must never land inside a git working tree or a .git directory (they hold customer data and
# password hashes). Works without git metadata (looks for .git on every parent) and refuses when git is missing.
require_outside_git() {
  local dir="$1" probe
  [ -n "$dir" ] || die "no folder given"
  command -v git >/dev/null || die "git is not installed — cannot prove $dir is outside a repository, refusing"
  vxguard outside-git "$dir" "$VX_REPO_DIR" || die "choose a backup / work folder outside any git repository"
  probe="$dir"
  while [ ! -d "$probe" ]; do probe=$(dirname "$probe"); done
  # GIT_DIR / GIT_WORK_TREE / GIT_CEILING_DIRECTORIES … could point git elsewhere: dropped for these checks
  if [ "$(vx_git -C "$probe" rev-parse --is-inside-work-tree 2>/dev/null)" = "true" ] \
     || [ "$(vx_git -C "$probe" rev-parse --is-inside-git-dir 2>/dev/null)" = "true" ] \
     || [ "$(vx_git -C "$probe" rev-parse --is-bare-repository 2>/dev/null)" = "true" ]; then
    die "$dir is inside a git repository — choose a folder outside any repository"
  fi
}

# Read a secret into a variable without echoing it, unless it is already set in the environment. Either way it is
# then un-exported, so only this script holds it.
read_secret() {
  local name="$1" prompt="$2"
  if [ -z "${!name:-}" ]; then
    read -rs -p "$prompt: " "${name?}"; printf '\n' >&2
  fi
  [ -n "${!name:-}" ] || die "$name is empty"
  export -n "${name?}"      # never inherited by the programs this script starts (docker, curl, gpg …)
}

pg_major() { "$1" --version | sed -E 's/[^0-9]*([0-9]+).*/\1/'; }
