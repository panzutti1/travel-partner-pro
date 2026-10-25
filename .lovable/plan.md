# Phase 0 — Architecture and access model

## Purpose and stop condition

Define the foundation for the tourism management app before implementing Phase 1. This phase produces an architecture, permission matrix, migration safeguards and verification strategy—not new operational modules or database changes. Phase 1 starts only after approval. Phase 2 requires separate approval.

## Confirmed decisions

- Arabic-first interface, right-to-left layout and responsive navigation.
- Keep the existing repository, React, strict TypeScript, TanStack routing/build setup, Tailwind and shadcn/ui.
- Use the already-connected external Supabase project; preserve existing data.
- Administrator-managed accounts with user profiles, login/logout and session restoration. No public registration.
- Forgotten passwords are reset by an authorized administrator, with an audit record and no password logging.
- Database-enforced least privilege; the sidebar does not determine security.
- Finalized financial documents cannot be silently edited or deleted, including by administrators. Corrections use authorized reversal or adjustment workflows.

## Role and permission matrix

These are default role boundaries, not blanket access to every row. Relevant records must also satisfy assignment or explicitly granted scope.

| Role | Default responsibilities | Restricted actions/data |
|---|---|---|
| System Administrator | Accounts, roles, access, settings, reference data, all operational records, reports and audit logs | No bypass of finalized-finance safeguards; no self-grant of elevated permissions |
| General Manager | Operational and management views, statements, approved sensitive reports; approvals within assigned limits | No automatic unlimited approvals or financial posting rights |
| Reservations & Operations | Reservations, hotel/transport arrangements, passengers, rooming lists, permitted amendments/cancellations | No payment posting, user-access management or restricted financial reports |
| Sales & Customer Service | Customers, inquiries, follow-ups, permitted quotations/reservations, selling prices and payment status | No supplier costs, company-wide profitability, cash accounts or restricted finances by default |
| Accountant / Finance | Receipts, payments, deposits, advances, allocations, expenses, refunds, reconciliation, statements and permitted financial reports | Posting and reversals require distinct permissions; no approval bypass or self-elevation |
| Purchasing & Supplier Relations | Suppliers, hotels, room types, supplier pricing, transportation, availability, commitments and payment requests | No supplier payment posting or unrelated confidential finances |
| Read-Only / Management Viewer | Explicitly granted records, modules and reports | No create, edit, approve, cancel, post, reverse, delete or access administration |

Each feature separates **view, create, edit, approve, cancel, post, reverse and delete** where applicable. Sensitive cost/report access and account administration are separate permissions. Existing legacy roles are not automatically equivalent to the new roles.

Approval limits have no invented amounts. Until limits are explicitly configured and authorized, amount-dependent approvals are denied. Team-record assignment boundaries will be specified with each operational phase; no unrestricted team-wide access is assumed.

## Foundation to implement in Phase 1

1. **Authentication:** one typed Supabase SDK session flow; verified identity; safe expired-session handling; protected routes; complete cache cleanup on logout.
2. **Account administration:** profiles, account activation, protected role/permission assignment and administrator password reset. Ordinary users cannot change their roles. Existing privileged accounts require an explicit mapping, not automatic promotion.
3. **Arabic workspace:** responsive sidebar, header/user menu, titles and breadcrumbs; shared inputs, dialogs, confirmations and loading/error/empty/success states. Show only working, authorized navigation. Do not present future modules as completed.
4. **Access foundation:** server-side permission checks plus PostgreSQL privileges and RLS. Prevent cost exposure at the data boundary, not by hiding columns in the browser.
5. **Documentation and tests:** environment setup without secrets, permission matrix, migration notes and explicit verified/unverified results.

## Technical architecture

- Keep file-based pages in `src/routes`; shared layouts/components in `src/components`; focused auth/access features with separate validation, types, data access and utilities. Avoid a second router or duplicate session/data clients.
- Use the generated typed Supabase browser client and generated database types. Privileged operations run through authenticated TanStack server functions, verifying permission with the caller's RLS-scoped client before loading the server-only admin client.
- Use the integration-managed client-only protected layout and the existing or generated bearer attachment as appropriate. Server handlers independently authenticate and authorize every protected operation.
- Store roles and grants separately from profiles and user-editable metadata. Permission helpers avoid recursive policies and fix their search path; internal privileged helpers are not freely callable.
- RLS governs rows, not confidential columns. Isolate protected supplier-cost/financial fields from safe sales reads through appropriately secured projections or separated records; check related queries, views and callable database functions for leaks.
- Preserve the existing database schema and records until an approved migration maps new roles and access. Inspect actual grants, policies, views, functions and profile lifecycle behavior before modifying them. Include explicit grants with every new public table.
- Record approved structural decisions in `AGENTS.md` during implementation. No secrets in browser code, documents, logs or database records.

## Safe migration and verification

Before Phase 1 changes, inventory the existing schema, grants, policies and authorization functions. Identify conflicts with the new matrix and propose incremental migrations; no destructive reset or automatic elevated role mapping.

Tests must cover:
- Login, logout, restored and expired sessions, account deactivation and route protection.
- Each role's allowed and denied actions, including direct calls that bypass the interface.
- Anonymous access denial, self-elevation denial and read-only write denial.
- Sales responses excluding supplier costs and restricted reports.
- Assigned approval limits and finalized-document safeguards.
- Arabic RTL rendering, responsive navigation and clear error handling.

Security tests use isolated fixtures and transaction rollback where practical; they must not alter real financial records. Report only executed checks as passed. If authenticated checks cannot run against the external Supabase project, list that limitation rather than claiming success.

## Approval requested

Approve this Phase 0 design to begin Phase 1 only. No app or database behavior is changed by this proposal.