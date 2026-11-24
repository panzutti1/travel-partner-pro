# Grouped booking — single receipt acceptance tests

Status: the SQL patch exists in `supabase/patches/group_single_receipt.sql`; it is **not** an applied migration. Run on a disposable database clone or Supabase branch, with all data changes rolled back.

## Assertions required before promoting the patch

1. **2 periods, one cash payment** (e.g. 10,000 + 20,000 EGP) with sufficient combined due: exactly 1 new posted `fin_documents.kind='receipt'`, exactly 1 `fin_cash_movements` credit, exactly 2 active `fin_allocations.side='customer'`, and allocation sum equals the receipt amount.
2. **Reserved hotel payment**: a period's `reservation_payment_plans.hotel_amount` remains reserved for supplier-direct collection, so bank receipt allocation cannot consume it. Pass 2 respects `arrival_amount`; pass 3 can use arrival amount but not `hotel_amount`.
3. **Same reservation visited twice** (pass 2 and pass 3): exactly one allocation per reservation per document after aggregation, because `fin_private.alloc` refuses duplicates.
4. **Same idempotency key retried**: no new document, no extra cash movement, same prior `booking_pay_keys.result`, with `replayed=true`.
5. **Bank transfer confirmation**: exactly one `fin_transfer_checks` record for the receipt; pending transfer is excluded from confirmed cash and collection metrics, then counted after confirmation without duplicate allocations.
6. **Cross-currency single service currency vs cash account currency**: document amount is in service currency; movement is in cash account currency, with an explicit fx rate and no silent fallback.
7. **Mixed service currencies**: call fails atomically with a clear error; no document/movement/allocation created. Separate physical payments are required per currency.
8. **Different customer in same group**: reject; do not silently allocate onto someone else's booking.
9. **Insufficient remainder / incomplete payment information / inactive account**: reject atomically.
10. **Cancelled/draft periods**: do not accidentally create allocations for ineligible services.
11. **Concurrent double submission**: both calls with identical idempotency key serialize; one document only.
12. **Historical documents**: old multiple receipts and allocations remain untouched; new code affects future calls only.
13. **Ledger reconciliation**: posting through the new flow creates exactly the same total accounting debit/credit as the old flow, without service-period duplication.
14. **Roles and security**: unauthorized callers cannot post; no direct table-writing grants added.

## Implementation notes

- `public.booking_group_pay` already delegates to `ops_private.booking_group_pay_base`. This patch replaces the private base function only.
- One physical payment equals one receipt. Multiple submitted physical payments remain multiple receipts.
- No new parent booking table. `group_id` drives the membership.
- `fin_transfer_checks.reservation_id` remains an anchor to the first group period; the full distribution is in `fin_allocations`.
- Test on a branch/staging database before promoting to a reviewed migration. **Do not merge a functional replacement directly into a live database on the basis of static review alone.**
