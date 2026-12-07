#!/usr/bin/env bash
# Valley X — run the Supabase CLI through a guard. Use it instead of `supabase` in this repository:
#
#   ops/supabase-safe.sh <supabase arguments…>
#
# The decision is made by ops/lib/vxguard.py (cli), fail-closed:
#   * the target is PRODUCTION when any argument or SUPABASE_* / PG* / DATABASE_URL variable names its ref — in any
#     letter case, percent-encoded or double-encoded —, or when the linked project (supabase/.temp/project-ref, looked
#     up from --workdir / SUPABASE_WORKDIR, the current folder and this repository, walking up, symlinks resolved) is
#     production and the command does not explicitly target something else (`--local=false` is not local);
#   * the target is UNIDENTIFIED when a --db-url / --remote host is not localhost or a recognisable Supabase host
#     (raw IP, custom name, malformed URL) or a project ref cannot be read;
#   * against production or an unidentified target ONLY read-only commands run: db dump · migration list ·
#     functions list / download · secrets list · storage ls · storage cp ss:///… → local (download) · inspect … ·
#     --version / --help. Everything else is refused, including commands added to the CLI later.
# Local and identified non-production targets pass through. Why: production's migration history does not match the
# repo's file versions (174 files differ), so `db push` would re-run old function definitions over newer ones.
# Limit: a local address (127.0.0.1 / localhost) that is really a tunnel to production cannot be told apart.
set -Euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=lib/common.sh
. "$here/lib/common.sh"
[ $# -gt 0 ] || die "usage: ops/supabase-safe.sh <supabase arguments…>"
VX_SCRIPT_REPO="$VX_REPO_DIR" vxguard cli -- "$@" || exit 1
exec supabase "$@"
