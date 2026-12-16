-- R26-00008 (owner 2026-12-16): the outside hotel «امواج بيتش سوما باى» (16–21 Dec) was booked
-- «مباشر مع الفندق» with the hotel as its supplier, but it was really bought through the agency
-- «الفا ستار» (CRP-0046). Data fix only, no function changes:
--   1. the line's supplier becomes الفا ستار and its channel «عن طريق وسيط» (prices, cost, rooms,
--      dates and check-in unchanged);
--   2. an event on the booking says what changed and why;
--   3. ledger_sync posts the usual «تسوية إيراد/تكلفة حجز» entry that moves the 33,750 cost
--      on 2100 from the hotel to الفا ستار (same amount, revenue / cost untouched).
-- The supplier payment PY26-00044 (reversed by finance as RV26-00017) is NOT touched here.
DO $$
DECLARE
  _res   constant uuid := '463e3dca-d972-4da3-9b89-78badfa53b9c';  -- R26-00008
  _line  constant uuid := '827d0358-dee9-4fc1-b541-43978912a347';  -- outside hotel line
  _hotel constant uuid := '15dffaa4-6f08-43b9-a1e1-7a48dadceb6b';  -- امواج بيتش سوما باى
  _alpha constant uuid := 'ae8cf21c-6a42-4639-b4e8-c6d18d7ee8a7';  -- الفا ستار CRP-0046
BEGIN
  UPDATE public.reservation_extras
     SET supplier_party_id = _alpha,
         details = jsonb_set(details, '{channel}', '"intermediary"')
   WHERE id = _line
     AND reservation_id = _res
     AND supplier_party_id = _hotel
     AND details->>'channel' = 'direct';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'R26-00008: the line is not as expected (already fixed or changed) — nothing done';
  END IF;

  INSERT INTO public.reservation_events (reservation_id, line_kind, line_id, event, reason, details)
  VALUES (_res, 'extra', _line, 'supplier_changed',
          'الحجز كان المفروض خارجي عن طريق وسيط الفا ستار مش مباشر مع الفندق',
          jsonb_build_object(
            'before', jsonb_build_object('supplier', _hotel, 'channel', 'direct'),
            'after',  jsonb_build_object('supplier', _alpha, 'channel', 'intermediary')));

  PERFORM ops_private.ledger_sync();
END $$;
