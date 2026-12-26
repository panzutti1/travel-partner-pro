-- Valley X — make a restored copy harmless. LOCAL / STAGING ONLY.
-- Refuses unless the session sets vx.env=staging (production sessions never do):
--   PGOPTIONS='-c vx.env=staging' psql "$TARGET" --single-transaction -v ON_ERROR_STOP=1 -f neutralize.sql
-- What a copy could otherwise do on its own, and what this stops:
--   * 9 cron jobs (hourly daily-jobs / in-house close, FX fetch from open.er-api.com, cheque / HR / strategy notices)
--   * the FX fetch through the http extension (cron is its only caller)
--   * email: the app only opens the employee's own mail program (nothing is sent by the server); the retired
--     send-email function is not deployed to copies, and a stuck 'sending' row is closed here
--   * payments: Valley X has no payment gateway — nothing to stop
--   * supplier links: tokens in a copy point at the copy's URL only; nothing is sent from the database
DO $guard$
BEGIN
  IF coalesce(current_setting('vx.env', true), '') <> 'staging' THEN
    RAISE EXCEPTION 'refused: vx.env is not staging (this script never runs on production)';
  END IF;
END
$guard$;

UPDATE cron.job SET active = false WHERE active;

UPDATE public.email_outbox SET status = 'failed', error = 'closed in a restored copy'
 WHERE status = 'sending';

-- the FX fetch can only run through cron; make sure no role but the owner can call it by hand either
REVOKE EXECUTE ON FUNCTION ops_private.fx_fetch() FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.zz_environment (
  env text PRIMARY KEY,
  marked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.zz_environment ENABLE ROW LEVEL SECURITY;
-- readable (never writable) by any role granted SELECT, e.g. the dedicated database-test role (ops/ci/db-tests.sh)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'zz_environment'
                 AND policyname = 'zz_environment_read') THEN
    CREATE POLICY zz_environment_read ON public.zz_environment FOR SELECT USING (true);
  END IF;
END $$;
INSERT INTO public.zz_environment (env) VALUES ('staging') ON CONFLICT (env) DO NOTHING;

SELECT 'cron_active' AS check, count(*) FILTER (WHERE active)::text AS value FROM cron.job
UNION ALL SELECT 'outbox_sending', count(*) FILTER (WHERE status = 'sending')::text FROM public.email_outbox
UNION ALL SELECT 'environment', string_agg(env, ',') FROM public.zz_environment;
