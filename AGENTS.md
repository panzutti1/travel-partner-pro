<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Phase 1 architecture
- Use the generated typed Supabase SDK for authentication and the new access foundation; legacy fetch data helpers remain only for quarantined modules to avoid duplicate session ownership.
- Keep the protected workspace under the client-only `_authenticated` layout; every server function independently authorizes the caller, because route protection is not an API security boundary.
- Store roles/grants separately from profiles; keep privileged database helpers in `access_private` behind public invoker wrappers to prevent public API exposure.
- Preserve legacy modules and records but deny legacy data/function access until their approved phase restores safe projections and permissions; old roles never authorize the new workspace.
- Load the admin client only within an authenticated, permission-checked server handler; secrets must not enter browser code or audit records.
- Explicitly appointed CEO access uses audited role assignments and concrete grants; the database approval exception is scoped to the verified account UUID plus both leadership roles, never to a browser value or email-only match, to prevent unintended elevation.

## Phase 2 architecture (master data)
- New master-data tables live beside the quarantined legacy ones; never reuse `clients`/`hotels`/`bank_accounts` for new work.
- Screens talk to Supabase directly with the typed browser client; RLS and `md_private` triggers are the security boundary (codes, actors, audit, duplicate keys). Keep business rules in the database, mirror them in zod only for UX.
- Party/hotel codes are trigger-generated: always insert with `code: ''` and never offer code edits.
- No hard deletes: deactivate/archive. Add new tables to the `md_stamp`/`md_audit` trigger pattern.

## Phase 3 architecture (pricing & reservations)
- Rates: `stay_rates` / `transfer_rates` (kind cost|sell). Use `quote_stay` / `quote_transfer`; the client mirrors `stay_room_price` only for previews.
- Reservations are written only through `public.reservation_*` RPCs (invoker wrappers over `ops_private` SECURITY DEFINER functions); never grant table writes. Cost data lives in `*_costs` tables (RLS: `supplier_costs.view`).
- Never recalculate booked prices from current rates; amendments use `reservation_amend_sell` / `reservation_set_cost` with a reason.
- Generated RPC types mark nullable SQL args as required strings; pass `null` via the `nullable()` helper in `features/operations/api.ts`.

## Phase 4 architecture (money)
- Money is written only through `public.fin_*` RPCs (invoker wrappers over `fin_private` SECURITY DEFINER functions). Never insert into `fin_documents`, `fin_cash_movements` or `fin_allocations` directly; triggers block edits/deletes of posted rows, even for the owner.
- Every create call needs a fresh idempotency key per form (`newKey()` in `features/finance/model.ts`), reused on retry.
- Balances are computed (no stored balance columns). Use `fin_reservation_summary`, `fin_party_balances`, `fin_balances_list`, `fin_party_statement`, `fin_cash_account_summary`, `fin_account_movements`, `fin_reconcile`.
- Allocations must respect the document remainder, the party pool (credit/advance after refunds) and the reservation's remaining due/cost; keep the party lock order (party → document → reservation → account) in new functions.
- Legacy `_app` route names (`/finance`, `/treasury`, `/expenses`, ...) are taken; pick new paths for new screens.

