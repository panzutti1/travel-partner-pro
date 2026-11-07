-- Applied via the Supabase MCP (full bodies live in the migration history):
-- booking_comments, booking_followers, inbox_items (+RLS), private bucket «booking-chat»,
-- chat_thread / chat_post / chat_delete / chat_follow / chat_mentionables and notif_* RPCs,
-- triggers: reservation_events → followers, hr_leave_requests → approvers / employee.
SELECT 1;
