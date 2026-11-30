-- «طبّق الخصم 3%» right after booking + the «التوريد» tile on the supplier page (owner 2026-11-30):
--   * the booking team (or finance) records the supplier's 3% on a booking at once, before any payment (owner's choice
--     «يسجل الخصم فوراً»): the tax is booked now on the booking (Dr 2100 / Cr 2210), the supplier is owed the net, and the
--     notice can be issued final straight away. Refused while a transfer request is open on the booking (tick it there)
--     and when the booking was already withheld.
--   * ledger 2210 renamed (owner): it is money held FOR the suppliers until paid to the tax authority, not a company debt.
--   * supplier_wht.remit: what was paid to the tax authority for him vs still to pay — each quarter's payments shared over
--     its entries (owner: «الربع كله مرة واحدة»).

UPDATE public.ledger_accounts SET name = 'أمانات خصم 3% لصالح الموردين — لسه ما اتوردتش للضرائب (نموذج 41)'
WHERE system_key = 'wht_payable';

ALTER TABLE public.wht_entries DROP CONSTRAINT IF EXISTS wht_entries_source_check;
ALTER TABLE public.wht_entries ADD CONSTRAINT wht_entries_source_check CHECK (source IN ('transfer', 'period', 'booking'));

CREATE OR REPLACE FUNCTION ops_private.booking_wht_apply(_key uuid, _reservation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; sup uuid; w public.party_wht; due numeric; withheld numeric; gross numeric; tax numeric;
        d public.fin_documents; room numeric; pair uuid; ex public.wht_entries;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('supplier_payments.create')) THEN
    RAISE EXCEPTION 'تسجيل الخصم لفريق الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  d := fin_private.existing(_key, 'supplier_payment');
  IF d.id IS NOT NULL THEN
    SELECT * INTO ex FROM public.wht_entries WHERE document_id = d.id LIMIT 1;
    RETURN jsonb_build_object('ref', d.ref, 'amount', d.amount, 'gross', ex.gross, 'net', ex.gross - d.amount, 'duplicate', true);
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF r.status = 'draft' THEN RAISE EXCEPTION 'الحجز لسه مسودة' USING ERRCODE = '23514'; END IF;
  IF coalesce(ops_private.cancel_state(r.id), 'approved') <> 'approved' THEN
    RAISE EXCEPTION 'الحجز عليه إلغاء لسه ما اتقفلش' USING ERRCODE = '23514';
  END IF;
  sup := ops_private.pay_supplier(r.id);
  IF sup IS NULL THEN RAISE EXCEPTION 'الحجز مالوش مورد' USING ERRCODE = '23514'; END IF;
  -- lock order: party → reservation
  PERFORM fin_private.lock_party(sup, 'supplier');
  PERFORM 1 FROM public.reservations WHERE id = r.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.reservation_id = r.id AND q.purpose = 'supplier_deposit'
               AND q.status IN ('pending', 'approved')) THEN
    RAISE EXCEPTION 'فيه طلب تحويل مفتوح للمورد على الحجز ده — علّم عليه «اخصم 3%%» من الطلب نفسه' USING ERRCODE = '23514';
  END IF;
  w := ops_private.wht_settings(sup);
  due := fin_private.sup_due(r.id, sup, 'EGP');
  IF coalesce(due, 0) <= 0 THEN RAISE EXCEPTION 'مفيش تكلفة بالجنيه للمورد على الحجز ده' USING ERRCODE = '23514'; END IF;
  SELECT coalesce(sum(we.gross), 0) INTO withheld FROM public.wht_entries we WHERE we.reservation_id = r.id AND we.party_id = sup;
  gross := due - withheld;
  IF gross <= 0 THEN RAISE EXCEPTION 'الخصم اتسجل قبل كده على الحجز ده' USING ERRCODE = '23514'; END IF;
  tax := ops_private.wht_calc(gross, w.rate, w.vat_inclusive);
  IF tax <= 0 THEN RAISE EXCEPTION 'المبلغ صغير على الخصم' USING ERRCODE = '23514'; END IF;

  d := ops_private.wht_book(_key, sup, 'EGP', tax, ops_private.hb_today(),
         'حجز ' || r.ref || ' — ' || w.rate || '% من ' || gross || ' (اتسجل مع الحجز)');
  SELECT id INTO pair FROM public.fin_documents WHERE idempotency_key = md5(_key::text || ':wht-pair')::uuid;
  room := due - fin_private.sup_paid(r.id, sup, 'EGP');
  PERFORM set_config('vx.sys_alloc', 'on', true);
  IF least(tax, greatest(room, 0)) > 0 THEN
    PERFORM fin_private.alloc(d, r.id, least(tax, greatest(room, 0)), 'خصم تحت حساب الضريبة');
  END IF;
  INSERT INTO public.wht_entries(party_id, reservation_id, currency, gross, base, rate, vat_inclusive, amount, document_id,
                                 pair_document_id, source, doc_date, service_date, created_by)
  VALUES (sup, r.id, 'EGP', gross, ops_private.wht_base(gross, w.vat_inclusive), w.rate, w.vat_inclusive, tax, d.id, pair,
          'booking', d.doc_date, ops_private.wht_start(r.id), auth.uid());
  PERFORM ops_private.res_event(r.id, 'wht_applied', NULL, NULL, '',
    jsonb_build_object('document', d.ref, 'amount', tax, 'gross', gross, 'rate', w.rate));
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'booking_wht_apply', 'reservations', r.id,
          jsonb_build_object('document', d.ref, 'amount', tax, 'gross', gross, 'rate', w.rate, 'supplier', sup));
  RETURN jsonb_build_object('ref', d.ref, 'amount', tax, 'gross', gross, 'net', gross - tax, 'rate', w.rate, 'duplicate', false);
