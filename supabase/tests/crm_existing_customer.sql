-- crm_existing_customer (migration 20261211203235): rollback-only. On production 2026-12-11 it matched exactly
-- 4 leads (CRP-0065, CRP-0032, CRP-0022, CRP-0071) and every crm_row still carries its old keys.
BEGIN;
DO $t$
DECLARE n int;
BEGIN
  IF (SELECT count(*) FROM public.crm_leads l
       WHERE (ops_private.crm_row(l) ? 'owner_name') AND (ops_private.crm_row(l) ? 'last_note') AND (ops_private.crm_row(l) ? 'customer'))
     <> (SELECT count(*) FROM public.crm_leads) THEN
    RAISE EXCEPTION 'R:FAIL keys missing';
  END IF;
  SELECT count(*) INTO n FROM public.crm_leads l WHERE l.party_id IS NOT NULL AND jsonb_typeof(ops_private.crm_row(l)->'customer') = 'object';
  IF n > 0 THEN RAISE EXCEPTION 'R:FAIL a converted lead is flagged'; END IF;
  RAISE EXCEPTION 'R:ok %', (SELECT count(*) FROM public.crm_leads l WHERE jsonb_typeof(ops_private.crm_row(l)->'customer') = 'object');
END $t$;
ROLLBACK;
