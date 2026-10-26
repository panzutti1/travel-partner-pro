# Phase 4 — receipts, payments, allocations and balances

## Concepts (kept separate)
- **Document** (`fin_documents`): receipt, supplier payment, payment request (draft), customer refund, supplier refund, direct payment to the hotel/supplier, account transfer, opening balance, reversal. A document is **not revenue**; revenue is handled in Phase 5.
- **Cash movement** (`fin_cash_movements`): the actual in/out on a company-controlled cashbox, bank account or wallet. It is created in the same transaction as the document and can never be edited or deleted.
- **Allocation** (`fin_allocations`): how much of a document settles which reservation, for the customer side or the supplier side. Money that is not allocated stays as **customer credit / supplier advance**.
- **Direct payment** (the customer paid the hotel itself, e.g. cash at reception): **no company cash movement**. It must be allocated to one reservation, and it reduces both the customer's due and our payable to that supplier.

## Rules (owner defaults, changeable)
1. A reservation owes money once it is submitted; drafts owe nothing, so payments taken before submission stay as customer credit.
2. A customer refund comes only from unallocated credit (release an allocation first). The same applies to supplier refunds and supplier advance.
3. An allocation must fit:
   - the document's remaining amount,
   - the party's shared pool (credit/advance after refunds),
   - the reservation's remaining due (customer side) or the remaining booked cost for that supplier (supplier side; the cost must be recorded).

   Currencies must match; drafts, other customers' reservations and duplicate allocations are rejected.
4. Amounts allow at most 2 decimals and are never rounded silently. Every reservation line total is rounded to 2 decimals (half away from zero) before summing.
5. Bank transfer, deposit, wallet, InstaPay and card payments require a transfer/reference number. The "collected at hotel" method cannot be booked into a company cashbox.
6. No account may go below zero. Opening balances are recorded once, before any movement.
7. Posted documents cannot be edited or deleted, even by the table owner (triggers). Corrections are made by a **reversal**, which:
   - needs `transactions.approve` within the user's approval limit (GM/owner),
   - is dated today,
   - reverses the cash movements and releases the allocations,
   - keeps the original document visible as "reversed".

   A receipt whose money was partly refunded can only be reversed after the refund is reversed.
8. Contracting can raise a **payment request** (draft, no money moves). Finance pays it from an account and the planned allocations are applied in the same transaction.
9. Every create call carries an **idempotency key**. A retried request returns the same document instead of creating a second one.

## Permissions
- **Finance:** receipts, supplier payments, refunds, direct payments, transfers, opening balances, allocations. It now also has read-only access to reservations.
- **General manager:** view finance and statements, and reverse documents (within approval limit).
- **Contracting:** payment requests only.
- **Sales and operations:** the reservation's payment status only (no documents, no costs).
- **Anonymous users:** rejected.

## Screens
- `/vouchers` — receipts and payments: search and filters, new document menu, document panel (allocate, release, pay request, cancel request, reverse).
- `/cash-balances` — balance per cashbox/bank/wallet, movements with running balance, and a reconciliation panel.
- `/balances` — customer/supplier balances (due, settled, remaining, unallocated, net) and a printable statement.
- Reservation page — "payments and dues" card:
  - customer due/paid/remaining and payment status,
  - per-supplier cost/paid/remaining,
  - shortcut buttons (collect, pay supplier, request payment, customer paid hotel directly),
  - payment history.

## Verification
- `supabase/tests/phase4_finance.sql` — 44 checks; all passed live on 2026-10-26 and were rolled back. Covers:
  - partial and full payment, retries, atomic over-allocation rejection, transfer number required,
  - advances, decimals, drafts, other customers, currency mismatch, release, refunds, negative cash,
  - supplier payments, supplier over-payment, direct hotel payment, immutability, sales visibility,
  - reversals (reasons, ordering, double reversal), payment requests, transfers,
  - cancelled bookings with deposits, reconciliation, customer and supplier balances (37,721.25 / 44,512.50 Excel figures), statements, running balance, refunded credit, anonymous access.
- `supabase/tests/phase4_concurrency.md` — real parallel sessions via pg_cron:
  - duplicates: 1 document,
  - over-allocation: 2 of 5 succeed,
  - refund vs. allocation race: single use,
  - cash-out race: never negative.

  Round 1 found a real bug (refund + allocation of the same credit), fixed in `20261026002135`, and round 2 passed.
- Reconciliation function `fin_reconcile()` checks:
  - movements match documents, and no account balance is negative,
  - currencies match on movements and allocations,
  - no document is over-allocated, and direct payments are fully allocated,
  - reversed documents are clean, and drafts moved no money,
  - customer credit and supplier advance are never negative,
  - overpaid reservations/suppliers are listed as warnings.
- Front end: `tsc` clean, vitest 32/32, `vite build` OK, ESLint 0 errors on the new code.
- Supabase security advisor: no new findings.

## Not in this phase
- Revenue recognition, expenses, exchange rates and profitability (Phase 5).
- Printed receipts/vouchers (Phase 6).
