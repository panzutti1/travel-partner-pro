# Valley X — grouped booking finance: first implementation slice

**Status:** Git branch only; not deployed; the live Supabase database has NOT been modified.
**Scope of this slice:** an additive, read-only supplier settlement RPC in `supabase/patches/group_supplier_settlement.sql`.

## Why the fix is needed

- `reservations.group_id` already identifies services belonging to one logical booking.
- `supplier_profile`, `party_net`, `supplier_payables` and `sup_collect_planned` operate per service reservation.
- `booking_group_pay_base` distributes one submitted payment across periods, but calls `hb_record_payment` for each allocation; that function creates one financial document for each period.
- Do not repurpose the obsolete `public.pay_supplier(jsonb)` function: it uses quarantined legacy tables.

## Financial definitions

For each **(booking group, supplier, currency)**, without mixing currencies or suppliers:

- `supplier_cost`: sum of non-draft eligible service costs, with missing costs explicitly flagged.
- `supplier_paid_confirmed`: posted supplier-side allocations, excluding pending/rejected bank transfers.
- `direct_collected_confirmed`: posted direct-payment allocations, excluding pending/rejected transfers.
- `direct_collection_planned`: remaining unrecorded hotel-payment plans, **not** money received.
- `supplier_remaining_confirmed` = max(cost - supplier-paid - direct-confirmed, 0).
- `our_credit_confirmed` = max(supplier-paid + direct-confirmed - cost, 0).
- `supplier_remaining_expected` = max(cost - supplier-paid - direct-confirmed - direct-planned, 0).

Supplier cost is not reduced twice by separately subtracting a `planned_extra` amount.
A negative net becomes a separately displayed company receivable/credit, **never an automatic transfer between suppliers**.

## Example only (not verified against actual booking rows)

- Customer sell: EGP 66,900
- Supplier cost: EGP 55,000
- Direct payment planned: EGP 36,900
- Customer payment to company: EGP 30,000
- Expected supplier remaining: EGP 18,100
- Gross booking profit: EGP 11,900

If the direct supplier payment is **not** confirmed, EGP 18,100 is forecast only; the confirmed supplier obligation is not reduced by the planned EGP 36,900.

## Validation gate before applying this patch

1. Apply on an isolated database clone or test branch (never directly to live).
2. Confirm `authenticated` can call the guarded wrapper **only** with `finance.view` or `transfer_requests.approve`, and also `supplier_costs.view`. Unauthorized users must get SQLSTATE 42501.
3. Compare this function against `supplier_profile`, `supplier_payables`, `party_net`, and individual `fin_allocations` on a group with at least two periods.
4. Test confirmed versus pending supplier-direct payment, supplier payments, missing costs, a cancelled period, two different suppliers, and mixed currencies.
5. Verify that the source row eligibility of cancellation settlements agrees with finance accounting rules before rollout.
6. Verify RLS/privilege boundary and indexes; review using the database advisors.
7. Obtain explicit product-owner approval for the migration. A committed patch file is **not** an applied migration.

## Next implementation slices (not done yet)

- **Single customer receipt:** introduce a group-payment RPC creating one `fin_documents` row for each physical payment and allocating it through multiple `fin_allocations` rows. Respect currencies, exchange rates, pending transfer confirmation, idempotency, posting immutability and existing party/document/reservation/account lock ordering.
- **Group supplier settlement/payment:** a supplier-payment RPC and allocations by group, supplier and currency; never combine different suppliers into one settlement and do not change old posted documents.
- **UI:** supplier profile displays confirmed and forecast obligations separately, with clear drill-down to each service; booking file shows one financial overview and retains independent operational periods.
- **Operational rules:** keep service-level status and check-in; credit approval and allocation sequence remain enforced.
- **Regression:** full financial ledger reconciliation, tests on historical bookings and mixed currency before PR/merge or deploy.

No merge, deploy, live migration or accounting data rewrite is authorized by this first slice.
