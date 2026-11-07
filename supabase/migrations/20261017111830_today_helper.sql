-- Applied 17 Oct 2026 via the SQL editor (not in Supabase migration history; registered with this version).
-- Cairo "today", used by the workflow functions that follow.
create or replace function public._today() returns date language sql stable as $$ select (now() at time zone 'Africa/Cairo')::date; $$;
