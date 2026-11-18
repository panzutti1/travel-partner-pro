-- «الإلغاء»: the refund needs where it is paid from and to (bank: the customer's account, filled from his saved
-- payout account when left empty; cashbox: which cashbox). New entry point cancellation_decide(reservation,
-- customer_fee, supplier_fee, way, refund jsonb, note); the first cancellation_settle (same day, unused) calls it.
CREATE OR REPLACE FUNCTION ops_private.cancellation_decide(_reservation uuid, _customer_fee numeric, _supplier_fee numeric,
                                                           _way text, _refund jsonb, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cancellation_settlements; r public.reservations; b public.hotel_bookings;
        cfee numeric := round(coalesce(_customer_fee, 0), 2); sfee numeric := round(coalesce(_supplier_fee, 0), 2);
        old_c numeric; old_s numeric; v_note text := left(btrim(coalesce(_note, '')), 500);
        rel jsonb := '{}'; req jsonb; amt numeric; owed numeric; f jsonb := coalesce(_refund, '{}');
        src text; pname text; pbank text; pacc text; pa public.party_payout_accounts;
BEGIN
  IF NOT ops_private.cancel_can_decide() THEN
    RAISE EXCEPTION 'تسوية الإلغاء للحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO c FROM public.cancellation_settlements WHERE reservation_id = _reservation FOR UPDATE;
  IF c.reservation_id IS NULL THEN RAISE EXCEPTION 'مفيش تسوية إلغاء للحجز ده' USING ERRCODE = '23503'; END IF;
  IF c.status = 'done' THEN RAISE EXCEPTION 'التسوية دي اتقفلت قبل كده' USING ERRCODE = '23514'; END IF;
  IF coalesce(_way, '') NOT IN ('balance', 'refund') THEN RAISE EXCEPTION 'اختار فلوس العميل هتعمل إيه' USING ERRCODE = '22023'; END IF;
  IF cfee < 0 OR sfee < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cfee > coalesce(c.sell, 0) THEN
    RAISE EXCEPTION 'غرامة العميل (%) أكبر من سعر الحجز (% %)', cfee, coalesce(c.sell, 0), c.currency USING ERRCODE = '23514';
  END IF;
  IF c.cost IS NOT NULL AND sfee > c.cost THEN
    RAISE EXCEPTION 'اللي هياخده المورد (%) أكبر من تكلفة الحجز (% %)', sfee, c.cost, c.currency USING ERRCODE = '23514';
  END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.kind = 'service' THEN
    SELECT e.cancel_fee, ec.cancel_fee_cost INTO old_c, old_s FROM public.reservation_extras e
      LEFT JOIN public.reservation_extra_costs ec ON ec.extra_id = e.id WHERE e.id = b.extra_id;
    UPDATE public.reservation_extras SET cancel_fee = cfee WHERE id = b.extra_id;
    UPDATE public.reservation_extra_costs SET cancel_fee_cost = sfee WHERE extra_id = b.extra_id;
  ELSE
    SELECT s.cancel_fee, sc.cancel_fee_cost INTO old_c, old_s FROM public.reservation_stays s
      LEFT JOIN public.reservation_stay_costs sc ON sc.stay_id = s.id WHERE s.id = b.stay_id;
    UPDATE public.reservation_stays SET cancel_fee = cfee WHERE id = b.stay_id;
    UPDATE public.reservation_stay_costs SET cancel_fee_cost = sfee WHERE stay_id = b.stay_id;
  END IF;
  IF cfee < coalesce(old_c, 0) OR sfee < coalesce(old_s, 0) THEN
    rel := ops_private.hb_release_over(_reservation, 'تسوية الإلغاء');
  END IF;
  owed := cfee - (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
                   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = c.currency);
  IF owed > 0 THEN
    BEGIN
      PERFORM set_config('vx.sys_alloc', 'on', true);
      PERFORM ops_private.pay_use_balance(_reservation, owed);
      PERFORM set_config('vx.sys_alloc', '', true);
    EXCEPTION WHEN others THEN PERFORM set_config('vx.sys_alloc', '', true);
    END;
  END IF;
  IF _way = 'refund' THEN
    amt := round(coalesce(nullif(f->>'amount', '')::numeric, 0), 2);
    IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي هيرجع للعميل' USING ERRCODE = '23514'; END IF;
    src := CASE WHEN f->>'source_kind' = 'cashbox' THEN 'cashbox' ELSE 'bank' END;
    pname := btrim(coalesce(f->>'payee_name', '')); pbank := btrim(coalesce(f->>'payee_bank', ''));
    pacc := btrim(coalesce(f->>'payee_account', ''));
    IF src = 'bank' AND pacc = '' THEN
      pa := ops_private.tr_payout_for(r.customer_party_id, c.currency);
      IF pa.id IS NOT NULL THEN
        pname := pa.holder_name; pbank := ops_private.tr_payout_bank(pa); pacc := ops_private.tr_payout_number(pa);
      END IF;
    END IF;
    req := ops_private.tr_create('customer_withdrawal', '', '', r.customer_party_id, NULL, c.currency, amt,
             'رد فلوس إلغاء الحجز ' || r.ref || CASE WHEN v_note <> '' THEN ' — ' || v_note ELSE '' END,
             src, nullif(f->>'source_account', '')::uuid, pname, pbank, pacc);
  END IF;
  UPDATE public.cancellation_settlements SET status = 'done', way = _way, refund_amount = amt,
         request_id = nullif(req->>'id', '')::uuid, note = v_note, decided_by = auth.uid(), decided_at = now()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'cancel_settled', NULL, NULL, v_note,
    jsonb_build_object('customer_fee', cfee, 'supplier_fee', sfee, 'before', jsonb_build_object('customer_fee', old_c, 'supplier_fee', old_s),
                       'way', _way, 'refund', amt, 'request', req->>'ref', 'released', rel));
  SELECT * INTO c FROM public.cancellation_settlements WHERE reservation_id = _reservation;
  RETURN ops_private.cancellation_json(c);
