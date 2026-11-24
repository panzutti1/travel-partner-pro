# Strategy Command Center — Official Decision Register

**Status:** all 24 decisions below are **APPROVED** by the Product Owner (S1–S10, T1–T5, H1–H4 on 2026-11-24; J1–J5 in the Phase A approval of 2026-11-24).
**Phase:** A — documentation only. Nothing in this file is implemented yet unless a line says *Current behaviour*.
**Ownership:** ChatGPT proposes every page's visual design → the Product Owner approves it → Claude implements it. The Product Owner approves every stage before it starts.

Conventions used in every entry:

- **Current behaviour** = verified on 2026-11-24 against `main` at `76fdf0e` (the technical-audit baseline) and the live Supabase project (read-only queries). File paths and function names are given. This document is delivered in PR #121, based on the later `main` at `e76b1dc`; the commits in between are listed in [`technical-notes.md`](technical-notes.md) and do not touch SQL or the cited functions. **Re-baselined on 2026-11-24 against `main` @ `1083636`, re-checked at `619f0a7`,** and live migrations up to `20261124084447`: J2 and J4 below are updated; every other *Current behaviour* line was re-checked and still holds ([`technical-notes.md` §7](technical-notes.md#7-re-baseline-after-main-1083636-2026-11-24)).
- **Approved decision vs current behaviour:** a decision here is the policy. Production behaviour that changes later is followed in the KPI definitions when it agrees with the policy; when it does not, the conflict is recorded here and left to the Product Owner — neither the policy nor the production function is changed by strategy work, and no policy is ever overridden silently.
- **Unapproved vs authorized changes (Product Owner, 2026-11-24):** the prohibitions in these decisions («no change», «no CREATE OR REPLACE», «existing functions stay unchanged») forbid **unapproved** changes made by strategy work. They do not forbid system updates the Product Owner authorizes separately; strategy work follows such an update once it is verified, and reports it only if it conflicts with an approved policy.
- **Planned** = not built. Table and function names prefixed `strat_` / `org_` / `fx_rate_request*` are *proposed names*; they do not exist yet.
- **Verification** = the rollback-only SQL test (style of `supabase/tests/*.sql`) or check that must pass before the decision is considered implemented.

Related documents: [`kpi-dictionary.md`](kpi-dictionary.md) (the 24 KPIs), [`workspaces.md`](workspaces.md) (the 8 workspaces), [`technical-notes.md`](technical-notes.md) (H1, H3/J1, H4/J4, J2, J3, migration order).

---

## Summary

| ID | Decision | Status |
| --- | --- | --- |
| S1 | Either General Manager approves a strategy independently | Approved |
| S2 | Departments are real entities with dated membership | Approved |
| S3 | Hybrid planning: manual targets, documented references, scenarios — never fabricated history | Approved |
| S4 | Employee sales by booking creation date; company financials by service start date | Approved |
| S5 | EGP conversion with the approved rate of the measurement date; unconvertible = excluded and shown | Approved |
| S6 | One trusted measurement layer for the Command Center and existing KPI pages; demo targets isolated | Approved |
| S7 | Additive targets fully and exactly allocated; ratios by numerator/denominator | Approved |
| S8 | New active customer = first non-cancelled booking, credited to its creator | Approved |
| S9 | Deterministic engine for official numbers; AI drafts only | Approved |
| S10 | Delegations ≤ 90 days, scoped, revocable; risk-based verification | Approved |
| T1 | Commercial sales, recognized revenue and realized gross profit are separate | Approved |
| T2 | FX precedence: approved manual → automatic same date → missing | Approved |
| T3 | Weighted achievement, each objective capped at 100%, thresholds 95 / 80 | Approved |
| T4 | Cancellation fees outside gross profit; only approved fees in a separate impact | Approved |
| T5 | Granular view permissions enforced on the server | Approved |
| H1 | Completed = operationally complete **and** financially settled | Approved |
| H2 | Bookings awaiting supplier confirmation stay in commercial sales; confirmation shown separately | Approved |
| H3 | Confirmed collection dated by Finance confirmation (Cairo) | Approved |
| H4 | Manual FX rates need approval before any official use | Approved |
| J1 | Cashbox collections count only after custodian confirmation, dated by that confirmation | Approved |
| J2 | Reconcile and document the live `group_supplier_settlement`; no change | Approved |
| J3 | Minimum measurement coverage 70% of objective weights | Approved |
| J4 | Manual FX approval: General Manager only, never the request's creator; approved rates feed ledger and strategy | Approved |
| J5 | Eight official workspaces with final Arabic/English names | Approved |

