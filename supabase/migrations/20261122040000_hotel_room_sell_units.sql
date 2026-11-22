-- سعر بيع لكل نوع غرفة في الليلة (يكتبه البائع): بيتخزن في reservation_stay_rooms.sell_unit
-- والإجمالي بيتحسب (سعر × ليالي × عدد الغرف). لو مفيش sell_unit بنكمل بالإجمالي المتفق عليه زي الأول.
CREATE OR REPLACE FUNCTION ops_private.hb_apply_units(_reservation uuid, _rooms jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; st public.reservation_stays; c public.reservation_stay_costs;
        n int; rm public.reservation_stay_rooms; item jsonb; u numeric; per numeric; minr numeric; costr numeric;
        used jsonb := '{}'; any_unit boolean := false;
BEGIN
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    IF jsonb_typeof(item->'sell_unit') = 'number' THEN any_unit := true; END IF;
  END LOOP;
  IF NOT any_unit THEN RETURN false; END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id;
  n := st.check_out - st.check_in;
  FOR rm IN SELECT * FROM public.reservation_stay_rooms WHERE stay_id = st.id ORDER BY room_type_code FOR UPDATE LOOP
    SELECT value INTO item FROM jsonb_array_elements(_rooms) WHERE (value->>'room_type_id')::uuid = rm.room_type_id LIMIT 1;
    CONTINUE WHEN item IS NULL OR jsonb_typeof(item->'sell_unit') <> 'number';
    u := (item->>'sell_unit')::numeric;
    IF u <= 0 OR u <> round(u, 2) THEN RAISE EXCEPTION 'سعر البيع غير صالح' USING ERRCODE = '22023'; END IF;
    per := round(u * n, 2);
    minr := coalesce(rm.min_total, rm.sell_total) / rm.qty;
    costr := coalesce((c.room_cost_totals->>rm.room_type_code)::numeric, 0) / rm.qty;
    IF per < minr - 0.005 THEN
      PERFORM ops_private.below_gate(format('سعر بيع الغرفة %s أقل من الحد الأدنى للبيع (%s في الليلة)', rm.room_type_code, round(minr / n, 2)));
    END IF;
    IF per < costr - 0.005 THEN
      PERFORM ops_private.below_gate(format('سعر بيع الغرفة %s أقل من التكلفة', rm.room_type_code));
    END IF;
    UPDATE public.reservation_stay_rooms SET sell_unit = u, sell_total = per * rm.qty, nightly_sell = '[]' WHERE id = rm.id;
    used := used || jsonb_build_object(rm.room_type_code, u);
  END LOOP;
  UPDATE public.reservation_stays SET price_note = 'سعر البيع المتفق مع العميل' WHERE id = st.id;
  PERFORM ops_private.res_event(_reservation, 'sell_agreed', 'stay', st.id, '', jsonb_build_object('units', used));
  RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.hb_book(_hotel uuid, _check_in date, _check_out date, _meal_plan text, _currency text, _rooms jsonb, _customer uuid, _new_customer jsonb, _notes text, _sell_total numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE res jsonb; sent boolean;
BEGIN
  res := ops_private.hb_create(_hotel, _check_in, _check_out, _meal_plan, _currency, _rooms, _customer, _new_customer, _notes);
  IF NOT ops_private.hb_apply_units((res->>'id')::uuid, _rooms) THEN
    PERFORM ops_private.hb_apply_total((res->>'id')::uuid, _sell_total);
  END IF;
  sent := ops_private.hb_try_auto_send((res->>'id')::uuid);
  RETURN res || jsonb_build_object('auto_sent', sent);
END $function$;

DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend(uuid,jsonb,text)'::regprocedure);
  d2 := replace(d, E'  IF sold IS NOT NULL THEN\n    PERFORM ops_private.hb_apply_total(_reservation, sold);',
                   E'  IF ops_private.hb_apply_units(_reservation, _p->''rooms'') THEN\n    NULL;\n  ELSIF sold IS NOT NULL THEN\n    PERFORM ops_private.hb_apply_total(_reservation, sold);');
  IF d2 = d THEN RAISE EXCEPTION 'hb_amend patch did not match'; END IF;
  EXECUTE d2;
END $m$;

-- ub_create بيمرر sell_unit من كل غرفة لـ hb_book
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  d2 := replace(d, '''_guests'', rm->''guests''));', '''_guests'', rm->''guests'', ''sell_unit'', rm->''sell_unit''));');
  IF d2 = d THEN RAISE EXCEPTION 'ub_create patch did not match'; END IF;
  EXECUTE d2;
END $m$;
