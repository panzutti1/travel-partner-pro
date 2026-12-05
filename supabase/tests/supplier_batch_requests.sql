-- «طلب تحويل للمورد» on «مستحقات الدفع» (owner 2026-12-05): one request for several bookings of a supplier.
-- Rollback-only: everything is undone by the final RAISE. Run as one statement.
DO $t$
DECLARE s record; r jsonb; ids uuid[]; e text; acc uuid; meth uuid; pay jsonb; n int;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', 'role', 'authenticated')::text, true);
  SELECT x->>'supplier_id' sid, x->>'currency' cur,
         array_agg((x->>'request_reservation_id')::uuid ORDER BY x->>'request_ref') rids,
         array_agg((x->>'request_room')::numeric ORDER BY x->>'request_ref') rooms
    INTO s
    FROM jsonb_array_elements(ops_private.supplier_group_payables_core(NULL)) x
   WHERE x->>'status' = 'ok' AND (x->>'request_room')::numeric > 1
   GROUP BY 1, 2 HAVING count(*) >= 2 LIMIT 1;
  IF s.sid IS NULL THEN RAISE EXCEPTION 'SKIP: no supplier with two open bookings'; END IF;

  r := public.transfer_request_batch_create(s.sid::uuid, s.cur, jsonb_build_array(
         jsonb_build_object('reservation_id', s.rids[1], 'amount', s.rooms[1]),
         jsonb_build_object('reservation_id', s.rids[2], 'amount', round(s.rooms[2] / 2, 2))),
         'bank', NULL, 'Test', 'Bank', '123', '', NULL);
  IF r->>'batch_ref' NOT LIKE 'TB%' OR jsonb_array_length(r->'requests') <> 2 THEN RAISE EXCEPTION 'batch not made %', r; END IF;
  ids := ARRAY[(r->'requests'->0->>'id')::uuid, (r->'requests'->1->>'id')::uuid];

  -- no second request on the same booking, never above what is owed, never twice in one request
  BEGIN PERFORM public.transfer_request_batch_create(s.sid::uuid, s.cur,
          jsonb_build_array(jsonb_build_object('reservation_id', s.rids[1], 'amount', 1)), 'bank', NULL, 'a', 'b', '1', '', NULL);
  EXCEPTION WHEN others THEN e := SQLERRM; END;
  IF e IS NULL OR e NOT LIKE '%طلب تحويل مفتوح%' THEN RAISE EXCEPTION 'duplicate allowed: %', e; END IF;

  -- the open request shows on «مستحقات الدفع» with its batch
  IF (public.payables_open_requests(ARRAY[s.rids[1]])->0->>'batch_ref') IS DISTINCT FROM r->>'batch_ref' THEN
    RAISE EXCEPTION 'open request missing';
  END IF;

  -- one approval approves both; approving again from the other row is a no-op
  PERFORM public.transfer_request_decide_all(ids[1], true, NULL, '');
  SELECT count(*) INTO n FROM transfer_requests WHERE id = ANY (ids) AND status = 'approved';
  IF n <> 2 THEN RAISE EXCEPTION 'not both approved'; END IF;
  IF (public.transfer_request_decide_all(ids[2], true, NULL, '')->>'already') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'second approve failed';
  END IF;

  -- one payment pays both, same transfer number, one document per booking
  SELECT id INTO acc FROM cash_accounts WHERE currency = s.cur AND kind <> 'cashbox' AND is_active AND code NOT LIKE 'NET-%' LIMIT 1;
  SELECT id INTO meth FROM payment_methods WHERE kind NOT IN ('cash', 'hotel_direct') AND code <> 'wht' AND is_active LIMIT 1;
  pay := public.transfer_request_pay_all(gen_random_uuid(), ids[2], meth, acc, 'T-BATCH', '', NULL, '{}', '', NULL, 0);
  SELECT count(*) INTO n FROM transfer_requests q JOIN fin_documents d ON d.id = q.document_id
   WHERE q.id = ANY (ids) AND q.status = 'executed' AND d.transfer_ref = 'T-BATCH';
  IF n <> 2 OR (pay->>'count')::int <> 2 THEN RAISE EXCEPTION 'not paid as one: % %', n, pay; END IF;

  RAISE EXCEPTION 'OK: batch % paid as % (rolled back)', r->>'batch_ref', pay->>'ref';
END $t$;