---

## S1 — General Manager approval authority

- **Policy:** each authorized General Manager may approve a strategy alone. Approval is authenticated, permission-controlled, audited and versioned. Joint approval is not required.
- **Rationale:** two GMs run the company (AGENTS.md «Two general managers since 2026-11-19»); waiting for both would block planning.
- **Current behaviour:** two users hold `general_manager` (live `access_assignments`: 2). `access_private.access_can_approve` already lists both GM UUIDs for unlimited approvals (migration `20261119203339_two_general_managers`). No strategy approval exists.
- **Affected modules:** Strategy Workspace, Decisions Center, permissions.
- **Implementation (planned):** `strat_plan_versions` (approved_by, approved_at, version, content_hash); `strategy_plan_approve(plan, version, lock_version, reason, idempotency_key)` checks the `general_manager` role directly (not a grant, not a delegation); `strat_events` append-only.
- **Verification:** GM A approves alone; `system_administrator` without `general_manager` → 42501; two concurrent approvals → exactly one succeeds, the other is told who approved.
- **Related:** S10, T5, J4.

## S2 — Flexible organizational structure

- **Policy:** the GM creates and manages departments, assigns managers, assigns and transfers employees; each employee has one primary department at any date; history is preserved.
- **Rationale:** departments must not be inferred from roles.
- **Current behaviour:** no department entity. `hr_employees.department` is free text (live: 0 rows). `ops_private.kpi_dept` (migration `20261028002813_kpi_dashboards_a.sql`) takes the first of five roles as the "department"; `hr_manager` and `reservations_manager` map to none.
- **Affected modules:** HR, KPIs, staff report, Organization & Governance.
- **Implementation (planned):** `org_units` (tree), `org_unit_members` and `org_unit_managers` with `valid_from/valid_to` and an exclusion constraint against overlapping primary memberships; `strat_private.unit_of(user, date)`. Attribution uses the department **on the booking date**. `hr_employees.department` is left as is.
- **Verification:** overlapping membership → rejected; transferring an employee does not change past department figures; membership change inside a closed snapshot period → rejected.
- **Related:** S7, T5, KPI-19.

## S3 — Intelligent hybrid strategic planning

- **Policy:** the GM defines the objectives. Assistance may use verified history, documented external history, explicit assumptions and scenarios. External history and assumptions stay separate from operational actuals. Historical performance is never fabricated.
- **Rationale:** the live system has very little history (first real booking 2026-11-22).
- **Current behaviour:** only `budget_get` offers "last year's actual + %". No reference or scenario storage.
- **Affected modules:** Strategy Workspace.
- **Implementation (planned):** `strat_reference_values` (value_kind `historical_external` | `estimate`, source document, entered_by); `strat_scenarios` + `strat_scenario_values`. No measurement function reads them.
- **Verification:** inserting a reference value changes no actual KPI; every value returned carries its kind.
- **Related:** S9, T1.

## S4 — Dual measurement dates

