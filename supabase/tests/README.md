# Database acceptance tests

Each file is one `DO` block. It creates test users and data, runs the scenario,
and finishes by raising an exception that carries the results — so **everything
is rolled back** and nothing is left in the database. Run them in the Supabase
SQL editor; the "error" message is the report.

- `acceptance.sql` — Phase 1 workflow: pricing, minimum price, special price requests,
  finance gate, hotel confirmation, prepaid wallet, credit limits, partial payments,
  reminders, transfers, supplier payments, cancellations, row-level security (46 checks).
- `accounting.sql` — Phase 2 ledger: automatic postings, revenue recognition, cancellations
  with penalties, expenses, refunds, manual journals and reversals, and reconciliation of
  bank, client and hotel statements to the general ledger (25 checks).
- `phase1.sql` — Phase 1 access rules with temporary accounts (29 checks).
- `phase2_master_data.sql` — Phase 2 master data: visibility, rights per side, codes, duplicates, audit, search (36 checks).
- `phase3_reservations.sql` — Phase 3 rates (season + room prices), pricing requests and reservations, overlap, cost hiding, approvals, price freezing, line lifecycle, cancellation fees, search (31 checks).
- `phase4_finance.sql` — Phase 4 money: receipts, payments, allocations, refunds, direct hotel payments, reversals, balances, statements, reconciliation (44 checks). Parallel-session results: `phase4_concurrency.md`.
- `hotels_rates.sql` — hotel rate calendar: seasons, weekend/special-day nightly pricing across seasons, cost hiding, allotment hold/release, overbooking rule, stop sale, search (26 checks). Parallel last-room race: `hotels_concurrency.md`.
- `hotels_ui_paths.sql` — the exact table/RPC calls the hotel screens make: contracting cost prices, finance sell + minimum prices, sales between minimum and sell, GM below minimum, calendar/search, weekend days, governorates (19 checks).
- `hotels_identity_docs.sql` — hotel tax number / commercial registration required and unique (Arabic digits normalised), duplicate check, documents required before cost prices, contracting adds room types (13 checks).
- `payout_accounts.sql` — supplier/hotel payout accounts: several per supplier, one default per currency, required details per kind, audit, finance read-only, hidden from sales (5 checks).
- `hotel_bookings.sql` — hotel booking pipeline: cards/from-price, booking with a new customer, payments by the booking team (cashbox receiver / transfer number), names + payment before the hotel, hotel confirmation, collect vs confirmed, room changes at the agreed price, check-in lock, overpaid refund by finance, viewer denied (33 checks).
- `hotel_bookings_price.sql` — price agreed with the customer: below the minimum sell total refused, between minimum and list accepted, above list accepted, room changes keep the agreed per-room price, old entry point closed (6 checks).
- `transfer_checks.sql` — transfer verification: only bank/wallet payments wait, booking continues, check-in blocked while pending, booking team cannot review, confirm → badge, reject needs reason and reverses the receipt (booking due again, account balance back, alert with reason), no double review, finance may review a transfer it recorded, check-in allowed once all are reviewed (15 checks).
- `customer_credit.sql` — cash vs credit customers: only finance sets mode/limit, a deposit by transfer counts only after finance confirms it, credit bookings are deducted from balance then limit and go to the hotel by themselves, over the limit they wait for finance approval, netting a customer-supplier's dues into balance (17 checks).
- `service_bookings.sql` — «حجوزات أخرى»: supplier with services (visa needs countries, transport needs a route), search by kind/country/route, booking with cost and sell (sell below cost refused), same stages with «تنفيذ الخدمة», cost hidden from viewers, editing after send needs a reason (19 checks).
- `transfer_requests.sql` — transfer requests: any employee asks (other purpose needs a category, bank needs the payee account), only the GM approves (requester and finance cannot), finance pays only after approval (cashbox → expense, receipt image required for bank, under the request folder), customer withdrawal limited to the confirmed balance and deducted only when paid, hotel deposit limited to what we still owe (pending requests count) and allocated to the booking, cancelled booking → deposit due back and refund recorded, requester-only cancel, rejection reason shown, receipt read rights (34 checks).
- `rooming_list.sql` — شيت المستلمين: more than 10 rooms is a group that goes to the hotel without names (a small booking still needs them), check-in needs every name, only the booking team imports, a room type not in the booking is refused, extra rows add rooms at the agreed price, names/phones/notes stored by room order, fewer rows never remove rooms, removing rooms trims phones, no import after check-in, import logged (16 checks).
- `supplier_payables.sql` — مستحقات الدفع: only finance/GM read payables, a confirmed booking owes its cost due 3 days before arrival, an awaiting booking is not owed, contracting sets the supplier's payment days (0–120) but cannot fix a booking date, finance fixes and clears a booking's date (logged), open deposit requests show as requested (11 checks).
- `deposit_auto.sql` — deposit requests fill themselves: reason written from the booking (hotel, rooms, arrival, customer, amount, due date), saved hotel account masked for the booking team and full for finance, request created with no reason and no payee takes both, a typed note stays under the reason, a typed payee wins, other purposes still need a reason, no saved account asks for one (8 checks).
- `party_statement.sql` — detailed statement: booking team and contracting cannot open it, customer side shows the booking with hotel, dates, nights, meal, room and receiver plus the cash receipt with its account and the booking it paid, the period filter works, supplier side shows the cost and the customer name (6 checks).
- `company_profile.sql` — company profile: every employee reads the one row, sales cannot save or write the table, name required, colour must be #RRGGBB, logo path must live under company/, saving trims and upper-cases, bank lines keep known keys and drop empty ones, keys left out keep their value, logo can be removed, changes audited (11 checks).
- `hotel_children.sql` — children: bands sorted (cost drops minimums), overlapping or >17.99 bands refused, viewer cannot quote, quote orders children oldest first (9 → first child, 4 → second), max children per room type, a child with no sell price is refused with the age, booking due/cost/header include the children, changing ages re-prices them, fewer rooms drop their children, agreed price spreads over rooms only, below rooms + children minimum refused (14 checks).
- `unified_booking.sql` — «حجز جديد»: individuals may share a name but companies may not, only contracting/pricing edit offers (below cost refused), sales sees offer prices without cost, every passenger needs a phone, one passenger per room, offer under its minimum refused, one call books hotel + flight offer + external hotel in one group, adults become the room receiver and the child is priced by age, offer priced per person with its cost, passengers stored as customers (same phone + name = same person), same key replays without new bookings, a phone used by another name must be picked, phone lookup, transport seats with their own names (17 checks).
- `umrah_programs.sql` — umrah/hajj programs: cost above a room price refused, the card's from-price is the cheapest room, sales sees the program without costs, names must match the people in rooms, booking 3 triple + 1 child on the second hotel option prices and costs it (5 checks).
- `transport_stops.sql` — pickup points per transport route: wrong time refused, blank places dropped, saving without stops keeps them, the booking team sees them in the supplier search (4 checks).
- `payment_terms.sql` — payment terms: only contracting saves them, arrival account must be a cashbox, the 20% minimum can't be eaten by later parts, at most the hotel's % at the hotel, plan stored with the booking, not sent while the minimum transfer waits for finance, arrival collection waits for the cashbox custodian (not finance's list, doesn't block check-in), check-in records the hotel part as a direct payment (13 checks).
- `booking_documents.sql` — requirements and booking files: only contracting edits requirements, checklist = general visa papers per traveller + country extra + supplier extra, a second upload replaces the first, files outside the booking folder refused, a visa is confirmed only with the visa uploaded (6 checks).
- `supplier_links.sql` — supplier link: the same link per booking, the supplier (anon) sees names but no prices, a wrong token shows nothing, uploads only into its own folder, submitting the visa confirms the booking, no access to staff functions, the team sees the file «من المورد» (8 checks).
- `payment_later.sql` — «الدفع بعدين»: a provisional booking with no payment, the file shows the plan as editable with the terms, arrival/hotel parts set later (same 20% / 50% limits), finance can't change it, using a balance that isn't there says so, locked after sending, anon can't call either (10 checks).
- `documents_changes.sql` — (legacy) invoices and credit notes, date changes after approval (repricing,
  reconfirmation, ledger adjustments), hotel invoices with variance approval (27 checks).

Sequences (booking numbers etc.) still advance during a test run; reset them afterwards:

```sql
select setval('public.booking_ref_seq',1001,false), setval('public.price_request_ref_seq',101,false),
 setval('public.payment_ref_seq',5001,false), setval('public.bank_txn_ref_seq',9001,false),
 setval('public.journal_ref_seq',10001,false), setval('public.expense_ref_seq',3001,false),
 setval('public.invoice_seq',1,false), setval('public.credit_note_seq',1,false);
```
