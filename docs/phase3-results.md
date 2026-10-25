# Phase 3 — pricing, pricing requests and reservations

## Rules implemented
- **Price basis (from the Excel):** the DBL price per room per night is entered; TBL = 3 × (DBL/2 − per-person discount), SGL = DBL/2 × factor (1.5 / 1.6), child per night = DBL × factor (0.25), free rooms (FOC) deducted at the DBL price. Any room type can carry an explicit price (required for FAM).
- **Cost vs sell** are separate rates. Sell priority: customer-specific → customer category → general. Overlapping active rates for the same hotel/supplier/scope/meal plan/currency are rejected.
- **One rate period per stay line:** a stay crossing two price periods is split into two lines (the quote explains this).
- **Price freezing:** sell and cost units are copied onto the booking line; later rate changes never change existing bookings. Changes go through *amend sell* / *record cost* with a reason; sell changes are written to the booking history (before/after), cost changes to the audit log.
- **Approvals:** price below the approved rate, below cost, manual price without a rate, or a negative adjustment → requires `discounts.approve` and a written reason. Cancelling a confirmed line or booking requires `cancellations.approve`.
- **Statuses:** booking `draft → pending_confirmation → confirmed → completed`, or `cancelled`; it moves between pending/confirmed automatically from its lines. Lines: `requested → confirmed (hotel confirmation no. required) → completed`, `cancelled` (reason, optional customer fee and supplier penalty), `no_show`. Draft lines can be removed; after submission they are cancelled, never deleted.
- **Payment status is not part of the booking status** (Phase 4).
- **Pricing requests:** sales → contracting (start, add one or more options = cost rate + recommended sell rate, offer validity) → sales accepts one / declines / cancels. Accepted prices remain as rates for reuse; a booking can be created from an accepted request.
- **Costs are hidden** from users without `supplier_costs.view` at the database level (separate tables, RLS); quotes return cost figures only to them.

## Verification
- `supabase/tests/phase3_reservations.sql` — 31/31 passed live (rolled back): overlap rejection, cost hidden from sales, derived prices, cross-period detection, reservation creation, totals (sell 37,721.25 / cost 34,627.50), approval for lower prices, reason required, price freezing after a rate change, submit, confirmation number required, partial → full confirmation, cancellation approval, manual transfer price approval, pending again after adding a line, pending transfer cost (not invented), cancellation fee totals, contracting cost recording, pricing request lifecycle and reuse as customer rate, search by guest and confirmation number, history, completion, anonymous denial.
- The test found and fixed one real bug (`quote_stay` issue list) and three permission gaps (GM cancel/edit, contracting read).
- Supabase security advisor: no new findings.
- Front end: TypeScript parser check, a stubbed-library type pass over all new pages (no errors in project code), pricing helpers executed against the Excel figures. Real toolchain run 2026-10-26: tsc clean, vitest 29/29, vite build OK, ESLint clean on new code.
