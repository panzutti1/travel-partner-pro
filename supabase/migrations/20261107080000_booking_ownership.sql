-- Applied via the Supabase MCP (full bodies live in the migration history):
-- reservations.owner_id (backfilled from created_by, defaulted on insert), role reservations_manager,
-- permissions reservations.view_all / reservations.assign, RLS on reservations + hotel_bookings by owner,
-- booking_board / hb_board / hb_detail filtered by owner, reservation_assign / reservation_assignees RPCs.
SELECT 1;
