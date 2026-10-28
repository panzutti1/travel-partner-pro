-- Transfer requests: a request without a currency takes the cashbox's currency, otherwise EGP.

CREATE OR REPLACE FUNCTION ops_private.tr_create(_purpose text, _category text, _department text, _party uuid, _reservation uuid,
  _currency text, _amount numeric, _description text, _source_kind text, _source_account uuid,
  _payee_name text, _payee_bank text, _payee_account text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; l record; room numeric; avail numeric; cur text := upper(btrim(coalesce(_currency, ''))); q public.transfer_requests;
        pname text := btrim(coalesce(_payee_name, '')); pbank text := btrim(coalesce(_payee_bank, '')); pacc text := btrim(coalesce(_payee_account, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  IF _purpose NOT IN ('customer_withdrawal','supplier_deposit','other') THEN RAISE EXCEPTION 'اختر سبب التحويل' USING ERRCODE = '22023'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_description, '')) = '' THEN RAISE EXCEPTION 'اكتب تفاصيل الطلب' USING ERRCODE = '23514'; END IF;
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
    IF pname = '' THEN SELECT name INTO pname FROM public.parties WHERE id = l.supplier; END IF;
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
    IF pacc = '' THEN RAISE EXCEPTION 'اكتب رقم حساب أو محفظة المستفيد' USING ERRCODE = '23514'; END IF;
  END IF;

  INSERT INTO public.transfer_requests(ref, purpose, category, department, party_id, reservation_id, currency, amount, description,
    source_kind, source_account_id, payee_name, payee_bank, payee_account, requested_by)
  VALUES (fin_private.next_ref('TQ'), _purpose, CASE WHEN _purpose = 'other' THEN _category ELSE '' END,
    left(btrim(coalesce(_department, '')), 80), _party, CASE WHEN _purpose = 'supplier_deposit' THEN _reservation END,
    cur, round(_amount, 2), left(btrim(_description), 1000), _source_kind, _source_account,
    left(pname, 200), left(pbank, 120), left(pacc, 120), auth.uid())
  RETURNING * INTO q;
  IF q.reservation_id IS NOT NULL THEN
    PERFORM ops_private.res_event(q.reservation_id, 'deposit_requested', NULL, NULL, '',
      jsonb_build_object('request', q.ref, 'amount', q.amount, 'currency', q.currency));
  END IF;
  RETURN jsonb_build_object('id', q.id, 'ref', q.ref);
END $$;
