-- Direct payments settle both sides. Reserve them before redistributing cash receipts
-- and supplier payments, keeping the original document and the settlement history.
DO $migration$
DECLARE
  target regprocedure;
  original text;
  updated text;
  guard text;
BEGIN
  target := 'ops_private.hb_release_over(uuid,text)'::regprocedure;
  original := pg_get_functiondef(target);
  updated := replace(original, 'keep numeric; al public.fin_allocations;',
    'keep numeric; direct_paid numeric; al public.fin_allocations;');
  updated := replace(updated, $old$  IF (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
       WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = cur) > coalesce(sell, 0) THEN
    keep := coalesce(sell, 0);$old$, $new$  SELECT coalesce(sum(amount), 0) INTO direct_paid FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'direct' AND currency = cur;
  IF direct_paid > coalesce(sell, 0) OR (cost IS NOT NULL AND direct_paid > cost) THEN
    RAISE EXCEPTION 'المدفوع مباشرة للفندق أكبر من قيمة الحجز أو تكلفة المورد بعد التعديل' USING ERRCODE = '23514';
  END IF;
  IF fin_private.cust_paid(_reservation, cur) > coalesce(sell, 0) THEN
    keep := coalesce(sell, 0) - direct_paid;$new$);
  updated := replace(updated, $old$       WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = cur) > cost THEN
    keep := cost;$old$, $new$       WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = cur) > cost - direct_paid THEN
    keep := cost - direct_paid;$new$);
  IF position('direct_paid numeric;' IN updated) = 0
     OR position('keep := coalesce(sell, 0) - direct_paid;' IN updated) = 0
     OR position('keep := cost - direct_paid;' IN updated) = 0 THEN
    RAISE EXCEPTION 'Unexpected payment allocation in %', target;
  END IF;
  EXECUTE updated;

  -- Both editors already hold the reservation lock. A pending request owns the
  -- reduction until the GM decides it. An approved cut cannot be applied again.
  FOREACH target IN ARRAY ARRAY[
    'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure,
    'ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure
  ] LOOP
    original := pg_get_functiondef(target);
    guard := $guard$  IF EXISTS (SELECT 1 FROM public.room_early_exit_requests x
              WHERE x.reservation_id = _reservation AND x.status = 'pending') THEN
    RAISE EXCEPTION 'فيه طلب خروج مبكر مستني قرار المدير. استنى القرار قبل تعديل مدة الإقامة أو السعر' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.room_early_exit_requests x
              WHERE x.reservation_id = _reservation AND x.status = 'approved'
                AND (co < x.old_out OR ci > x.new_out)) THEN
    RAISE EXCEPTION 'الليالي دي اتخصمت بالفعل بطلب خروج مبكر معتمد' USING ERRCODE = '23514';
  END IF;
$guard$;
    updated := replace(original, '  IF why = '''' AND b.stage <> ''awaiting'' THEN',
                       guard || '  IF why = '''' AND b.stage <> ''awaiting'' THEN');
    IF updated = original OR position('فيه طلب خروج مبكر' IN updated) = 0 THEN
      RAISE EXCEPTION 'Unexpected amendment checks in %', target;
    END IF;
    EXECUTE updated;
  END LOOP;

  target := 'ops_private.hb_early_exit_request(uuid,uuid,integer,date,numeric,numeric,text,jsonb)'::regprocedure;
  original := pg_get_functiondef(target);
  updated := replace(original, '  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;',
    $guard$  PERFORM 1 FROM public.reservations WHERE id = _reservation FOR UPDATE;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.room_early_exit_requests x
              WHERE x.reservation_id = _reservation AND x.room_type_id = _room_type
                AND x.unit_idx = _unit AND x.status = 'approved') THEN
    RAISE EXCEPTION 'تم اعتماد خروج مبكر للغرفة دي بالفعل' USING ERRCODE = '23514';
  END IF;$guard$);
  IF updated = original THEN RAISE EXCEPTION 'Unexpected early exit request in %', target; END IF;
  EXECUTE updated;

  -- Revalidate the quoted room and dates under the same lock before applying a
  -- pending request, including requests created before the amendment guard.
  FOREACH target IN ARRAY ARRAY[
    'ops_private.hb_early_exit_decide(uuid,boolean,numeric,numeric,text)'::regprocedure,
    'ops_private.hb_early_exit_decide_stay(uuid,boolean,numeric,numeric,text)'::regprocedure
  ] LOOP
    original := pg_get_functiondef(target);
    updated := replace(original, 'rel jsonb;', 'rel jsonb; current_quote jsonb;');
    updated := replace(updated, '  SELECT * INTO q FROM public.room_early_exit_requests WHERE id = _request FOR UPDATE;',
      $guard$  PERFORM 1 FROM public.reservations
   WHERE id = (SELECT reservation_id FROM public.room_early_exit_requests WHERE id = _request) FOR UPDATE;
  SELECT * INTO q FROM public.room_early_exit_requests WHERE id = _request FOR UPDATE;$guard$);
    updated := replace(updated, '  hf := round(coalesce(_hotel_fee, q.hotel_fee), 2);',
      $guard$  IF EXISTS (SELECT 1 FROM public.room_early_exit_requests x
              WHERE x.reservation_id = q.reservation_id AND x.room_type_id = q.room_type_id
                AND x.unit_idx = q.unit_idx AND x.status = 'approved') THEN
    RAISE EXCEPTION 'تم اعتماد خروج مبكر للغرفة دي بالفعل' USING ERRCODE = '23514';
  END IF;
  current_quote := ops_private.hb_early_exit_quote(q.reservation_id, q.room_type_id, q.unit_idx, q.new_out);
  IF (current_quote->>'old_out')::date IS DISTINCT FROM q.old_out
     OR (current_quote->>'nights_used')::int IS DISTINCT FROM q.nights_used
     OR (current_quote->>'cut_sell')::numeric IS DISTINCT FROM q.cut_sell
     OR (current_quote->>'cut_cost')::numeric IS DISTINCT FROM q.cut_cost THEN
    RAISE EXCEPTION 'مدة الإقامة أو سعر الغرفة اتغيروا بعد طلب الخروج المبكر. راجع الطلب قبل الموافقة' USING ERRCODE = '23514';
  END IF;
  hf := round(coalesce(_hotel_fee, q.hotel_fee), 2);$guard$);
    IF position('current_quote jsonb;' IN updated) = 0
       OR position('current_quote := ops_private.hb_early_exit_quote' IN updated) = 0
       OR position('SELECT reservation_id FROM public.room_early_exit_requests' IN updated) = 0 THEN
      RAISE EXCEPTION 'Unexpected approval checks in %', target;
    END IF;
    EXECUTE updated;
  END LOOP;
END $migration$;
