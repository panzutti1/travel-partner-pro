# Valley X travel system — handoff for whoever continues

Read this first, then **AGENTS.md** (the full rule book: every feature, table, RPC and owner's decision, by section). Keep both up to date with every change.

## What it is

The internal system of a travel company (Valley X / alocation): bookings (contracted and outside hotels, transport, flights, visas, umrah / hajj, day trips), customers and suppliers, money (receipts, transfers, payables, statements, books, payroll, budgets), vouchers and customer papers, HR attendance, KPIs, a general manager's desk, a CRM for leads, and an employee report. The UI is Arabic (RTL); the people use Egyptian Arabic, and anything a customer reads is formal Arabic.

- Repo: `panzutti1/travel-partner-pro` — work on branch `feat/unified-booking`, deploy by pushing it to `main`.
- Live site: https://system.alocation.com.eg (the company's own server; plain files, no app server).
- Database: Supabase project `xdirzjppdtluoovzhnul`.
- Stack: React + TanStack Router / Query + Tailwind (shadcn), Vite, Bun, Vitest; Supabase Postgres with RLS and RPCs.
- Owner: Moaz Wael (general manager). There is a second GM, Atef El Beeh.

## Rules that must not be broken

- **Don't touch Lovable**, and never force-push or rewrite pushed history (the repo is linked to Lovable).
- **Never type, ask for or store passwords, tokens or keys.** The Supabase service key lives only in the Edge Function `access-admin`; nothing secret goes into browser code.
- **Don't modify the existing management-system domain or its deployment setup**, and don't deploy anything over another website.
- **Never delete, reset or destructively change existing tables or records.** Migrations are additive and backward-compatible; don't write the words TRUNCATE, DROP or DELETE in a migration (revoke / deactivate instead).
- **New database changes need the owner's approval**; stop and ask on anything that is a business decision.
- **Don't build a second booking store**: every booking goes through the existing reservations and RPCs.
- Business rules live in the database (`ops_private` / `fin_private` SECURITY DEFINER functions behind `public` invoker wrappers). The browser talks to Supabase with the typed client; tables are closed by RLS, writes only through RPCs. Don't add `createServerFn` code.

## How to work

1. **Migrations:** apply with Supabase `apply_migration`, read the version from `supabase_migrations.schema_migrations`, and save the same SQL as `supabase/migrations/<version>_<name>.sql`.
2. **SQL tests:** write them in `supabase/tests/*.sql` as rollback-only `DO` blocks that end with `RAISE EXCEPTION 'R:ok'` (they never commit).
   - To act as a user, run `SET LOCAL ROLE authenticated` and set `request.jwt.claims` / `request.jwt.claim.sub` with `set_config`.
3. **Types:** add new RPCs to `src/integrations/supabase/types.ts` by hand (Functions section).
4. **Checks before every commit**, all must pass:
   - `bunx prettier --write <changed files>` (not types.ts)
   - `VX_SPA=1 bunx vite build`, then `git checkout src/routeTree.gen.ts`
   - `bunx tsc --noEmit -p .` (errors under `web/`, `b2b-site` and route-type noise from the reverted routeTree are known)
   - `bunx eslint <changed dirs>`
   - `bunx vitest run` (434 tests at the time of writing)
5. **Commit** on `feat/unified-booking`, then deploy:
   ```
   git push origin feat/unified-booking
   git fetch origin main && (git merge-base --is-ancestor origin/main HEAD || git merge --no-edit origin/main)
   git push origin feat/unified-booking:main
   gh run watch <id of the newest main run> --exit-status
   ```
   The GitHub workflow `deploy-cpanel.yml` builds and uploads to the server with GitHub OIDC (no secrets).
6. **Update AGENTS.md** with every change: what was decided, by whom and when, and which functions / files / tests carry it.

## Where things are

- **Screens:** `src/routes/_authenticated/<page>.tsx` → `src/features/<area>/*`.
- **Menu:** `src/components/foundation/FoundationShell.tsx` (departments, items, permissions, red counts).
- **Permissions:** `access_permissions(role_code, permission)`, checked with `public.access_can('<perm>')` on the server and `useAuth().allows()` in the UI.
- **Demo data:** flagged `is_demo` on profiles, parties, hotels and cash accounts. The owner wants it kept, with a clear filter (don't delete it).

## Latest work (November 2026)

- **CRM «العملاء المحتملين»** (`/crm`, `features/crm/*`, migrations `20261121023036_crm_leads`, `20261121025530_crm_next_call_always`).
  - Leads are imported from any sheet without duplicates (the phone is the key).
  - Call results are picked with one tap.
  - «نكلمه إمتى تاني» is required after every open result.
  - «مش مهتم» needs a reason and «فيه أمل؟».
  - Reminders arrive as a toast and a browser notification.
  - Reports per employee.
  - A closed lead becomes a real customer, with «حجز جديد ليه».
- **«تقرير الموظفين»** (`/staff-report`, `features/staff/*`, `staff_overview(_user, _from, _to, _demo)`).
  - A read-only audit came first (doc «تدقيق تقرير الموظفين»), then phase 1 with the owner's decisions:
    - The sale belongs to whoever created the booking.
    - What customers still owe belongs to whoever follows the booking.
    - Months follow the booking's creation date.
    - Demo data stays, with a switch.
    - The GM's own bookings stay out of sales-staff comparisons.
  - Bookings are counted after grouping (`group_id`), with services counted apart.
- **«كشف الوصول» quick actions** (`features/manifest/RowActions.tsx`):
  - «تم التسكين» needs a note. When money is still owed it says so and can set when and how the rest is collected.
  - «إلغاء» uses the booking's own cancel dialog: reason, fees, what goes back.
  - «تعديل» opens the hotel editor. A reason is always required, and it shows how much the customer will owe or get back, plus when the rest is paid.

## Open with the owner

- **Employee report:** four decisions are still open.
  - Shifts per employee (lateness is measured from 09:00 for everyone).
  - What «follow-up on time» means.
  - Whether the GM's discount on a customer account lowers the employee's sales.
  - Whether employees see their own report.
- **Missing data:** hire dates (`hr_employees` is empty) and monthly targets for the real staff (all current targets belong to demo users).
- **Earlier items that are parked:**
  - Opening balances (waiting for the owner's «تمام»).
  - Converting old customers to «هيئة».
  - Test-data clean-up.
  - An optional AI phase (not approved).
