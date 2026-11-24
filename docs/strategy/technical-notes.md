# Strategy Command Center — Technical Implementation Notes (Phase A)

**Purpose:** preserve the architecture findings behind the approved decisions so Stage B starts from verified facts.
**Verified on:** 2026-11-24, live Supabase project `xdirzjppdtluoovzhnul`, read-only SQL only.
**Repository baseline:** the technical audit and every code reference in this file were made against `main` @ `76fdf0e`. PR #121 is based on the later `main` @ `e76b1dc`. Between the two, `main` received three commits — `ebd65ec` (menu: three items removed from «موردين وعملاء»), `5ae5da2` (CI runs routing tests only) and the merge `e76b1dc` (PR #118) — changing `src/components/foundation/FoundationShell.tsx`, `src/test/navigation.test.tsx` and `.github/workflows/verify-bookings-ui.yml`. None of them touches SQL, migrations, `supabase/patches/` or any function cited as evidence here; the findings were not re-audited against `e76b1dc` beyond that file-level check.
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

[Assumption] room-level no-show / postponed units (`hotel_room_arrivals`, AGENTS.md «outside hotels and services work room by room») are already reflected in the booking's lines after the GM settlement; no extra rule is added. To be confirmed in Stage B tests.

**Booking (group) financially settled** — for every currency of the booking:

1. Customer: `fin_private.cust_due` − `strat_private.confirmed_paid` = 0, where confirmed excludes pending transfers **and** pending cashbox checks (J1) by reading `fin_transfer_checks` directly — never through `cust_paid`, `hb_money`, `customer_open_dues` or `transfer_state` (see KPI-10); no overpayment awaiting refund (paid > due).
2. Suppliers: for every supplier of the booking, `ops_private.group_supplier_settlement(...)` returns `supplier_remaining_confirmed = 0` and `our_credit_confirmed = 0` (status `ok`; `incomplete_cost` = not settled).
3. Cancellations: no line with `ops_private.cancel_state = 'pending'`.
4. No open `transfer_requests` (`pending` / `approved`) linked to the booking's reservations.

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

- `fin_private.cust_paid`, `fin_private.party_balances`, statements (`statement_entries`, `party_statement_detail`) and `group_supplier_settlement` treat pending cashbox money as paid.
- `fin_private.account_balance` excludes only pending **transfers** (`fin_private.mv_pending`), so pending cashbox cash is in the cash balance.

Therefore, while a cashbox check is pending, KPI-12 < "paid" on the customer's balance, and KPI-10 (settled) can be false while the customer page shows nothing owed. Reconciliation: the KPI explanation lists the pending cashbox amounts that make up the difference. No balance, ledger entry or document is altered by J1.

---

## 3. H4 / J4 — manual FX request and approval

### Current

- `fx_rates(currency, rate_date, rate, source auto|manual, updated_at, updated_by)`, primary key `(currency, rate_date)`, `rate > 0`, `currency <> 'EGP'`.
- `ops_private.fx_rate_set(_currency, _date, _rate)` (permission `fx.manage`: finance, GM, admin) inserts `source = 'manual'` with `ON CONFLICT (currency, rate_date) DO UPDATE` → immediately used by the ledger (`ledger_insert` via `ops_private.fx_rate`) and **overwrites the automatic rate of that day**. No status, approver or history.
- `ops_private.fx_fetch()` (pg_cron + on read) never overwrites a manual row.
- `ops_private.fx_rate(cur, date)` = last rate on/before the date, else the first known rate.
- Live: 66 automatic rows, **0 manual rows** → no posted entry depends on a manual rate today.

### Planned workflow (Approved J4; implementation planned)

1. **Request:** `fx_rate_request_submit(currency, valid_from, valid_to, rate, reason, idempotency_key)` → row in `fx_rate_requests` with `status = 'pending'`, `created_by`, `created_at`. Permission: `fx.manage` (unchanged who may *enter*).
2. **Decision:** `fx_rate_request_decide(id, approve, reason)`:
   - caller must hold the `general_manager` role (new permission `fx.approve` granted to `general_manager` only);
   - caller ≠ `created_by` (enforced in the function and by a CHECK `decided_by <> created_by`) — **even a GM cannot approve their own request**;
   - approve → status `approved`, `decided_by/at`; for each day of the window, the current `fx_rates` row (if any) is copied to `fx_rate_history`, then `fx_rates` is upserted with the approved rate and `source = 'manual'`;
   - reject → status `rejected`; nothing written to `fx_rates`.
3. **Revision:** a new request with `supersedes_id`; on approval the previous one becomes `superseded`.
4. **Overlap guard:** exclusion constraint on approved requests per currency over `daterange(valid_from, valid_to, '[]')`.
5. **`fx_rate_set` change (needs migration approval):** it stops writing to `fx_rates` and creates a pending request instead (same signature, returns the request). This is the only change to an existing financial function in this decision.

### Ledger integration

- Before approval the ledger keeps using the automatic rate of the same day; `ledger_sync` waits only if the currency has no rate at all (existing behaviour).
- After approval, **new** ledger lines use the approved rate. Posted lines are immutable (`ops_private.ledger_immutable`); nothing is re-posted.
- Strategy conversion uses `strat_private.fx_on` (same date only: approved manual → automatic → missing).
- Snapshots: open periods change immediately; closed periods change only through `strategy_snapshot_restate(month, reason)` creating `snapshot_version + 1`, the original kept.

