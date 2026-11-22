-- تعديل حجز بيرجّع فلوس للعميل (غرف اتشالت مثلاً): بيتفتح طلب رد (سحب من رصيد العميل) للمدير العام
-- في نفس لحظة حفظ التعديل، ببيانات حساب العميل وتعهد الموظف. من غير بيانات الحساب والتعهد التعديل مابيتحفظش.
-- المدير العام يوافق (تحويل) أو يرفض ويسيب المبلغ رصيدًا للعميل.

-- حسابات الرد المسجلة على ملف العميل (بنك / محفظة / إنستاباي)
CREATE OR REPLACE FUNCTION ops_private.refund_accounts(_party uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM ops_private.hb_require();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'holder', a.holder_name, 'bank', ops_private.tr_payout_bank(a),
                                        'number', ops_private.tr_payout_number(a), 'currency', a.currency, 'is_default', a.is_default)
                     ORDER BY a.is_default DESC, a.created_at DESC)
      FROM public.party_payout_accounts a WHERE a.party_id = _party AND a.is_active), '[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.refund_accounts(_party uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$ SELECT ops_private.refund_accounts(_party) $function$;
REVOKE ALL ON FUNCTION public.refund_accounts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_accounts(uuid) TO authenticated;

-- طلب الرد نفسه (بيتنادى من hb_amend)
CREATE OR REPLACE FUNCTION ops_private.hb_amend_refund(_reservation uuid, _back numeric, _cur text, _refund jsonb, _why text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r public.reservations; p public.parties; pa public.party_payout_accounts; kind text; avail numeric; amt numeric;
        pname text; pbank text; pacc text; pa_id uuid; who text; descr text; ex jsonb; open_q public.transfer_requests; qref text;
        holder text; bank text; num text;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN
    RAISE EXCEPTION 'التعديل ده بيرجّع % % للعميل؛ اختار حساب الرد واكتب التعهد عشان الطلب يتبعت للمدير العام', _back, _cur USING ERRCODE = '23514';
  END IF;
  IF coalesce(_refund->>'pledge', '') <> 'true' THEN
    RAISE EXCEPTION 'لازم تتعهد بصحة بيانات حساب العميل قبل الحفظ' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(_why, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب التعديل' USING ERRCODE = '23514'; END IF;

  IF nullif(_refund->>'account_id', '') IS NOT NULL THEN
    SELECT * INTO pa FROM public.party_payout_accounts
     WHERE id = (_refund->>'account_id')::uuid AND party_id = r.customer_party_id AND is_active;
    IF pa.id IS NULL THEN RAISE EXCEPTION 'حساب الرد المختار مش تابع للعميل ده' USING ERRCODE = '23514'; END IF;
    pa_id := pa.id; pname := pa.holder_name; pbank := ops_private.tr_payout_bank(pa); pacc := ops_private.tr_payout_number(pa);
  ELSE
    kind := coalesce(nullif(_refund->>'kind', ''), 'bank');
    holder := btrim(coalesce(_refund->>'holder', '')); bank := btrim(coalesce(_refund->>'bank', '')); num := btrim(coalesce(_refund->>'number', ''));
    IF kind NOT IN ('bank', 'wallet', 'instapay') THEN RAISE EXCEPTION 'اختار نوع حساب الرد' USING ERRCODE = '22023'; END IF;
    IF holder = '' THEN RAISE EXCEPTION 'اكتب اسم صاحب الحساب' USING ERRCODE = '23514'; END IF;
    IF num = '' THEN RAISE EXCEPTION 'اكتب رقم الحساب أو المحفظة' USING ERRCODE = '23514'; END IF;
    IF kind = 'bank' AND bank = '' THEN RAISE EXCEPTION 'اكتب اسم البنك' USING ERRCODE = '23514'; END IF;
    pname := left(holder, 200);
    pbank := CASE kind WHEN 'bank' THEN left(bank, 120) WHEN 'instapay' THEN 'إنستاباي' ELSE 'محفظة' || CASE WHEN bank <> '' THEN ' ' || left(bank, 100) ELSE '' END END;
    pacc := left(num, 120);
    IF coalesce(_refund->>'save', '') = 'true' THEN
      INSERT INTO public.party_payout_accounts(party_id, kind, holder_name, bank_name, account_number, wallet_number, instapay_address, currency, is_default)
      VALUES (r.customer_party_id, kind, left(holder, 200), CASE WHEN kind = 'bank' THEN left(bank, 120) ELSE left(bank, 120) END,
              CASE WHEN kind = 'bank' THEN left(num, 60) ELSE '' END,
              CASE WHEN kind = 'wallet' THEN left(num, 40) ELSE '' END,
              CASE WHEN kind = 'instapay' THEN left(num, 120) ELSE '' END,
              _cur, NOT EXISTS (SELECT 1 FROM public.party_payout_accounts WHERE party_id = r.customer_party_id AND currency = _cur AND is_active))
      RETURNING id INTO pa_id;
    END IF;
  END IF;

  p := fin_private.lock_party(r.customer_party_id, 'customer');
  avail := fin_private.confirmed_credit(p.id, _cur);
  amt := round(least(_back, greatest(avail, 0)), 2);
  IF amt <= 0 THEN RETURN jsonb_build_object('amount', 0); END IF; -- الدفعة لسه مش متأكدة: المبلغ بيفضل رصيد

  SELECT coalesce(nullif(btrim(full_name), ''), email) INTO who FROM public.profiles WHERE id = auth.uid();
  descr := 'رد زيادة عن تعديل الحجز ' || r.ref || ' — ' || btrim(_why)
           || E'\nتعهد الموظف ' || coalesce(who, '') || ' بصحة بيانات حساب العميل؛ ولو طلع الحساب غلط هو اللي بيتحمل مسؤوليته.';

  SELECT * INTO open_q FROM public.transfer_requests
   WHERE party_id = p.id AND purpose = 'customer_withdrawal' AND status IN ('pending', 'approved') LIMIT 1;
  IF open_q.id IS NOT NULL THEN
    IF open_q.status = 'pending' AND open_q.currency = _cur AND open_q.payee_account = left(pacc, 120) THEN
      UPDATE public.transfer_requests SET amount = round(amount + amt, 2), description = left(description || E'\n' || descr, 1000)
       WHERE id = open_q.id;
      qref := open_q.ref;
    ELSE
      RAISE EXCEPTION 'فيه طلب سحب مفتوح للعميل ده (الطلب %) بحساب أو حالة مختلفة؛ استنى لما يتحوّل أو يتلغي، أو استخدم نفس الحساب', open_q.ref USING ERRCODE = '23505';
    END IF;
  ELSE
    ex := ops_private.tr_create('customer_withdrawal', '', 'الحجوزات والعمليات', p.id, _reservation, _cur, amt, descr, 'bank', NULL, pname, pbank, pacc);
    qref := ex->>'ref';
    UPDATE public.transfer_requests SET payout_account_id = pa_id WHERE id = (ex->>'id')::uuid;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'refund_requested', NULL, NULL, btrim(_why),
    jsonb_build_object('request', qref, 'amount', amt, 'currency', _cur, 'pledge', true));
  RETURN jsonb_build_object('amount', amt, 'ref', qref);
END $function$;

DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend(uuid,jsonb,text)'::regprocedure);
  d2 := d;
  d2 := replace(d2, 'rel jsonb; stage_to text;', 'rel jsonb; stage_to text; rf jsonb;');
  d2 := replace(d2, E'  rel := ops_private.hb_release_over(_reservation, why);\n',
    E'  rel := ops_private.hb_release_over(_reservation, why);\n  IF coalesce((rel->>''back_to_customer'')::numeric, 0) > 0.005 THEN\n    rf := ops_private.hb_amend_refund(_reservation, (rel->>''back_to_customer'')::numeric, rel->>''currency'', _p->''refund'', why);\n  END IF;\n');
  d2 := replace(d2, '''back_to_customer'', rel->''back_to_customer'', ''currency'', rel->''currency'');',
                    '''back_to_customer'', rel->''back_to_customer'', ''currency'', rel->''currency'', ''refund_request'', rf->>''ref'', ''refund_amount'', rf->''amount'');');
  IF d2 = d OR position('rf jsonb' in d2) = 0 OR position('hb_amend_refund' in d2) = 0 OR position('refund_request' in d2) = 0 THEN
    RAISE EXCEPTION 'hb_amend patch did not match';
  END IF;
  EXECUTE d2;
END $m$;