## Hotel rate calendar (seasons, allotment, search)
- A `stay_rates` row is a season (scope, meal plan, currency, period, child prices); room prices live in `stay_rate_rooms` (weekday + optional weekend) and `stay_rate_dates` (one night). Never add price columns back to `stay_rates`.
- Night price = special date → weekend (hotel's `weekend_days`, ISO 1=Mon…7=Sun) → weekday. Only `ops_private.price_nights` / `price_summary` compute it; the client mirror (`nightPrice`, `stayTotal` in `features/operations/model.ts`) is for previews only.
- Bookings freeze totals (`sell_total`, `child_sell_total`, `free_sell_total`, `room_cost_totals`…) and nightly prices; `sell_unit` is a display average. Manual and amended prices are per night × nights.
- Allotment: write only via `set_allotment`; new stay functions must call `ops_private.take_allotment` (locks rows in order) and respect stop sale / `reservations.approve` for overbooking.
- Use `quote_stay`, `hotel_calendar` (≤ 62 days), `search_hotel_offers` (≤ 60 nights, 300 rows) and `pricing_request_add_offer`; `pricing_request_add_option` is revoked.
- Avoid DROP/DELETE in migrations (Supabase asks the owner to confirm); revoke instead.
- Hotel admin lives on one page `/hotel?id=&tab=info|prices|calendar` built from `features/hotels/*` (HotelForms, HotelSeasons, HotelCalendar). Don't add separate hotel price/calendar screens.
- Cost vs sell: cost seasons are written by contracting (`rates.manage` + `supplier_costs.view`), sell seasons only with `sell_prices.manage` (finance/GM) via `ops_private.can_write_rate`. Sell seasons link to their cost season (`cost_rate_id`). Minimum sell prices: `stay_rate_rooms.min_weekday_price/min_weekend_price`, `stay_rates.child_min_*`, `stay_rate_dates.min_price`; computed per night in `ops_private.price_nights_full` and returned as `min_total`/`min_avg` by `price_summary`. Booking lines freeze `min_total`; below it (or below cost) needs `discounts.approve` + reason.
- Hotels need `tax_id` + `commercial_registration` (unique via `tax_key`/`cr_key`, `md_ident_key` normalisation; trigger `md_private.accommodation_identity`). Use `hotel_find_duplicates` for live checks. Hotel files live in the private `hotel-documents` bucket at `{hotel_id}/{kind}/…` and are recorded in `accommodation_documents` (no updates/deletes; newest per kind is current). Cost seasons require all three kinds (`commercial_register`, `tax_card`, `contract`) — test fixtures must insert them (see `supabase/tests/hotels_rates.sql`).

## Hotel bookings (حجز فنادق)
- Page `/hotel-bookings?tab=hotels|awaiting|hotel|collect|confirmed|checkin|refund&open=<reservation>` built from `features/hotel-bookings/*`. A hotel booking is a normal reservation with one stay plus a `hotel_bookings` row holding the stage (`awaiting → hotel_confirmation → confirmed → checked_in`, or `cancelled`).
- Sections are derived on the server (`hotel_booking_board.section`): money still due → `collect`, arrival day (Cairo) → `checkin`, overpaid after check-in → `refund`, settled after check-in → `done` (tab «حجز مكتمل»). Don't store sections.
- Write only through `public.hotel_booking_*` RPCs (`book` — `create` is revoked, `set_rooms`, `record_payment`, `send_to_hotel`, `hotel_confirm`, `check_in`, `cancel`, `refund`). Permission `hotel_bookings.manage` (sales, operations, admin); payments also `receipts.create`; refunds finance only.
- Going to the hotel needs a payment > 0 and a receiver name for every room (`reservation_stay_rooms.guest_names`), except a group (more than 10 rooms, `ops_private.hb_is_group`), which may go first; check-in always needs every name. Room changes keep the agreed per-room price; a new room type is priced at today's sell/cost. After check-in `res_require_modify` blocks every edit.
- The agent may type the price agreed with the customer (`_sell_total`, whole stay): ≥ the minimum sell total (sum of rooms' `min_total`) and ≥ cost, above list allowed; it is spread over the room lines (`ops_private.hb_apply_total`).
- Hotel cover photos live in the public `hotel-photos` bucket (`accommodations.cover_path`), uploaded from the hotel page by `hotels.manage`. Demo hotels use bundled illustrations: `cover_path = 'static:demo/hotels/<place>.svg'` (files in `public/demo/hotels`, resolved by `coverUrl`).

## Rooming list (شيت المستلمين)
- Rooms keep `guest_names`, `guest_phones`, `guest_notes` (arrays by room index; trigger `hb_rooms_trim` keeps phones/notes ≤ qty). `hotel_booking_detail` returns them and `is_group`.
- The booking file has `RoomingListPanel` (`features/hotel-bookings/RoomingList.tsx`): download an .xlsx for the customer (`rooming-excel.ts`, exceljs loaded lazily: locked sheet, coloured cells to type in, hidden `typeId#n` key column, hidden `vx` sheet with the reservation id), upload it back with a preview (`rooming.ts` `planImport`), and a list for the hotel.
- Saving goes through `public.hotel_booking_rooming_import(reservation, rooms)`: one entry per booked room type with names/phones/notes arrays; more names than rooms adds rooms through `hb_set_rooms` (agreed price), a room type not in the booking is refused, fewer rows never remove rooms.

## Finance desk (لوحة الحسابات / تحصيل الحجوزات / مستحقات الدفع)
- Finance menu order: `/finance-desk` (start page, client-side aggregates of the queries below), `/collections`, `/transfer-checks`, `/payables`, urgent transfers, balances, vouchers, cash, sell pricing. Finance no longer gets links into the booking screens; it opens bookings with `BookingDialog` from its own pages.
- `/collections`: `booking_board('', q)` (hotels + services). Owed = sent to hotel/supplier and outstanding > 0; late = owed and started (`start_date ≤ today`); refunds = section `refund` (`features/finance-desk/model.ts`).
- `/payables`: `public.supplier_payables()` — per booking sent to the supplier (`hotel_confirmation|confirmed|checked_in`) with cost − paid > 0: cost (`reservation_line_totals`), paid (`fin_private.sup_paid`), open supplier-deposit requests, due date = `hotel_bookings.supplier_due_date` or arrival − `parties.payment_due_days` (default 3). Terms: `public.supplier_set_payment_days` (contracting `suppliers.edit`/`hotels.manage` or finance); per-booking date: `public.booking_set_supplier_due` (`transfer_requests.execute`). «اطلب تحويل» opens `/transfer-requests?pay=<ref>` with the deposit request prefilled.

## Statements of account (كشف الحساب)
- `/balances?side=customer|supplier&party=&currency=` lists balances; picking a party opens `StatementView` (`features/statements/*`) under the list: summary (bookings total, money in/out, closing balance), tabs «الحجوزات» (hotel/service, check-in/out, nights, meal, rooms with receiver names), «التحويلات» (method, account, transfer number, verification, bookings paid) and «كشف الحساب» (running ledger `fin_party_statement`). Period presets + from/to.
- Detail comes from `public.party_statement_detail(party, side, currency, from, to)` (statements.view/finance.view; suppliers also supplier_costs.view). Excel export (`features/statements/excel.ts`, exceljs lazily: الملخص / كشف الحساب / الحجوزات / التحويلات, RTL with totals); print/PDF uses print styles (all three sections, shell header hidden). Customer cards on `/customer-accounts` link to it.

## Transfer verification (تأكيد التحويلات)
- Every hotel-booking payment into a non-cashbox account opens a row in `fin_transfer_checks` (pending). Finance (`transfers.verify`: finance, GM, admin) reviews it on `/transfer-checks` via `public.transfer_verify(doc, received, note)`; anyone with that permission may review any transfer, including one they recorded (business decision).
- Not received → the receipt is reversed inside `ops_private.hb_verify_transfer` (allocations released, reversal document, cash movement back) and the booking shows the reason (`hotel_booking_detail.rejected_transfers`, `hotel_booking_flags`).
- A pending check counts only while its receipt is posted (`ops_private.hb_pending_transfers`). Check-in is blocked while one is pending; nothing else waits for it.

## Customer credit (عملاء كاش / كريديت)
- `parties.payment_mode` cash|credit and `credit_limit`; only `receipts.create` (finance) may change them (`md_private.party_credit_guard`, `public.customer_set_credit`).
- Balance = confirmed unallocated receipts (`fin_private.confirmed_credit`); a deposit by transfer (`public.customer_deposit`, booking team or finance) waits in `fin_transfer_checks` with `party_id` and no reservation until finance confirms it, then `ops_private.apply_customer_balance` spends it on open bookings.
- Credit bookings: balance first, then the limit (`ops_private.credit_status`, `hb_payment_block`); covered bookings are sent automatically (`hb_try_auto_send`), over the limit they wait in «انتظار التأكيد» until `public.hotel_booking_credit_approve` (finance).
- Customer who is also a supplier: finance moves supplier dues into customer balance with `public.party_netting` (internal `NET-<CUR>` cash account, method `netting`, excluded from payment accounts).
- Page `/customer-accounts` (balances, deposit, mode/limit, netting, over-limit approvals).

## Other bookings (حجوزات أخرى) and service suppliers
- Contracting registers suppliers and what they offer on `/service-suppliers` (`supplier_services`: flight, hajj, umrah, visa + countries, transport + from/to, other; no prices) via `public.service_supplier_save`.
- `/service-bookings`: search suppliers (`public.service_suppliers`), call for the price, book with `public.service_booking_create` (cost + sell, sell ≥ cost strictly). The booking is a reservation with one `reservation_extras` line (`service_kind`, `details` jsonb, `guest_names`, `persons`) and a `hotel_bookings` row with `kind = 'service'`.
- Same stages and screens as hotels (`Pipeline.tsx` is kind-aware through `kindWords`/`sectionLabel`); «تسكين» reads «تنفيذ الخدمة». Board: `public.booking_board(kind, q)`.

## Transfer requests (طلبات التحويل)
- `/transfer-requests?tab=mine|approval|urgent|refunds|all`. Any active employee creates a request (`public.transfer_request_create`): `customer_withdrawal` (≤ `fin_private.confirmed_credit`, deducted only when paid), `supplier_deposit` (booking's supplier, ≤ supplier due − paid − open requests via `ops_private.tr_deposit_room`), `other` (category mission|purchase|other). Source is «البنك» (no account) or a named cashbox.
- Supplier deposits fill themselves (`ops_private.tr_create`): with no payee typed, the supplier's saved payout account (`party_payout_accounts`, default for the currency first; `ops_private.tr_payout_for`) becomes the payee and is kept in `transfer_requests.payout_account_id`; the reason is written from the booking (`ops_private.tr_deposit_reason`: hotel, rooms, arrival, customer, amount vs cost, last payment date in Arabic dates) and the employee's text is an optional note under it. The form previews both with `public.transfer_request_deposit_preview` (account number masked for employees without finance/GM/contracting rights).
- Only `transfer_requests.approve` (general manager) decides (`transfer_request_decide`), optionally fixing the account. Finance (`transfer_requests.execute`) pays approved requests in «طلب تحويل عاجل» (`transfer_request_execute`): customer_refund / supplier_payment + supplier allocation / `expense` document. Bank payments need the transfer number and a receipt in the private `transfer-receipts` bucket at `{request_id}/…`.
- A paid deposit whose booking is cancelled is due back (`ops_private.tr_refund_due`, tab «مستحق على الموردين»); finance records the hotel's refund with `transfer_request_refund` (allocation released + supplier_refund). It is never applied to other bookings automatically.


## KPI dashboards (مؤشرات الأداء)
- `/workspace` is the company dashboard for `kpis.view_all` (GM, admin: `public.company_dashboard(month, demo)`), otherwise the employee's own KPIs. `/kpis?dept=` shows one department (`public.kpi_team`); any employee opens in a sheet (`public.kpi_person`).
- Department = the employee's role (`ops_private.kpi_dept`); metrics per group come from `ops_private.kpi_catalog` and actuals from `kpi_actuals` (EGP). The GM sets monthly targets (`kpi_set_target`, table `kpi_targets`); the success score is the average achievement of metrics that have a target (capped at 150%).
- Photos: public `avatars` bucket at `{user_id}/…` via `public.profile_set_avatar`; `static:demo/NN.svg` points to bundled demo portraits in `public/demo`.
- Demo data is flagged `is_demo` on profiles, parties, accommodations and cash accounts (seed in `supabase/seed/demo_data.sql`); dashboards take `_demo` to show/hide it.

## Language (عربي / English)
- `I18nProvider` (`src/lib/i18n`) switches `<html lang/dir>` and remounts the page; the choice is kept in `localStorage` (`vx.lang`). Arabic is the source text: use `t(arabic)` for strings in the `EN` dictionary (`src/lib/i18n/en.ts`, keyed by the exact Arabic) or `tr(ar, en)` inline. `PageHeader` translates its title/description automatically; plain helpers read `getLang()`.
- Use logical classes (`ms-/me-/start/end`) and `ltr:`/`rtl:` variants for direction-dependent icons.

## Company profile and customer documents (إعدادات الشركة / فاوتشر / عرض سعر / فاتورة / إيصال)
- One installation = one company. Its name, logo, colour, contacts, legal numbers, bank lines and document notes live in the single-row `public.company_profile` (read by every signed-in user; saved only through `public.company_profile_save(jsonb)` with `settings.edit`; keys left out keep their value; audited via `md_audit`). Never hard-code the company name in screens or documents — read `useCompany()` (`features/company/api.ts`). The legacy `company_settings` table stays quarantined.
- Logo: public `branding` bucket at `company/logo-<uuid>.<ext>` (`uploadLogo`), saved as `logo_path` with the form. Page `/company` (settings.edit edits, settings.view reads) with a live preview; the sidebar shows the company brand (`CompanyBrand`), falling back to the Valley X logo while the profile is the default.
- Documents come from `hotel_booking_detail` only (selling prices, never costs): `features/documents/*` — `Sheets.tsx` (A4 794×1123 RTL sheets: voucher, quote/invoice, receipt per payment), `model.ts` (lines, totals, Arabic amounts in words, WhatsApp numbers/messages, ASCII file names), `pdf.ts` (html-to-image + jsPDF loaded lazily; slightly long sheets shrink onto one page), `DocumentDialog.tsx` (preview + «واتساب» / «تنزيل PDF» / «طباعة»). WhatsApp: on phones the share sheet sends the PDF itself; on desktop the PDF downloads and `wa.me/<number>?text=` opens with the message (no WhatsApp API). Egyptian mobiles 01xxxxxxxxx → 201xxxxxxxxx.
- The booking file shows «المستندات» (`DocumentsBar`) and a «إيصال» button per payment. A voucher before hotel confirmation (or without a confirmation number) carries «غير مؤكد بعد». These are not tax e-invoices.

## Children in hotel bookings (الأطفال)
- Seasons price children by age and child order: `stay_rates.child_bands` `[{child_no 1..4, age_from, age_to (≤17.99), price, weekend_price?, min_price?, min_weekend_price?}]` per night (0 = free), validated/sorted by trigger `ops_private.stay_rate_child_bands` (no overlap per child; cost seasons drop minimums). A child outside every band falls back to the season's single `child_price`. Edited with `ChildBandsEditor` (`features/operations/child-bands.ts`) on cost seasons (hotel page) and sell seasons (`/sell-pricing`, «تطبيق الهامش» copies the cost bands; free stays free).
- `room_types.max_children` (reference data; a baby counts as a child). Bookings keep ages per room in `reservation_stay_rooms.child_ages` (one array per room). In each room the oldest child is the first child.
- `ops_private.hb_children_price(stay)` prices every child for the whole stay with `ops_private.child_stay_price` (same season per night as the rooms) into the existing stay totals (`children`, `child_sell_total`, `child_min_total`, `child_details`; cost `child_cost_total`) and `reservations.children`. Called by `hb_create` and by `hb_set_rooms` when the ages change (items may carry `children`; omitted = kept and trimmed to the rooms left). The agreed price (`hb_apply_total`) covers rooms + children: children keep their price, rooms take the rest.
- Booking form preview: `public.hotel_booking_child_quote` (selling prices only). `hotel_booking_detail` returns `rooms[].child_ages`, `rooms[].max_children` and `children {count, sell_total, lines}`; vouchers list children per room and invoices add a «أطفال» line per room type.

## Unified booking (حجز جديد) and the offers catalog
- `/new-booking` (`features/new-booking/*`) is the only place to create bookings: customer by phone (`public.customer_by_phone`; one match is picked, none = new customer), passengers (name + phone each, adult/child + age), then any mix of lines — contracted hotel (catalog + `quote_stay`/children quote, passengers placed in rooms, `autoAssign` fills rooms in typed order), external hotel, and transport/flight/visa/hajj/umrah from an offer or «خارجي» (supplier + cost + sell). `/hotel-bookings` and `/service-bookings` are follow-up only (their old booking tabs map to «انتظار التأكيد»).
- One call: `public.unified_booking_create(payload)` → `ops_private.ub_create`. Each line becomes its own reservation through the existing `hb_book` / `svc_create` (same pipeline, payments, finance), all tied by `reservations.group_id` → `booking_groups` (`idem_key` unique: the same key replays the stored result; the page makes a fresh key per booking with `newKey()`). Payload shape is documented on the function and built by `buildPayload` (passengers by index; hotel rooms carry `guests` per room).
- Every passenger becomes a customer (`ops_private.ub_person`: same phone + same name = same person, else a new individual). Passengers are stored in `reservation_guests` (`party_id`, `stay_id`/`extra_id`, `room_type_id`, `room_no`, `age`). In a hotel room the adults' names (joined with « + ») are the receiver (`guest_names`), the first adult's phone goes to `guest_phones`, and child passengers' ages become the room's `children` (priced by the hotel's bands).
- Individuals are told apart by phone: `parties.is_individual` (category prefix `IND`, trigger `md_party_individual`); unique names only for non-individuals (`parties_name_key_org_uq`). A new individual customer whose phone belongs to another name must be picked (`ops_private.ub_customer`).
- Outside transport (`TransportBooking.tsx`): route → transport suppliers on that route (`service_suppliers`, falls back to all transport suppliers) as cards with a call button → one way / round trip and dates → seats (any number; each seat a free name in `line.seatNames`, suggested from the passengers, sent as `seat_names` — the server then uses them as the booking's names and persons, and passengers whose name matches a seat stay linked), company seat price, agreed seat price, selling seat price → pickup place and time each way. Kept in the service `details` (`from, to, trip, return_date, seats, seat_price, seat_cost, seat_sell, go_place, go_time, back_place, back_time`); cost/sell totals and the title come from `transportTotals`.
- Outside flight (`FlightBooking.tsx`) follows the same steps: airports (suggestions `AIRPORTS`) → ticketing suppliers of kind flight as cards → one way / round trip → flight details each way (`airline, flight_no, time, arrival_time`, `return_*`, `class, baggage, pnr`) → tickets (count + company/agreed/selling ticket price) → a passport name per ticket (`seatNames` → `seat_names`). Totals/title/checks share `transportTotals`/`firstProblem` (words switch to tickets). Shared parts in `trip-parts.tsx`.
- Outside visa (`VisaBooking.tsx`): country (suggestions `VISA_COUNTRIES`) → visa suppliers that list that country (`service_suppliers` `_country`, falls back to all) → type / entries / processing chips, stay, expected travel date (`line.date`) and ready date → count + company/agreed/selling price per visa → a passport name per applicant (`seat_names`) → papers to collect (`details.papers`, `|`-separated, + `papers_note`).
- Pickup points are saved once per transport route on the supplier (`supplier_services.stops` `[{side go|back, place, time HH:MM}]`, cleaned by `ops_private.svc_stops`, edited with `StopsEditor` on «موردو الخدمات»; saving without `stops` keeps them). `service_suppliers` returns them; `routeStops` matches the typed route (the opposite direction swaps going/back), picking a company fills its first stop each way and the agent may change the time.
- External hotel = a service line with `service_kind = 'hotel'` and `details {external, hotel_name, city, check_in, check_out, meal_plan, rooms}`.
- Offers: `service_offers` (kind flight|visa|hajj|umrah|transport|other, supplier, currency, `pricing` person|booking, `sell_price`, `min_sell_price`, validity, `details`) + cost in `service_offer_costs` (RLS `supplier_costs.view`). Saved only by `public.service_offer_save(jsonb)` (`rates.manage` or `sell_prices.manage`; sell ≥ cost, cost ≤ minimum ≤ sell); listed by `public.service_offers_list(kind, q, on, all)` (cost only for `supplier_costs.view`). Page `/service-offers`. Booking an offer prices it per person (or per booking); below its minimum needs `discounts.approve`.
