# Strategy Command Center — Workspace Architecture

**Status:** names and responsibilities approved by the Product Owner (decision J5, 2026-11-24). Everything below except the "Existing modules" column is **planned**; no workspace page exists yet.

**Design ownership (P1, 2026-11-28):** the Product Owner provides design references; Claude designs each workspace page from them and implements it after the Product Owner approves (Arabic RTL, existing look and themes, inside the existing navigation). ChatGPT is no longer used.

**Navigation:** unchanged in this phase. Pages will first open by direct route only (planned `/strategy…` under `src/routes/_authenticated/`); adding them to `src/components/foundation/FoundationShell.tsx` needs a separate approval. The General Manager Desk (`/gm-desk`, `src/features/gm/GmDesk.tsx`, `public.gm_inbox`) is not modified.

## The eight workspaces

| # | Arabic name | Official English name | Stage |
| --- | --- | --- | --- |
| 1 | القيادة التنفيذية | Executive Leadership | E1 (first page) |
| 2 | الاستراتيجية والخطط | Strategy Workspace | C, then E2 |
| 3 | الأهداف والتوزيع | Goals & Allocation | C, then E2 |
| 4 | تحليل الأداء | Performance Intelligence | E2 |
| 5 | التنفيذ والمخاطر | Execution & Risks | D, then E2 |
| 6 | القرارات والتوصيات | Decisions Center | D, then E2 |
| 7 | الهيكل والصلاحيات | Organization & Governance | B (data), E2 (page) |
| 8 | التقارير الاستراتيجية | Strategic Reports | E2 |

"Executive Overview" is **not** an official name.

---

## 1. القيادة التنفيذية — Executive Leadership

- **Purpose:** one screen for the General Manager: plan status, overall achievement and coverage, commercial sales, supplier confirmation, H1 booking states, cancellation impact, recognized revenue, realized and expected gross profit, confirmed collections and liquidity, cumulative actual vs target, objectives, departments, risks, pending strategic decisions, priority actions.
- **Capabilities:** executive strategy overview.
- **Data (planned):** `public.strategy_overview(period_kind, period_from, period_to, as_of, scope_unit)`, `strategy_metric_explain`, `strategy_metric_drill`; KPIs 01–08, 09–15, 19, 22–24 ([`kpi-dictionary.md`](kpi-dictionary.md)).
- **Existing modules:** reads `cash_forecast`, `installments_late`, `fin_cash_pending`; links to the GM Desk but does not duplicate operational approvals.
- **Money states kept apart (Product Owner, 2026-11-24 and 2026-11-28):** confirmed collections, pending transfers / cashbox, direct supplier collections (planned vs recorded), booking-level balances vs openings / additions and the whole-account total (K1), supplier payables, our balance with suppliers with deposit refunds due as part of it (never added), insurance apart, and confirmed vs requested prices (K3, requested details for the General Manager only). Booking states use the three labels of K2, each its own share, never summed.
- **Design (P8, 2026-11-28):** the owner's dark reference + written specification, with the nine approved corrections; light theme = same layout with light tokens; phones with expandable sections; inside the existing navigation; sales get the largest emphasis; every figure opens «إزاي اتحسب؟»; data states normal / no data / partial / no plan.
- **Alerts shown here (P6):** customer company stopped booking, debt over the limit, delayed target, falling margin — GM only, informational, thresholds set by the GM.
- **Permissions:** `strategy.view`; profit KPIs need `supplier_costs.view`; financial KPIs need `finance.view` or the GM role.
- **Works without a plan:** shows authorised actuals with state `no_plan`; no invented achievement.

## 2. الاستراتيجية والخطط — Strategy Workspace

- **Purpose:** create and maintain the annual strategy.
- **Capabilities:** guided creation wizard, plan versions and revisions, documented external history (`historical_external`), estimates and scenarios, periodic strategy reviews.
- **Data (planned):** `strat_plans`, `strat_plan_versions`, `strat_reference_values`, `strat_scenarios`, `strat_reviews`, `strat_events`.
- **Existing modules:** reads budgets (`budget_get`) without copying them.
- **Permissions:** `strategy.manage` to draft; approval by a General Manager only (S1).

