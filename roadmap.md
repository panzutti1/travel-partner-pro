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
# Phase 2 — Master data

- [x] Inspect legacy schema: `clients`/`hotels`/`bank_accounts` are coupled to quarantined legacy functions and have no transport or dual-role model; kept untouched. New tables built alongside.
- [x] Migration `20261025103730_phase2_master_data.sql`: `parties` (one file per entity: customer and/or supplier — hotel / transport / agency / other), `party_contacts` (per department), `party_categories` with per-category code prefix + counter, `accommodations` + `accommodation_room_types` (contracted / on-request, optional link to the hotel's own supplier account), `cash_accounts` (cashbox / bank / wallet / card terminal), reference tables (`currencies`, `destinations`, `room_types`, `vehicle_types`, `payment_methods`). RLS on all, no DELETE for API roles, trigger-owned codes/actors, audit with before/after.
- [x] Migration `20261025104857_phase2_cash_account_currency_lock.sql`: cash-account currency immutable after creation.
- [x] New permissions: `hotels.manage`, `cash_accounts.view`, `cash_accounts.manage`; view grants for general manager, operations, finance, viewer (see docs/phase2-results.md).
- [x] Rollback-only DB acceptance `supabase/tests/phase2_master_data.sql`: 35/35 passed live on 2026-10-25 (+ currency lock check passed separately).
- [x] Screens: `/parties`, `/accommodations`, `/cash-accounts`, `/reference-data`; sidebar entries by permission. Unit tests `src/test/master-data.test.ts`, routing test extended.
- [ ] Type check, lint, unit tests and production build. Blocker: npm registry unreachable from the agent environment; verify through the Lovable build/preview or after `registry.npmjs.org` is allowed.
- [ ] Owner walkthrough on the live app: create a category, a customer, a supplier hotel, a hotel linked to it, a cash account; confirm duplicate warning and Arabic messages.

# Phase 3 — Pricing, pricing requests & reservations

- [x] Owner defaults recorded (2026-10-25, changeable): selling below the approved rate or below cost needs `discounts.approve` + written reason; contracting may send several options; priced options are saved as rates (customer-specific when the request has a customer) and reused until their period ends; on-request hotels can become contracted; no fixed response SLA (requester sets "needed by", overdue is flagged); costs visible only with `supplier_costs.view` (purchasing, finance, GM, admin).
- [x] `20261025124659_phase3a_rates_pricing_requests.sql`: `stay_rates` (cost/sell, DBL base + TBL/SGL/child rules from the Excel, explicit overrides, no overlapping active periods), `transfer_rates`, `pricing_requests` + options, `quote_stay` / `quote_transfer`.
- [x] `20261025125949/130054/130258_phase3b_reservations_*.sql`: reservations with stays (room lines), transfers, extras, guests, event history; costs in separate RLS tables; all writes through `ops_private` functions behind invoker wrappers; status lifecycle draft → pending_confirmation → confirmed → completed / cancelled; line statuses requested/confirmed/completed/cancelled/no_show; cancellation fees (customer) and penalties (supplier) explicit; sell amendments and cost recording with reasons.
- [x] Follow-ups: `20261025130502_phase3_role_grants.sql` (GM cancels, contracting reads reservations), `20261025130628_phase3_fix_quote_issues.sql` (bug found by the acceptance test), `20261025130738_phase3_gm_edit_reservations.sql`.
- [x] `supabase/tests/phase3_reservations.sql`: 31/31 passed live (rolled back), using the Excel figures (sell 37,721.25 / cost 34,627.50 for TBL+child × 3 nights).
- [x] Screens: `/rates`, `/pricing-requests`, `/reservations`, `/reservation?id=`; unit tests `src/test/operations.test.ts`.
- [x] Real toolchain run 2026-10-26 (after network access was enabled): `tsc --noEmit` clean, `vitest` 29/29, `vite build` OK (route tree regenerated by the generator), ESLint clean on Phase 1–3 code after Prettier formatting (legacy quarantined modules still carry old formatting/`any` debt, untouched).
- [x] Removed quarantined legacy `src/routes/_app/reservations.tsx` (it only redirected to /workspace and collided with the new `/reservations`).
- [ ] Not in this phase: payment status, receipts, supplier payments (Phase 4); printable confirmations/vouchers and rooming lists (Phase 6); cross-period stays are split into two lines by design.

# Phase 4 — Receipts, payments, allocations & balances

- [x] Owner defaults recorded (2026-10-26, changeable):
  - reservations owe money once submitted;
  - refunds come only from unallocated credit;
  - reversals need GM/owner approval within limit;
  - no account goes below zero (opening balance first);
  - finance reads reservations; operations sees payment status.
- [x] Migrations:
  - `20261025235936_phase4a_finance_tables.sql` (documents, movements, allocations, guards, helpers),
  - `20261026000321/000418_phase4b*_finance_posting.sql` (posting, allocation, refunds, direct payments, transfers, opening balances, reversals, wrappers),
  - `20261026000839/000954_phase4c*_finance_reports.sql` (reservation summary, balances, statements, account movements, search, reconciliation, role grants),
  - `20261026001417_phase4d_movement_clock.sql`,
  - `20261026001739_phase4e_finance_reads_reservations.sql`,
  - `20261026001947_phase4f_round_line_totals.sql`,
  - `20261026002135_phase4g_allocation_uses_shared_credit.sql`.
- [x] `supabase/tests/phase4_finance.sql` 44/44 passed live (rolled back).
- [x] `supabase/tests/phase4_concurrency.md`: parallel-session run. It found and fixed a double-use bug; the re-run passed. The fixture was removed and counters were reset.
- [x] Screens: `/vouchers`, `/cash-balances`, `/balances`, and a payments card on the reservation page; unit tests in `src/test/finance.test.ts`.
- [x] Toolchain: tsc clean, vitest 32/32, vite build OK.
- [x] Owner request 2026-10-26 done before Phase 5 — see the hotel section below.

# Hotel rate calendar, allotment & search (before Phase 5)

- [x] Owner decisions (2026-10-26): weekend nights per hotel (default Thu+Fri); manual price per room type × meal plan (Excel rules only as a fill helper); allotment tracked; overbooking only with GM approval (`reservations.approve`) and logged.
- [x] Migrations `hotels_a` (governorates + 27 seeded, 28 destinations linked, `weekend_days`, seasons → `stay_rate_rooms` / `stay_rate_dates`, `room_allotments`), `hotels_b1` (nightly pricing, availability, allotment locking, calendar), `hotels_b2` (quote + add stay night by night), `hotels_b3` (amend/cost per night, `pricing_request_add_offer`, `search_hotel_offers`).
- [x] Tests: `hotels_rates.sql` 26/26, `hotels_ui_paths.sql` 11/11, Phase 3 31/31 and Phase 4 44/44 re-run on the new model, last-room parallel race (1 of 6 sessions wins).
- [x] Screens: season editor with room grid and special days, one hotel page `/hotel` (data & rooms / prices / calendar & allotment tabs; `/rates` is transfer-only), `/hotel-search` (governorate/city/date/price, book or add to reservation), governorates in reference data, weekend days on hotels, nightly quote in "add stay", offers with room grids.
- [x] Toolchain: tsc clean, vitest 37/37, vite build OK.
- [ ] Owner walkthrough on the live app: enter one real hotel's seasons and allotment, search, book 2 rooms across a weekend.
- [x] 2026-10-27 owner request: contracting enters cost only (hotel page); finance sets sell + minimum sell price on «تسعير البيع» (`/sell-pricing`); sales sell between minimum and sell price freely, below needs GM. Tests: hotels_ui_paths 19/19, hotels_rates 26/26, phase3 31/31.

# تحسين صفحة التسكين الفعلي

- [x] إعادة تنظيم ملخص الحجز والتقدم والمالية وجدول الغرف على بياناتها الحالية، دون تعديل البيانات أو الصلاحيات.
- [x] فحص العرض المعزول على الكمبيوتر والهاتف والبحث والتصفية واختيار الحالة؛ 39 اختبارًا ناجحًا. لم تُختبر الكتابة على الحجز الحقيقي: لا توجد جلسة متاحة للمشروع الخارجي.

# تحديد المورد لكل دفعة

- [ ] تنفيذ التخصيص الصريح في إنشاء الحجز ومواعيد الدفع والتحصيل، وحمايته في قاعدة البيانات.
- [ ] توصيل القراءة إلى القوائم والمستندات دون تغيير الحسابات القديمة.
- [ ] اختبار التوزيع والمزامنة والتسكين والتحقق من الرحلة بالحساب الحقيقي.
