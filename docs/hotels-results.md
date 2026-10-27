# Hotel rate calendar, allotment and hotel search (between Phase 4 and Phase 5)

Owner request (2026-10-26): hotels priced like Booking.com, with the booking team able to search by city, date and price and book several rooms.

## Owner decisions (2026-10-26)
- Finance screens were finished first.
- Weekend nights are set **per hotel**. The default is Thursday and Friday nights.
- Prices are entered **by hand per room type**; there is no automatic formula. The Excel rules remain only as an optional "fill from the double price" helper.
- Allotment (rooms available per night) is **tracked**.

## Price model
- **Season** (`stay_rates`):
  - fields: hotel, cost/sell, scope, meal plan, currency, first night to last night, child price, child weekend price;
  - sell scope: general / customer category / one customer;
  - cost scope: the supplier we buy from.
- **Room prices** (`stay_rate_rooms`): for each room type, a weekday price and an optional weekend price (empty = same as weekday). A room type without a row is not sold in that season.
- **Special days** (`stay_rate_dates`): a price for one room type on one night inside the season, e.g. New Year's Eve or Eid.
- **Night price order:** special day, then weekend (when the night falls on one of the hotel's weekend days), then weekday.
  - A stay is priced night by night, so it can cross two seasons.
  - The priority between customer, category and general prices is still applied per night.
- **Frozen in the booking:** each stay keeps:
  - its exact totals: `sell_total` per room line, child and free-room totals, and the cost totals;
  - the nightly prices.

  Later rate changes never touch existing bookings. A manual price is per night and applies to every night.

## Allotment
- `room_allotments`: one row per hotel, room type and night, holding a room count and a stop-sale flag. It is edited through `set_allotment` (contracting or hotel managers) over a date range, optionally on chosen weekdays only.
- Every live booking line holds rooms, drafts included. Cancelled lines release them.
- A night with no allotment row is **on request**: it can be booked, but the hotel must confirm it.
- **Overbooking** (booking more rooms than are free):
  - is rejected for everyone except users with `reservations.approve` (GM), whose overbooking is logged on the reservation;
  - **stop sale** blocks everyone.
- Concurrency: the allotment rows are locked in a fixed order before counting. In a test, 6 parallel sessions raced for the last room and exactly one won (`supabase/tests/hotels_concurrency.md`).

## Geography
- `governorates`: the 27 Egyptian governorates.
- `destinations` (cities and resorts) now link to a governorate; 28 tourist destinations are seeded (Hurghada, El Gouna, Sharm El Sheikh, Dahab, Marsa Alam, North Coast, Ain Sokhna, Galala, Luxor, Aswan…).
- Hotels already link to a destination.

## Cost vs sell pricing (owner request 2026-10-27)
- **Contracting** enters only **cost** prices, on the hotel page: tab 1 «الغرف وأسعار التكلفة» has the room types plus the cost per room type per night (weekday / weekend), by date range, with special days.
- **Finance** prices each cost period on the new **«تسعير البيع»** screen (`/sell-pricing`, permission `sell_prices.manage`: finance, GM, admin):
  - each card shows the cost per room type;
  - finance enters the **sell price** and the **minimum sell price** for weekday and weekend, plus the child prices;
  - an optional helper fills the prices from the cost with a % or fixed margin;
  - sell prices can carry special days with a minimum, and a customer or category can get its own price;
  - cells below cost are shown in red;
  - the filter "بحاجة لتسعير" lists cost periods that still have no sell price.
- The sell season is linked to its cost season (`stay_rates.cost_rate_id`) and covers the same dates, meal plan and currency.
- **Rule when booking:**
  - Sales may sell at any price between the minimum and the sell price, with no approval and no reason.
  - Below the minimum, or below cost, needs the GM (`discounts.approve`) and a written reason.
  - The minimum is frozen on each booking line (`min_total`), so amendments follow the same rule.
  - An empty minimum means the minimum equals the sell price.
- Database enforcement:
  - sell rows can be written only with `sell_prices.manage`; cost rows need `rates.manage` and `supplier_costs.view`;
  - a minimum above the sell price is rejected;
  - the migrations are `hotels_c_sell_pricing_minimum` and `hotels_c2_fix_child_min_variable`.

## The hotel itself as the supplier (owner request 2026-10-27)
- When entering a cost price, «نشتري من» defaults to **the hotel itself**; an agency is chosen only when buying through an intermediary.
- If the hotel has no supplier account yet, `hotel_ensure_supplier` creates one automatically:
  - the account uses the HTL category (code `HTL-xxxx`), the hotel's name, currency and address;
  - it is linked to the hotel;
  - if a party with the same name already exists, that party is reused and gains the hotel-supplier role.
- Only contracting or hotel managers can call it.
- Tested live and rolled back. All 4 checks passed:
  - sales is refused;
  - the account is created once and linked;
  - a cost price can be saved against the hotel itself;
  - a party with the same name is reused, with no duplicate.

## Hotel registration controls (owner request 2026-10-27)
- **Several price periods at once:** "إضافة أسعار تكلفة" opens one form with as many periods as needed (e.g. 1–30 Nov one price, 1 Dec–1 Jan another).
  - Each new period starts the night after the previous one ends and copies its prices, ready to edit.
  - Overlapping periods are rejected before anything is saved.
  - If a period fails after the earlier ones were saved, the form says which periods were saved; saving again completes the rest.
- **New room types from the hotel page:** «+ نوع جديد» in the room-type list.
  - Fields: code (e.g. QUAD), name and capacity.
  - Contracting (`hotels.manage`) may now add room types, not only settings admins.
- **No duplicate hotels:**
  - The tax number and commercial registration are required for new hotels and unique; they are normalised (Arabic digits and separators ignored) and cannot be cleared once set.
  - While typing, the form shows any hotel with the same name, tax number or commercial registration, with a link to it; a matching tax number or commercial registration blocks saving.
  - The hotel's auto-created supplier account copies both numbers.
- **Required documents:** commercial register, tax card and contract are uploaded with a new hotel. Files are kept in a private storage bucket, PDF or image, up to 10 MB each.
  - Opening, uploading, history: the «بيانات الفندق والمستندات» tab lists them, opens them through short-lived links, and accepts new versions (old versions stay).
  - Enforcement: **cost prices cannot be entered for a hotel until all three documents exist**, and the hotel page shows a red warning while any are missing.
  - Who sees the files: contracting / hotel managers and anyone with `supplier_costs.view` (finance, GM); sales does not.
- Existing hotels without these numbers (e.g. "test", "moaz") show a warning; the numbers become required the next time the hotel is edited.
- Migration: `hotels_e_identity_documents_room_types`.
- Tests:
  - `hotels_identity_docs.sql` 13/13;
  - `hotels_rates.sql` 26/26, re-run with the new fixtures.

## Hotel payout accounts (owner request 2026-10-27)
- The hotel page has a «حسابات التحويل للفندق» section on the «البيانات والحسابات والمستندات» tab. It holds as many accounts as needed:
  - kinds: bank account, InstaPay or wallet;
  - details: holder name, bank, branch, account number, IBAN, SWIFT, wallet / phone, InstaPay address, currency, label, notes;
  - one default account per currency;
  - accounts are deactivated, never deleted;
  - each detail has a copy button.
- The accounts belong to the hotel's supplier account (`party_payout_accounts`). If that account does not exist yet, it is created automatically on the first save.
- The same accounts appear as a reminder in the supplier payment and payment request vouchers when the supplier is chosen.
- Permissions:
  - edit: contracting / hotel managers (`suppliers.edit` or `hotels.manage`);
  - read: also finance, GM and anyone with `supplier_costs.view`;
  - sales and operations do not see them.
- Every create and change is audited (old and new values), because changed bank details are a fraud risk.
- Migration: `supplier_payout_accounts`.
- Test: `supabase/tests/payout_accounts.sql`, 5/5.

## Screens

**One hotel section (owner request 2026-10-27):** everything for adding and editing a hotel and its prices is in one place. Open **Hotels** and click a hotel to get `/hotel?id=`, which has three tabs:
1. **Data & rooms**: main data (edit dialog with weekend days), plus the room types the hotel offers, edited inline.
2. **Prices**: the hotel's seasons with the room-price grid, copy to a new period, and special days.
3. **Calendar & available rooms**: month grid, with the allotment and stop-sale editor.

New hotels open straight on their page after saving. `/rates` now holds only transfer prices, and `/hotel-calendar` was removed (its content is tab 3). Booking stays separate (hotel search, add stay on the reservation).

Details of each part:
- **Hotels** (`/accommodations`):
  - filters by governorate and city;
  - the city list in the hotel form is grouped by governorate;
  - weekend-day picker per hotel;
  - a calendar button on each row.
- **Reference data:**
  - a new "Governorates" tab;
  - "Cities & destinations" with a governorate select.
- **Prices** (tab 2 of `/hotel`):
  - each season shows a room-type grid (weekday / weekend price per night) plus the child row;
  - a "fill TBL/SGL/child from DBL" helper uses the Excel rules and can be edited afterwards;
  - "copy to a new period";
  - a special-days dialog (a price per night for a date range, optionally only some weekdays, for one or all room types).
- **Hotel calendar** (tab 3 of `/hotel`):
  - month grid per room type showing the sell price per night, special-day marker, weekend shading, cost (with permission), and available / allotment;
  - "on request" when there is no allotment;
  - clicking a day opens the allotment / stop-sale editor.
- **Hotel search** (`/hotel-search`):
  - filters: dates, governorate, city, name, meal plan, stars, currency, number of rooms, maximum average per night, optional customer price, and "available only";
  - results are grouped by hotel, cheapest first, with the stay total and average per room type and meal plan, plus availability;
  - "Book" opens a new reservation, or "Add to reservation" when the search was opened from one; the stay dialog then opens pre-filled.
- **Add stay** (reservation page):
  - quotes automatically when hotel and dates are set;
  - shows per room type the average per night, the total, cost (with permission) and availability;
  - nightly breakdown;
  - overbooking warning;
  - room types are limited to the hotel's own.
- **Stay cards:** average and total per room line, plus the frozen per-night prices.
- **Pricing-request offers:** cost and sell grids per room type (weekday / weekend). Each sell cell shows the cost underneath it.

## Verification (all live, rolled back)
- `supabase/tests/hotels_rates.sql`: 26/26 checks — seasons, overlap, nightly pricing across seasons, weekend and special days, cost hiding, allotment hold and release, overbooking rule, stop sale, search.
- `supabase/tests/hotels_ui_paths.sql` (19/19, re-run 2026-10-27 after the sell-pricing change): the exact table and RPC calls the screens make, run as contracting, finance, sales, GM and admin users. It now also covers the cost/sell split, the minimum sell price, and the rule that below the minimum needs the GM. Earlier checks:
  - season upsert and room removal;
  - special-day upsert and delete;
  - allotment;
  - calendar and search totals;
  - weekend-day change;
  - governorate and city.

  All 11 checks passed. Check 10 needs the hotels-manager role, so it was confirmed in a second run as contracting.
- `supabase/tests/phase3_reservations.sql` (31/31) and `supabase/tests/phase4_finance.sql` (44/44) re-run on the new price model, with the same Excel figures (37,721.25 sell / 34,627.50 cost).
- Last-room race: `supabase/tests/hotels_concurrency.md`.
- Frontend:
  - `tsc` clean;
  - vitest 37/37 (new tests for the nightly price order, the fill helper, stay totals and the price grid);
  - `vite build` OK;
  - eslint clean on the changed areas.

## Migrations
- `20261026213829_hotels_a_geography_rates_allotment.sql`
- `20261026214125_hotels_b1_nightly_pricing_core.sql`
- `20261026214321_hotels_b2_quote_and_add_stay.sql`
- `20261026214619_hotels_b3_amend_offers_search.sql`

The old `pricing_request_add_option` is kept, but EXECUTE on it is revoked. Use `pricing_request_add_offer`.
