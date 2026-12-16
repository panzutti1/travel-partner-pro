ALTER TABLE public.reservation_payment_plans ADD COLUMN IF NOT EXISTS collection_explicit boolean NOT NULL DEFAULT false;
ALTER TABLE public.customer_installments ADD COLUMN IF NOT EXISTS collection_targets jsonb NOT NULL DEFAULT '[]'::jsonb, ADD COLUMN IF NOT EXISTS collection_baseline jsonb;
DO $patch$
DECLARE f text := pg_get_functiondef('ops_private.pay_way_hotel_sync(uuid,boolean)'::regprocedure); old text := 'BEGIN';
BEGIN
 IF position('collection_explicit' in f)=0 THEN
  IF position(old in f)=0 THEN RAISE EXCEPTION 'pay_way_hotel_sync definition changed'; END IF;
  f := replace(f, old, E'BEGIN\n  IF EXISTS (SELECT 1 FROM public.reservation_payment_plans p WHERE p.reservation_id = _res AND p.collection_explicit) THEN RETURN; END IF;');
  EXECUTE f;
 END IF;
END $patch$;