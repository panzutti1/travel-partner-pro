-- rollback-only: the 3% withholding reads as its own line on the running statement (run after 20261201130000)
BEGIN;
DO $t$
DECLARE n int; amt numeric; gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; f jsonb;
BEGIN
  SELECT count(*), coalesce(sum(payment), 0) INTO n, amt
  FROM fin_private.statement_entries_base((SELECT party_id FROM public.wht_entries LIMIT 1), 'supplier', 'EGP')
  WHERE descr LIKE 'خصم 3% تحت حساب الضريبة (إشعار خصم)%';
  IF n = 0 THEN RAISE EXCEPTION 'no withholding line'; END IF;
  IF amt <> (SELECT sum(amount) FROM public.wht_entries WHERE party_id = (SELECT party_id FROM public.wht_entries LIMIT 1)) THEN
    RAISE EXCEPTION 'amounts changed';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  f := public.cust_wht_quarter(2026, 4);
  IF f ? 'rows' IS NOT TRUE THEN RAISE EXCEPTION 'report'; END IF;
END $t$;
ROLLBACK;
