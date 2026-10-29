-- Supplier deposit requests fill themselves: the supplier's saved payout account (from the hotel /
-- supplier page) becomes the payee, and the reason the general manager reads is written from the
-- booking (hotel, rooms, arrival, customer, what we still owe, last payment date).

ALTER TABLE public.transfer_requests ADD COLUMN IF NOT EXISTS payout_account_id uuid REFERENCES public.party_payout_accounts(id);

-- The account a deposit to this supplier goes to: default for the currency, then any default, then newest.
CREATE OR REPLACE FUNCTION ops_private.tr_payout_for(_supplier uuid, _currency text)
 RETURNS public.party_payout_accounts LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT a.* FROM public.party_payout_accounts a
  WHERE a.party_id = _supplier AND a.is_active
  ORDER BY (a.currency = _currency AND a.is_default) DESC, (a.currency = _currency) DESC, a.is_default DESC, a.created_at DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION ops_private.tr_payout_for(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.tr_payout_bank(a public.party_payout_accounts) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE a.kind WHEN 'bank' THEN a.bank_name || CASE WHEN a.branch <> '' THEN ' (' || a.branch || ')' ELSE '' END
                     WHEN 'instapay' THEN 'إنستاباي' WHEN 'wallet' THEN 'محفظة' || CASE WHEN a.bank_name <> '' THEN ' ' || a.bank_name ELSE '' END
                     ELSE coalesce(nullif(a.label, ''), 'أخرى') END
$$;
CREATE OR REPLACE FUNCTION ops_private.tr_payout_number(a public.party_payout_accounts) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE a.kind WHEN 'bank' THEN concat_ws(' · ', nullif(a.account_number, ''), CASE WHEN a.iban <> '' THEN 'IBAN ' || a.iban END)
                     WHEN 'instapay' THEN coalesce(nullif(a.instapay_address, ''), a.wallet_number)
                     WHEN 'wallet' THEN a.wallet_number
                     ELSE coalesce(nullif(a.account_number, ''), a.notes) END
$$;
REVOKE ALL ON FUNCTION ops_private.tr_payout_bank(public.party_payout_accounts) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.tr_payout_number(public.party_payout_accounts) FROM PUBLIC, anon, authenticated;

-- The reason for a deposit, written from the booking.
CREATE OR REPLACE FUNCTION ops_private.tr_deposit_reason(_reservation uuid, _amount numeric)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT concat_ws(' · ',
    'جدية حجز ' || r.ref || ' — ' || coalesce(a.name, e.description, ''),
    nullif((SELECT string_agg(rm.qty || ' ' || t.name_ar, ' + ' ORDER BY t.sort_order)
              FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id
             WHERE rm.stay_id = b.stay_id), ''),
    CASE WHEN s.id IS NOT NULL THEN 'وصول ' || s.check_in || ' (' || (s.check_out - s.check_in) || ' ليالي)'
         ELSE 'الخدمة ' || e.service_date END,
    'العميل ' || cp.name,
    'المطلوب ' || round(_amount, 2) || ' من ' || coalesce(lt.cost_total, 0) || ' ' || lt.currency || ' تكلفة الحجز',
    'آخر ميعاد للدفع ' || coalesce(b.supplier_due_date, coalesce(s.check_in, e.service_date) - sp.payment_due_days))
  FROM public.hotel_bookings b
  JOIN public.reservations r ON r.id = b.reservation_id
  JOIN public.reservation_line_totals lt ON lt.reservation_id = b.reservation_id AND lt.line_id = coalesce(b.stay_id, b.extra_id)
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
  LEFT JOIN public.parties sp ON sp.id = lt.supplier_party_id
  WHERE b.reservation_id = _reservation
$$;
REVOKE ALL ON FUNCTION ops_private.tr_deposit_reason(uuid, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.tr_create(_purpose text, _category text, _department text, _party uuid, _reservation uuid, _currency text, _amount numeric, _description text, _source_kind text, _source_account uuid, _payee_name text, _payee_bank text, _payee_account text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.parties; l record; room numeric; avail numeric; cur text := upper(btrim(coalesce(_currency, ''))); q public.transfer_requests;
        pname text := btrim(coalesce(_payee_name, '')); pbank text := btrim(coalesce(_payee_bank, '')); pacc text := btrim(coalesce(_payee_account, ''));
        descr text := btrim(coalesce(_description, '')); pa public.party_payout_accounts; pa_id uuid; reason text;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  IF _purpose NOT IN ('customer_withdrawal','supplier_deposit','other') THEN RAISE EXCEPTION 'اختر سبب التحويل' USING ERRCODE = '22023'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  IF descr = '' AND _purpose <> 'supplier_deposit' THEN RAISE EXCEPTION 'اكتب تفاصيل الطلب' USING ERRCODE = '23514'; END IF;
  IF _source_kind NOT IN ('bank','cashbox') THEN RAISE EXCEPTION 'اختر التحويل من البنك أو من خزينة' USING ERRCODE = '22023'; END IF;

  IF _purpose = 'customer_withdrawal' THEN
    p := fin_private.lock_party(_party, 'customer');
    IF cur = '' THEN cur := p.default_currency; END IF;
    avail := fin_private.confirmed_credit(p.id, cur);
    IF _amount > avail THEN
      RAISE EXCEPTION 'المبلغ أكبر من رصيد العميل المتاح (% %)', greatest(avail, 0), cur USING ERRCODE = '23514';
    END IF;
    IF pname = '' THEN pname := p.name; END IF;
  ELSIF _purpose = 'supplier_deposit' THEN
    SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
    IF l.ref IS NULL THEN RAISE EXCEPTION 'اختر الحجز' USING ERRCODE = '23503'; END IF;
    IF l.stage IN ('cancelled','checked_in') THEN RAISE EXCEPTION 'الحجز % ملغى أو منفذ؛ لا يمكن طلب جدية له', l.ref USING ERRCODE = '23514'; END IF;
    IF l.supplier IS NULL THEN RAISE EXCEPTION 'لا يوجد مورد مسجل على الحجز %', l.ref USING ERRCODE = '23514'; END IF;
    cur := l.currency;
    room := ops_private.tr_deposit_room(_reservation, NULL);
    IF room IS NULL THEN RAISE EXCEPTION 'تكلفة الحجز % غير مسجلة؛ لا يمكن تحديد المستحق للمورد', l.ref USING ERRCODE = '23514'; END IF;
    IF _amount > room THEN
      RAISE EXCEPTION 'المبلغ أكبر من المتبقي للمورد على الحجز % (% %)', l.ref, greatest(room, 0), cur USING ERRCODE = '23514';
    END IF;
    _party := l.supplier;
    -- nothing typed for the payee → the supplier's saved account
    IF pacc = '' THEN
      pa := ops_private.tr_payout_for(l.supplier, cur);
      IF pa.id IS NOT NULL THEN
        pa_id := pa.id; pname := pa.holder_name; pbank := ops_private.tr_payout_bank(pa); pacc := ops_private.tr_payout_number(pa);
      END IF;
    END IF;
    IF pname = '' THEN SELECT name INTO pname FROM public.parties WHERE id = l.supplier; END IF;
    reason := ops_private.tr_deposit_reason(_reservation, _amount);
    descr := CASE WHEN descr = '' THEN reason ELSE reason || E'\n' || descr END;
  ELSE
    IF coalesce(_category, '') NOT IN ('mission','purchase','other') THEN RAISE EXCEPTION 'اختر نوع الصرف' USING ERRCODE = '23514'; END IF;
    _party := NULL; _reservation := NULL;
    IF pname = '' THEN RAISE EXCEPTION 'اكتب اسم المستفيد' USING ERRCODE = '23514'; END IF;
  END IF;
  IF cur = '' AND _source_kind = 'cashbox' THEN SELECT currency INTO cur FROM public.cash_accounts WHERE id = _source_account; END IF;
  IF coalesce(cur, '') = '' THEN cur := 'EGP'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514'; END IF;

  IF _source_kind = 'cashbox' THEN
    PERFORM ops_private.tr_check_account(_source_account, cur, 'cashbox');
  ELSE
    _source_account := NULL;
    IF pacc = '' THEN
      RAISE EXCEPTION '%', CASE WHEN _purpose = 'supplier_deposit'
        THEN 'مفيش حساب تحويل محفوظ للمورد ده؛ اكتب رقم الحساب، أو خلّي التعاقدات تسجله في صفحة الفندق/المورد'
        ELSE 'اكتب رقم حساب أو محفظة المستفيد' END USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.transfer_requests(ref, purpose, category, department, party_id, reservation_id, currency, amount, description,
    source_kind, source_account_id, payee_name, payee_bank, payee_account, payout_account_id, requested_by)
  VALUES (fin_private.next_ref('TQ'), _purpose, CASE WHEN _purpose = 'other' THEN _category ELSE '' END,
    left(btrim(coalesce(_department, '')), 80), _party, CASE WHEN _purpose = 'supplier_deposit' THEN _reservation END,
    cur, round(_amount, 2), left(descr, 1000), _source_kind, _source_account,
    left(pname, 200), left(pbank, 120), left(pacc, 120), pa_id, auth.uid())
  RETURNING * INTO q;
  IF q.reservation_id IS NOT NULL THEN
    PERFORM ops_private.res_event(q.reservation_id, 'deposit_requested', NULL, NULL, '',
      jsonb_build_object('request', q.ref, 'amount', q.amount, 'currency', q.currency));
  END IF;
  RETURN jsonb_build_object('id', q.id, 'ref', q.ref, 'payout_saved', pa_id IS NOT NULL);
END $function$;

-- What the request form shows before sending: the saved account and the reason that will be written.
-- Account numbers are shown in full to finance / the GM / contracting, masked to everyone else.
CREATE OR REPLACE FUNCTION ops_private.tr_deposit_preview(_reservation uuid, _amount numeric)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE l record; pa public.party_payout_accounts; num text; full_ boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
  IF l.ref IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  pa := ops_private.tr_payout_for(l.supplier, l.currency);
  full_ := public.access_can('finance.view') OR public.access_can('transfer_requests.approve')
        OR public.access_can('suppliers.edit') OR public.access_can('hotels.manage');
  num := ops_private.tr_payout_number(pa);
  RETURN jsonb_build_object(
    'reason', ops_private.tr_deposit_reason(_reservation, coalesce(_amount, 0)),
    'account', CASE WHEN pa.id IS NULL THEN NULL ELSE jsonb_build_object(
      'holder', pa.holder_name, 'bank', ops_private.tr_payout_bank(pa), 'label', pa.label, 'currency', pa.currency,
      'number', CASE WHEN full_ THEN num ELSE '••••' || right(regexp_replace(coalesce(num, ''), '\s', '', 'g'), 4) END) END);
END $function$;
REVOKE ALL ON FUNCTION ops_private.tr_deposit_preview(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.tr_deposit_preview(uuid, numeric) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.transfer_request_deposit_preview(_reservation uuid, _amount numeric DEFAULT 0)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.tr_deposit_preview(_reservation, _amount) $$;
REVOKE ALL ON FUNCTION public.transfer_request_deposit_preview(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_request_deposit_preview(uuid, numeric) TO authenticated, service_role;
