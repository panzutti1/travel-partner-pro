# Phase 0 and Phase 1

- [x] Verify moazwael1997@gmail.com and grant owner/CEO access to all defined system permissions without reopening quarantined modules; migration security assertions passed.

- [x] Collect Phase 0 role responsibilities, profile requirements and administrator password-reset workflow.
- [x] Present and approve Phase 0 architecture and access model; unset approval limits deny amount-based approvals.
- [x] Refine the existing foundation and typed Supabase authentication without deleting existing records.
- [x] Implement Arabic-first RTL shell, protected routes, session handling and administrator password reset.
- [x] Add database-enforced access foundation and quarantine legacy data/functions pending later phases.
- [x] Run public browser, unit and privilege catalog checks; document migrations and setup.
- [ ] Complete live authenticated acceptance checks (login, restoration, account creation/reset/logout). Blocker: external Supabase has no managed test session.
- [ ] Verify hosted signup disabled and email/password settings. Blocker: external hosted settings not available through current tools.
- [x] Execute rollback-only SQL role/RLS assertions (`supabase/tests/phase1.sql`, rewritten with temporary accounts: owner, finance, unassigned, inactive admin, anon). Run 2026-10-25: 26/29 passed on the live schema; 29/29 passed with `20261025102345_phase1_close_legacy_role_paths.sql` applied inside the same rolled-back transaction.
- [x] Apply `20261025102345_phase1_close_legacy_role_paths.sql` (closes legacy-role access to profiles/audit log and advisor 0029 on has_role/has_any_role/is_staff). Applied 2026-10-25 with owner approval; live re-run 29/29 passed; security advisor now reports only leaked-password protection.
- [ ] Enable leaked-password protection in Supabase Auth settings. Deferred: requires a paid Supabase plan (owner will enable after upgrading). Password length 12–128 remains enforced by the app.
- [ ] Owner manual check: sign-up toggle set off in Supabase dashboard (2026-10-25, not independently verified); confirm with a live employee create/login/logout test.
- [x] Stop before Phase 2; acceptance and explicit approval are required.