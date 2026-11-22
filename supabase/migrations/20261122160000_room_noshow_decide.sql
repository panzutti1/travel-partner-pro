-- قرار المدير العام في تسوية الغرف (owner 2026-11-22): يعدّل الغرامتين ويوافق، فتتنفذ في نفس اللحظة:
-- الغرف اللي سكنت تفضل في الحجز، واللي لم تسكن تتشال بغرامتها، والمؤجلة تتفتح على نفس مجموعة الحجز بتواريخها وأسعارها
-- الجديدة، والفلوس تتسوّى (من رصيد العميل للحجز الجديد، والمتبقي عليه بيتسجل، والزيادة ترجع بطلب رد).

-- أسماء وتليفونات الغرف المؤجلة بتتحفظ في الطلب (عشان تتنقل للحجز الجديد)
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_settlement(uuid)'::regprocedure);
  d2 := replace(d, 'rr.room_type_code, t.name_ar', 'rr.room_type_code, t.name_ar, rr.guest_names AS gnames, rr.guest_phones AS gphones');
  d2 := replace(d2, '''to'', nd,', '''guest'', coalesce(x.gnames[x.unit_idx + 1], ''''), ''phone'', coalesce(x.gphones[x.unit_idx + 1], ''''), ''to'', nd,');
  IF d2 = d OR position('''phone''' in d2) = 0 THEN RAISE EXCEPTION 'settlement patch did not match'; END IF;
  EXECUTE d2;
END $m$;

-- hb_amend: التعديل اللي بيرجّع فلوس بيطلب حساب رد من الموظف؛ التسوية دي بتعمل طلب الرد بنفسها
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend(uuid,jsonb,text)'::regprocedure);
  d2 := replace(d, 'IF coalesce((rel->>''back_to_customer'')::numeric, 0) > 0.005 THEN',
                   'IF coalesce((rel->>''back_to_customer'')::numeric, 0) > 0.005 AND coalesce(current_setting(''vx.skip_refund'', true), '''') <> ''on'' THEN');
  IF d2 = d THEN RAISE EXCEPTION 'hb_amend patch did not match'; END IF;
  EXECUTE d2;
END $m$;

CREATE OR REPLACE FUNCTION ops_private.hb_room_noshow_decide(_request uuid, _approve boolean, _hotel_fee numeric, _customer_fee numeric, _note text,
                                                             _pay_date date DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE q public.room_noshow_requests; r public.reservations; b public.hotel_bookings; st public.reservation_stays; rm public.reservation_stay_rooms;
        hf numeric; cf numeric; why text; cur text; back_c numeric := 0; credit numeric; have numeric; used_total numeric := 0; owes numeric := 0;
        kept jsonb := '[]'; kept_n int := 0; names text[]; phones text[]; notes text[]; kids jsonb; i int; a record; res jsonb; rel jsonb;
        p jsonb; out jsonb; refs text[] := '{}'; rids uuid[] := '{}'; d date; nsum numeric; it jsonb; infos jsonb; cnt int; grp record; rr record;
        ph_all text[]; nt_all text[]; nm_all text[]; ch_all jsonb; k_idx int[]; ref_leftover jsonb; leftover numeric; checkin_stage text; net numeric;
BEGIN
  PERFORM ops_private.hb_require();
  IF NOT ops_private.cancel_can_decide() THEN RAISE EXCEPTION 'القرار للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO q FROM public.room_noshow_requests WHERE id = _request FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = q.reservation_id;

  IF NOT coalesce(_approve, false) THEN
    UPDATE public.room_noshow_requests SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, ''))
     WHERE id = q.id;
    PERFORM ops_private.res_event(q.reservation_id, 'rooms_noshow_rejected', NULL, NULL, btrim(coalesce(_note, '')), jsonb_build_object('request', q.id));
    RETURN jsonb_build_object('status', 'rejected');
  END IF;

  hf := round(coalesce(_hotel_fee, q.hotel_fee), 2); cf := round(coalesce(_customer_fee, q.customer_fee), 2);
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cf > q.ns_sell + coalesce((SELECT sum((x->>'old_sell')::numeric) FROM jsonb_array_elements(q.postponed) x), 0) THEN
    RAISE EXCEPTION 'غرامة العميل أكبر من سعر الغرف اللي لم تسكن أو اتأجلت' USING ERRCODE = '23514';
  END IF;
  why := 'تسوية غرف: ' || q.reason;
  cur := q.currency;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(q.reservation_id, ARRAY['hotel_confirmation', 'confirmed']);
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id FOR UPDATE;
  checkin_stage := b.stage;

  -- الغرف اللي سكنت (بأسمائها وتليفوناتها وأطفالها) هي اللي بتفضل
  FOR rm IN SELECT * FROM public.reservation_stay_rooms WHERE stay_id = st.id ORDER BY room_type_code LOOP
    names := '{}'; phones := '{}'; notes := '{}'; kids := '[]'; cnt := 0;
    FOR i IN 0 .. rm.qty - 1 LOOP
      IF EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = q.reservation_id AND w.room_type_id = rm.room_type_id
                    AND w.unit_idx = i AND w.status = 'in') THEN
        cnt := cnt + 1;
        names := names || coalesce(rm.guest_names[i + 1], '');
        phones := phones || coalesce(rm.guest_phones[i + 1], '');
        notes := notes || coalesce(rm.guest_notes[i + 1], '');
        kids := kids || jsonb_build_array(coalesce(rm.child_ages->i, '[]'::jsonb));
      END IF;
    END LOOP;
    IF cnt > 0 THEN
      kept := kept || jsonb_build_array(jsonb_build_object('room_type_id', rm.room_type_id, 'qty', cnt, 'guest_names', to_jsonb(names), 'children', kids,
                                                            '_phones', to_jsonb(phones), '_notes', to_jsonb(notes)));
      kept_n := kept_n + cnt;
    END IF;
  END LOOP;

  IF kept_n = 0 THEN
    -- ولا غرفة سكنت: الحجز كله بيتلغي بالغرامتين، وباقي الفلوس رصيد للعميل
    res := ops_private.hb_cancel_settle(q.reservation_id, why, cf, hf);
    back_c := coalesce((res->>'back_to_customer')::numeric, 0);
  ELSE
    UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment + cf,
           adjustment_reason = CASE WHEN cf > 0 THEN btrim(adjustment_reason || ' غرامة عميل: ' || q.reason) ELSE adjustment_reason END
     WHERE id = st.id;
    IF hf > 0 THEN
      UPDATE public.reservation_stay_costs SET cost_adjustment = cost_adjustment + hf,
             cost_note = btrim(cost_note || ' غرامة فندق: ' || q.reason) WHERE stay_id = st.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'مفيش تكلفة مسجلة للحجز لتسجيل غرامة الفندق' USING ERRCODE = '23514'; END IF;
    END IF;
    PERFORM set_config('vx.skip_refund', 'on', true);
    res := ops_private.hb_amend(q.reservation_id, jsonb_build_object('rooms', (SELECT jsonb_agg(x - '_phones' - '_notes') FROM jsonb_array_elements(kept) x)), why);
    PERFORM set_config('vx.skip_refund', '', true);
    back_c := coalesce((res->>'back_to_customer')::numeric, 0);
    -- أرقام تليفونات وملاحظات الغرف اللي فضلت (التعديل بيعدّل الأسماء بس)
    FOR it IN SELECT value FROM jsonb_array_elements(kept) LOOP
      UPDATE public.reservation_stay_rooms SET
             guest_phones = ARRAY(SELECT jsonb_array_elements_text(it->'_phones')),
             guest_notes = ARRAY(SELECT jsonb_array_elements_text(it->'_notes'))
       WHERE stay_id = st.id AND room_type_id = (it->>'room_type_id')::uuid;
    END LOOP;
    IF checkin_stage = 'confirmed' THEN
      UPDATE public.hotel_bookings SET stage = 'confirmed', hotel_confirmed_at = b.hotel_confirmed_at, hotel_confirmed_by = b.hotel_confirmed_by
       WHERE reservation_id = q.reservation_id;
    END IF;
  END IF;
  credit := back_c;

  -- الغرف المؤجلة: حجز جديد في نفس مجموعة الحجز بالتواريخ والأسعار الجديدة
  FOR grp IN SELECT DISTINCT (x->>'to')::date AS d FROM jsonb_array_elements(q.postponed) x ORDER BY 1 LOOP
    d := grp.d;
    infos := '[]'; nsum := 0;
    FOR rr IN SELECT DISTINCT (x->>'room_type_id')::uuid AS tid FROM jsonb_array_elements(q.postponed) x WHERE (x->>'to')::date = d LOOP
      names := '{}'; phones := '{}'; cnt := 0;
      FOR it IN SELECT value FROM jsonb_array_elements(q.postponed) WHERE (value->>'to')::date = d AND (value->>'room_type_id')::uuid = rr.tid ORDER BY (value->>'unit_idx')::int LOOP
        cnt := cnt + 1;
        nsum := nsum + (it->>'new_sell')::numeric;
        names := names || coalesce(it->>'guest', '');
        phones := phones || coalesce(it->>'phone', '');
      END LOOP;
      infos := infos || jsonb_build_array(jsonb_build_object('room_type_id', rr.tid, 'qty', cnt,
                 'info', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', n.v, 'phone', ph.v, 'notes', '') ORDER BY n.o), '[]')
                            FROM unnest(names) WITH ORDINALITY n(v, o) JOIN unnest(phones) WITH ORDINALITY ph(v, o) ON ph.o = n.o)));
    END LOOP;
    have := least(greatest(credit, 0), nsum, coalesce(fin_private.confirmed_credit(r.customer_party_id, cur), 0));
    p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', cur, 'into', q.reservation_id, 'passengers', '[]'::jsonb,
           'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', st.accommodation_id, 'check_in', d,
                    'check_out', d + (st.check_out - st.check_in), 'meal_plan', st.meal_plan, 'currency', cur, 'rooms', infos)),
           'payment', jsonb_build_object('use_balance', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE '{}'::jsonb END));
    out := ops_private.ub_create(p);
    credit := credit - have; used_total := used_total + have; owes := owes + (nsum - have);
    refs := refs || ARRAY(SELECT x->>'ref' FROM jsonb_array_elements(out->'bookings') x);
    rids := rids || ARRAY(SELECT (x->>'id')::uuid FROM jsonb_array_elements(out->'bookings') x);
  END LOOP;
  IF owes > 0.005 AND cardinality(rids) > 0 THEN
    UPDATE public.reservations SET customer_due_date = coalesce(_pay_date, q.pay_date), customer_pay_way = q.pay_way WHERE id = ANY(rids);
  END IF;

  -- اللي فاض عن الغرف الجديدة بيرجع للعميل بطلب رد (حسابه وتعهد الموظف من الطلب)
  leftover := round(greatest(credit, 0), 2);
  IF leftover > 0.005 THEN
    IF q.refund IS NULL THEN
      RAISE EXCEPTION 'المبلغ الراجع للعميل (%) زاد بعد تعديلك؛ ارفض الطلب عشان الموظف يبعته بحساب الرد', leftover USING ERRCODE = '23514';
    END IF;
    ref_leftover := ops_private.hb_amend_refund(q.reservation_id, leftover, cur, q.refund, why);
  END IF;

  UPDATE public.room_noshow_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, '')),
         hotel_fee = hf, customer_fee = cf, refund_amount = coalesce((ref_leftover->>'amount')::numeric, 0), owes = round(owes, 2)
   WHERE id = q.id;
  PERFORM ops_private.res_event(q.reservation_id, 'rooms_noshow_approved', NULL, NULL, btrim(coalesce(_note, '')),
    jsonb_build_object('request', q.id, 'hotel_fee', hf, 'customer_fee', cf, 'new_bookings', to_jsonb(refs), 'owes', round(owes, 2),
                       'refund', ref_leftover));
  RETURN jsonb_build_object('status', 'approved', 'new_bookings', to_jsonb(refs), 'owes', round(owes, 2), 'refund', ref_leftover);
END $function$;

-- طلبات تسوية الغرف للمدير العام
CREATE OR REPLACE FUNCTION ops_private.hb_room_noshow_list(_status text DEFAULT 'pending')
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM ops_private.hb_require();
  IF NOT ops_private.cancel_can_decide() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'customer', p.name, 'hotel', a.name,
             'by', coalesce(nullif(btrim(u.full_name), ''), u.email), 'check_in', s.check_in, 'check_out', s.check_out) ORDER BY q.created_at DESC)
      FROM public.room_noshow_requests q
      JOIN public.reservations r ON r.id = q.reservation_id
      LEFT JOIN public.parties p ON p.id = r.customer_party_id
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
      LEFT JOIN public.profiles u ON u.id = q.created_by
     WHERE q.status = coalesce(nullif(_status, ''), 'pending')), '[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.hotel_room_noshow_decide(_request uuid, _approve boolean, _hotel_fee numeric, _customer_fee numeric, _note text, _pay_date date DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_noshow_decide(_request, _approve, _hotel_fee, _customer_fee, _note, _pay_date) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_noshow_list(_status text DEFAULT 'pending') RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_noshow_list(_status) $f$;
REVOKE ALL ON FUNCTION public.hotel_room_noshow_decide(uuid, boolean, numeric, numeric, text, date), public.hotel_room_noshow_list(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_room_noshow_decide(uuid, boolean, numeric, numeric, text, date), public.hotel_room_noshow_list(text) TO authenticated;

-- ub_create بيطلب ميعاد دفع المتبقي؛ والطلب لازم يحدد الميعاد لو العميل عليه متبقي
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_noshow_decide(uuid,boolean,numeric,numeric,text,date)'::regprocedure);
  d2 := replace(d, 'jsonb_build_object(''use_balance'', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE ''{}''::jsonb END))',
                   'jsonb_build_object(''use_balance'', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE ''{}''::jsonb END, ''due_date'', coalesce(_pay_date, q.pay_date), ''rest_way'', q.pay_way))');
  IF d2 = d THEN RAISE EXCEPTION 'decide patch did not match'; END IF;
  EXECUTE d2;
  d := pg_get_functiondef('ops_private.hb_room_noshow_request(uuid,numeric,numeric,jsonb,text,text,date)'::regprocedure);
  d2 := replace(d, '  IF back > 0 THEN
    IF _refund IS NULL', '  IF owes > 0 AND _pay_date IS NULL THEN
    RAISE EXCEPTION ''حدد العميل هيدفع المتبقي (%) إمتى'', owes USING ERRCODE = ''23514'';
  END IF;
  IF back > 0 THEN
    IF _refund IS NULL');
  IF d2 = d THEN RAISE EXCEPTION 'request patch did not match'; END IF;
  EXECUTE d2;
END $m$;

-- اسم متغير بيتعارض مع عمود owes
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_noshow_decide(uuid,boolean,numeric,numeric,text,date)'::regprocedure);
  d2 := replace(d, 'owes = round(owes, 2)
   WHERE id = q.id;', 'owes = round(decide_owes, 2)
   WHERE id = q.id;');
  d2 := replace(d2, 'used_total numeric := 0; owes numeric := 0;', 'used_total numeric := 0; decide_owes numeric := 0;');
  d2 := replace(d2, 'owes := owes + (nsum - have);', 'decide_owes := decide_owes + (nsum - have);');
  d2 := replace(d2, 'IF owes > 0.005 AND cardinality(rids) > 0', 'IF decide_owes > 0.005 AND cardinality(rids) > 0');
  d2 := replace(d2, '''owes'', round(owes, 2)', '''owes'', round(decide_owes, 2)');
  IF d2 = d OR position('decide_owes' in d2) = 0 THEN RAISE EXCEPTION 'patch did not match'; END IF;
  EXECUTE d2;
END $m$;