END $$;

CREATE OR REPLACE FUNCTION ops_private.cancellation_settle(_reservation uuid, _customer_fee numeric, _supplier_fee numeric,
                                                           _way text, _refund numeric, _source_kind text, _note text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.cancellation_decide(_reservation, _customer_fee, _supplier_fee, _way,
    jsonb_build_object('amount', _refund, 'source_kind', _source_kind), _note)
$$;

-- the customer's saved account for the refund form (masked like the other previews)
CREATE OR REPLACE FUNCTION ops_private.cancellation_payee(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; c public.cancellation_settlements; pa public.party_payout_accounts;
BEGIN
  IF NOT ops_private.cancel_can_decide() THEN RAISE EXCEPTION 'تسوية الإلغاء للحسابات أو المدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO c FROM public.cancellation_settlements WHERE reservation_id = _reservation;
  pa := ops_private.tr_payout_for(r.customer_party_id, c.currency);
  IF pa.id IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('holder', pa.holder_name, 'bank', ops_private.tr_payout_bank(pa), 'number', ops_private.tr_payout_number(pa));
END $$;

CREATE OR REPLACE FUNCTION public.cancellation_decide(_reservation uuid, _customer_fee numeric, _supplier_fee numeric,
  _way text, _refund jsonb DEFAULT '{}', _note text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.cancellation_decide(_reservation, _customer_fee, _supplier_fee, _way, _refund, _note) $$;
CREATE OR REPLACE FUNCTION public.cancellation_payee(_reservation uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.cancellation_payee(_reservation) $$;

REVOKE ALL ON FUNCTION ops_private.cancellation_decide(uuid, numeric, numeric, text, jsonb, text),
  ops_private.cancellation_payee(uuid), public.cancellation_decide(uuid, numeric, numeric, text, jsonb, text),
  public.cancellation_payee(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cancellation_decide(uuid, numeric, numeric, text, jsonb, text),
  ops_private.cancellation_payee(uuid), public.cancellation_decide(uuid, numeric, numeric, text, jsonb, text),
  public.cancellation_payee(uuid) TO authenticated;
-- one way in from the app
REVOKE EXECUTE ON FUNCTION public.cancellation_settle(uuid, numeric, numeric, text, numeric, text, text) FROM authenticated;
