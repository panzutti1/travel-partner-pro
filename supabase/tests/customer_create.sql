-- rollback-only: «عميل جديد» with kind + data (raises R:ok at the end)
DO $$
DECLARE a jsonb; b jsonb; c jsonb; n int; pt public.parties;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  a := public.customer_create('authority','هيئة اختبار زد','01001234567',
     '{"email":"Info@Test-Auth.eg","tax_id":"123-456","address":"القاهرة","contact_name":"م. سامي","contact_phone":"01112223334","contact_job":"مدير المشتريات","phone2":"0225550000","notes":"عميل حكومي"}');
  RESET ROLE;
  SELECT * INTO pt FROM public.parties WHERE id = (a->>'id')::uuid;
  SELECT count(*) INTO n FROM public.party_contacts WHERE party_id = pt.id;
  IF a->>'kind' <> 'authority' OR pt.tax_id <> '123-456' OR pt.notes <> 'عميل حكومي' OR n <> 3 THEN RAISE EXCEPTION 'R:bad1 % % %', a, pt.tax_id, n; END IF;
  SET LOCAL ROLE authenticated;
  b := public.customer_create('individual','فرد اختبار زد','01009998887','{"email":"x@y.com","address":"الجيزة"}');
  c := public.customer_create('individual','فرد اختبار زد','01009998887','{"address":"تاني"}');
  RESET ROLE;
  IF b->>'kind' <> 'individual' OR (c->>'existed')::boolean IS NOT TRUE OR c->>'id' <> b->>'id'
     OR (SELECT address FROM public.parties WHERE id=(b->>'id')::uuid) <> 'الجيزة' THEN RAISE EXCEPTION 'R:bad2 % %', b, c; END IF;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.customer_create('','x y','0100000000','{}');
    RAISE EXCEPTION 'R:nokind';
  EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  RESET ROLE;
  RAISE EXCEPTION 'R:ok';
END $$;
