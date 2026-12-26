# Valley X — Production safety repair: report (2026-12-07)

Branch `ops/production-safety-repair` (from `main` acb6e41). **Nothing was changed in production**: no SQL write,
migration, deploy, secret, Auth, cron, storage or RLS change. Production was only **read** (catalog queries and
migration history through Supabase's SQL reader; two Edge Function sources). **No backup exists yet** — it needs the
owner's password and machine (see «Owner actions»).

## A. Executive summary

| Area | Status |
|---|---|
| Backup package (all 12 parts, read-only, encrypted, verified) | **Built and tested locally**; not yet run on production (needs the DB password, Docker, CLI 3.x, pg 17) |
| Isolated restore + neutralise + fingerprint compare | **Built and tested** on a throwaway PostgreSQL 16; real run waits for the backup |
| Migration replay risk (174 files would re-run) | **Guarded**: AGENTS.md policy, `ops/supabase-safe.sh` (fail-closed allowlist, 58 tests), history drift tool |
| 12 production-only migrations | **Recovered byte for byte** (MD5 = production's) into `supabase/migrations-live-only/` |
| 5 repo-only migrations | **Explained**: run by hand in the SQL editor; every object they create exists in production |
| Function drift (1,733 live functions) | 1,524 identical · 174 patched by guarded text replace (check on the restored copy) · 34 generated · **1 real difference**, explained below |
| `send-email` | **Source preserved** in `supabase/functions-retired/send-email/` (= git 2128938); deployed function untouched |
| Edge Function authorisation | **Reviewed + 16 static tests**; one permission note (resetting a GM's password) |
| Environment separation | **Done**: `.env.staging.example`, `.env.staging.local`, `build:staging`, env + bundle checks (proven both ways with real builds) |
| Staging CI/CD | **Built**: `deploy-staging.yml`, `receiver-staging.php`, ops-safety PR workflow; not run yet (needs staging project + subdomain) |
| Security hardening | **Scripts + rollbacks tested locally** (I1 search_path, I2 default privileges); nothing applied anywhere |

## B. Actual changes (all on the branch; production untouched)

| File | Why |
|---|---|
| `AGENTS.md` (new top section) | «Production database: how changes may reach it» — the rules every agent / developer reads first |
| `.gitignore` | dumps, backups, encrypted archives, fingerprints, `.env.*` (except the staging example), `supabase/.temp/` |
| `.env.staging.example` | staging template (placeholders only) |
| `package.json` | `build:staging` (env check → build → bundle check), `check:ops` — existing scripts unchanged |
| `.github/workflows/deploy-staging.yml` | staging deploy: branch `staging` only, gates, own audience, refuses the production host |
| `.github/workflows/ops-safety.yml` | PR checks: guards, CLI guard, DB-runner self-test, local-PG backup tests, ops / Edge Function tests |
| `deploy/receiver-staging.php` | copy of `receiver.php`: `refs/heads/staging`, audience `valleyx-deploy-staging` (3 lines differ) |
| `ops/**` | backup, verify, encrypt, restore, neutralise, compare, drift, CLI guard, env checks, CI gates, SQL + rollbacks, tests (see `ops/README.md`) |
| `supabase/migrations-live-only/` | 12 production-only migrations + `MD5SUMS` + README |
| `supabase/functions-retired/send-email/index.ts` | the deployed source, outside the deploy folder |
| `src/test/ops-safety.test.ts`, `src/test/edge-functions-auth.test.ts` | 33 tests |
| `docs/ops/REPAIR_REPORT.md` | this report |

Size of the PR against `main` (acb6e41), counted with `git diff --stat`: **54 files** (51 new, 3 modified:
`.gitignore`, `AGENTS.md`, `package.json`) after the seventh commit (the third commit added `ops/lib/vxguard.py` and
`ops/tests/test-db-runner.sh`). Earlier versions of this report said 53; the second commit had 52.

Not changed: `deploy-cpanel.yml`, `deploy/receiver.php`, `.env`, `supabase/config.toml`, every file in
`supabase/migrations/` and `supabase/patches/`, all of `src/` except the two new tests.

## C. Test results (executed here, output checked)

| Suite | Result |
|---|---|
| `ops/tests/test-guards.sh` (incl. every staging / password / backup-folder repro of the second and third reviews) | 53 passed, 0 failed |
| `ops/tests/test-supabase-safe.sh` (fake CLI; every review's bypasses) | 81 passed, 0 failed |
| `ops/tests/test-db-runner.sh` (file check: 39 attack / edge files; verdict: 31 cases incl. transaction-id mismatch; `$` glued to a name / number; 156 of the 157 existing test files pass the file check — `payment_terms.sql` line 77 has a backslash in a plain string and is refused until rewritten) | 83 passed, 0 failed |
| `ops/tests/test-local-pg.sh` (throwaway PostgreSQL 16: verify incl. stopped run / empty functions, tamper, broken dump, unredacted Auth, compare without cron.job, neutralise guard, restore, compare, one-cent change; db-tests on a real server: marker, host allowlist, \c, \gexec, \!, E'' trick, $-identifier trick, COMMIT, diagnostic / failing `R:` messages, two sections, silent files) | 51 passed, 0 failed — **0 rows committed, no shell command ran** (incl. the fifth review's `:LAST_ERROR_MESSAGE` and SJIS files); runs as a plain test role; a superuser, a role with CREATE on the database and a role that can SET ROLE into a superuser are refused; the third review's non-ASCII, `standard_conforming_strings`, dynamic COPY … PROGRAM and dynamic COMMIT files all fail |
| `backup.sh` → `verify.sh` → `encrypt.sh` smoke run (fake CLI / Docker, a password-protected local PostgreSQL standing in for production) | backup DONE, verify PASSED, encrypted 0600; the password is in no file and in no child program's environment; it appears only in the 3 `supabase db dump` arguments (documented limit); a folder inside the repo and a key=value URL are refused before anything is created |
| I1 search_path on 56 stub signatures: refuse without `vx.env`, apply, rollback | apply → its own check passes (NOTICE); after rollback the same check RAISES listing the functions |
| `drift_report.py` on local PG: 2-argument function with a different body, new `--csv` and old unquoted files | `differs` reported in both (the reviewed version reported `repo_only`) |
| `curl -H @-` token on stdin (local echo server) | header received; token not in argv |
| Vitest full suite (third commit) | 936 passed, 22 failed / 958 — **the same 22 fail on `main`** (903 / 925); 0 new |
| `tsc --noEmit` (third commit) | 41 errors, identical list on `main`; `tsc-gate.sh` 41 / baseline 41 |
| I2 default privileges: before / after / rollback on new functions | public anon true→false→true; public authenticated true; ops_private authenticated true→false→true |
| `bun run build:staging` with a fake staging project | built (32 s); bundle has the staging ref only; check passed |
| production SPA build + bundle check (negative control) | check **fails** as it must (production ref in 2 assets) |
| `check-env.mjs staging` with the tracked `.env` / with production's key | refused (4 / 2 problems) |
| Vitest new tests (`ops-safety`, `edge-functions-auth`) | 28 passed |
| Vitest full suite | 919 passed, 22 failed / 941 — **the same 22 fail on `main`** (903 passed / 925); 0 new failures |
| `tsc --noEmit` | 41 errors — **identical list on `main`**; 0 new |
| Live-only migrations `md5sum -c MD5SUMS` | 12 / 12 match production |

Not executed (need access I don't have): the production backup, its verification, the restore into a Supabase
local stack (no Docker daemon here), staging deploy, `supabase/tests/*.sql` against a database, Edge Function calls.

## C2. Independent review (separate agent, read-only) and what was fixed

A second agent reviewed the branch without seeing how it was built. It found no command that writes to
production and no secret value written to disk, but it did find tooling that could report success wrongly and guards
that could be bypassed. All of these are fixed in the follow-up commit and covered by the tests above.

| # | Finding (reproduced) | Fix |
|---|---|---|
| 1 | `db-tests.sh` stopped at the first `R:ok` (later blocks never ran) and a file's own `COMMIT` ended the runner's transaction (rows kept) | every statement under `ON_ERROR_ROLLBACK`, every ERROR must be a success message; files with top-level BEGIN / COMMIT / ROLLBACK / SAVEPOINT refused before running; staging marker required |
| 2 | `drift_report.py` lost every 2+-argument function (unquoted `-A -F,` output) → shown `repo_only` | fingerprints written with `psql --csv`; the parser also rejoins old files. The **1,524 / 174 / 34 / 1** figures came from a separate extraction (`=`-keyed), not this parser, so they stand |
| 3 | `compare.sh` excused `cron.job` and the migration history, though the copy is fingerprinted before neutralise; a broken filter | no exceptions at all; tables written during the backup may match the new BEFORE fingerprint |
| 4 | `verify.sh` did not check that `backup.sh` finished, nor that `functions/` has files | both checked |
| 5 | `?port=` / `?hostaddr=` / `PGHOSTADDR` / upper-case host got past the guards | strict local URL, overrides refused or unset, case-insensitive, staging marker checked after connecting |
| 6 | the CLI blocklist missed `migration down`, `config push`, `db pull`, `seed`, `test db`, `projects delete`, `postgres-config update`; upload via `--workdir` | allowlist of read-only commands on production; unknown → refused |
| 7 | DB password and token in process argv | psql / pg_dump use `PGPASSWORD`; curl reads the token on stdin. `supabase db dump` still takes the URL as an argument (see risks) |
| 8 | `id-token: write` on every staging job | only the deploy job |
| 9 | committed `__pycache__`, I1 check only a SELECT, stale receiver comment, AGENTS.md overstated the guard | removed + ignored; I1 RAISES; comment fixed; wording narrowed |

## C3. Second independent review (pre-merge) and what was fixed

A fresh agent attacked the second commit; I reproduced each high / medium finding myself before fixing it. Every
reproduction below is now a regression test, and each original exploit was run again against the fixed code.

| # | Finding (reproduced) | Fix (third commit) | Exploit now |
|---|---|---|---|
| F1 | CLI guard bypassed by `--local=false`, a percent-encoded ref in a pooler URL, `--workdir` / another checkout linked to production | `ops/lib/vxguard.py cli`: real flag parsing (`--x=v` forms, booleans), repeated percent-decoding, link file found from `--workdir`, `SUPABASE_WORKDIR`, the current folder and this repo (symlinks resolved), `SUPABASE_*` / `PG*` / `DATABASE_URL` variables, unidentified targets treated like production (read-only allowlist) | refused |
| F2 | test files committed rows (`\c`, `\gexec`, E'' and `$`-identifier tricks) and ran a shell command (`\!`) | `vxguard sql-check` on a private copy: any backslash outside strings refused, a real tokenizer (E'' escapes, `$` in identifiers, nested comments, fail-closed on anything unterminated), transaction control / CALL / COPY / dblink / server-file functions refused; BEGIN … ROLLBACK sections each run alone | refused before running; 0 rows, no shell |
| F3 | `R:1 no reason: NO ERROR`, `R:{"a": false}` and failure messages written with `R:` passed | `vxguard verdict`: only `R:ok…`, all-PASS result lists or all-`n:ok` tokens; silent files must reach a random end marker with no error | fail |
| F4 | staging guard passed `?%68ost=` and key=value strings | strict URL parser (only sslmode / connect_timeout / application_name), allowlisted staging project (`VX_STAGING_REF`) or listed host:port; marker checked on the same canonical URL that is used | refused |
| F5 | password fragment in a Python error; key=value password left in argv; PGPASSWORD exported to every child | strict parse, generic errors that never repeat input, password per command only, `PROD_DB_URL` / `SB_PAT` un-exported | refused / not leaked |
| F6 | a folder inside `.git/` accepted; accepted when git was missing | `.git` component and `.git` marker on every parent refused (works without git), git rev-parse checks, refused when git is missing, checked before the folder is created | refused |
| F7 | manual staging runs from any branch got the staging DB secret | every job `if: github.ref == 'refs/heads/staging'` + first-step check; `db-tests` and `deploy` behind the GitHub environment «staging» | jobs skipped off the branch |
| F8 | report said 53 files and overstated the guards | counts and wording corrected here, in AGENTS.md and ops/README.md | — |

## C4. Third independent review (of the F1–F8 fixes) and what was fixed

The third reviewer could still commit from a test file and bypass the CLI guard. I reproduced the critical ones
(`pwn_a`, `pwn_b`, `pwn_c` committed while the runner said PASS) before fixing them; each is now a regression test.

| Finding | Fix (fourth commit) | Now |
|---|---|---|
| CRITICAL: `é$$` / `$é$` — non-ASCII letters, which psql reads as identifier characters, hid a COMMIT from the file check | the tokenizer uses psql's own character classes (non-ASCII = letter in identifiers and dollar tags) | refused |
| CRITICAL: `SET standard_conforming_strings = off` changed how psql reads `'…\'…'` | backslash inside a plain `''` string refused; the setting's name refused; the runner forces it on | refused |
| HIGH: SQL built at run time (`EXECUTE 'CO'||'PY … PRO'||'GRAM'`, dblink) is invisible to any file check | **containment**: the runner refuses a superuser, CREATE on the database, server-program / file roles, dblink-like extensions; **detection**: the transaction id is printed before and after each file and must match, so any COMMIT, however hidden, fails the file | blocked by the role / fails |
| CRITICAL: `DATABASE_URL`, `SUPABASE_PROJECT_ID / _REF / _DB_URL` unlocked a production link | environment variables can only add a production reason, never count as a target | refused |
| HIGH: an unknown flag (`--last inspect db reset`) made the guard and the CLI read different commands | any flag the guard does not know is refused against production / an unidentified target; `inspect` limited to `db` / `report` | refused |
| MEDIUM: a nested folder's stale link hid production linked above; «no project» counted as safe | every link on the way up counts; «no project» allows only local commands (start, stop, status, init, migration new …) | refused |
| MEDIUM / LOW: skipped tests and `R:ok <details>` passed | a NOTICE saying skipped / FAIL fails the file; only exactly `R:ok` passes | fail |
| LOW: bare repository with `GIT_DIR` overridden; staging host with a trailing dot; `sslmode=disable` | git checks run without GIT_* overrides and detect bare repos; STAGING_HOST must be a plain lower-case name containing «staging», never the production site; hosted staging needs sslmode require / verify-* | refused |
| gap found while testing: the marker table had row security and no read policy, so a non-superuser test role could never see it | `neutralize.sql` adds a read-only policy (`SELECT` only) | fixed |

## C5. Fourth independent review (of the third-round fixes) and what was fixed

Every earlier exploit was re-run and is refused or fails. Three new bypasses were found and fixed in the fifth commit:

| Finding | Fix | Now |
|---|---|---|
| HIGH: the CLI guard read flags after a bare `--` (`db push -- --local` looked local; the CLI pushes to the linked project) | `--` ends the flags; the rest are positional words | refused |
| HIGH: an unknown flag was only checked after the local / non-production shortcut (`functions deploy fn --import-map --local`: the CLI eats `--local` as the map's path) | any flag the guard does not know is refused before any target decision | refused |
| HIGH: `1$x$` — psql starts a dollar quote after a number where the check did not, so a later `$x$` hid `\c` / `\!` (shell ran, a row survived) | a `$` directly after a letter, digit or `_` is refused | refused (end to end: no file written, no row kept) |
| (own hardening) start / end queries could be shadowed through search_path; a role could SET ROLE into a superuser | queries use `pg_catalog.format(…, pg_catalog.txid_current())`; the pre-flight also refuses membership in powerful roles and CREATEROLE | refused |

## C6. Fifth independent review and what was fixed

Every earlier exploit was re-run and is refused or fails. New findings, fixed in the sixth commit:

| Finding | Fix | Now |
|---|---|---|
| CRITICAL: psql substitutes `:LAST_ERROR_MESSAGE` (the file's own error text) and reads it as script text, so a file could COMMIT or run `\!` | the runner no longer gives the file to psql's script reader at all: every checked statement is its own `psql -c`, which psql sends to the server unchanged — no meta-commands, no `:variables`, no client-side lexing | fails; no row kept, no shell |
| CRITICAL: switching the client encoding to SJIS (0x81 swallows a backslash) made `E'Á\'` end early on the server | `client_encoding` / `SET NAMES` refused; a backslash right after a non-ASCII character inside `E''` refused (covers a run-time switch through `set_config`); the runner fixes the encoding to UTF-8 | refused |
| HIGH: `VX_PROD_REF=<anything>` in the environment turned the CLI guard off | production's ref is fixed in `common.sh`, `vxguard.py` and `check-env.mjs`; the environment cannot change it | refused |
| LOW: synchronous outbound extensions (`http`, `wrappers`, other FDWs) not in the containment list | added | refused |

## C7. Sixth independent review

Every earlier exploit was re-run end to end and is refused or fails, with nothing committed and no file written. The
reviewer also fuzzed the statement splitter against the real server (3,322 accepted statements sent as single
Parse messages in UTF8, SJIS, BIG5, GBK, UHC, JOHAB, GB18030, LATIN1 and EUC_JP): **0 cases** where the server saw more
than one statement. One LOW finding: `set client_min_messages = warning` could hide a test's own «skipped» notice
(a wrong PASS, nothing committed) — fixed in the seventh commit (`client_min_messages` / `log_min_messages` refused,
the runner forces `client_min_messages=notice`). That small fix was verified by the tests below, not by another review.

## D. Findings, reconciliation and drift

**Migration history** (`ops/migrations/history_drift.py`): production 414 rows, repo 407 files, 233 share a version,
169 share a name under another version, 5 repo-only, 12 live-only (now all kept).
- Repo-only, explained: `today_helper`, `daily_jobs_cron`, `roles_and_function_permissions`, `lock_new_functions`,
  `inhouse_close_cron` — their headers say «applied via the SQL editor (not in Supabase migration history)». Verified
  live: `public._today` exists; cron `valleyx-daily-jobs` and `vx-inhouse-close` (`5 * * * *`); `set_user_roles`;
  the four functions `lock_new_functions` locks are not executable by anon (nor by authenticated, closed later).
- `lock_new_functions` also tried to stop anon getting EXECUTE on new functions; that part never worked (PostgreSQL
  cannot revoke a global default per schema) → I2.

**Live-only migrations**: 8 copied from production's history and verified by MD5; 3 found byte-identical in git blobs;
1 (`align_supplier_settlement_access_with_profile`) = two git blobs joined. Two of them carry the note «REVIEW-ONLY …
do not apply on production» and are live since 24 Nov (group receipt, group supplier settlement).

**Function drift** (repo history replayed in production's real apply order — the repo's file order differs, e.g.
`opening_in_receivables` ran before `money_gaps`):

| Status | Count | Meaning |
|---|---|---|
| same | 1,524 | body identical (comments / whitespace ignored) |
| patched_in_place | 174 | rewritten by guarded `replace()` migrations (they RAISE when their text isn't found); verify on the restored copy |
| generated | 34 | `fin_*` / `reservation_*` wrappers made by `format()` loops, `access_*` moved by `SET SCHEMA`, 4 cloned by text (`hb_refund_fx`, `tr_refund_receive_fx`, `sup_pools_raw`, `svc_update` 9 args) |
| **differs** | **1** | `ops_private.wht_cancel_booking(uuid, text)` |

Checked by hand: `booking_group_pay_base` = `supabase/patches/group_single_receipt.sql` + migration `20261206090000`
(body MD5 37775f11…); `tr_deposit_room` and `party_offset` identical; `booking_set_customer_due_base` and its wrapper,
`ub_create`'s `sell_unit` and the strategy-notices functions all come from the recovered live-only files.

The one difference: production's `wht_cancel_booking(uuid, text)` equals the repo's body **minus** the block that
flags tax already remitted / offset (`warnings`) and minus the `audit_log` insert; every line that moves money is
identical. Effect: on a cancellation, production records the event but no «already remitted» warning and no audit
row. It does not change any balance. Fix = a reviewed guarded migration adding exactly those lines (owner decision).

**Edge Functions** (verify_jwt = false on all three; kept): each refuses a request without a token (401), checks the
session with `auth.getUser` before reading the body, uses the service key only after that (`send-email` never),
checks the permission as the caller (`access_can`), logs no secrets. `hotel-photo-import` only fetches
`cf.bstatic.com` image URLs (no open fetch). Note: `users.reset_password` (role `system_administrator`, 2 accounts)
can reset any other account's password, including a general manager's — keep that role to the two GMs.

**Other**: `public.zz_wipe_backup` (49 rows) — keep out of staging; 75 RLS-on tables with no policy are read only
through SECURITY DEFINER functions (by design); leaked-password protection is off (dashboard toggle).

## E. Remaining risks

1. **No backup** until the owner runs it (Free plan has no automatic backups).
2. 174 functions changed by guarded replaces can only be proven equal on the restored copy.
3. `wht_cancel_booking(uuid, text)` differs from the repo (warnings + audit only).
4. `send-email` still deployed and callable by any signed-in user (it would send only if SMTP secrets exist).
5. Production deploy has no test gate (unchanged on purpose until staging proves the gates).
6. 22 failing tests and 41 TypeScript errors already on `main` (tolerated by the gates, not fixed).
7. I2 changes how future migrations must grant functions — an owner decision.
8. `supabase db dump` needs the production URL (with password) as an argument: other users of the owner's computer could see it in the process list for the minutes the three dumps take. Run the backup on a single-user machine.
9. The guards recognise production by its project ref (any case). A connection string that reaches production by a raw IP address is not recognised by `supabase-safe.sh`; `db-tests.sh` still stops it (no staging marker).
10. Database tests have still never run against a real copy of this schema (no staging yet); only the runner itself is proven. With the strict verdict, diagnostic-only files (e.g. `amend_waits_for_gm.sql`, which raises its observations as `R:…`) will report FAIL until they are rewritten to state PASS / FAIL.
11. CLI guard: a 127.0.0.1 / localhost address that is really a tunnel to production cannot be recognised; an unrecognised flag that takes a value can make a read-only command look like another and be refused (fail-closed, never the reverse).
12. DB runner: statements are split by a static parser and each is sent with its own `psql -c` (psql adds nothing); if the split ever disagrees with the server, a chunk could hold more than one statement. Behind it: PostgreSQL refuses COMMIT inside the runner's transaction from dynamic SQL; the transaction-id check turns any commit that still happens into a FAIL (the rows would already be committed on staging); the role checks stop shell / file / second-connection tricks. What a permitted role may do inside the transaction (e.g. call `net.http_*` if pg_net is installed — its requests are queued in a table and dropped on ROLLBACK) is rolled back. Run the tests only on a disposable staging copy.
14. The strict verdict will fail existing tests that report `R:ok <details>`, skip with a NOTICE, or print diagnostics (`amend_waits_for_gm.sql` and ~15 others), and `payment_terms.sql` is refused for a backslash in a plain string — they need rewriting before the staging run is green. Existing test files were not changed in this PR.
15. The runner needs a dedicated, non-superuser test role on staging (owner action 5); on a Supabase project the default `postgres` role has CREATE on the database and is refused.
13. The «staging» GitHub environment protects the secret only once the owner creates it with a deployment-branch rule and moves `STAGING_DB_URL` into it (owner action 5).

## F. Owner actions (need your access or approval)

| # | Action | Production? |
|---|---|---|
| 1 | Run `ops/backup/backup.sh` → `verify.sh` → `encrypt.sh` on your machine (DB password, CLI 3.x, Docker, pg 17) | read-only |
| 2 | Run `ops/restore/restore-local.sh` on the verified backup; send me the `compare.sh` output (no data in it) | no |
| 3 | Create the staging Supabase project; decide: real data, trimmed, or masked | no |
| 4 | Create the staging subdomain; install `deploy/receiver-staging.php` there as `_vx_deploy.php` | no (host) |
| 5 | Add repository variables `STAGING_SUPABASE_URL / _PUBLISHABLE_KEY / _PROJECT_ID`, `STAGING_HOST`; create the GitHub environment «staging» with «Deployment branches» = `staging` only and put the secret `STAGING_DB_URL` in that environment (not the repository) — logging in as a dedicated test role (not a superuser, no CREATE on the database, no server roles; see `ops/README.md`); create branch `staging`; STAGING_HOST like `staging.alocation.com.eg` | no |
| 6 | Review and merge this PR (I will not merge it) | no (docs, tools, tests) |
| 7 | Decide on the `wht_cancel_booking` difference (add the missing warnings + audit, or keep) | yes, if fixed |
| 8 | Delete the deployed `send-email` + SMTP_* secrets (plan in `supabase/functions-retired/`) | yes |
| 9 | I1 on staging, time the read pages, then decide production | yes |
| 10 | I2 (default privileges) — accept the migration-grant rule first | yes |
| 11 | Leaked-password protection on (Auth settings) | yes |

## G. Score

**Before (inspection): 38 / 100. Now: 66 / 100, counting only what was executed and checked. About 85 once actions 1–5 pass.**

| Area (weight) | Before | Now | Evidence |
|---|---|---|---|
| Backup & recovery (25) | 3 | 9 | package + local tests; **no backup exists yet** (+16 when actions 1–2 pass) |
| Migration safety & drift (20) | 6 | 17 | guard + policy + 12 recovered + drift explained to 1 line |
| Environment separation (15) | 5 | 13 | proven by real builds both ways; staging project not created |
| CI/CD & tests (15) | 7 | 10 | gates + workflows built; six independent reviews (9 + 8 + 11 + 3 + 4 + 1 findings, all fixed; the sixth found no way left to commit, run a shell or reach production); staging never deployed; 22 old failures remain |
| Security (15) | 11 | 11 | reviewed + scripts ready; nothing applied (by rule) |
| Operations / documentation (10) | 6 | 6 | runbook + policy written, but nothing rehearsed by the owner yet |
