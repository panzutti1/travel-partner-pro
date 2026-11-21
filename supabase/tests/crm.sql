-- rollback-only: CRM import → calls → not interested with hope → convert to customer; reports (raises R:ok)
DO $$
DECLARE imp jsonb; l jsonb; lid uuid; lid2 uuid; c jsonb; rep jsonb; so jsonb; n int;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  imp := public.crm_import('[{"company":"شركة النخبة تست","phone":"01055554441","contact_name":"أ. حسام","city":"القاهرة"},
                             {"company":"هيئة تست","phone":"01055554442","kind":"authority"},
                             {"company":"مكرر","phone":"010-5555-4441"},
                             {"company":"x","phone":""}]'::jsonb, 'معرض السياحة', ARRAY['bb05656c-e8fd-46cb-ad56-10e4164d2dc2']::uuid[]);
  IF (imp->>'added')::int <> 2 OR (imp->>'skipped')::int <> 1 OR (imp->>'bad')::int <> 1 THEN RAISE EXCEPTION 'R:import %', imp; END IF;
  RESET ROLE;
  SELECT id INTO lid FROM crm_leads WHERE phone_key = '01055554441';
  SELECT id INTO lid2 FROM crm_leads WHERE phone_key = '01055554442';
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.crm_log(lid, 'no_answer', '', null, '', null);
    RAISE EXCEPTION 'R:no_answer without next call should fail';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  l := public.crm_log(lid, 'no_answer', 'مردش', now() + interval '2 hours', '', null);
  IF (l->>'last_note') <> 'مردش' OR l->>'next_call_at' IS NULL THEN RAISE EXCEPTION 'R:last note / next %', l; END IF;
  IF jsonb_array_length(public.crm_due()->'soon') <> 0 THEN RAISE EXCEPTION 'R:soon should be empty'; END IF;
  IF l->>'stage' <> 'contacted' OR (l->>'calls')::int <> 1 THEN RAISE EXCEPTION 'R:noanswer %', l->>'stage'; END IF;
  l := public.crm_log(lid, 'interested', 'عايزين عمرة', now() + interval '1 day', '', null);
  IF l->>'stage' <> 'interested' THEN RAISE EXCEPTION 'R:int'; END IF;
  BEGIN
    PERFORM public.crm_log(lid2, 'not_interested', '', null, '', false);
    RAISE EXCEPTION 'R:noreason';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  l := public.crm_log(lid2, 'not_interested', '', now() + interval '30 days', 'السعر', true);
  IF l->>'stage' <> 'later' OR l->>'lost_reason' <> 'السعر' THEN RAISE EXCEPTION 'R:later %', l; END IF;
  c := public.crm_convert(lid, 'اتفقنا');
  RESET ROLE;
  IF (SELECT stage FROM crm_leads WHERE id = lid) <> 'won'
     OR (SELECT is_customer FROM parties WHERE id = (c->>'party_id')::uuid) IS NOT TRUE THEN RAISE EXCEPTION 'R:convert %', c; END IF;
  SET LOCAL ROLE authenticated;
  rep := public.crm_report(null, null);
  so := public.staff_overview('bb05656c-e8fd-46cb-ad56-10e4164d2dc2');
  n := public.crm_assign(ARRAY[lid2], null);
  RESET ROLE;
  BEGIN UPDATE crm_activities SET note = 'x' WHERE lead_id = lid; RAISE EXCEPTION 'R:guard'; EXCEPTION WHEN sqlstate '42501' THEN NULL; END;
  IF (rep->'staff'->0->>'won')::int < 1 OR (so->'crm'->>'calls')::int < 3 OR n <> 1 THEN RAISE EXCEPTION 'R:report'; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
