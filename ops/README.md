# Valley X — ops (production safety)

Scripts to back up, restore, compare and guard production without changing it. Policy: AGENTS.md «Production
database». Results of the 2026-12-07 repair: `docs/ops/REPAIR_REPORT.md`.

| Path                                  | What it does                                                                                                                                                                                                                 | Touches                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `lib/common.sh`                       | shared guards: production detection, local / staging target checks, backups outside git                                                                                                                                      | —                                 |
| `backup/backup.sh`                    | full export: roles, schema, data (CLI) + auth users, migration history, storage metadata, cron (pg_dump), CSV records, fingerprints, storage files, Edge Function source, secret NAMES, Auth settings (redacted), SHA256SUMS | production, **read-only** session |
| `backup/verify.sh`                    | checkpoints 1–3: files, `pg_restore --list`, SHA256SUMS, storage count/bytes, redaction                                                                                                                                      | disk only                         |
| `backup/encrypt.sh`                   | AES-256 `gpg` archive + checksum, only of a verified folder                                                                                                                                                                  | disk only                         |
| `backup/fingerprint.sql`              | row count + content hash per table (UTC)                                                                                                                                                                                     | read-only                         |
| `backup/schema_fingerprint.sql`       | hash per function / trigger / policy / table / constraint                                                                                                                                                                    | read-only                         |
| `restore/restore-local.sh`            | checkpoints 4–5: restore into `supabase start` (127.0.0.1:54322 only), fingerprint + neutralise in one transaction, compare                                                                                                  | local stack only                  |
| `restore/neutralize.sql`              | cron off, stuck mail closed, FX fetch revoked, `zz_environment` marker; refuses without `vx.env=staging`                                                                                                                     | local / staging only              |
| `restore/compare.sh`                  | production vs copy fingerprints, every mismatch listed                                                                                                                                                                       | disk only                         |
| `migrations/history_drift.py`         | repo files vs production history (live-only, repo-only, version mismatch)                                                                                                                                                    | disk only                         |
| `drift/drift_report.py`               | function bodies: repo history (in production's apply order) vs a fingerprint                                                                                                                                                 | disk only                         |
| `supabase-safe.sh`                    | wraps the CLI; on production runs only read-only commands (allowlist), refuses everything else                                                                                                                               | —                                 |
| `env/check-env.mjs`                   | which project a build mode talks to; staging may not name production (ref or key)                                                                                                                                            | —                                 |
| `env/check-no-prod-ref.sh`            | fails when files (a bundle) contain production's ref or publishable key                                                                                                                                                      | —                                 |
| `ci/tsc-gate.sh`, `ci/vitest-gate.sh` | staging gates: no new TypeScript errors / failing tests beyond today's baseline                                                                                                                                              | —                                 |
| `ci/db-tests.sh`                      | `supabase/tests/*.sql` on STAGING inside `BEGIN … ROLLBACK` (`ON_ERROR_ROLLBACK`, every block runs); needs the staging marker; refuses files with top-level transaction control                                              | staging only                      |
| `sql/I1_*`, `sql/I2_*`                | security hardening + rollbacks; refuse without `vx.env=staging` (or `production-approved`)                                                                                                                                   | staging first                     |
| `tests/*`                             | tests of all of the above (no production)                                                                                                                                                                                    | throwaway DB                      |

Order for the owner: `backup.sh` → `verify.sh` → `encrypt.sh` → `restore-local.sh`. Tools: Supabase CLI 3.x,
Docker, PostgreSQL 17 client tools, jq, gpg.

```bash
bash ops/tests/test-guards.sh && bash ops/tests/test-supabase-safe.sh
LOCAL_PG_URL=postgresql://postgres@127.0.0.1:5432/postgres bash ops/tests/test-local-pg.sh   # a throwaway server
```