## 3. الأهداف والتوزيع — Goals & Allocation

- **Purpose:** objectives, weights, KPI targets and their exact allocation company → department → employee.
- **Capabilities:** objectives and weights (Σ = 100), monthly/quarterly/annual targets, allocation check (S7), ratio targets by numerator/denominator.
- **Data (planned):** `strat_objectives`, `strat_targets`, `strategy_allocation_check`.
- **Existing modules:** the employee-facing «أهدافي» lives inside the existing employee KPI area (`src/features/kpis/*`, `/kpis`), not in the GM navigation. Demo `kpi_targets` remain untouched and isolated.
- **Permissions:** `strategy.manage`; department managers only by delegation, within their scope.

## 4. تحليل الأداء — Performance Intelligence

- **Purpose:** actual vs target analysis across company, departments and employees, operational and financial comparisons, drill-down to records.
- **Data (planned):** `strat_private.measure`, `strategy_metric_drill`, `strat_snapshots`.
- **Existing modules:** the employee report (`/staff-report`, `ops_private.staff_overview`) stays and is linked, not rebuilt.
- **Permissions:** view / drill / export are separate rights; scope limited to the user's departments.

## 5. التنفيذ والمخاطر — Execution & Risks

- **Purpose:** turn objectives into initiatives and actions and watch deviations.
- **Capabilities:** initiatives, milestones, actions with owners and due dates, deterministic alerts and deviations.
- **Data (planned):** `strat_initiatives`, `strat_milestones`, `strat_actions`, `strat_alert_rules`, `strat_alerts`.
- **Existing modules:** overdue execution alerts read the manifest logic (`booking_manifest`); a gap between confirmed and completed is not by itself a risk.

## 6. القرارات والتوصيات — Decisions Center

- **Purpose:** strategic decisions and approvals, risk-based verification, recommendations and AI drafts.
- **Data (planned):** `strat_decisions`, `strat_verifications`, `strat_recommendations`, `strat_ai_requests`.
- **Existing modules:** operational approvals stay in the GM Desk (`gm_inbox`); this workspace holds strategic decisions only.
- **Rules:** AI never approves or executes (S9); high-impact decisions need re-authentication and a reason (S10).

## 7. الهيكل والصلاحيات — Organization & Governance

- **Purpose:** departments and managers, transfers with history, grants and delegations (≤ 90 days), manual FX approval queue (GM only, never the creator — J4), KPI definition approval, audit log.
- **Data (planned):** `org_units`, `org_unit_members`, `org_unit_managers`, `strat_grants`, `fx_rate_requests`, `strat_metrics`, `strat_events`.
- **Existing modules:** manual FX entry stays on `/exchange-rates` (`src/features/fx/*`); where the approval queue appears is a design decision. Roles stay in `access_*`.
- **Stage:** data structures in Stage B (departments are needed early); the page in E2.

## 8. التقارير الاستراتيجية — Strategic Reports

- **Purpose:** frozen monthly / quarterly / annual reports, exports, versioned restatements.
- **Data (planned):** `strat_snapshots`, `strat_snapshot_lines`.
- **Existing modules:** reads ledger and budgets; never rewrites accounting.

---

## Capability coverage

| Required capability | Workspace |
| --- | --- |
| Executive strategy overview | 1 |
| Strategy planning and scenarios | 2 |
| Objectives, KPIs and targets | 3 |
| Organizational structure and responsibility allocation | 7 (structure), 3 (allocation) |
| Strategic initiatives and execution progress | 5 |
| Performance analysis, operational and financial comparisons | 4 |
| Alerts, decisions, approvals and controlled delegation | 5 (alerts), 6 (decisions), 7 (delegation) |
| Strategy reviews, revisions, history and audit | 2 (reviews, revisions), 7 (audit), 8 (history) |
