-- rollback-only: the bookings sheet's «طلب تحويل» state, one open request per booking, the deadline
DO $t$
DECLARE emp text := 'ee115521-5bb9-473b-a97c-9de212895aa1'; gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        r text := ''; st jsonb; rid uuid; room numeric; q jsonb; qid uuid; o jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', emp, 'role', 'authenticated')::text, true);
  st := public.booking_deposit_status(ARRAY(SELECT reservation_id FROM public.hotel_bookings WHERE stage <> 'cancelled'));
  r := r || CASE WHEN jsonb_array_length(st) > 0 THEN '1:ok ' ELSE '1:FAIL ' END;
  SELECT (x->>'reservation_id')::uuid, (x->>'room')::numeric INTO rid, room
    FROM jsonb_array_elements(st) x WHERE x->>'status' = 'ok' AND (x->>'room')::numeric > 1 AND x->'open' = 'null'::jsonb LIMIT 1;
  IF rid IS NULL THEN RAISE EXCEPTION 'R:no booking with room'; END IF;
  -- 2 more than owed is refused
  BEGIN PERFORM public.transfer_request_create('supplier_deposit', room + 1, '', 'bank', NULL, NULL, '', NULL, rid, NULL, '', '', '1234567890');
    r := r || '2:FAIL ';
  EXCEPTION WHEN others THEN r := r || '2:ok '; END;
  -- 3 part of it, with a deadline
  q := public.transfer_request_create('supplier_deposit', round(room / 2, 2), '', 'bank', NULL, NULL, '', NULL, rid, NULL, '', '', '1234567890');
  qid := (q->>'id')::uuid;
  PERFORM public.transfer_request_pay_by_set(qid, (now() AT TIME ZONE 'Africa/Cairo')::date + 3);
  o := (SELECT x->'open' FROM jsonb_array_elements(public.booking_deposit_status(ARRAY[rid])) x);
  r := r || CASE WHEN o->>'ref' = q->>'ref' AND (o->>'pay_by')::date = (now() AT TIME ZONE 'Africa/Cairo')::date + 3
                  AND (public.transfer_requests_pay_by(ARRAY[qid])->0->>'pay_by')::date = (now() AT TIME ZONE 'Africa/Cairo')::date + 3
             THEN '3:ok ' ELSE '3:FAIL ' END;
  -- 4 a second request on the same booking is refused
  BEGIN PERFORM public.transfer_request_create('supplier_deposit', 1, '', 'bank', NULL, NULL, '', NULL, rid, NULL, '', '', '1234567890');
    r := r || '4:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'فيه طلب تحويل مفتوح%' THEN '4:ok ' ELSE '4:FAIL ' END; END;
  -- 5 a date in the past is refused
  BEGIN PERFORM public.transfer_request_pay_by_set(qid, (now() AT TIME ZONE 'Africa/Cairo')::date - 1); r := r || '5:FAIL ';
  EXCEPTION WHEN others THEN r := r || '5:ok '; END;
  -- 6 the GM can change it while approved-pending; the deadline cleared
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_request_pay_by_set(qid, NULL);
  r := r || CASE WHEN (SELECT pay_by FROM public.transfer_requests WHERE id = qid) IS NULL THEN '6:ok ' ELSE '6:FAIL ' END;
  RAISE EXCEPTION 'R:%', r;
END $t$;
