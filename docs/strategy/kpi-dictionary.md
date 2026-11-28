# Strategy Command Center — KPI Dictionary

**Status:** Phase A definitions. The **policy** of every KPI comes from approved decisions (S1–S10, T1–T5, H1–H4, J1–J5 — see [`decisions.md`](decisions.md)). The **implementation** (function names, SQL lineage) is *planned* and unverified at runtime until Stage B tests pass.
**Verified context (2026-11-24; code audited at `main` @ `76fdf0e`, delivered in PR #121 based on `main` @ `e76b1dc` — see the baseline note in [`technical-notes.md`](technical-notes.md); live DB read-only):** 7 service reservations in 2 bookings, all EGP, all stage `confirmed`, first created 2026-11-22; 3 posted receipts (3 confirmed transfer checks); 0 cancellation settlements; 0 budgets; 0 manual FX rates; 66 automatic FX rates (2026-11-03 → 2026-11-24); 300 `kpi_targets`, all demo; 5 CRM leads, 0 won.
**Re-baselined (2026-11-24, `main` @ `1083636`, re-checked at `619f0a7`; live migrations up to `20261124084447`):** KPI-10, KPI-13, KPI-14, KPI-15 and KPI-23 were checked against the new supplier settlement, the supplier-collection and check-in migrations, and the FX conversion. Live now: 2 periods have an agreed direct collection at the supplier (36,900); 0 manual FX rates; 0 conversion documents. Details and the reconciliation are in [`technical-notes.md` §7](technical-notes.md#7-re-baseline-after-main-1083636-2026-11-24).
**Re-baselined (2026-11-28, `main` @ `615fcf8`; live migrations up to `20261128034737`):** decisions K1–K6 and P1–P8 applied to KPI-01, KPI-05/06, KPI-09–11, KPI-14, KPI-15; `supplier_money_back` and `booking_customer_brief` reviewed (KPI-10, KPI-15, KPI-23). Details in [`technical-notes.md` §8](technical-notes.md#8-re-baseline-after-main-615fcf8-2026-11-28).

There are **24 numbered KPIs**. KPI-03 has two published parts (03a pending supplier confirmation, 03b cancelled value) because H2 requires both.

Label legend used below:

- **[Approved]** — rule stated by the Product Owner.
- **[Current]** — verified existing object (path / function).
- **[Planned]** — proposed implementation, not built.
- **[Assumption]** — implementation choice not explicitly approved; to be confirmed at Stage B review.

---

## 0. Rules shared by every KPI

| Topic | Rule |
| --- | --- |
| Eligibility | [Approved S6] demo data never counts: `parties.is_demo = false` for the customer, `profiles.is_demo = false` for the employee. [Current] `reservations.status <> 'draft'` (same filter as `booking_profit`, `sup_due`). |
| Booking vs service | [Approved] a commercial booking = `coalesce(reservations.group_id, reservations.id)` and is counted once. Services, stays, periods, rooms keep their own counts. [Current] `reservations.group_id` → `booking_groups`. |
| Line values | [Current] `reservation_line_totals.sell_total` / `cost_total` (view, `20261112140222_hotel_addons_discounts.sql`): frozen booked prices; a cancelled line shows its **cancellation fee**, not its original value. Booked prices are never recalculated (AGENTS.md Phase 3). |
| Dates | [Approved S4] commercial = booking creation (`reservations.created_at`); financial = service start (`ops_private.line_sdate`, same day as `ops_private.ledger_targets`); collections = Finance/custodian confirmation (H3, J1). All days in `Africa/Cairo`. |
| Currency | [Approved S5, T2, J4] original amount + currency always kept. EGP value = amount × rate of the measurement date: approved manual rate → automatic rate of the same date → missing. Missing → excluded from the EGP total, listed in `unconverted[]`, quality `partial`. [Current] `ops_private.fx_rate` falls back to older rates and must **not** be used. [Current] `ops_private.fx_today_rate` (check-in conversions) is same-day only but accepts unapproved manual rates — conflict with J4, see technical notes §7.4; not used by strategy. [Planned] `strat_private.fx_on(currency, date)`. |
| Direct supplier collections | [Approved by the Product Owner 2026-11-24, following the owner's rules of 2026-11-22 / 2026-11-24] three states, never mixed: **planned** (agreed that the customer pays the hotel / supplier directly, not recorded — `ops_private.sup_collect_planned`) is owed neither to us nor to the supplier and is never a collection; **recorded** (`side = 'direct'` allocation: `hotel_cash` at check-in, or the non-cash `hotel_assign` rest) settles the customer's due and the supplier's cost but is not a collection by us; **confirmed collections** are only money we received (KPI-12). Planned amounts are always shown apart (KPI-13, KPI-14, KPI-15). |
| Cancellation | [Approved T4] cancelled lines are outside sales, revenue and gross profit; approved fees only in KPI-07; pending fees never. [Current] `ops_private.cancel_state(reservation)` → approved / pending / legacy. |
| Attribution | [Approved, updated 2026-11-28 «للي باع»] sales credit to the seller `coalesce(reservations.sold_by, created_by)` (was `created_by`); follow-up (receivables, execution) to `reservations.owner_id`; department = creator's primary department **on the booking date** (S2). |
| Classification | Every value carries one of: actual-confirmed, expected, planned, reference. |
| Missing data | No data → state `no_data` + `data_since`, never a zero result. No prior-period comparison before the first real data. |
| Refresh | [Planned] live for open periods; closed months read from frozen snapshots (`strat_snapshots`), restated only by an explicit versioned restatement. |
| Security | Classes: **commercial**, **financial** (needs `finance.view` or the GM role), **profit** (needs `supplier_costs.view`). Gates come from roles only; user grants cannot bypass them (T5). Forbidden values are not computed or returned. |
| Openings and additions | [Approved K1, K6] booking-level figures are primary; openings / additions are shown apart (O, A, C, N), with the whole-account total W and W − B. Additions count in realized profit (KPI-05); openings never enter revenue or profit. |
| Pending prices | [Approved K3] only the booked (confirmed) `sell_total` counts in sales, revenue and profit; requested prices are shown apart, details for the `general_manager` role only. |
| Completion labels | [Approved K2] «مكتمل تشغيلياً» / «مكتمل مالياً» / «مكتمل ومسوّى»; never «مكتمل» alone; overlapping, never summed. |
| Business segment | [Approved P4] from the customer's classification (individual / B2B travel company / corporate); Hajj and Umrah from the service type; unclassified shown as such. |
| Money with suppliers | [Current since `20261128032747`] a cancelled deposit's refund due = only what is still unallocated (`ops_private.tr_refund_amount`); «رصيدنا عند الموردين» = `ops_private.supplier_balances_due()` (insurance apart). A refund due is part of that balance and is never added to it. |
| Reconciliation | Each KPI names its authoritative comparison; the Stage B reconciliation report must show difference 0 or an explained difference. |

---

## KPI-01 — Commercial sales · المبيعات التجارية

- **ID:** `commercial_sales` · **Class:** commercial · **Type:** actual
- **Meaning:** value sold, registered when the booking is created, including bookings still waiting for the supplier (H2).
- **Formula:** Σ `sell_total` of non-cancelled lines whose reservation was created in the period, all stages (`awaiting`, `hotel_confirmation`, `confirmed`, `checked_in`).
- **Source:** [Current] `reservation_line_totals`, `reservations`, `hotel_bookings.stage`. [Planned] `strat_private.line_facts`.
- **Date:** booking creation (Cairo).
- **Booking/group:** value at line level; a group is not double-counted because each line belongs to one reservation.
- **Currency:** converted at the creation date's rate.
- **Cancellation:** lines cancelled now are excluded from the current figure; the closed-month snapshot keeps the original figure (C model in the readiness report).
- **Attribution:** creator and creator's department on the creation date.
- **Data quality:** `partial` when any line is unconvertible.
- **Reconciliation:** `ops_private.staff_overview(user, from, to, false).money[].sold` summed over employees (same creation-date basis, `20261121032159_staff_overview_period_demo.sql`).
- **Dependencies:** `fx_on`, `unit_of`, `line_facts`.
- **Pending prices [Approved K3]:** counted at the booked price (`sell_total`), never at a requested price awaiting approval; `requested_pending` is returned apart and only to the General Manager.
- **Segments [Approved P3, P4]:** also returned by business segment, service type and customer company, for allocation and the Executive Leadership charts.
- **Target achievement:** **[Approved]** official sales target KPI.

## KPI-02 — Supplier-confirmed commercial sales · مبيعات مؤكدة من المورد

- **ID:** `supplier_confirmed_sales` · **Class:** commercial · **Type:** actual
- **Formula:** KPI-01 restricted to lines with stage `confirmed` or `checked_in`.
- **Source:** [Current] `hotel_bookings.stage`, `hotel_bookings.hotel_confirmed_at`.
- **Date / currency / attribution:** as KPI-01 (creation date). The confirmation date is shown as context, not as the measurement date.
- **Reconciliation:** KPI-01 = KPI-02 + KPI-03a (identity test).
- **Dependencies:** as KPI-01.

## KPI-03 — Sales status breakdown

### KPI-03a — Pending supplier confirmation · بانتظار تأكيد المورد

- **ID:** `sales_pending_supplier` · **Class:** commercial
- **Formula:** KPI-01 restricted to stages `awaiting` and `hotel_confirmation`.
- **Note:** [Current] `awaiting` also holds price-approval holds (`price_approvals`, AGENTS.md «Selling under the minimum»).

### KPI-03b — Cancelled booking value · قيمة الملغى

- **ID:** `sales_cancelled` · **Class:** commercial
- **Formula:** original (pre-cancellation) sell value of lines created in the period and cancelled now.
- **Source:** [Current] `cancellation_settlements.sell` (rows exist from 2026-11-18). [Assumption] for lines cancelled before 2026-11-18 (no settlement row) the original value is recomputed from the frozen room / line prices with the same formula as `reservation_line_totals` without the cancelled branch.
- **Date:** booking creation; "cancelled from earlier periods" is also reported in the cancellation period.
- **Reconciliation:** closed-month snapshot vs current cohort.

## KPI-04 — Recognized revenue · الإيراد المعترف به

- **ID:** `revenue_recognized` · **Class:** financial · **Type:** actual
- **Formula:** Σ `sell_total` of non-cancelled lines with `line_sdate` in the period and ≤ reporting date.
- **Source:** [Current] `ops_private.line_sdate`, `reservation_line_totals`.
- **Date:** service start (same recognition day as `ops_private.ledger_targets`).
- **Currency:** rate of the service start date.
- **Cancellation:** excluded; approved fees appear only in KPI-07.
- **Attribution:** creator's department on the booking date (for departmental views).
- **Reconciliation:** ledger revenue accounts `rev_*` for the period **excluding** `rev_cancel`. [Current] known difference: the ledger books a cancelled line's fee on the cancel date whatever its approval state; the strategy figure ignores fees.
- **Dependencies:** `fx_on`, `line_facts`.

## KPI-05 — Realized gross profit · مجمل الربح المحقق

- **ID:** `profit_realized` · **Class:** profit · **Type:** actual
- **Formula:** Σ (`sell_total` − `cost_total`) for the KPI-04 lines whose `cost_total IS NOT NULL`; also returns `cost_coverage` (KPI-24).
- **Source:** [Current] `reservation_line_totals`, `ops_private.line_sdate`; same rule as `customer_profile.profit_realized` (`20261122070154_phase1_financial_corrections.sql`).
- **Date:** service start. **Currency:** service-start rate.
- **Cancellation:** fees excluded (T4).
- **Naming:** [Approved T1] "gross", never "net".
- **Missing cost:** line excluded from profit, coverage reported, quality `partial` — never a silently complete figure.
- **Reconciliation:** Σ of `customer_profile.profit_realized` across customers (excluding demo).
- **Additions [Approved K6, Product Owner 2026-11-28]:** the official figure = the booking gross profit above + net additions posted in the period (`party_adjustments` kind `addition`, not cancelled, by `entry_date`, Cairo: customer side added, supplier side subtracted; ledger `4940` / `6960`), with no separate line. Openings (`3200`) are never included. Additions belong to a party, not to a booking or employee: they count at company level only, never in an employee's or department's profit; the drill lists them as their documents. Booking-level detail stays available as «مجمل ربح الحجوزات».
- **Target achievement:** **[Approved]** official profit achievement metric.

## KPI-06 — Expected gross booking profit · مجمل الربح المتوقع

- **ID:** `profit_expected` · **Class:** profit · **Type:** expected
- **Formula:** as KPI-05 for non-cancelled lines whose `line_sdate` is after the reporting date and inside the plan period.
- **Rule:** never part of achievement (T1).
- **Scope [Approved K6]:** booking lines only; additions are realized when posted and are part of KPI-05.
- **Reconciliation:** `customer_profile.profit_expected`; KPI-05 + KPI-06 = gross profit of all costed non-cancelled lines in the plan period.

## KPI-07 — Net approved cancellation impact · صافي أثر الإلغاء المعتمد

- **ID:** `cancel_net_impact` · **Class:** profit · **Type:** actual
- **Formula:** Σ (approved customer fee − approved supplier fee) for settlements with `ops_private.cancel_state = 'approved'`.
- **Source:** [Current] `cancellation_settlements` (`decided_at`, fees), `public.cancellation_decide`.
- **Date:** `cancellation_settlements.decided_at` (Cairo).
- **Pending:** count only, no amount (T4).
- **Reconciliation:** `cancellations_list('done')`.

## KPI-08 — Commercial booking count · عدد الحجوزات التجارية

- **ID:** `bookings_count` (+ `services_count`) · **Class:** commercial
- **Formula:** `count(DISTINCT booking_key)` of bookings with at least one non-cancelled line created in the period; `services_count` counts reservations.
- **Date:** creation of the booking's first service.
- **Attribution:** creator of the first service.
- **Reconciliation:** `staff_overview.bookings.count` (also groups by `coalesce(group_id, id)`).

## KPI-09 — Operationally completed bookings · مكتمل تشغيلياً

- **ID:** `bookings_ops_complete` · **Class:** commercial · **Type:** state (cohort)
- **Rule:** [Approved H1] every non-cancelled service of the booking finished its execution workflow. Derivation in [`technical-notes.md` §1](technical-notes.md#1-h1--completion-state-derivation).
- **Date:** cohort by creation date; state as of the reporting date.
- **Source [Approved K5]:** actual events only (`stage = 'checked_in'`, `checked_out_at`, `return_in_at`); planned period ends are not used. The manifest's «المكتملة» (period end) may differ; the difference is listed, not reconciled away.
- **Reconciliation:** the four H1 combinations sum to KPI-08.

## KPI-10 — Financially settled bookings · مكتمل مالياً

- **ID:** `bookings_fin_settled` · **Class:** financial · **Type:** state
- **Rule:** [Approved H1] receivables, payables, refunds and authorized adjustments settled — see technical notes §1. Cashbox money pending custodian confirmation is **not** settled (J1).
- **Why existing "paid" figures cannot be used [Current]:** `fin_private.cust_paid` (and therefore `ops_private.hb_money` and `ops_private.customer_open_dues`) sums every active customer/direct allocation, so it counts **both** pending transfers and pending cashbox collections as paid. `fin_private.transfer_state` flags only pending transfers (`kind = 'transfer'`); a pending cashbox check returns NULL.
- **Customer-side settlement [Planned]:** a dedicated strategy function, `strat_private.confirmed_paid(reservation, currency)`, sums active `side IN ('customer','direct')` allocations of **posted, non-reversed** documents and excludes every allocation whose document has a `fin_transfer_checks` row with `status IN ('pending','rejected')` **of any kind** (`transfer` or `cashbox`). It reads `fin_transfer_checks` directly and does **not** call `cust_paid`, `hb_money`, `customer_open_dues` or `transfer_state`. Settled requires `fin_private.cust_due − confirmed_paid = 0` for every currency of the booking, and no pending check (transfer or cashbox) on any of its receipts. Existing functions stay unchanged.
- **Supplier-side settlement [Current, re-verified at `1083636`]:** for every supplier and currency, `ops_private.group_settle_core(booking_key, supplier, currency)` (behind `group_supplier_settlement` since migration `20261124090000`) must return status `ok`, `supplier_payable = 0`, `our_credit = 0` and `direct_collection_planned = 0`. The last condition matters because the payable now subtracts the agreed direct collection before the hotel has collected it; until it is recorded at check-in the booking is not settled (the customer side is not settled either, since the planned part is not paid). It excludes pending transfers only. Cashbox checks are created for money coming **in**, so they are not expected on supplier-side documents (live: 0); Stage B must prove it with a test rather than assume it.
- **Supplier money back [Current since `20261128032747`; follows H1 «refunds settled»]:** a booking with a supplier deposit refund due (`ops_private.tr_refund_due` true for any of its reservations) is not financially settled. The amount due is `tr_refund_amount` (the unallocated part only), never the whole deposit.
- **Money that counts as paid on the customer side [Current]:** allocations with side `direct` — the hotel collection recorded at check-in (`hotel_cash`) and the non-cash agreement when the hotel collected less than agreed (`hotel_assign`, migration `20261124120000`) — and a conversion receipt allocated to the booking (`fx_convert`, migration `20261124170000`). All are posted documents with no check row, so `confirmed_paid` includes them.
- **Dependencies:** [Current] `ops_private.group_settle_core` / `group_supplier_settlement` (J2), `fin_private.cust_due`, `fin_allocations`, `fin_documents`, `fin_transfer_checks`, `ops_private.cancel_state`, `transfer_requests`. [Planned] `strat_private.confirmed_paid`, `strat_private.booking_completion`.
- **Testing requirements (Stage B, rollback-only):**
  1. Booking fully paid by a receipt with a **pending cashbox** check → KPI-10 false; `customer_open_dues` still shows 0 owed (documented discrepancy, unchanged).
  2. Same receipt after `cashbox_confirm(doc, true, …)` → KPI-10 true (if everything else is settled).
  3. `cashbox_confirm(doc, false, …)` → the reversal releases the allocation; KPI-10 false and the amount is owed again.
  4. Pending **transfer** check → KPI-10 false; confirmed → true.
  5. Receipt with no check row (posted cash into a cashbox at booking time) → counted as paid.
  6. Catalog/data check: no `fin_transfer_checks.kind = 'cashbox'` row points to a supplier-side document (`supplier_payment`, `direct_payment`); if one exists, the supplier side gets the same exclusion.
  7. Before = after: row count and hash of `fin_documents`, `fin_allocations`, `fin_cash_movements`, `ledger_lines` unchanged.
  8. Booking with an agreed direct collection (`reservation_payment_plans.hotel_amount > 0`, not recorded) whose payable is 0 → KPI-10 false; after `hotel_booking_check_in_collect` records it → true (if everything else is settled); recorded less than agreed (`hotel_assign`) → true when the rest is settled.
  9. Cancelled period with deposit D, kept fee F, part O spent on another booking → refund due = D − F − O; KPI-10 false; after `tr_refund_receive_fx` → refund document = D − F − O, fee and other allocations unchanged, `supplier_advance` back to its prior value, KPI-10 true if everything else is settled.

## KPI-11 — Completed and settled bookings (H1) · مكتمل ومسوّى

- **ID:** `bookings_completed` · **Class:** commercial
- **Formula:** KPI-09 **and** KPI-10.
- **Rule:** not an accounting trigger (H1); `reservations.status` is not read or written.
- **Reconciliation:** KPI-11 ≤ min(KPI-09, KPI-10).

## KPI-12 — Customer confirmed collections · التحصيل المؤكد من العملاء

- **ID:** `collections_confirmed` · **Class:** financial · **Type:** actual
- **Formula:** Σ active customer-side allocations (`fin_allocations.side = 'customer'`) of posted `receipt` documents, counted on the confirmation day:
  - with a `fin_transfer_checks` row of kind `transfer` → only when `status = 'confirmed'`, dated `reviewed_at` (H3);
  - with a row of kind `cashbox` → only when `status = 'confirmed'`, dated `reviewed_at` (J1);
  - with no check row → dated `posted_at` [Assumption: posting is the confirmation for money that needs no check — to be confirmed at Stage B].
- **Excluded:** planned direct supplier collections (never counted, at any date); direct payments to suppliers (`side = 'direct'`, including `hotel_cash` and the non-cash `hotel_assign` agreement), netting, GM discounts (`gm_discount` method), internal `NET-*` accounts, rejected or reversed documents.
- **Open item (Stage B review):** currency conversions (`fx_convert`) post their receipt into a `NET-*` account, so as written they are never counted; proposal in [technical notes §7.5](technical-notes.md#75-open-item-for-stage-b-review-not-a-conflict).
- **Pending:** shown separately (`pending_transfer`, `pending_cashbox`).
- **Source:** [Current] `fin_documents` (`doc_date`, `created_at`, `posted_at`), `fin_transfer_checks` (`kind`, `status`, `reviewed_at`, `reviewed_by`), `fin_allocations`.
- **Attribution:** creator of the paid booking.
- **Reconciliation:** confirmed paid per customer from `customer_profile`; [Current] **known discrepancy** — balances count pending cashbox checks as paid (`fin_private.transfer_state` ignores kind `cashbox`), see technical notes §2.

## KPI-13 — Collection rate · نسبة التحصيل

- **ID:** `collection_rate` · **Class:** financial · **Type:** ratio
- **Numerator:** confirmed collections (KPI-12 rules, any confirmation date up to the reporting date) on bookings of the cohort.
- **Denominator:** what the customer owes **us** on the same bookings: `fin_private.cust_due` − what he pays the supplier directly (recorded `side = 'direct'` allocations + the agreed part not recorded yet, `ops_private.sup_collect_planned`). [Adapted 2026-11-24 to the owner's rule that the agreed direct collection is not owed to us; the numerator already excludes it, so leaving it in the denominator would understate the rate.] The direct part is shown beside the rate.
- **Date:** cohort by creation date.
- **Aggregation:** Σ numerators ÷ Σ denominators (S7); denominator 0 → `undefined`.

## KPI-14 — Customer receivables · مستحقات العملاء

- **ID:** `customer_receivables` · **Class:** financial · **Type:** snapshot
- **Formula [Planned, adapted 2026-11-24]:** Σ over open bookings of `max(fin_private.cust_due − strat_private.confirmed_paid − ops_private.sup_collect_planned, 0)` (same confirmation rule as KPI-10: pending transfers **and** pending cashbox collections are not paid). Returned apart: pending transfers, pending cashbox, and «يُسدَّد لدى مقدم الخدمة» = the agreed direct collection not recorded yet.
- **Whole account [Approved K1]:** per customer and currency, also return O, A, C, N (`fin_private.adj_open`), F (`fin_private.confirmed_credit`) and W = KPI-14 + N − F, with W − KPI-14. KPI-14 itself is unchanged. Live 2026-11-28: one opening of 427,000 EGP, N = 427,000, F = 0. `booking_customer_brief` (migration `20261128090000`) shows `opening_debt` = `adj_total` (additions included, cover not subtracted) and `paid` = `cust_paid` (pending money included): display references only, never the KPI source.
- **Why the planned direct collection is subtracted [Current]:** the owner's rules of 2026-11-22 (statements: a planned part is not owed to us) and 2026-11-24 (one number with the supplier: it is not our liability either). `sup_collect_planned` = the plan's `hotel_amount` while not recorded (`hotel_document_id IS NULL`), the booking not cancelled, capped at what is still owed (that cap uses `cust_paid`). Once check-in records it, it becomes a `direct` allocation and is part of `confirmed_paid`.
- **Existing figures [Current]:** `ops_private.customer_open_dues` uses `hb_money` → `fin_private.cust_paid`, so it treats pending transfers and pending cashbox money as paid, and it does **not** subtract the planned direct collection; `customer_profile.owes` (Phase 1 corrections) excludes pending transfers via `fin_private.cust_pending` but still treats pending cashbox money as paid; `group_settle_core.customer_remaining` = `cust_due − cust_paid` per booking. None is used as the KPI source; they are reconciliation references, and the differences are the listed pending and planned amounts.
- **Live reconciliation (2026-11-24):** due 1,496,300 − confirmed paid 950,000 − planned at supplier 36,900 = **509,400** (technical notes §7.3).
- **Test (Stage B):** a booking with an agreed direct collection of X not recorded → KPI-14 lower by X and X listed apart; after check-in records Y ≤ X → the `direct` allocation is paid, and the rest assigned as `hotel_assign` is paid too.
- **Attribution:** `owner_id` (follow-up).

## KPI-15 — Supplier payables · مستحقات الموردين

- **ID:** `supplier_payables` · **Class:** profit (cost data) · **Type:** snapshot
- **Formula [re-verified at `1083636`]:** Σ `supplier_payable` from `ops_private.group_settle_core(booking_key, supplier, currency)` over every (commercial booking, supplier, currency) with status `ok`. The number follows the owner's rule of 2026-11-24 ("one number everywhere"): cost − our confirmed payments − confirmed direct collections − confirmed offsets − the agreed direct collection not recorded yet, floored at 0. There is no separate "expected remaining" any more (the old `supplier_remaining_expected` key equals `supplier_payable`).
- **Shown apart, never added:** `our_credit` (we paid above a booking's cost; recorded money only), `direct_collection_planned`, `requests_open`, the bookings with status `incomplete_cost` or `mixed_customers`, and — per supplier and currency [Current since `20261128032747`, Approved K1] — free balance F = `sup_pools.balance − adj_covered(supplier)` (insurance excluded, listed separately), of which deposit refunds due (`tr_refund_amount`); N = `adj_open(supplier)`; whole account W = KPI-15 + N − F. A refund due is part of F and is never added to F or to KPI-15. Supplier payments whose transfer is still pending appear in `sup_pools.balance` but are not offset; they are listed apart.
- **Scope [Current]:** periods sent to the supplier (`stage <> 'awaiting'`), not draft, cancelled only when the cancellation was settled (`cancel_state = 'approved'`, its supplier fee counted). Pending or rejected transfers are not counted as paid.
- **Source:** [Current] `ops_private.group_settle_core` (migration `20261124090000`, live `20261124070206`; called through `group_supplier_settlement` / `supplier_group_settlements` / `supplier_group_payables_core`). Strategy calls the core per booking key, with its own permission gate (profit class), and never through a page RPC.
- **Reconciliation:** Σ KPI-15 = Σ `supplier_payable` of `public.supplier_group_payables()` (the «مستحقات الدفع» list on the same number). The legacy per-period `public.supplier_payables()` may differ by the planned collection above a period's own cost, which the booking-level number nets against the other periods — list that difference by period. Live 2026-11-24: **1,337,800** (per-period legacy formula 1,343,700; difference 5,900, technical notes §7.3).
- **Missing cost:** settlement returns `incomplete_cost` → listed, not summed.
- **Test (Stage B):** agreed direct collection X on a period with cost C → payable C − X, `our_credit` 0; recorded less than X (`hotel_assign` for the rest) → payable unchanged; recorded more than C → payable 0 for that booking; the excess follows `pay_hotel_part` (the supplier's other open dues, then «رصيدنا عنده») and is never a negative payable.

## KPI-16 — New active acquired customers · العملاء المكتسبون

- **ID:** `new_active_customers` · **Class:** commercial
- **Formula:** distinct customers whose first non-cancelled booking was created in the period.
- **Attribution:** creator of that first booking.
- **Rule:** if the first booking is later cancelled, the customer's first booking becomes the next non-cancelled one; the closed snapshot keeps the original credit.
- **Separate indicators:** registered customers (`parties.created_at`), CRM conversions (KPI-17).

## KPI-17 — CRM conversions · تحويلات CRM

- **ID:** `crm_conversions` · **Class:** commercial
- **Formula:** leads reaching stage `won` in the period (`crm_activities` kind `convert`), attributed to `crm_leads.owner_id`.
- **Source:** [Current] `crm_leads`, `crm_activities`, `crm_report(from, to)`.

## KPI-18 — Employee sales performance · أداء مبيعات الموظف

- **ID:** `employee_sales` · **Class:** per component KPI
- **Formula:** KPI-01, KPI-05, KPI-08, KPI-16 scoped to one creator.
- **Reconciliation:** `staff_overview` (after its H1 correction, Stage B).
- **Rule:** the GM's own bookings appear in the GM's report but stay out of sales-staff comparison (AGENTS.md, employee report phase 1).

## KPI-19 — Department performance · أداء الإدارة

- **ID:** `department_performance`
- **Formula:** the same KPIs scoped to the creator's primary department on the booking date and its sub-departments.
- **Reconciliation:** Σ departments + "unassigned" = company.
- **Dependency:** [Planned] `org_units`, `org_unit_members` (S2). Until departments exist: state `no_data`.

## KPI-20 — Operational execution rate · نسبة التنفيذ التشغيلي

- **ID:** `ops_execution_rate` · **Class:** commercial · **Type:** ratio
- **Numerator:** services executed (technical notes §1) whose start date is in the period and ≤ reporting date.
- **Denominator:** all non-cancelled services whose start date is in the period and ≤ reporting date.
- **Attribution:** `owner_id`.
- **Reconciliation:** manifest (`booking_manifest`) for the same dates.

## KPI-21 — Budget versus actual · الموازنة مقابل الفعلي

- **ID:** `budget_vs_actual` · **Class:** financial
- **Formula:** [Current] `public.budget_get(year)` unchanged (ledger actuals per account). No new formula.
- **State:** no budget → `no_plan` (live: 0 budgets).

## KPI-22 — Overall weighted strategic achievement · الإنجاز الاستراتيجي

- **ID:** `strategic_achievement`
- **Formula:** Σ(weight × min(objective achievement, 100%)) ÷ Σ(weights of measured objectives).
- **Coverage:** Σ measured weights ÷ Σ all approved weights. **[Approved J3] below 70% → status «قياس غير كافٍ», no on-track/at-risk/behind label.**
- **Status at ≥ 70% coverage [Approved T3]:** ≥ 95% «على المسار»; 80% to < 95% «مهدد»; < 80% «متأخر», against the cumulative target at the reporting date.
- **Excluded from both numerator and denominator:** objectives `not_due`, `undefined`, `no_data`, `forbidden` (listed with weight and reason). Overachievement listed separately.
- **Details:** technical notes §5.

## KPI-23 — Confirmed cash position · السيولة المؤكدة

- **ID:** `cash_position` · **Class:** financial · **Type:** snapshot (reporting date), per account, per currency + EGP total at the reporting date's rate. Scope: active cashboxes and banks, excluding internal `NET-*` accounts.
- **Three figures that must never be shown as one:**

| Figure | Definition | Source |
| --- | --- | --- |
| Accounting balance (رصيد دفتري) | every recorded cash movement | [Current] `fin_private.account_balance_all(account)` |
| Operational balance (as shown today) | accounting balance minus pending **transfers** | [Current] `fin_private.account_balance(account)` — used by `cash_account_summary`, the cash-accounts pages and `company_dashboard`; it filters with `fin_private.mv_pending`, which checks `kind = 'transfer'` only, so **pending cashbox collections are inside it** |
| **Confirmed available liquidity (السيولة المؤكدة) — the KPI** | operational balance minus pending **cashbox** collections | [Planned] computed in the strategy layer |

- **Formula [Planned]:** `confirmed_liquidity(account) = fin_private.account_balance(account) − Σ` movements into that account of posted documents whose `fin_transfer_checks` row has `kind = 'cashbox' AND status = 'pending'`. Pending transfers (`public.fin_cash_pending()`, which covers transfers only) and pending cashbox collections are returned as two separate amounts, never added to the KPI.
- **Rule [Approved J1]:** a pending cashbox collection is not confirmed cash; it is shown as pending until the custodian confirms.
- **Reconciliation identities (Stage B tests):**
  - `account_balance_all = account_balance + pending transfers` (per account);
  - `account_balance = confirmed_liquidity + pending cashbox` (per account);
  - Σ over accounts of `confirmed_liquidity` = the KPI; difference from `cash_account_summary` = pending cashbox, listed by document.
- **Future implementation [Planned]:** a read-only helper, e.g. `strat_private.cashbox_pending(account)`, plus the KPI in `strategy_overview`. `fin_private.account_balance`, `mv_pending`, `cash_pending` / `fin_cash_pending`, ledger holds (account 1140) and bank reconciliation stay **unchanged**; the existing cash pages keep showing the operational balance. Whether those pages should later show confirmed liquidity is a separate decision, not part of this KPI.
- **Re-verified at `1083636` [Current]:** `account_balance`, `account_balance_all`, `mv_pending` and `fin_cash_pending` are unchanged. The new check-in money creates no cash movement in real accounts: the agreed hotel collection and `hotel_assign` are non-cash `direct_payment`s, and currency conversions move only the internal `NET-<currency>` accounts (excluded from the KPI's scope).
- **Supplier refunds [verified 2026-11-28]:** a `supplier_refund` moves cash into a real account and is part of liquidity; it is not a customer collection (KPI-12 counts `receipt` documents only).
- **Testing requirements:** pending cashbox receipt → KPI lower by exactly its amount, `cash_account_summary` unchanged; after `cashbox_confirm(true)` → equal; after `cashbox_confirm(false)` → the reversal movement brings both back to the pre-receipt value; ledger and movement rows unchanged by any strategy call.

## KPI-24 — Cost coverage · تغطية التكلفة

- **ID:** `cost_coverage` · **Class:** profit · **Type:** quality
- **Formula:** sell of lines with `cost_total IS NOT NULL` ÷ sell of all lines in scope.
- **Use:** attached to KPI-05 and KPI-06. Live today: 100% (0 non-cancelled lines without cost).

---

## Known implementation dependencies (all [Planned])

| Dependency | Needed by |
| --- | --- |
| `strat_private.fx_on` | every money KPI |
| `strat_private.line_facts` / `booking_facts` | KPI-01 → KPI-20 |
| `strat_private.booking_completion` | KPI-09 → KPI-11 |
| `org_units`, `org_unit_members`, `strat_private.unit_of` | KPI-19 and every department scope |
| `strat_metrics` (versioned definitions) | explanations, KPI-22 |
| `strat_plans`, `strat_objectives`, `strat_targets` | targets and KPI-22 |
| `strat_snapshots` | closed-month figures |
| Reduced migration baseline of the early 2026-11-24 live migrations (J2; the `ops_private` settlement functions already have migration `20261124090000`) | KPI-10, KPI-15 |
| FX approval workflow (J4) — recommended as the first financial migration of Stage B (technical notes §7.4) | approved manual rates; check-in conversions |