- **Policy:** employee commercial sales by booking creation date; company financial performance by service start date under the existing recognition rules. Official achievement uses realized gross booking profit; expected profit is separate.
- **Rationale:** sales performance and financial recognition answer different questions.
- **Current behaviour:** `reservations.created_at` (creation); `ops_private.line_sdate` (service start, added in `20261122070154_phase1_financial_corrections.sql`) is the same recognition day used by `ops_private.ledger_targets` (`20261103020956_ledger.sql`).
- **Affected modules:** measurement layer, staff report, Executive Leadership.
- **Implementation (planned):** `strat_metrics.date_basis` per KPI; one fact function returns both dates per line.
- **Verification:** a November booking for a December service appears in November commercial sales and December recognized revenue.
- **Related:** T1, KPI-1, KPI-4–6.

## S5 — Currency conversion

- **Policy:** eligible sales and profit convert to EGP with the approved rate applicable to the measurement date, keeping original amount, currency, rate, source and date. Missing rates are not guessed; unconvertible records are excluded from converted totals and shown.
- **Current behaviour:** `ops_private.fx_rate(cur, date)` (`20261103123946_multi_currency.sql`) falls back to the latest earlier rate, then the first known rate — **not compliant** for strategy use. Live `fx_rates`: 66 automatic rows (USD/EUR/SAR, 2026-11-03 → 2026-11-24), 0 manual. All live bookings are EGP.
- **Affected modules:** measurement layer.
- **Implementation (planned):** new `strat_private.fx_on(currency, date)` returning `(rate, source)` or NULL — same date only. `fx_rate` stays unchanged for the ledger.
- **Verification:** a day without a rate → amount in `unconverted[]`, quality `partial`, never converted with yesterday's rate.
- **Related:** T2, H4, J4.

## S6 — Unified KPI measurement layer

- **Policy:** one trusted measurement layer for the Command Center and existing dashboards; existing functionality preserved; the 300 demo KPI targets are kept but fully isolated.
- **Current behaviour:** `company_dashboard` and `kpi_actuals` (`20261028002813`, `20261028002901`) are EGP-only, count unconfirmed transfers as collected (`fin_private.cust_paid`), and use role-as-department. Live `kpi_targets`: 300 rows, all for demo profiles (2026-05 → 2026-10).
- **Affected modules:** KPIs (`/workspace`, `/kpis`), Executive Leadership.
- **Implementation (planned):** measurement functions in Stage B; existing dashboards rewired in Stage F keeping their response keys. Strategy functions never read `kpi_targets`.
- **Verification:** no `strat_private` function references `kpi_targets` (`pg_proc.prosrc` check); demo customer bookings never counted; after Stage F every old response key still exists.
- **Related:** S4, S5, T1.

## S7 — Full target allocation

- **Policy:** additive targets are fully and exactly allocated to responsible units before approval; department and employee allocations reconcile exactly to the parent. Ratios may differ by department; aggregates use weighted numerators and denominators; percentages are never summed.
- **Current behaviour:** none (`kpi_targets` is a flat per-employee monthly table).
- **Implementation (planned):** `strat_targets` (value, or numerator + denominator for ratios; `parent_target_id`); `strategy_allocation_check(plan_version)` blocks approval on any difference ≥ 0.01.
- **Verification:** allocation short by 0.01 → approval rejected; company ratio = Σ numerators ÷ Σ denominators.
- **Related:** S2, T3, J3.

## S8 — New customer acquisition

- **Policy:** an acquired active customer is counted at their first non-cancelled commercial booking, credited to that booking's creator; no double counting across groups or repeats; registered customers and CRM conversions are separate indicators.
- **Current behaviour:** no such KPI. `crm_leads.stage = 'won'` + `party_id` exists (`20261121023036_crm_leads.sql`; live: 5 leads, 0 won).
- **Implementation (planned):** KPI-16 with `count(DISTINCT customer_party_id)` on the booking level.
- **Verification:** a customer with three services in one group counts once.
- **Related:** KPI-16, KPI-17.

## S9 — Hybrid AI-assisted intelligence

