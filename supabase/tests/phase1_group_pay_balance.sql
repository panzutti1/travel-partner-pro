-- Decision 5 (owner 2026-11-22): spending a customer's balance on an EXISTING booking (booking_group_pay) needs
-- customer_credit.apply; at booking creation (ub_pay) the booking team keeps it. ROLLBACK-ONLY.
BEGIN;
\i supabase/pending/phase1_financial_corrections.sql
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN 'no error'; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.res', (SELECT id::text FROM reservations ORDER BY created_at DESC LIMIT 1), true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE q text := 'SELECT public.booking_group_pay(%L, %L, %L::jsonb)'; e1 text; e2 text; e3 text;
BEGIN
  -- a sales user (هاجر)
  PERFORM set_config('request.jwt.claims','{"sub":"7bb5e679-2845-409c-8c53-5360abe139dd","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','7bb5e679-2845-409c-8c53-5360abe139dd',true);
  e1 := pg_temp.err(format(q, gen_random_uuid(), current_setting('t.res'), '{"use_balance":{"EGP":100}}'));
  e2 := pg_temp.err(format(q, gen_random_uuid(), current_setting('t.res'), '{"payments":[]}'));
  -- the GM
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  e3 := pg_temp.err(format(q, gen_random_uuid(), current_setting('t.res'), '{"use_balance":{"EGP":100}}'));
  IF NOT (e1 LIKE '%على حجز موجود%' AND e2 NOT LIKE '%على حجز موجود%' AND e3 NOT LIKE '%على حجز موجود%') THEN
    RAISE EXCEPTION 'FAIL: % | % | %', e1, e2, e3;
  END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
ROLLBACK;
