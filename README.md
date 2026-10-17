# Valley X — travel operations

Hotel pricing, bookings, finance approval, reservations and treasury for Valley X.
Built with TanStack Start, React, Tailwind and Supabase (project **travel pro Project**).

## How a booking moves

1. **Pricing** sets cost, minimum selling price and validity per hotel room. A pricing manager approves each rate.
2. **Sales** picks a client and an active rate and sells at or above the minimum. No rate? Sales sends a special price request to pricing.
3. **Finance** approves the booking (price, payment method, prepaid balance, credit limit) and verifies every payment against the bank.
4. **Reservations** confirms with the hotel and records the hotel's confirmation number. Only then does the hotel liability appear.

Each booking keeps three separate statuses: sales/finance approval, customer payment and hotel confirmation.

## Money rules (enforced in the database, not the browser)

- Every write goes through a database function that checks the user's role and validates amounts.
  Tables are read-only through Row Level Security.
- Selling below the minimum needs a sales manager's approval. Credit above the limit needs a finance manager's approval.
- Prices are frozen on the booking when saved; later rate changes don't touch existing bookings.
- Payments are pending until finance verifies them. Only verified payments move bank balances.
- Every money action carries an idempotency key, so a retried click never posts twice.
- Cancellations reverse the client charge and hotel liability, keeping penalties. Nothing is deleted.
- Payment reminders go to the salesperson 2 days and 1 day before check-in while a balance is open (hourly `pg_cron` job).

## Database

Migrations are in `supabase/migrations` and have been applied to the Supabase project, **except**
`20261017123000_roles_and_function_permissions.sql`, which needs to be run once in the Supabase SQL editor
(it was held back because it contains `DELETE`/`REVOKE` statements that need explicit approval).
Until it runs, the Owner can't change roles from the app, and internal helper functions are callable through the API.

`supabase/tests/acceptance.sql` runs the business scenarios in a single rolled-back block (46 checks, all passing on 17 Oct 2026).

## First run

1. Sign up: the first account becomes the **Owner**.
2. Apply the pending migration above.
3. Have each team member sign up, then assign their roles in **Users & roles**.
4. Add bank accounts (finance manager), hotels and rates (pricing), clients (sales or finance).

Supabase sends a confirmation email on sign-up by default; it can be turned off in Supabase → Authentication → Providers → Email.
