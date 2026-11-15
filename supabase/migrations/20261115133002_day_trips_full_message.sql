-- A full trip day is approved by whoever has reservations.approve (the GM / admin): say so plainly.
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.trip_price(uuid,jsonb,date)'::regprocedure);
  patched := replace(src, 'كاملة (فاضل % من %) — محتاجة موافقة مدير الحجوزات', 'كاملة (فاضل % من %) — الحجز فوق العدد محتاج موافقة المدير');
  IF patched = src THEN RAISE EXCEPTION 'patch failed: trip_price'; END IF;
  EXECUTE patched;
END $$;
