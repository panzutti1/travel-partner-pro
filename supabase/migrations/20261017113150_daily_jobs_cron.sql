-- Applied 17 Oct 2026 via the SQL editor (not in Supabase migration history; registered with this version).
-- Hourly job: expire rates, expire stale price requests, send payment reminders, refresh payment statuses
create extension if not exists pg_cron;
select cron.schedule('valleyx-daily-jobs', '5 * * * *', $cron$ select public.run_daily_jobs(); $cron$);
