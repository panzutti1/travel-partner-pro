-- ARRIVAL MANIFEST & FINANCIAL CHECK-IN — batch 3: cross-currency coverage at check-in (owner 2026-11-24).
-- Depends on 20261124150000_checkin_credit_revalidation.
--
-- Rate (owner): TODAY's rate only — the one finance typed by hand for today, else today's automatic rate
-- (fx_rates keeps one row per currency and day; a manual rate is never overwritten). No rate for today = no
-- conversion, and the check-in says why. Never an older rate.
--
-- A conversion is real money movement inside the company, never a display trick:
--   1. receipt in the booking's currency into the internal NET-<booking currency> account, allocated to the
--      booking (its own period first, then the booking's other periods by date);
--   2. account_transfer NET-<booking currency> → NET-<source currency> at today's rate (insert_doc_fx, as
--      «تحويل العملة» does) — the books put any difference on «فروق العملة»;
--   3. customer_refund in the source currency out of NET-<source currency> = his balance in that currency used.
--   The NET accounts end at zero; the customer's source balance goes down, the booking is paid.
-- What may be converted:
--   * automatically at check-in: only his confirmed, unallocated money in another currency that was paid on
--     THIS commercial booking (a receipt with an allocation, active or released, on one of its periods);
--   * by an explicit click (customer_credit.apply): any of his confirmed balance in another currency
--     (Decision 5: a balance never moves to a booking by itself).
-- Never: transfers finance hasn't confirmed, another customer's money, supplier credit.
-- Nothing posted is changed by this migration.

INSERT INTO public.payment_methods (code, name_ar, kind, sort_order)
SELECT 'fx_convert', 'تحويل عملة من رصيد العميل', 'other', 93
 WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'fx_convert');