END $$;

CREATE OR REPLACE FUNCTION ops_private.supplier_wht(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties;
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503'; END IF;
  RETURN jsonb_build_object(
    'settings', to_jsonb(ops_private.wht_settings(_party)),
    'tax_id', coalesce(p.tax_id, ''), 'legal_name', coalesce(nullif(btrim(p.legal_name), ''), p.name),
    'can_settings', public.access_can('suppliers.edit') OR public.access_can('supplier_payments.create'),
    'can_apply', public.access_can('supplier_payments.create'),
    'can_void', public.access_can('supplier_payments.create'),
    -- «التوريد» tile (owner 2026-11-30): the accountant pays a whole quarter at once, so each entry counts as paid in the
    -- share its quarter was paid (a quarter paid in full = all of it, half paid = half of each entry)
    'remit', (SELECT jsonb_build_object('remitted', round(coalesce(sum(x.amt * x.ratio), 0), 2),
                                        'pending', round(coalesce(sum(x.amt * (1 - x.ratio)), 0), 2),
                                        'total', round(coalesce(sum(x.amt), 0), 2))
              FROM (SELECT we.amount AS amt,
                           least(coalesce((SELECT sum(m.amount) FROM public.wht_remittances m
                                            WHERE m.year = extract(year FROM we.doc_date)::int
                                              AND m.quarter = extract(quarter FROM we.doc_date)::int), 0)
                                 / nullif((SELECT sum(w2.amount) FROM public.wht_entries w2
                                            WHERE date_trunc('quarter', w2.doc_date) = date_trunc('quarter', we.doc_date)), 0), 1) AS ratio
                    FROM public.wht_entries we WHERE we.party_id = _party) x),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('id', we.id, 'date', we.doc_date,
                 'service_date', coalesce(we.service_date, we.doc_date), 'ref', r.ref, 'reservation_id', we.reservation_id,
                 'gross', we.gross, 'base', we.base, 'rate', we.rate, 'amount', we.amount, 'source', we.source,
                 'request', q.ref, 'document', d.ref, 'notice', n.no, 'notice_id', we.notice_id) ORDER BY we.doc_date DESC, we.created_at DESC)
               FROM public.wht_entries we LEFT JOIN public.reservations r ON r.id = we.reservation_id
               LEFT JOIN public.transfer_requests q ON q.id = we.request_id
               JOIN public.fin_documents d ON d.id = we.document_id
               LEFT JOIN public.wht_notices n ON n.id = we.notice_id
               WHERE we.party_id = _party), '[]'),
    'notices', coalesce((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'no', n.no, 'scope', n.scope, 'reservation_ref', r.ref,
                 'date_from', n.date_from, 'date_to', n.date_to, 'gross', n.gross, 'amount', n.amount, 'status', n.status,
                 'issued_at', n.issued_at, 'void_reason', n.void_reason) ORDER BY n.issued_at DESC)
               FROM public.wht_notices n LEFT JOIN public.reservations r ON r.id = n.reservation_id
               WHERE n.party_id = _party), '[]'));
