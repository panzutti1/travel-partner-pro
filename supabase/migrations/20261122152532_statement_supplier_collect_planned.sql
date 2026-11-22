-- «الدفع عند المورد» on the statements (owner 2026-11-22: «بتظهر الدفع عنده لسه داين عندي في شيت كشف الحساب … يظهر إنه
-- دفع عنده مبلغ كذا مش يتحسب عليا … لما أدوس إنه تسكين في أي خدمة ده معناه إن العميل دفع عنده خلاص»).
-- A part planned to be paid at the hotel / supplier and not recorded yet (it is recorded with «تم التسكين / التنفيذ»)
-- is no longer shown as owed to us: the customer's and the supplier's statements show it as a direct payment at the
-- service provider («يُسدَّد لدى مقدم الخدمة عند تنفيذ الخدمة»), and the payment request leaves it out.

CREATE OR REPLACE FUNCTION ops_private.sup_collect_planned(_res uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((
    SELECT least(pl.hotel_amount, greatest(fin_private.cust_due(_res, pl.currency) - fin_private.cust_paid(_res, pl.currency), 0))
      FROM public.reservation_payment_plans pl JOIN public.hotel_bookings hb ON hb.reservation_id = pl.reservation_id
     WHERE pl.reservation_id = _res AND pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL AND hb.stage <> 'cancelled'), 0)
$$;
REVOKE ALL ON FUNCTION ops_private.sup_collect_planned(uuid) FROM PUBLIC, anon, authenticated;

ALTER FUNCTION ops_private.party_statement_detail(uuid, text, text, date, date) RENAME TO party_statement_detail_base;
REVOKE ALL ON FUNCTION ops_private.party_statement_detail_base(uuid, text, text, date, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.party_statement_detail(_party uuid, _side text, _currency text, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d jsonb := ops_private.party_statement_detail_base(_party, _side, _currency, _from, _to);
        b jsonb; out_b jsonb := '[]'; extra jsonb := '[]'; plan numeric; full_ numeric := 0; amt numeric; paid numeric; rid uuid;
BEGIN
  FOR b IN SELECT value FROM jsonb_array_elements(d->'bookings') LOOP
    rid := (b->>'id')::uuid; plan := 0; full_ := 0;
    amt := coalesce((b->>'amount')::numeric, 0); paid := coalesce((b->>'paid')::numeric, 0);
    IF (SELECT pl.currency FROM public.reservation_payment_plans pl WHERE pl.reservation_id = rid) = d->>'currency'
       AND (_side = 'customer' OR ops_private.pay_supplier(rid) = _party) THEN
      full_ := ops_private.sup_collect_planned(rid);
      plan := least(full_, greatest(amt - paid, 0));
    END IF;
    IF plan > 0.005 THEN
      b := b || jsonb_build_object('paid', paid + plan, 'at_supplier', plan, 'at_supplier_total', full_);
      extra := extra || jsonb_build_array(jsonb_build_object(
        'id', 'plan-' || rid, 'ref', b->>'ref', 'kind', 'direct_payment', 'date', b->>'date', 'created_at', now(),
        'status', 'planned', 'reversal_of', NULL, 'direction', CASE WHEN _side = 'customer' THEN 'in' ELSE 'out' END,
        'amount', plan, 'method', 'سداد مباشر لدى مقدم الخدمة', 'method_kind', 'hotel_direct', 'account', NULL,
        'account_kind', NULL, 'transfer_ref', '', 'counterparty', '',
        'notes', CASE WHEN _side = 'customer' THEN 'يُسدَّد لدى مقدم الخدمة عند تنفيذ الخدمة'
                      WHEN full_ - plan > 0.005 THEN format('يحصّله المورد من العميل مباشرة عند تنفيذ الخدمة (%s) — الفرق %s عن تكلفته لينا عنده', full_, full_ - plan)
                      ELSE 'يحصّله المورد من العميل مباشرة عند تنفيذ الخدمة' END,
        'check', NULL, 'bookings', jsonb_build_array(jsonb_build_object('ref', b->>'ref', 'amount', plan)),
        'by', NULL, 'planned', true));
    ELSE
      b := b || jsonb_build_object('at_supplier', 0);
    END IF;
    out_b := out_b || jsonb_build_array(b);
  END LOOP;
  RETURN d || jsonb_build_object('bookings', out_b,
    'moves', (SELECT coalesce(jsonb_agg(m ORDER BY m->>'date', m->>'created_at'), '[]')
                FROM jsonb_array_elements(coalesce(d->'moves', '[]') || extra) m));
END $$;
REVOKE ALL ON FUNCTION ops_private.party_statement_detail(uuid, text, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_statement_detail(uuid, text, text, date, date) TO authenticated;

DO $$
DECLARE src text;
BEGIN
  src := pg_get_functiondef('ops_private.collection_request(uuid,text,uuid[])'::regprocedure);
  IF position('sup_collect_planned' IN src) = 0 THEN
    IF position($s$'remaining', m.due - (m.paid - pend.v),$s$ IN src) = 0
       OR position($s$AND m.due - (m.paid - pend.v) > 0.009$s$ IN src) = 0 THEN
      RAISE EXCEPTION 'collection_request changed — update this migration';
    END IF;
    src := replace(src, $s$'remaining', m.due - (m.paid - pend.v),$s$,
      $s$'at_supplier', ops_private.sup_collect_planned(r.id), 'remaining', m.due - (m.paid - pend.v) - ops_private.sup_collect_planned(r.id),$s$);
    src := replace(src, $s$AND m.due - (m.paid - pend.v) > 0.009$s$,
      $s$AND m.due - (m.paid - pend.v) - ops_private.sup_collect_planned(r.id) > 0.009$s$);
    EXECUTE src;
  END IF;
END $$;