-- Today's rate only (EGP per unit; EGP = 1). Null = no valid rate.
CREATE OR REPLACE FUNCTION ops_private.fx_today_rate(_cur text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN _cur = 'EGP' THEN 1::numeric
              ELSE (SELECT r.rate FROM public.fx_rates r WHERE r.currency = _cur AND r.rate_date = ops_private.hb_today()) END
$$;
REVOKE ALL ON FUNCTION ops_private.fx_today_rate(text) FROM PUBLIC, anon, authenticated;

-- How much of his confirmed balance in _cur may be converted for this booking. _any = explicit click.
CREATE OR REPLACE FUNCTION ops_private.fx_source_room(_res uuid, _cur text, _any boolean)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH r0 AS (SELECT customer_party_id cust, coalesce(group_id, id) root FROM public.reservations WHERE id = _res),
  free AS (
    SELECT coalesce(sum(d.amount - fin_private.doc_allocated(d.id)), 0) amt
      FROM public.fin_documents d, r0
     WHERE d.party_id = r0.cust AND d.currency = _cur AND d.kind = 'receipt' AND d.status = 'posted'
       AND d.amount > fin_private.doc_allocated(d.id)
       AND coalesce(fin_private.transfer_state(d.id), 'confirmed') NOT IN ('pending', 'rejected')
       AND (_any OR EXISTS (SELECT 1 FROM public.fin_allocations a JOIN public.reservations rr ON rr.id = a.reservation_id
                             WHERE a.document_id = d.id AND coalesce(rr.group_id, rr.id) = r0.root)))
  SELECT greatest(least((SELECT amt FROM free), fin_private.confirmed_credit((SELECT cust FROM r0), _cur)), 0)
$$;
REVOKE ALL ON FUNCTION ops_private.fx_source_room(uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- Convert up to _need (booking currency) from his balance in _from onto the booking. Returns what happened.
CREATE OR REPLACE FUNCTION ops_private.fx_cover(_res uuid, _from text, _need numeric, _any boolean, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  r public.reservations; cur text; rate_from numeric; rate_to numeric; cross_ numeric; room_from numeric;
  room_to numeric := 0; o record; plan jsonb := '[]'; x jsonb; b numeric; a numeric; left_ numeric;
  m uuid; acc_to public.cash_accounts; acc_from public.cash_accounts; rc public.fin_documents; tr public.fin_documents;
  cr public.fin_documents; today date := ops_private.hb_today();
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _res;
  SELECT mm.currency INTO cur FROM ops_private.hb_money(_res) mm;
  IF _from IS NULL OR _from = cur THEN RETURN jsonb_build_object('converted', 0, 'reason', 'same_currency'); END IF;
  rate_from := ops_private.fx_today_rate(_from); rate_to := ops_private.fx_today_rate(cur);
  IF rate_from IS NULL OR rate_to IS NULL THEN
    RETURN jsonb_build_object('converted', 0, 'reason', 'no_rate', 'from', _from, 'to', cur);
  END IF;
  cross_ := round(rate_from / rate_to, 8);                       -- booking-currency units per source unit
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  room_from := ops_private.fx_source_room(_res, _from, _any);
  IF room_from <= 0.005 THEN RETURN jsonb_build_object('converted', 0, 'reason', 'no_source', 'from', _from); END IF;

  -- where it can go: this period first, then the booking's other periods (same customer and currency), our share only
  FOR o IN
    SELECT rr.id rid,
           greatest(fin_private.cust_due(rr.id, cur) - fin_private.cust_paid(rr.id, cur)
                    - coalesce(ops_private.sup_collect_planned(rr.id), 0), 0) room
      FROM public.reservations rr JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
     WHERE coalesce(rr.group_id, rr.id) = coalesce(r.group_id, r.id) AND rr.customer_party_id = r.customer_party_id
       AND rr.status <> 'draft' AND hb.stage <> 'cancelled'
       AND (SELECT mm.currency FROM ops_private.hb_money(rr.id) mm) = cur
     ORDER BY (rr.id = _res) DESC, coalesce(s.check_in, e.service_date) NULLS LAST, rr.ref
  LOOP
    CONTINUE WHEN o.room <= 0.005;
    plan := plan || jsonb_build_object('rid', o.rid, 'room', o.room);
    room_to := room_to + o.room;
  END LOOP;
  b := round(least(coalesce(_need, room_to), room_to, room_from * cross_), 2);   -- booking currency
  IF b <= 0.005 THEN RETURN jsonb_build_object('converted', 0, 'reason', 'nothing_owed'); END IF;
  a := round(b / cross_, 2);                                                    -- source currency
  IF a > room_from THEN a := room_from; b := round(a * cross_, 2); END IF;
  IF a <= 0.005 OR b <= 0.005 THEN RETURN jsonb_build_object('converted', 0, 'reason', 'too_small'); END IF;

  SELECT id INTO m FROM public.payment_methods WHERE code = 'fx_convert';
  acc_to := ops_private.net_account(cur);
  acc_from := ops_private.net_account(_from);
  PERFORM set_config('vx.sys_alloc', 'on', true);
  -- 1. the booking is paid in its own currency
  rc := fin_private.insert_doc(gen_random_uuid(), 'receipt', 'posted', r.customer_party_id, NULL, acc_to.id, NULL, m, cur, b, today,
                               '', '', format('تحويل عملة من رصيد العميل: %s %s ← %s %s بسعر %s — حجز %s', a, _from, b, cur, cross_, r.ref)
                                 || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END,
                               '', '[]', NULL);
  PERFORM fin_private.move(rc.id, acc_to, 1::smallint, b, today);
  left_ := b;
  FOR x IN SELECT value FROM jsonb_array_elements(plan) LOOP
    EXIT WHEN left_ <= 0.005;
    PERFORM fin_private.alloc(rc, (x->>'rid')::uuid, least(left_, (x->>'room')::numeric), 'تحويل عملة من رصيد العميل');
    left_ := round(left_ - least(left_, (x->>'room')::numeric), 2);
  END LOOP;
  -- 2. the internal currency exchange at today's rate (difference → «فروق العملة» in the books)
  tr := fin_private.insert_doc_fx(gen_random_uuid(), 'account_transfer', 'posted', NULL, NULL, acc_to.id, acc_from.id, NULL, cur, b, today,
                                  '', '', format('تحويل عملة داخلي لحجز %s: %s %s ← %s %s', r.ref, b, cur, a, _from),
                                  '', '[]', NULL, round(a / b, 8));
  PERFORM fin_private.move(tr.id, acc_to, (-1)::smallint, b, today);
  PERFORM fin_private.move(tr.id, acc_from, 1::smallint, a, today);
  -- 3. his balance in the source currency is used
  cr := fin_private.insert_doc(gen_random_uuid(), 'customer_refund', 'posted', r.customer_party_id, NULL, acc_from.id, NULL, m, _from, a, today,
                               '', '', format('اتحوّل لعملة الحجز %s (%s %s) بسعر %s', r.ref, b, cur, cross_), '', '[]', NULL);
  PERFORM fin_private.move(cr.id, acc_from, (-1)::smallint, a, today);
  PERFORM set_config('vx.sys_alloc', 'off', true);
  PERFORM ops_private.res_event(_res, 'fx_converted', NULL, NULL, coalesce(_note, ''),
    jsonb_build_object('from', _from, 'from_amount', a, 'to', cur, 'to_amount', b, 'rate', cross_,
                       'auto', NOT _any, 'receipt', rc.ref, 'exchange', tr.ref, 'refund', cr.ref));
  RETURN jsonb_build_object('converted', b, 'currency', cur, 'from', _from, 'from_amount', a, 'rate', cross_,
                            'receipt', rc.ref, 'exchange', tr.ref, 'refund', cr.ref);
END $$;
REVOKE ALL ON FUNCTION ops_private.fx_cover(uuid, text, numeric, boolean, text) FROM PUBLIC, anon, authenticated;

-- At check-in: cover this line's shortfall from money of THIS booking in other currencies. Returns what was
-- converted, or why nothing could be (no rate for today).
CREATE OR REPLACE FUNCTION ops_private.fx_autocover(_res uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE short numeric; cur text; c record; res jsonb; done jsonb := '[]'; why text := '';
BEGIN
  short := coalesce((ops_private.checkin_coverage(_res)->>'short')::numeric, 0);
  IF short <= 0.005 THEN RETURN jsonb_build_object('converted', done); END IF;
  SELECT mm.currency INTO cur FROM ops_private.hb_money(_res) mm;
  FOR c IN
    SELECT DISTINCT d.currency::text cur_from FROM public.fin_documents d JOIN public.reservations r ON r.id = _res
     WHERE d.party_id = r.customer_party_id AND d.kind = 'receipt' AND d.status = 'posted' AND d.currency::text <> cur
       AND d.amount > fin_private.doc_allocated(d.id)
     ORDER BY 1
  LOOP
    EXIT WHEN short <= 0.005;
    IF ops_private.fx_source_room(_res, c.cur_from, false) <= 0.005 THEN CONTINUE; END IF;
    res := ops_private.fx_cover(_res, c.cur_from, short, false, 'تلقائي وقت التسكين');
    IF (res->>'converted')::numeric > 0 THEN
      done := done || jsonb_build_array(res);
      short := coalesce((ops_private.checkin_coverage(_res)->>'short')::numeric, 0);
    ELSIF res->>'reason' = 'no_rate' THEN
      why := why || format(' — عند العميل رصيد %s %s من الحجز ده بس مفيش سعر صرف معتمد النهارده (%s → %s)',
                           ops_private.fx_source_room(_res, c.cur_from, false), c.cur_from, c.cur_from, cur);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('converted', done, 'reason', why);
END $$;
REVOKE ALL ON FUNCTION ops_private.fx_autocover(uuid) FROM PUBLIC, anon, authenticated;

-- Whole check-in: convert first, then the usual check (the reason is added to the refusal)
CREATE OR REPLACE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.hotel_bookings; c jsonb; fx jsonb;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  fx := ops_private.fx_autocover(_reservation);
  c := ops_private.checkin_coverage(_reservation);
  IF coalesce((c->>'short')::numeric, 0) > 0.005 THEN
    RAISE EXCEPTION '%', format('%s %s %s — سجّل الدفع قبل %s (أو اطلب استثناء من المدير العام)%s',
      CASE WHEN (c->>'credit')::boolean THEN 'حد الكريديت المتاح للعميل مش مكفّي: ناقص' ELSE 'العميل لسه عليه من نصيبنا' END,
      c->>'short', c->>'currency', CASE WHEN b.kind = 'service' THEN 'التنفيذ' ELSE 'التسكين' END,
      coalesce(fx->>'reason', ''))
      USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.checkin_log(_reservation, NULL);
  PERFORM ops_private.hb_check_in_base(_reservation, _note);
END $function$;

-- Room marks: convert before the rooms are checked
DO $mig$
DECLARE def text; old_ text; new_ text; f text;
BEGIN
  old_ := $o$  FOR blk IN SELECT ops_private.hb_checkin_unit_block(_reservation, (x->>'room_type_id')::uuid, (x->>'unit_idx')::int)$o$;
  new_ := $n$  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) x WHERE x->>'status' = 'in') THEN
    PERFORM ops_private.fx_autocover(_reservation);
  END IF;
$n$ || old_;
  FOREACH f IN ARRAY ARRAY['ops_private.hb_room_mark(uuid,jsonb)', 'ops_private.hb_room_mark_stay(uuid,jsonb)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION '% changed: room money check not found', f; END IF;
    EXECUTE replace(def, old_, new_);
  END LOOP;
END $mig$;

-- ------------------------------------------------------------------ explicit: «حوّلها للحجز ده»
CREATE OR REPLACE FUNCTION public.booking_fx_quote(_reservation uuid, _from text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cur text; rf numeric; rt numeric;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('finance.view') OR public.access_can('customer_credit.apply')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  SELECT mm.currency INTO cur FROM ops_private.hb_money(_reservation) mm;
  rf := ops_private.fx_today_rate(_from); rt := ops_private.fx_today_rate(cur);
  RETURN jsonb_build_object('from', _from, 'to', cur, 'date', ops_private.hb_today(),
    'rate', CASE WHEN rf IS NOT NULL AND rt IS NOT NULL THEN round(rf / rt, 8) END,
    'available', ops_private.fx_source_room(_reservation, _from, true),
    'reason', CASE WHEN rf IS NULL OR rt IS NULL THEN 'مفيش سعر صرف معتمد النهارده' END);
END $$;
REVOKE ALL ON FUNCTION public.booking_fx_quote(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_fx_quote(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_fx_cover(_reservation uuid, _from text, _need numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st text; res jsonb;
BEGIN
  IF NOT public.access_can('customer_credit.apply') THEN
    RAISE EXCEPTION 'تحويل رصيد العميل لعملة الحجز للحسابات أو المدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL OR st = 'cancelled' THEN RAISE EXCEPTION 'الحجز ملغي' USING ERRCODE = '23514'; END IF;
  IF _need IS NOT NULL AND _need <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  res := ops_private.fx_cover(_reservation, _from, _need, true, _note);
  IF coalesce((res->>'converted')::numeric, 0) <= 0 THEN
    RAISE EXCEPTION '%', CASE res->>'reason'
      WHEN 'no_rate' THEN 'مفيش سعر صرف معتمد النهارده — سجّل سعر اليوم من «أسعار الصرف» أو استنى السعر التلقائي'
      WHEN 'no_source' THEN 'مفيش رصيد متأكد للعميل بالعملة دي'
      WHEN 'nothing_owed' THEN 'الحجز مش عليه حاجة من نصيبنا'
      WHEN 'same_currency' THEN 'دي نفس عملة الحجز — استخدم «اخصم من رصيده»'
      ELSE 'المبلغ صغير جدًا' END USING ERRCODE = '23514';
  END IF;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.booking_fx_cover(uuid, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_fx_cover(uuid, text, numeric, text) TO authenticated;