END $$;

CREATE OR REPLACE FUNCTION ops_private.booking_wht(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE sup uuid; p public.parties; w public.party_wht; due numeric; done numeric; r public.reservations;
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  sup := ops_private.pay_supplier(_reservation);
  IF sup IS NULL THEN RETURN jsonb_build_object('supplier_id', NULL); END IF;
  SELECT * INTO p FROM public.parties WHERE id = sup;
  w := ops_private.wht_settings(sup);
  due := fin_private.sup_due(_reservation, sup, 'EGP');
  SELECT coalesce(sum(gross), 0) INTO done FROM public.wht_entries WHERE reservation_id = _reservation AND party_id = sup;
  RETURN jsonb_build_object('supplier_id', sup, 'supplier', coalesce(nullif(btrim(p.legal_name), ''), p.name),
    'tax_id', coalesce(p.tax_id, ''), 'ref', r.ref, 'settings', to_jsonb(w),
    'can_cost', public.access_can('supplier_costs.view') OR public.access_can('finance.view'),
    'cost', due, 'withheld_gross', done,
    'open_request', EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.reservation_id = _reservation
                              AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved')),
    'can_now', public.access_can('hotel_bookings.manage') OR public.access_can('supplier_payments.create'),
    'preliminary', CASE WHEN coalesce(due, 0) - done > 0 THEN jsonb_build_object('gross', due - done,
        'base', ops_private.wht_base(due - done, w.vat_inclusive), 'amount', ops_private.wht_calc(due - done, w.rate, w.vat_inclusive),
        'rate', w.rate) END,
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('date', we.doc_date, 'gross', we.gross, 'amount', we.amount, 'rate', we.rate,
                 'notice', n.no, 'notice_id', we.notice_id) ORDER BY we.doc_date)
               FROM public.wht_entries we LEFT JOIN public.wht_notices n ON n.id = we.notice_id
               WHERE we.reservation_id = _reservation AND we.party_id = sup), '[]'),
    'notices', coalesce((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'no', n.no, 'amount', n.amount, 'status', n.status) ORDER BY n.issued_at)
               FROM public.wht_notices n WHERE n.party_id = sup
                 AND (n.reservation_id = _reservation OR n.id IN (SELECT notice_id FROM public.wht_entries WHERE reservation_id = _reservation))
                 ), '[]'),
    'company', (SELECT jsonb_build_object('name', c.name, 'legal_name', c.legal_name, 'name_en', c.name_en, 'tax_id', c.tax_id,
                  'commercial_registration', c.commercial_registration, 'address', c.address, 'phone', c.phone,
                  'email', c.email, 'website', c.website, 'logo_path', c.logo_path) FROM public.company_profile c LIMIT 1));
END $$;

CREATE OR REPLACE FUNCTION public.booking_wht_apply(_key uuid, _reservation uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.booking_wht_apply(_key, _reservation) $$;
REVOKE ALL ON FUNCTION ops_private.booking_wht_apply(uuid, uuid), public.booking_wht_apply(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_wht_apply(uuid, uuid), public.booking_wht_apply(uuid, uuid) TO authenticated;