- **Policy:** a deterministic engine owns KPI calculations, variances, thresholds, financial definitions, eligibility and permission checks. AI may analyse, explain, propose scenarios, recommendations and draft decisions, but never approves, posts or executes. External AI receives only minimized, aggregated, non-sensitive data after privacy approval. Provider selection deferred.
- **Current behaviour:** no AI integration in the repository.
- **Implementation (planned):** `strat_ai_requests`, `strat_recommendations` (draft | accepted | rejected); an Edge Function holding the provider key; no write grant on plans, targets, decisions or results.
- **Verification:** the AI execution role has no EXECUTE on any write function (catalog check); payload contains no names, phones or per-booking amounts.
- **Related:** S3, S10.

## S10 — Controlled delegation and risk-based verification

- **Policy:** time-limited delegations with specific permissions, scope and financial limits, up to 90 days, auto-expiring, immediately revocable. Final strategy approval always stays with a GM. High-impact actions require risk-based verification, secure re-authentication where appropriate, a reason and audit history.
- **Current behaviour:** none. `reservation_helpers` is booking-only; `access_approval_limits` are permanent.
- **Implementation (planned):** `strat_grants` (source `delegation`, `valid_to ≤ valid_from + 90 days`, action ≠ approve), `strat_verifications` (one-time token, 5 minutes) issued by an Edge Function after password re-check; `strat_private.can()` evaluated on every call.
- **Verification:** 91-day delegation → rejected; revoked → 42501 immediately; approval via delegation → 42501; high-impact decision without a valid token → rejected.
- **Related:** S1, T5, J4.

## T1 — Separate commercial sales, recognized revenue and realized gross profit

- **Policy:** three distinct measures; realized gross profit is never called net profit; expected profit stays a separate forward indicator.
- **Implementation (planned):** KPI-1, KPI-4, KPI-5, KPI-6.
- **Verification:** realized + expected = gross profit of all costed, non-cancelled lines in the plan period; no KPI label contains «صافي».
- **Related:** S4, T4.

## T2 — Exchange rate precedence

- **Policy:** for a measurement date: (1) approved manual rate valid for that date; (2) eligible automatic rate of the same date; (3) missing. Document source, validity and approval status. Never a silent latest rate.
- **Current behaviour:** see S5 and H4.
- **Implementation (planned):** `strat_private.fx_on`; manual approval per H4/J4.
- **Verification:** a pending manual rate is ignored; an approved one wins over the automatic rate of the same date.
- **Related:** S5, H4, J4.

## T3 — Weighted overall strategic achievement

