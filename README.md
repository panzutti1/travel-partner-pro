# Valley X — travel operations

> The legacy workflow below is historical, not the approved phased scope. See [Phase 1 setup and safeguards](docs/phase1-setup.md). Legacy operational access is quarantined pending future approvals; do not use the old signup or first-owner instructions.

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

## Accounting (Phase 2)

- Double-entry ledger with a configurable chart of accounts. Every business event posts its own balanced entry
  automatically: booking approval (receivable / unearned revenue), hotel confirmation (deferred cost / payable),
  revenue recognition (on confirmation or after check-out — set in Company settings), collections, prepaid deposits
  (held as a liability, not revenue), hotel payments, transfers (via cash in transit), bank fees, cancellations with
  penalties, refunds and expenses.
- Posted entries can't be edited; manual entries are corrected by reversal. Unbalanced entries are refused by the database.
- Expenses: submit → finance manager approves (enters the P&L) → finance pays from a bank account.
- Reports: profit & loss, trial balance, general ledger, cash flow, receivables and payables aging — all exportable to CSV.
- Bank reconciliation: tick movements matched to the bank statement; enter statement balances to see differences.

## Documents, changes and hotel invoices

- **Invoices and credit notes** are issued automatically and numbered in sequence (`INV-2026-00001`, `CN-2026-00001`):
  an invoice when finance approves a booking, a supplementary invoice or credit note when a date change moves the price,
  a credit note when a booking is cancelled (keeping any penalty). Each document freezes the stay details it was issued with.
- **Printable documents** (Print → Save as PDF) with the company's logo and details: invoice / credit note, payment receipt
  (only verified payments count), hotel voucher for the guest (once the hotel confirms), and the client's statement of account.
- **Date changes after approval**: sales requests new dates; the price is recalculated from a rate covering them (the minimum
  still applies). Finance approves it, the receivable, hotel cost, revenue and documents adjust automatically, and a confirmed
  booking goes back to reservations to reconfirm with the hotel.
- **Hotel invoices**: record each hotel invoice against the confirmed bookings it covers. Matching invoices close; a
  difference waits for a finance manager to accept it (posted to cost and payables) or dispute it.

Have a qualified accountant review the chart of accounts, revenue recognition and tax treatment before going live.

## Selling it to a company

Each customer gets their own installation (own Supabase project). The Owner sets the company name, logo, base currency
and accounting policy under **Company settings**; the app shows them with "Powered by Valley X".

## Database

All migrations in `supabase/migrations` are applied to the Supabase project except
`20261017142000_lock_new_functions.sql`, which must be run in the Supabase SQL editor. For a new customer installation, run them
all in order. `20261017123000_roles_and_function_permissions.sql` and `20261017142000_lock_new_functions.sql` contain
`DELETE`/`REVOKE`, so the SQL editor asks for confirmation (they only lock functions away from anonymous visitors and
re-grant what the app uses).

`supabase/tests` holds the rolled-back acceptance tests: 46 workflow checks, 25 accounting checks and 27 checks for
documents, date changes and hotel invoices, all passing on 17 Oct 2026.

## First run

1. Sign up: the first account becomes the **Owner**.
2. Have each team member sign up, then assign their roles in **Users & roles**.
3. Add bank accounts (finance manager), hotels and rates (pricing), clients (sales or finance).

Supabase sends a confirmation email on sign-up by default; it can be turned off in Supabase → Authentication → Providers → Email.