### Verification (planned)

Pending request never visible in `fx_rates`; GM approving own request → rejected; finance user approving → 42501; the other GM approving → `fx_rates` updated and the replaced automatic row saved in `fx_rate_history`; overlapping approval → rejected; ledger line count/hash for already-posted entries unchanged.

---

## 4. J2 — `group_supplier_settlement` reconciliation

### What is running (verified)

| Object | Live definition | Repository source | Match |
| --- | --- | --- | --- |
| `ops_private.group_supplier_settlement(uuid, uuid, text)` | plpgsql, STABLE, SECURITY DEFINER, `search_path = public`; requires `supplier_costs.view` **and** `suppliers.view` | `supabase/patches/group_supplier_settlement.sql` | **identical** (whitespace-normalized body MD5 `620752551ec5e618350853327a4147c1`) |
| `public.group_supplier_settlement(uuid, uuid, text)` | sql, STABLE, invoker wrapper | same file | identical (`c02be90c538a0e6a7aa77e8bcf9f49b6`) |
| `ops_private.supplier_group_settlements(uuid)` + public wrapper | live | `supabase/patches/supplier_group_settlements.sql` | identical (`43b23020…`, `6407b779…`) |
| `ops_private.booking_group_pay_base(uuid, uuid, jsonb)` | live | `supabase/patches/group_single_receipt.sql` (rollback copy of the previous version: `rollback_group_receipt_original.sql`) | identical (`7f32d36d…`) |

Grants: EXECUTE to `authenticated` and `service_role` on both `group_supplier_settlement` functions.

### Migration records (live `supabase_migrations.schema_migrations`)

| Version (UTC) | Name |
| --- | --- |
| `20261124044733` | `add_readonly_group_supplier_settlement` |
| `20261124050101` | `add_supplier_group_settlements_batch` |
| `20261124050247` | `activate_grouped_booking_single_receipt` |
| `20261124050335` | `align_supplier_settlement_access_with_profile` |

### Discrepancies

1. The four live migrations have **no file in `supabase/migrations/`**; the SQL lives only in `supabase/patches/`.
2. `docs/group-booking-finance-implementation.md` says "not deployed; the live Supabase database has NOT been modified" — **outdated**: the functions are live and recorded as applied.
3. The patch header says "DO NOT apply to production until tested" — it has been applied.
4. Repository migration file names generally differ from live version numbers (example: repo `20261123030000_booking_sheet_extra.sql` vs live `20261123012327 booking_sheet_extra`). This is pre-existing drift, not introduced here.

### Financial consequences

- **None from a version difference:** the running definitions equal the repository patches.
- **Behaviour to know (current):** confirmed supplier and direct payments exclude pending/rejected **transfers** only (via `fin_private.transfer_state`), so pending cashbox checks count as confirmed there (see §2). Cancelled services are included only when `cancel_state` is `approved` or the booking was never cancelled. Missing costs return `status = 'incomplete_cost'` with null remaining amounts.
- `activate_grouped_booking_single_receipt` changed a financial write path (`booking_group_pay_base`: one receipt per physical payment for grouped bookings). KPI-12 is unaffected because it reads allocations per reservation and the confirmation per document.

### Baseline proposal (NOT applied — Phase B, needs approval)

Add four files to `supabase/migrations/` named with the **live** versions (`20261124044733_add_readonly_group_supplier_settlement.sql`, `20261124050101_add_supplier_group_settlements_batch.sql`, `20261124050247_activate_grouped_booking_single_receipt.sql`, `20261124050335_align_supplier_settlement_access_with_profile.sql`) containing the exact live definitions (`pg_get_functiondef`) and grants, marked as baseline of already-applied changes, never re-run. Update the status line of `docs/group-booking-finance-implementation.md`. No CREATE OR REPLACE is executed against the database.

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

Planned Stage B migrations, in order (none created):

1. Baseline of the four live 2026-11-24 migrations (J2) — files only, not re-run.
2. `strategy.*` and `fx.approve` rows in `access_permissions`.
3. Organization: `org_units`, `org_unit_members`, `org_unit_managers`.
4. FX approval: `fx_rate_requests`, `fx_rate_history`, change of `fx_rate_set` (J4).
5. Measurement: `strat_private.fx_on`, `line_facts`, `booking_facts`, `booking_completion`, `measure`, `strat_metrics`.
6. Grants and `strat_private.can`.
7. Snapshots + one pg_cron job.
8. `public.strategy_overview` and explain / drill RPCs.
9. `staff_overview` H1 correction (same response keys).

Existing functions planned to change (each needs explicit approval): `ops_private.fx_rate_set` (Stage B), `ops_private.staff_overview` (Stage B), `ops_private.company_dashboard` and `ops_private.kpi_actuals` (Stage F). No other existing function, table, balance or document is planned to change.

Testing prerequisites: a session with network access (`bun install`, `tsc --noEmit`, `vitest run`, `vite build`, `VX_SPA=1 vite build`); a Supabase branch or rollback-only tests; `get_advisors` after each migration.
