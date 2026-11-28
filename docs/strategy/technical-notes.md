# Strategy Command Center — Technical Implementation Notes (Phase A)

**Purpose:** preserve the architecture findings behind the approved decisions so Stage B starts from verified facts.
**Verified on:** 2026-11-24, live Supabase project `xdirzjppdtluoovzhnul`, read-only SQL only.
**Repository baseline:** the technical audit and every code reference in this file were made against `main` @ `76fdf0e`. PR #121 is based on the later `main` @ `e76b1dc`. Between the two, `main` received three commits — `ebd65ec` (menu: three items removed from «موردين وعملاء»), `5ae5da2` (CI runs routing tests only) and the merge `e76b1dc` (PR #118) — changing `src/components/foundation/FoundationShell.tsx`, `src/test/navigation.test.tsx` and `.github/workflows/verify-bookings-ui.yml`. None of them touches SQL, migrations, `supabase/patches/` or any function cited as evidence here; the findings were not re-audited against `e76b1dc` beyond that file-level check.
**Re-baseline (2026-11-24, `main` @ `1083636`, after merge `b9d1f40`):** `main` then added four financial migrations that are **live** (live versions `20261124070206`, `070521`, `081144`, `084447`). Every function cited in these documents was compared again with the latest repository definition and the live definition; supplier settlement, customer-side money, check-in coverage and FX were re-read. Results, the adaptations made and the conflicts found are in [§7](#7-re-baseline-after-main-1083636-2026-11-24). Where an earlier statement in this file is superseded, it says so. Re-checked at `main` @ `619f0a7` (PR #124, screens only): nothing in §7 changed.
**Labels:** *Current* = verified existing behaviour. *Planned* = proposed, not built, not runtime-tested.

---

## 1. H1 — completion-state derivation

### Current

- `hotel_bookings.stage` ∈ `awaiting`, `hotel_confirmation`, `confirmed`, `checked_in`, `cancelled` (live check constraint). There is no "checked out" stage.
- `hotel_bookings.checked_out_at` — actual or automatic departure (noon Cairo on the check-out day; early departure via `hotel_booking_check_out`), `20261107025911_inhouse_module.sql`.
- `hotel_bookings.return_in_at` — return leg executed for round-trip transport/flight, `20261122290000_service_legs.sql`.
- `reservations.status = 'completed'` is set only by `ops_private.reservation_set_status(_id, 'complete', _)` (`20261025130258_phase3b_reservations_workflow.sql`), called only from the legacy `/reservation` page (`src/features/operations/api.ts`). Live: 0 of 7.
- `ops_private.staff_overview` (`20261123060000_staff_overview_completed_figures.sql`) reads `reservations.status = 'completed'` for `bookings.done`, `money_done`, `kinds_done`, `months[].bookings_done/sold_done/profit_done` → these are always 0 in the current flow.

### Planned derivation (computed, never stored)

**Service executed** (per reservation with a `hotel_bookings` row, not cancelled):

| Service | Executed when |
| --- | --- |
| Hotel (contracted or outside) | `stage = 'checked_in'` **and** `checked_out_at IS NOT NULL AND checked_out_at <= now()` |
| Round-trip transport / flight | `stage = 'checked_in'` **and** `return_in_at IS NOT NULL` |
| Any other service | `stage = 'checked_in'` |

[Approved K5] Actual events are the source. The manifest's «قيد التنفيذ» / «المكتملة» and `hb_end_date` use the planned period end and are operational views only; the booking board's «حجز مكتمل» uses `hb_money`; `reservations.status = 'completed'` is legacy. None of them is the H1 source. Differences are listed per booking.

[Assumption] room-level no-show / postponed units (`hotel_room_arrivals`, AGENTS.md «outside hotels and services work room by room») are already reflected in the booking's lines after the GM settlement; no extra rule is added. To be confirmed in Stage B tests.

**Booking (group) financially settled** — for every currency of the booking:

1. Customer: `fin_private.cust_due` − `strat_private.confirmed_paid` = 0, where confirmed excludes pending transfers **and** pending cashbox checks (J1) by reading `fin_transfer_checks` directly — never through `cust_paid`, `hb_money`, `customer_open_dues` or `transfer_state` (see KPI-10); no overpayment awaiting refund (paid > due).
2. Suppliers: for every supplier and currency of the booking, `ops_private.group_settle_core(booking_key, supplier, currency)` (the core behind `group_supplier_settlement` since migration `20261124090000`) returns status `ok`, `supplier_payable = 0`, `our_credit = 0` and `direct_collection_planned = 0` (nothing the customer still has to pay the supplier directly). `incomplete_cost` or `mixed_customers` = not settled. The older keys `supplier_remaining_confirmed` / `our_credit_confirmed` now carry the same numbers and are not read.
3. Cancellations: no line with `ops_private.cancel_state = 'pending'`.
4. No open `transfer_requests` (`pending` / `approved`) linked to the booking's reservations.
5. No supplier deposit refund due (`ops_private.tr_refund_due`) on any reservation of the booking (H1: refunds settled).

**Booking completed** = all non-cancelled services executed **and** financially settled. Fully cancelled bookings are outside the four states. Four states exposed: executed & settled, executed only, settled only, neither.

**Not an accounting trigger:** recognized revenue and realized gross profit keep the service-start rule (`ops_private.line_sdate`).

### Compatibility with `staff_overview` (planned, Stage B, needs approval of the migration)

- Replace only the source of the "completed" figures with `strat_private.booking_completion(booking_key)`.
- Keep every response key and type; add `ops_done` and `fin_settled` as new keys.
- Do not write `reservations.status`; do not touch historical rows.
- Commissions are unaffected: they use `ops_private.commission_targets` (collection + service end), not `staff_overview`.

---

## 2. H3 / J1 — collection dates and cashbox confirmation

### Dates that exist today (Current)

| Field | Meaning |
| --- | --- |
| `fin_documents.doc_date` | financial document date (used by statements and ledger) |
| `fin_documents.created_at` | registration timestamp |
| `fin_documents.posted_at` / `posted_by` | posting |
| `fin_documents.transfer_ref` | bank transfer reference (no separate "original transfer date" column exists) |
| `fin_transfer_checks.reviewed_at` / `reviewed_by` | confirmation by Finance (`kind = 'transfer'`, via `public.transfer_verify`) or by the cashbox custodian / `transfers.verify` (`kind = 'cashbox'`, via `public.cashbox_confirm` → `ops_private.hb_verify_transfer`) |
| `fin_transfer_checks.status` | `pending` / `confirmed` / `rejected` |

[Current] There is no dedicated "original transfer date" field; if the business needs it distinct from `doc_date`, that is a new optional field (Stage B proposal, not approved yet).

### Official rule (Approved H3 + J1)

Confirmed collection counts on the **confirmation day in Cairo**: `reviewed_at` for transfer and cashbox checks; for posted receipts with no check row, `posted_at` [Assumption — see KPI-12]. Pending items are shown separately and never counted. Original document and ledger dates are never changed.

### Discrepancy with current balances (documented, not changed)

`fin_private.transfer_state(doc)` returns `pending` only when `kind = 'transfer'`; a pending cashbox check returns NULL. Consequences today:

- `fin_private.cust_paid`, `fin_private.party_balances`, statements (`statement_entries`, `party_statement_detail`) and `group_supplier_settlement` treat pending cashbox money as paid. Re-checked at `1083636`: `group_settle_core` reports `customer_paid_confirmed = cust_paid − cust_pending`, and `cust_pending` uses `transfer_state`, so the discrepancy is unchanged.
- Since migration `20261124120000` a pending **transfer** no longer blocks check-in (`checkin_coverage`). This changes operations only; it does not make the money confirmed for KPI-10 / KPI-12.
- `fin_private.account_balance` excludes only pending **transfers** (`fin_private.mv_pending`), so pending cashbox cash is in the cash balance.

Therefore, while a cashbox check is pending, KPI-12 < "paid" on the customer's balance, and KPI-10 (settled) can be false while the customer page shows nothing owed. Reconciliation: the KPI explanation lists the pending cashbox amounts that make up the difference. No balance, ledger entry or document is altered by J1.

---

## 3. H4 / J4 — manual FX request and approval

### Current

- `fx_rates(currency, rate_date, rate, source auto|manual, updated_at, updated_by)`, primary key `(currency, rate_date)`, `rate > 0`, `currency <> 'EGP'`.
- `ops_private.fx_rate_set(_currency, _date, _rate)` (permission `fx.manage`: finance, GM, admin) inserts `source = 'manual'` with `ON CONFLICT (currency, rate_date) DO UPDATE` → immediately used by the ledger (`ledger_insert` via `ops_private.fx_rate`) and **overwrites the automatic rate of that day**. No status, approver or history.
- `ops_private.fx_fetch()` (pg_cron + on read) never overwrites a manual row.
- `ops_private.fx_rate(cur, date)` = last rate on/before the date, else the first known rate.
- Live: 66 automatic rows, **0 manual rows** → no posted entry depends on a manual rate today (re-checked at `1083636`: still 0 manual rows, 0 conversion documents).
- **New since migration `20261124170000_checkin_fx_cover` (live `20261124084447`):** `ops_private.fx_today_rate(cur)` = the `fx_rates` row of **today** (Cairo), whatever its `source`, else NULL — never an older rate. It is used by `ops_private.fx_cover` (called automatically at check-in by `fx_autocover`, or by a click through `public.booking_fx_cover`) to convert a customer's money in another currency into the booking's currency with three **posted** documents (receipt, `account_transfer` between the internal `NET-*` accounts, `customer_refund`; method `fx_convert`). The same-date rule agrees with T2 / S5. The missing approval does **not** agree with H4 / J4 — see [§7.4](#74-conflict-fx_today_rate-and-j4).

### Planned workflow (Approved J4; implementation planned)

1. **Request:** `fx_rate_request_submit(currency, valid_from, valid_to, rate, reason, idempotency_key)` → row in `fx_rate_requests` with `status = 'pending'`, `created_by`, `created_at`. Permission: `fx.manage` (unchanged who may *enter*).
2. **Decision:** `fx_rate_request_decide(id, approve, reason)`:
   - caller must hold the `general_manager` role (new permission `fx.approve` granted to `general_manager` only);
   - caller ≠ `created_by` (enforced in the function and by a CHECK `decided_by <> created_by`) — **even a GM cannot approve their own request**;
   - approve → status `approved`, `decided_by/at`; for each day of the window, the current `fx_rates` row (if any) is copied to `fx_rate_history`, then `fx_rates` is upserted with the approved rate and `source = 'manual'`;
   - reject → status `rejected`; nothing written to `fx_rates`.
3. **Revision:** a new request with `supersedes_id`; on approval the previous one becomes `superseded`.
4. **Overlap guard:** exclusion constraint on approved requests per currency over `daterange(valid_from, valid_to, '[]')`.
5. **`fx_rate_set` change (needs migration approval):** it stops writing to `fx_rates` and creates a pending request instead (same signature, returns the request). This is the only change to an existing financial function in this decision. Because `fx_today_rate` reads only `fx_rates`, this change also makes the check-in conversions use approved manual rates only, with no change to `fx_today_rate` or `fx_cover`.

### Ledger integration

- Before approval the ledger keeps using the automatic rate of the same day; `ledger_sync` waits only if the currency has no rate at all (existing behaviour).
- After approval, **new** ledger lines use the approved rate. Posted lines are immutable (`ops_private.ledger_immutable`); nothing is re-posted.
- Strategy conversion uses `strat_private.fx_on` (same date only: approved manual → automatic → missing).
- Snapshots: open periods change immediately; closed periods change only through `strategy_snapshot_restate(month, reason)` creating `snapshot_version + 1`, the original kept.

### Verification (planned)

Pending request never visible in `fx_rates`; GM approving own request → rejected; finance user approving → 42501; the other GM approving → `fx_rates` updated and the replaced automatic row saved in `fx_rate_history`; overlapping approval → rejected; ledger line count/hash for already-posted entries unchanged.

---

## 4. J2 — `group_supplier_settlement` reconciliation

### What is running (re-verified at `main` @ `1083636`)

Fingerprint = MD5 of the function body with `--` comments and all whitespace removed (live `prosrc` vs the repository text). The first audit used a whitespace-only normalization (e.g. `62075255…`); those values are kept only in the history below.

| Object | Live definition | Repository source now | Match |
| --- | --- | --- | --- |
| `ops_private.group_settle_core(uuid, uuid, text)` | new internal core (no permission check; callers decide) — one result per commercial booking × supplier × currency | `supabase/migrations/20261124090000_booking_group_supplier_settlement.sql` (live version `20261124070206`) | **identical** (`2c7b28df…`) |
| `ops_private.group_supplier_settlement(uuid, uuid, text)` | thin wrapper: checks `supplier_costs.view` **and** `suppliers.view`, resolves `coalesce(group_id, id)`, returns `group_settle_core` | same migration | **identical** (`3411408f24aad680c08aa23f88365c89`) |
| `ops_private.supplier_group_settlements(uuid)` | wrapper over `group_settle_core` for every booking of a supplier | same migration | identical (`0b924657…`) |
| `ops_private.supplier_group_payables_core(uuid)` / `public.supplier_group_payables()` | the «مستحقات الدفع» list on the same number | same migration | identical |
| `public.group_supplier_settlement` / `public.supplier_group_settlements` (invoker wrappers) | unchanged | `supabase/patches/*.sql` only | identical (`c02be90c…`, `6407b779…`) |
| `ops_private.booking_group_pay_base(uuid, uuid, jsonb)` | unchanged | `supabase/patches/group_single_receipt.sql` only | identical (`c1b62c86…`) |

Grants now: `ops_private.group_supplier_settlement` and `supplier_group_settlements` — EXECUTE to `authenticated` (and the owner); `group_settle_core` and `supplier_group_payables_core` — owner only; the three `public` wrappers — `authenticated` and `service_role`.

**History:** at the first audit (earlier on 2026-11-24) `ops_private.group_supplier_settlement` was the full body from `supabase/patches/group_supplier_settlement.sql` (live migration `20261124044733`). Migration `20261124090000` (applied live at 07:02 UTC as `20261124070206`) replaced it with the wrapper above; the patch copy of the `ops_private` functions is now **superseded**.

### What the settlement returns now (Current)

Per commercial booking (`coalesce(group_id, id)`) × supplier × currency:

- **Periods counted:** not draft, sent to the supplier (`hotel_bookings.stage <> 'awaiting'`), and not cancelled unless the cancellation was settled (`cancel_state = 'approved'`; its supplier fee is then owed).
- **Recorded money towards the cost** (posted documents, active allocations, pending / rejected transfers excluded via `transfer_state`): `supplier_paid_confirmed` (our transfers and cash; not methods `hotel_cash` / `netting`), `direct_collected_confirmed` (what the guest paid the supplier: side `direct`, or method `hotel_cash`), `offset_confirmed` (method `netting`).
- **Planned:** `direct_collection_planned` (= `customer_pays_hotel`) = Σ `ops_private.sup_collect_planned` of the periods whose paying supplier is this supplier — the agreed part the customer pays the supplier directly, not recorded yet.
- **The one number (owner's rule 2026-11-24):** `supplier_payable = max(cost − paid − direct − offset − planned, 0)`; `our_credit = max(−(cost − paid − direct − offset), 0)` (recorded money only). `request_room = max(payable − open supplier-deposit requests, 0)`. The older keys `supplier_remaining_confirmed`, `supplier_remaining_expected`, `our_credit_confirmed`, `our_credit_expected` carry the same values — there is no «confirmed / expected» split any more.
- **Customer side of the whole booking (all suppliers):** `customer_due`, `customer_paid_confirmed` (= `cust_paid − cust_pending`: excludes pending transfers, **not** pending cashbox — §2), `customer_pending`, `customer_remaining`.
- Status `no_supplier_services` | `mixed_customers` | `incomplete_cost` | `ok`; amounts are null unless `ok`.

### Migration records (live `supabase_migrations.schema_migrations`)

| Version (UTC) | Name |
| --- | --- |
| `20261124044733` | `add_readonly_group_supplier_settlement` |
| `20261124050101` | `add_supplier_group_settlements_batch` |
| `20261124050247` | `activate_grouped_booking_single_receipt` |
| `20261124050335` | `align_supplier_settlement_access_with_profile` |
| `20261124070206` | `booking_group_supplier_settlement` (repo `20261124090000`) |
| `20261124070521` | `arrival_checkin_financial` (repo `20261124120000`) |
| `20261124081144` | `checkin_credit_revalidation` (repo `20261124150000`) |
| `20261124084447` | `checkin_fx_cover` (repo `20261124170000`) |

### Discrepancies

1. The first four live migrations still have **no file in `supabase/migrations/`**. After `20261124090000` this matters only for the objects it did not redefine: the two `public` wrappers, `booking_group_pay_base` and the grants of `20261124050335`.
2. `docs/group-booking-finance-implementation.md` (unchanged on `main`) still says "not deployed; the live Supabase database has NOT been modified" — **outdated**.
3. `AGENTS.md` on `main` titles the section «Arrival check-in and the hotel part» with "migrations `20261124090000` + `20261124120000`, NOT applied until the owner approves", but all four 2026-11-24 check-in migrations are recorded as **applied** live (07:02 → 08:44 UTC) and their function bodies equal the repository files (three functions differ only by stripped comments). That section is `main`'s own instruction and is left unchanged here; the Product Owner should confirm which is intended.
4. Repository file names differ from live version numbers (pre-existing practice, see the table).

### Financial consequences

- **None from a version difference:** every running definition equals a repository source (migration or patch).
- **Behaviour change that affects strategy:** the supplier payable now subtracts the planned direct collection and offsets, at booking level. KPI-10, KPI-14, KPI-15 were adapted (see [§7](#7-re-baseline-after-main-1083636-2026-11-24)).
- Pending cashbox checks still count as confirmed in the settlement (§2). Missing costs return `incomplete_cost` with null amounts.
- `activate_grouped_booking_single_receipt` (`booking_group_pay_base`) is unchanged; KPI-12 reads allocations per reservation and the confirmation per document.

### Baseline proposal (NOT applied — Phase B, needs approval; reduced)

The `ops_private` settlement functions now have a repository migration, so no baseline is needed for them. Remaining proposal: baseline files, named with the live versions `20261124044733`, `20261124050101`, `20261124050247`, `20261124050335`, holding only what no migration file defines — the `public.group_supplier_settlement` and `public.supplier_group_settlements` wrappers, `ops_private.booking_group_pay_base` and the grants — taken from `pg_get_functiondef`, marked as already applied, never re-run, and never overriding the later `20261124090000` definitions. Update the status line of `docs/group-booking-finance-implementation.md`. No CREATE OR REPLACE is executed against the database.

---

## 5. Strategic measurement coverage and the 70% threshold (J3)

**Objective achievement** (planned): weighted average of its KPIs' achievement; KPI achievement = actual ÷ cumulative target (lower-is-better: target ÷ actual; actual 0 → 100%); cumulative target = past months + the current month pro rata by days [Assumption: linear within the month].

**Objective states excluded from the score:** `not_due` (cumulative target 0), `undefined` (ratio denominator 0), `no_data`, `forbidden` (viewer lacks permission), `error`. Each is listed with its weight and reason.

**Formulas:**

- `coverage` = Σ weights of measured objectives ÷ Σ weights of all approved objectives (weights, not counts).
- `achievement` = Σ (weight × min(objective achievement, 100%)) ÷ Σ weights of measured objectives.
- `overachievement` = objectives above 100%, listed separately, never added.

**Status:**

| Coverage | Status shown |
| --- | --- |
| < 70% | «قياس غير كافٍ» — achievement and coverage are shown; «على المسار» / «مهدد» / «متأخر» are **not** shown |
| ≥ 70% | ≥ 95% «على المسار» · 80% to < 95% «مهدد» · < 80% «متأخر» |

Viewer-specific note: when objectives are `forbidden` for a viewer, coverage is computed for that viewer and the response says part of the plan is hidden — the hidden figures cannot be inferred from the difference.

**Test cases (planned):** coverage exactly 70.00% → normal status; 69.99% → «قياس غير كافٍ»; one objective at 180% with weight 10 → contributes 10 × 100%, 180% listed as overachievement; all objectives `not_due` → coverage 0, «قياس غير كافٍ».

---

## 6. Dependencies and planned migration order

Stage order (from the readiness report, approved): **A** → **B** → **E1** (Executive Leadership) → **C** → **D** → **E2** (other workspaces) → **F** (existing dashboards on the measurement layer). Each stage: branch from latest `main`, PR, Product Owner approval of each migration before it is applied, then merge.

Planned Stage B migrations, in order (none created; order proposed 2026-11-24 after the `fx_today_rate` conflict, pending Product Owner approval):

1. **FX-1 — FX approval (J4, high priority):** `fx_rate_requests`, `fx_rate_history`, `fx.approve` for `general_manager` only, change of `fx_rate_set`, guard on manual rows in `fx_rates` — the safe order in §7.4.
2. Reduced baseline of the four early 2026-11-24 live migrations (J2, §4) — files only, not re-run.
3. `strategy.*` rows in `access_permissions`.
4. Organization: `org_units`, `org_unit_members`, `org_unit_managers`.
5. Measurement: `strat_private.fx_on`, `line_facts`, `booking_facts`, `booking_completion`, `measure`, `strat_metrics`.
6. Grants and `strat_private.can`.
7. Snapshots + one pg_cron job.
8. `public.strategy_overview` and explain / drill RPCs.
9. `staff_overview` H1 correction (same response keys).

Existing functions planned to change (each needs explicit approval): `ops_private.fx_rate_set` (Stage B, first — FX-1; plus a new guard trigger on `fx_rates`), `ops_private.staff_overview` (Stage B), `ops_private.company_dashboard` and `ops_private.kpi_actuals` (Stage F). No other existing function, table, balance or document is planned to change.

Testing prerequisites: a session with network access (`bun install`, `tsc --noEmit`, `vitest run`, `vite build`, `VX_SPA=1 vite build`); a Supabase branch or rollback-only tests; `get_advisors` after each migration.

---

## 7. Re-baseline after main 1083636 (2026-11-24)

Done under the Product Owner's instruction of 2026-11-24 (continuous adaptation, see §7.6). Read-only SQL; no function, migration, balance or document was changed.

### 7.1 What was compared

| Check | Result |
| --- | --- |
| Git | `main` @ `1083636`, merged into this branch at `b9d1f40`; re-checked at `main` @ `619f0a7` (PR #124, merged into this branch at `53055bb`): screens and CI only — `PaymentsPanel`, `CheckInGuard`, `Pipeline`, `RowActions`, a workflow path filter — no SQL, no migration, no `AGENTS.md` change; it records the customer's payment at check-in through the existing payment RPCs and separates what he owes us from what he pays the hotel directly, which agrees with KPI-12 / KPI-14 |
| Live migrations after the first audit | `20261124070206`, `070521`, `081144`, `084447` (repo `20261124090000`, `120000`, `150000`, `170000`) — all applied |
| The 34 functions those four files define | live logic = repository for all 34 (31 byte-identical; `ops_private.fx_cover`, `supplier_collect_record`, `supplier_profile` differ only because the live copies have no `--` comments) |
| The 20 functions cited in these documents that have a migration definition | all equal to live. `ops_private.hb_verify_transfer` is rewritten by a dynamic patch inside `20261102103852_payment_terms.sql`, so its live body comes from the repository too |
| Cited functions not redefined by the four new migrations | unchanged: `fin_private.cust_paid`, `cust_due`, `cust_pending`, `transfer_state`, `mv_pending`, `account_balance`, `account_balance_all`; `ops_private.customer_open_dues`, `hb_money`, `line_sdate`, `cancel_state`, `fx_rate`, `fx_rate_set`, `staff_overview`; `public.supplier_payables`, `fin_cash_pending`, `cashbox_confirm`, `gm_inbox` |

### 7.2 Changes that affect strategy work

| # | Change in production | Source | Affects | Treatment |
| --- | --- | --- | --- | --- |
| 1 | Supplier payable = one number per commercial booking: cost − our payments − direct collections − offsets − the agreed direct collection not recorded yet (`group_settle_core`) | `20261124090000` | KPI-10 (supplier side), KPI-15, §1, §4 | **Adapted** — compatible with H1 and J2 |
| 2 | The agreed part the customer pays the supplier directly is not owed to us (statements since 2026-11-22 via `sup_collect_planned`; now also on the supplier side) | `20261122152532` + `20261124090000` | KPI-13, KPI-14 | **Adapted** — compatible (no approved decision defines receivables otherwise) |
| 3 | When the hotel collects less than agreed, the rest becomes a non-cash `direct_payment` (method `hotel_assign`) that lowers both what the customer owes us and what we owe the hotel | `20261124120000` | KPI-10 (counts as paid: side `direct`), KPI-12 (excluded: side `direct`), KPI-23 (no cash movement) | Noted; no formula change |
| 4 | Automatic supplier offset (`supplier_auto_offset`, method `netting`, log `supplier_offset_log`) | `20261124120000` | KPI-15 (`offset_confirmed`), KPI-12 (netting excluded) | Noted; no formula change |
| 5 | Check-in per room with coverage; pending transfers no longer block check-in; credit re-checked at check-in | `20261124120000`, `150000` | H1 operational state (still `checked_in` + departure), KPI-10 / KPI-12 (pending money still not confirmed) | Noted; no formula change |
| 6 | Currency conversion at check-in or on request: posted receipt + `NET-*` transfer + `customer_refund` (method `fx_convert`) | `20261124170000` | KPI-10 (the converted allocation pays the booking), KPI-12 / KPI-13 (open item §7.5), KPI-23 (`NET-*` excluded) | Noted; open item |
| 7 | `fx_today_rate` uses today's manual rate without approval | `20261124170000` | H4 / J4 | **High-priority implementation conflict** — policy kept, separately approved fix first (§7.4) |

### 7.3 Live reconciliation (2026-11-24, EGP)

| Booking | Periods | Supplier cost | Recorded paid to supplier | Planned direct collection | `supplier_payable` | Customer due | Confirmed paid | Planned at supplier | Owed to us |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R26-00771 / 772 / 773 | 3 | 55,000 | 0 | 36,900 | 18,100 | 66,900 | 0 | 36,900 | 30,000 |
| 4-period booking | 4 | 1,319,700 | 0 | 0 | 1,319,700 | 1,429,400 | 950,000 | 0 | 479,400 |
| **Total** | 7 | 1,374,700 | 0 | 36,900 | **1,337,800** | 1,496,300 | 950,000 | 36,900 | **509,400** |

- KPI-15 = 1,337,800. The earlier documented basis (remaining before the planned collection) would give 1,374,700; the difference is exactly the planned 36,900.
- The legacy per-period `public.supplier_payables()` formula gives 1,343,700. The 5,900 difference is planned collection above a period's own cost (R26-00771: 24,000 planned vs 19,000 cost; R26-00772: 12,900 vs 12,000), which the booking-level number nets against R26-00773. This is the owner's "one number" rule, not an error.
- KPI-14 = 1,496,300 − 950,000 − 36,900 = 509,400; 36,900 is shown separately as «يُسدَّد لدى مقدم الخدمة».
- Data checks: 0 manual FX rates, 0 `fx_convert` / `hotel_assign` / `hotel_cash` / `netting` documents, 0 cashbox checks on supplier-side documents, 3 confirmed transfer checks, 0 pending.

### 7.4 Conflict: `fx_today_rate` and J4

**Priority: HIGH — an open implementation conflict that needs a separately approved fix. The policy stays as approved.**

- **Approved (H4, J4, scope confirmed by the Product Owner on 2026-11-24):** no manual rate is used — not for accounting, not for check-in or booking currency conversion, not for strategy — until a General Manager other than its creator approves it. An automatic rate of the same date may still be used.
- **Production (migration `20261124170000`, live `20261124084447`; unchanged at `main` @ `619f0a7`):** `ops_private.fx_today_rate` takes today's `fx_rates` row whatever its source. `ops_private.fx_rate_set` (permission `fx.manage`: finance, GM, admin) still writes a manual rate straight into `fx_rates` and replaces that day's automatic rate. So an unapproved manual rate would be used at once:
  - by `fx_cover`, automatically at check-in through `fx_autocover` or on a click through `booking_fx_cover`, to post three documents (receipt, `NET-*` transfer, `customer_refund`) that can only be reversed, never edited;
  - by the ledger (`ops_private.fx_rate` in `ledger_insert`) — the conflict already recorded under H4.
- **What agrees with the policy:** today's rate only, never an older one — the same as T2 / S5 and stricter than `ops_private.fx_rate`. This part is kept.
- **Live impact today:** none (0 manual rates, 0 conversion documents; re-checked at `619f0a7`).
- **Not done:** the policy is not relaxed and no function is edited. Rejected options: exempting check-in conversions from J4 (a policy change), or editing `fx_today_rate` without the approved workflow.

#### Proposed safe order (fix before any other financial migration; each step needs its own approval)

| Step | What | Type | Gate before the next step |
| --- | --- | --- | --- |
| 0 | **Interim control, now:** finance / GM / admin enter no manual rate (`/exchange-rates`, `fx_rate_set`) until step 3 is done. A daily read-only check: `fx_rates` rows with `source = 'manual'` = 0, and the conversion documents (`fx_convert`) with the source of the rate they used. | Instruction + read-only query | Product Owner confirms the instruction to finance |
| 1 | **Design and tests on a Supabase branch (no production change):** `fx_rate_requests` (pending / approved / rejected / superseded, window, creator, decider), `fx_rate_history`, permission `fx.approve` for `general_manager` only, `fx_rate_request_submit` / `fx_rate_request_decide` (decider ≠ creator, CHECK as well), overlap guard; `fx_rate_set` keeps its signature but creates a request instead of writing `fx_rates`. Defense in depth: a trigger on `fx_rates` refuses a `source = 'manual'` insert or update unless it comes from the approval function. Rollback-only tests listed in step 3. | Migration draft + tests | Product Owner approves the migration text |
| 2 | **Migration FX-1 (first financial migration):** apply step 1. Precondition inside the migration: stop if any `source = 'manual'` row exists without an approved request (today: 0). `fx_today_rate`, `fx_cover`, `fx_autocover` and `fx_rate` are **not** edited: once `fx_rates` can hold only approved manual rates, they comply as they are. | Production migration | Applied by the owner |
| 3 | **Verification (read-only + rollback-only tests):** pending request → `fx_today_rate` returns the automatic rate of the day or NULL, and `fx_autocover` refuses with «مفيش سعر صرف معتمد النهارده»; GM approving own request → refused; finance approving → 42501; the other GM approving → rate written, the replaced automatic row in `fx_rate_history`, conversion uses it; overlapping approval → refused; `fin_documents`, `fin_cash_movements`, `ledger_lines` counts and hashes unchanged by the migration; fingerprints recorded in §7. | Tests | All pass |
| 4 | **Screens (separately designed and approved):** request status on `/exchange-rates`; the GM approval queue (placing it in `gm_inbox` changes the GM Desk → needs approval). Until it exists no manual rate can be approved, so only automatic rates are used — safe, never non-compliant. | UI | Product Owner approves the design |
| 5 | **Then the other financial / strategy migrations** in the §6 order (J2 reduced baseline files, permissions, organization, measurement…). | Stage B | Per migration |

Why this order: steps 0–3 close the only path by which an unapproved rate can reach a posted document, without touching the check-in functions the owner released, and before any new financial migration starts to rely on `fx_rates`.

### 7.5 Open item for Stage B review (not a conflict)

A conversion's receipt is posted into the internal `NET-<currency>` account, and KPI-12 excludes `NET-*` accounts; the source money was confirmed earlier but was not allocated to a booking, so it was never counted either. As written, converted money would never appear in confirmed collections. Proposal [Assumption]: count `fx_convert` allocations as confirmed collections in the booking currency, dated by the conversion's posting (Cairo), and list them as conversions. The source receipt cannot be traced from the conversion today, so H3's "date of Finance confirmation" cannot be applied to it exactly. To be decided before KPI-12 is built.

### 7.6 Adaptation rule (Product Owner, 2026-11-24)

Before **every** task, and again before finalizing any PR:

1. Compare the latest GitHub `main`, the deployed migration list, the live definitions of every cited function (fingerprint method in §4) and the approved business policies ([`decisions.md`](decisions.md)) with the last baseline recorded in this section.
2. Separate three things: approved business decisions, current production behaviour, older implementation assumptions.
3. A change that agrees with the approved decisions → identify **every** dependent calculation, KPI, query, specification, test and document and update it to the verified behaviour, without asking for each routine adjustment. An outdated calculation is not kept because an earlier document approved it.
4. A change that conflicts with an approved decision → do not change the policy and do not overwrite the production function: record the exact conflict, its consequences and a recommended resolution for the Product Owner. Never override an approved policy silently.
5. Unapproved changes by strategy work are prohibited; separately authorized system updates are not (see [`decisions.md`](decisions.md) conventions) — follow them once verified.
6. Record the commit, migration versions, functions and adjustments here.
7. Never change production financial functions, balances, migrations or approved policies without explicit authorization.

### 7.7 Dependency sweep (2026-11-24)

Every KPI was checked against the verified changes of §7.2 and PR #124:

| KPIs | Result |
| --- | --- |
| KPI-01 → KPI-08 (sales, revenue, gross profit, cancellation, counts) | unaffected: sell / cost / fees are unchanged by supplier collections, offsets, check-in coverage or conversions («profit never changes», owner) |
| KPI-09, KPI-20 (execution) | unaffected: check-in still sets `checked_in`; coverage only decides whether it may happen |
| KPI-10, KPI-11 | **updated** (supplier side via `group_settle_core`; planned direct collection = not settled; test 8) |
| KPI-12 | **updated** (planned and recorded direct collections excluded; conversions = open item §7.5) |
| KPI-13, KPI-14 | **updated** (planned direct collection not owed to us, shown apart) |
| KPI-15 | **updated** (one number; reconciliation with `supplier_group_payables()`) |
| KPI-16 → KPI-19, KPI-21, KPI-22, KPI-24 | unaffected |
| KPI-23 | re-verified, unchanged (no real cash moves) |
| Shared rules (§0) | **added** the three states of direct supplier collections |
| `workspaces.md` (Executive Leadership) | **added** the same distinction to what the screen shows |
| `docs/group-booking-finance-implementation.md` | still says "not deployed" — outdated, but outside the files authorized for this PR; listed for a separate approval |
| `supabase/patches/*.sql` headers ("do not apply until tested") | outdated, SQL files — not touched |

---

## 8. Re-baseline after main 615fcf8 (2026-11-28)

### 8.1 What was compared

`main` @ `615fcf8` (merged into this branch); live migrations up to `20261128034737 booking_customer_brief` (317 live). Since `eda0795`, `main` added only UI commits plus `20261128090000_booking_customer_brief` (live `20261128034737`). PR #126 @ `48d9cd1` (Draft, deferred). Fingerprints (md5 of the body without comments and whitespace): `group_settle_core` `2c7b28df`, `group_supplier_settlement` `3411408f` (unchanged), `fx_today_rate` `a03da7e2` (first record). FX-1 not applied; 0 manual rates; 0 `fx_converted` events; `strat_private` does not exist.

### 8.2 supplier_money_back (repo `20261128080000`, live `20261128032747`)

- `ops_private.tr_refund_amount(q)` = `greatest(deposit − fin_private.doc_allocated(deposit), 0)`: the kept cancellation fee and parts spent on other bookings stay allocated and are not asked back.
- `tr_refund_due` adds `tr_refund_amount > 0`; `tr_list` shows that amount; `tr_refund_receive_fx` posts a `supplier_refund` for that amount and no longer releases allocations; `supplier_auto_offset` logs `deposit_offset`; `supplier_balances_due()` lists `sup_pools` balance and insurance per supplier and currency (`transfer_requests.execute` or `finance.view`).
- Balance identity: `supplier_advance` = Σ (payment − allocated) − Σ refunds; a refund of the unallocated part brings it back to its prior value. No double count. Cancellation keeps the fee allocated (`cancellation_decide` → `hb_release_over` releases only allocations above the new cost).
- Live: 0 refunds, 0 executed deposits, 0 supplier balances — no history under the old rule.
- Display rules (no function change): a refund due is part of `supplier_balances_due.balance` and of the cover used by `adj_open(supplier)`; show it as «of which», never added. A refunded deposit still shows unallocated at document level (refunds are not linked to their payment in `supplier_advance`), so a later offset may be drawn from it and logged as `deposit_offset`; totals stay right; open for the Product Owner. `sup_pools` counts payments with a pending transfer, `supplier_auto_offset` does not; strategy lists them apart.

### 8.3 booking_customer_brief (repo `20261128090000`, live `20261128034737`)

Read-only customer position beside supplier payables, the new transfer request and the GM's approval card (`finance.view`, `transfer_requests.execute`, `transfer_requests.approve` or `hotel_bookings.manage`). Two display notes, no change proposed: `paid` = `cust_paid` (pending transfers and pending cashbox included) shown beside `pending` (so the two must not be added); `opening_debt` = `adj_total` (additions included, cover not subtracted) rather than `adj_open` (K1). Strategy never uses it as a KPI source; P6 debt alerts use `confirmed_paid`.

### 8.4 Openings and additions in the ledger (verified)

Opening (customer, 427,000 EGP, `JE26-00628`): Dr `1200` / Cr `3200` (equity). Addition: customer Dr `customers` / Cr `4940` (revenue); supplier Dr `6960` (expense) / Cr `suppliers` (`ops_private.party_addition_add`, `transfer_requests.approve` = general_manager only). KPI-05 adds net additions (K6).

### 8.5 Pending-price permissions (verified)

`price_approvals` and `price_held_sells`: RLS on, no policies, no grants. `price_approvals_pending` / `price_approval_decide`: `discounts.approve` (general_manager, system_administrator). `price_approval_get` / `price_holds`: `hb_can_view()`. Strategy exposes requested-price details to the `general_manager` role only (K3); operational pages unchanged.

### 8.6 Customer classification (P4, verified)

`parties` has `is_individual`, `org_kind`, `payment_mode`, `deal_mode`, `credit_limit`; `ops_private.customer_kind` = individual / `org_kind` / company. Live: 33 real customers — 21 individuals, 1 company, 1 authority, 10 unclassified; `deal_mode` empty; every reservation `source = 'direct'`. A B2B travel company cannot be told from a corporate client today; P4 adds that classification in the core system (separate approval) before segment allocation.

### 8.7 Security finding recorded, deferred by the Product Owner

`public.reservation_line_totals` is a SECURITY DEFINER view (advisor level ERROR) granted to `authenticated` and exposes `cost_total` with no `supplier_costs.view` check, so cost is likely readable by any signed-in user through the API. Not confirmed with a test user; the Product Owner deferred it (2026-11-28). Recorded because T5 profit permissions depend on it.

### 8.8 Planned order after this PR (P8)

Customer classification (P4) → measurement layer (`strat_private`, Stage B items 3–8 of §6) → Executive Leadership page. FX-1 (item 1 of §6) is deferred under K4.
