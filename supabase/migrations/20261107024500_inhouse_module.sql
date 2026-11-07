-- In-House module (already applied to the project via the MCP migration `inhouse_module`).
-- Additive only: two timestamps/users for the actual check-out and a snapshot of rooms/guests at check-in.
-- Everything else is derived from hotel_bookings.stage (awaiting → hotel_confirmation → confirmed → checked_in).
--   pending_supplier = stage hotel_confirmation   | upcoming = stage confirmed (supplier confirmed)
--   in_house = stage checked_in, no checked_out_at | checked_out = checked_out_at set
--   no_show = flagged (no_show_at) or confirmed with the arrival day already past, never checked in
--   cancelled = stage cancelled / stay cancelled (excluded everywhere)
-- Functions: ops_private.inhouse_base / inhouse_close (auto check-out at noon on the departure day, hourly cron
-- vx-inhouse-close and on every read) / hb_check_out / inhouse_daily / inhouse_overview / inhouse_bookings /
-- inhouse_report, with public invoker wrappers inhouse_overview, inhouse_bookings, inhouse_report,
-- hotel_booking_check_out. Reading needs ops_private.hb_can_view(); check-out needs hb_require().
-- See the migration in the project's migration history for the full function bodies.
ALTER TABLE public.hotel_bookings
  ADD COLUMN IF NOT EXISTS checked_out_at timestamptz,
  ADD COLUMN IF NOT EXISTS checked_out_by uuid,
  ADD COLUMN IF NOT EXISTS occ_rooms integer,
  ADD COLUMN IF NOT EXISTS occ_guests integer;
