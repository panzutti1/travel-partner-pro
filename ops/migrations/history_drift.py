#!/usr/bin/env python3
"""Valley X — migration HISTORY drift (names and versions). Touches no database.

Compares the repo's migration files with production's history list (version,name — `migration_versions.csv` from
ops/backup/backup.sh, or any CSV with those two columns).

  python3 -I ops/migrations/history_drift.py <repo_root> <migration_versions.csv>

Prints:
  live_only        in production history, no file in supabase/migrations/  (must be in supabase/migrations-live-only/)
  repo_only        file in supabase/migrations/, no row in production history (applied by hand, or never applied)
  version_mismatch same name, different version: `supabase db push` would treat the file as NEW and run it again
Exit 1 when a live_only migration has no copy in supabase/migrations-live-only/ (the repo cannot rebuild it).
"""
import csv
import glob
import os
import re
import sys


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    root, path = sys.argv[1], sys.argv[2]
    live = {}
    for row in csv.reader(open(path, encoding="utf-8")):
        if len(row) >= 2 and row[0].isdigit():
            live[re.sub(r"^\d{14}_", "", row[1])] = row[0]
    repo = {}
    for f in glob.glob(os.path.join(root, "supabase/migrations/*.sql")):
        b = os.path.basename(f)[:-4]
        repo[re.sub(r"^\d{14}_", "", b)] = b[:14]
    kept = {re.sub(r"^\d{14}_", "", os.path.basename(f)[:-4])
            for f in glob.glob(os.path.join(root, "supabase/migrations-live-only/*.sql"))}

    live_only = sorted(n for n in live if n not in repo)
    repo_only = sorted(n for n in repo if n not in live)
    mismatch = sorted(n for n in repo if n in live and repo[n] != live[n])
    shared = len(set(repo.values()) & set(live.values()))
    print(f"production history: {len(live)} · repo files: {len(repo)} · same version: {shared} · "
          f"same name, other version: {len(mismatch)}")
    missing = [n for n in live_only if n not in kept]
    for n in live_only:
        print(f"live_only        {live[n]} {n}  {'(kept in migrations-live-only)' if n in kept else 'NO REPO COPY'}")
    for n in repo_only:
        print(f"repo_only        {repo[n]} {n}")
    print(f"version_mismatch {len(mismatch)} files — never replay supabase/migrations/ against production")
    if missing:
        print(f"\nSTOP: {len(missing)} production migration(s) have no copy in the repo: " + ", ".join(missing))
        sys.exit(1)


if __name__ == "__main__":
    main()