- **Policy:** weighted measure of approved objectives; each objective's contribution capped at 100%; overachievement reported separately. Thresholds on actual vs cumulative target at the reporting date: ≥ 95% «على المسار», 80% to < 95% «مهدد», < 80% «متأخر». Missing, inapplicable or not-yet-measurable objectives never improve the result.
- **Implementation (planned):** see KPI-22 and [`technical-notes.md` §5](technical-notes.md#5-strategic-measurement-coverage-and-the-70-threshold-j3).
- **Verification:** five-case test (measured, not due, undefined, no data, forbidden).
- **Related:** J3, S7.

## T4 — Cancellation fee treatment

- **Policy:** official gross booking profit excludes cancellation fees; the net effect of approved cancellation charges is shown separately; unapproved fees never enter official totals; existing cancellation logic is preserved.
- **Current behaviour:** `ops_private.cancel_state(reservation)` returns approved | pending | legacy; `cancellation_settlements` holds `sell`, `cost`, proposed fees, `decided_at` (live: 0 rows). Note: the ledger (`ops_private.ledger_targets`) books a cancelled line's fee on the cancel date regardless of approval — the strategy layer must filter by `cancel_state`.
- **Implementation (planned):** KPI-3b, KPI-7.
- **Verification:** a pending cancellation adds 0 to `cancel_net_impact`; after `cancellation_decide` it enters on `decided_at`.
- **Related:** T1, H1.

## T5 — Granular viewing permissions

- **Policy:** role permissions + explicit user permissions + department scope + KPI-level permissions, enforced in server-side data access, never by UI hiding alone; no sensitive data through unrestricted RPCs.
- **Current behaviour:** `access_permissions` (role → permission), `public.access_can`, `access_approval_limits`.
- **Implementation (planned):** rows added to `access_permissions` (`strategy.*`); `strat_grants`; `strat_private.can(action, target, scope)` inside every RPC; mandatory role-only gates (`supplier_costs.view` for profit KPIs, `finance.view` or GM for financial KPIs) that no user grant can bypass; forbidden values are not computed and not returned.
- **Verification:** a sales user with a profit grant but without `supplier_costs.view` receives no profit value; drill-down → 42501.
- **Related:** S10, S2.

## H1 — Definition of a completed commercial booking

- **Policy:** **Completed / مكتمل** only when the booking is (a) operationally complete — every applicable non-cancelled service and period finished its execution workflow — **and** (b) financially settled — receivables, payables, refunds and authorized adjustments settled. Both underlying states stay visible; four combinations are possible. Completion is **not** the trigger for recognized revenue or realized gross profit. Grouped bookings are evaluated at the parent level without double counting. Historical records are not changed or forced into completed status.
- **Current behaviour — conflict:** `ops_private.staff_overview` (migration `20261123060000_staff_overview_completed_figures.sql`) counts "completed" from `reservations.status = 'completed'`. That status is set only by `ops_private.reservation_set_status(_, 'complete', _)` (`20261025130258_phase3b_reservations_workflow.sql`), called only from the legacy `/reservation` page (`src/features/operations/api.ts`). Live: 0 of 7 reservations completed.
- **Implementation (planned):** derived, not stored — see [`technical-notes.md` §1](technical-notes.md#1-h1--completion-state-derivation); `staff_overview` changed in Stage B to read it, same response keys.
- **Verification:** the four combinations; a three-service group counts once; `reservations.status` untouched.
- **Related:** KPI-9–11, J2, T1.

## H2 — Commercially registered sales before supplier confirmation

- **Policy:** reservations awaiting hotel/supplier confirmation remain in registered/open commercial sales; supplier confirmation is exposed separately (registered sales, supplier-confirmed bookings and sales, pending supplier confirmation, cancelled); no double counting across stage transitions; dual dates preserved.
- **Current behaviour:** `hotel_bookings.stage` ∈ awaiting, hotel_confirmation, confirmed, checked_in, cancelled (live check constraint); `hotel_confirmed_at` records confirmation. Since 2026-11-12 every booking is sent to the supplier at creation (AGENTS.md «Booking sheet and booking page»).
- **Implementation (planned):** KPI-1, KPI-2, KPI-3a.
- **Verification:** KPI-1 = KPI-2 + KPI-3a; supplier confirmation does not change KPI-1.
- **Related:** S4.

## H3 — Official confirmed collection measurement date

- **Policy:** confirmed collections use the date/time Finance actually confirms the payment (Cairo). Document date, original transfer date, registration date, confirmation timestamp and actor are preserved separately. Pending transfers never count. Original document and ledger dates are not changed. Reconcile with customer balances, supplier settlements and staff collection reporting.
- **Current behaviour:** `fin_transfer_checks.reviewed_at` / `reviewed_by` set by `ops_private.hb_verify_transfer` (called by `transfer_verify` and `cashbox_confirm`); `fin_documents.doc_date`, `created_at`, `posted_at`, `transfer_ref`. Live: 3 receipts, 3 confirmed transfer checks.
- **Implementation (planned):** KPI-12; see [`technical-notes.md` §2](technical-notes.md#2-h3--j1--collection-dates-and-cashbox-confirmation).
- **Verification:** pending transfer → 0; confirmed three days later → counted on the confirmation day; `fin_documents` and ledger rows unchanged (count + hash before = after).
- **Related:** J1.

## H4 — Manual FX rate approval workflow

- **Policy:** a manual rate is not eligible for official financial or strategic conversion until approved. Draft/pending → approved or rejected by an authorized approver. An approved rate records currencies, rate, applicable date/window, creator, created at, approver, approved at, status and change history. Only approved manual rates take precedence. Revisions are versioned. Overlapping approved rates are prevented. Policy for snapshots: approval affects open periods immediately; closed periods are restated only by an explicit, versioned snapshot restatement; posted transactions are never rewritten.
- **Current behaviour — conflict:** `ops_private.fx_rate_set` (`20261103123946_multi_currency.sql`) writes the manual rate directly into `fx_rates` with `ON CONFLICT (currency, rate_date) DO UPDATE` — it is used by the ledger at once and overwrites the automatic rate of that day (primary key `(currency, rate_date)`). No status, approver or history. Since migration `20261124170000` the same row is also used by check-in currency conversions — high-priority conflict, see J4.
- **Implementation (planned):** see J4 and [`technical-notes.md` §3](technical-notes.md#3-h4--j4--manual-fx-request-and-approval).
- **Verification:** pending → never in `fx_rates`; approval writes it; overlapping approval → rejected; posted ledger lines unchanged.
- **Related:** J4, T2, S5.

## J1 — Cashbox collection confirmation

- **Policy:** official confirmed collections include cashbox collections only after the authorized custodian confirms receipt, dated by that confirmation (Cairo). Before confirmation they are pending, excluded, and shown separately. Existing balances, ledger entries and documents are not changed; any discrepancy with current balances is documented and reconciled.
- **Current behaviour — documented discrepancy:** `fin_private.transfer_state(doc)` returns `pending` only for `kind = 'transfer'`; a pending `cashbox` check returns NULL, so `fin_private.cust_paid`, `party_balances`, statements and `group_supplier_settlement` (now `group_settle_core`, unchanged on this point at `1083636`) treat pending cashbox money as paid. The KPI will therefore be lower than "paid" on customer balances while a cashbox check is pending.
- **Implementation (planned):** see [`technical-notes.md` §2](technical-notes.md#2-h3--j1--collection-dates-and-cashbox-confirmation).
- **Verification:** pending cashbox check → excluded and listed as pending; `cashbox_confirm(true)` → counted on `reviewed_at`; balances unchanged.
- **Related:** H3.

## J2 — Existing supplier settlement function

- **Policy:** reconcile the live `group_supplier_settlement` with the repository patch, migration records and documentation; document the deployed implementation without changing behaviour. No CREATE OR REPLACE / DROP. Phase A prepares a documentation and migration-baseline proposal only.
- **First finding (2026-11-24, morning):** live and repository bodies were **identical**; the live migration history recorded it; the repository had it only in `supabase/patches/`.
- **Re-verified (2026-11-24, `main` @ `1083636`):** the owner's migration `20261124090000_booking_group_supplier_settlement` (live `20261124070206`) replaced it: `group_supplier_settlement` is now a permission-checked wrapper over the new `ops_private.group_settle_core`, live = repository. The payable became one number: cost − our payments − direct collections − offsets − the agreed direct collection not recorded yet. This is a separately authorized system update, **compatible** with J2 (J2 forbids unapproved changes by strategy work, not authorized releases — see the conventions above) and with H1. The Product Owner approved adapting the strategy documents to it on 2026-11-24, keeping planned direct supplier collections apart from confirmed collections. KPI-10, KPI-13, KPI-14 and KPI-15 follow it.
- **Status:** this entry describes the **latest deployed** implementation — `main` @ `619f0a7`, live migration `20261124070206`, `ops_private.group_supplier_settlement` fingerprint `3411408f…` over `group_settle_core` `2c7b28df…` (re-checked 2026-11-24, after `main` PR #124, which changed only screens). The remaining baseline proposal is reduced to what has no migration file; `docs/group-booking-finance-implementation.md` is still outdated. Details in [`technical-notes.md` §4](technical-notes.md#4-j2--group_supplier_settlement-reconciliation).
- **Related:** H1, KPI-10, KPI-15.

## J3 — Minimum strategic measurement coverage: 70%

- **Policy:** coverage = measurable objective weight ÷ total approved objective weight. Below **70%**: compute achievement for measurable objectives, show coverage, show «قياس غير كافٍ», never show «على المسار» / «مهدد» / «متأخر». At ≥ 70% normal classification applies. T3 rules preserved.
- **Implementation (planned):** see [`technical-notes.md` §5](technical-notes.md#5-strategic-measurement-coverage-and-the-70-threshold-j3).
- **Verification:** coverage 69.99% → «قياس غير كافٍ»; 70% → normal status; coverage from weights, not counts.
- **Related:** T3, KPI-22.

## J4 — Manual foreign exchange approval

- **Policy:** separate approval workflow; **approval authority: General Manager only**; the creator of a request can never approve it, even a GM. After approval the rate is eligible for both accounting/ledger and strategy. Before approval it is never used; an eligible automatic rate of the same date may still be used. Posted entries stay immutable. Complete audit trail. Phase A documents the changes to `fx_rate_set`, the workflow and ledger integration — no change to `fx_rate_set`, `fx_rates` or financial functions now.
- **Scope confirmed (Product Owner, 2026-11-24):** this decision stays fully approved. No unapproved manual rate may be used for accounting **or** for check-in / booking currency conversion.
- **Current behaviour — HIGH-PRIORITY implementation conflict (found 2026-11-24 at `main` @ `1083636`, re-checked at `619f0a7`; open, needs a separately approved fix):** migration `20261124170000_checkin_fx_cover` (live `20261124084447`) added `ops_private.fx_today_rate`, which takes today's rate whatever its source. Because `fx_rate_set` still writes manual rates directly, an **unapproved** manual rate would be used at once to post currency-conversion documents — automatically at check-in through `fx_autocover`, or by `booking_fx_cover` — and posted documents can only be reversed. The same-day rule itself agrees with T2 and is kept. Live impact today: none (0 manual rates, 0 conversion documents). The policy is not relaxed and the function is not edited without approval. Interim control: no manual rate is entered until the fix is applied. Proposed safe order (fix before any other financial migration): [`technical-notes.md` §7.4](technical-notes.md#74-conflict-fx_today_rate-and-j4).
- **Implementation (planned):** see [`technical-notes.md` §3](technical-notes.md#3-h4--j4--manual-fx-request-and-approval).
- **Verification:** GM approving own request → rejected; finance user approving → 42501; other GM approving → rate written to `fx_rates`; a pending request → `fx_today_rate` returns the automatic rate of the day (or NULL), never the pending rate.
- **Related:** H4, T2, S1.

## J5 — Eight official strategy workspaces

- **Policy:** the eight names below are final for this phase; the first workspace is officially «القيادة التنفيذية — Executive Leadership» ("Executive Overview" is not the official name); no workspace merged or removed; Section E boundaries kept.

| # | Arabic | English |
| --- | --- | --- |
| 1 | القيادة التنفيذية | Executive Leadership |
| 2 | الاستراتيجية والخطط | Strategy Workspace |
| 3 | الأهداف والتوزيع | Goals & Allocation |
| 4 | تحليل الأداء | Performance Intelligence |
| 5 | التنفيذ والمخاطر | Execution & Risks |
| 6 | القرارات والتوصيات | Decisions Center |
| 7 | الهيكل والصلاحيات | Organization & Governance |
| 8 | التقارير الاستراتيجية | Strategic Reports |

- **Details:** [`workspaces.md`](workspaces.md).
