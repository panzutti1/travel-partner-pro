-- The running ledger of the statement (fin_party_statement → statement_entries; the PDF's closing balance) shows the
-- part planned to be paid at the hotel / supplier as paid there too, so it is not owed to us (owner 2026-11-22).
-- Same rule as party_statement_detail (migration 20261122152532): planned, not recorded yet, the booking not cancelled.
ALTER FUNCTION fin_private.statement_entries(uuid, text, text) RENAME TO statement_entries_base;
REVOKE ALL ON FUNCTION fin_private.statement_entries_base(uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION fin_private.statement_entries(_party uuid, _side text, _currency text)
RETURNS TABLE(d date, ord integer, ts timestamp with time zone, typ text, ref text, descr text, charge numeric, payment numeric, rid uuid, did uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT * FROM fin_private.statement_entries_base(_party, _side, _currency)
  UNION ALL
  SELECT coalesce(ops_private.hb_start(r.id), r.created_at::date), 3, r.created_at, 'direct_payment', r.ref,
         CASE WHEN _side = 'customer' THEN 'سداد مباشر لدى مقدم الخدمة — يُسجَّل عند تنفيذ الخدمة'
              ELSE 'يحصّله المورد من العميل مباشرة — يُسجَّل عند تنفيذ الخدمة' END,
         0::numeric, x.v, r.id, NULL::uuid
    FROM public.reservations r
    JOIN public.reservation_payment_plans pl ON pl.reservation_id = r.id AND pl.currency = _currency
    CROSS JOIN LATERAL (
      SELECT CASE WHEN _side = 'customer' THEN ops_private.sup_collect_planned(r.id)
                  ELSE least(ops_private.sup_collect_planned(r.id),
                             greatest(coalesce(fin_private.sup_due(r.id, _party, _currency), 0)
                                      - fin_private.sup_paid(r.id, _party, _currency), 0)) END AS v) x
   WHERE r.status <> 'draft' AND x.v > 0.005
     AND ((_side = 'customer' AND r.customer_party_id = _party)
          OR (_side = 'supplier' AND ops_private.pay_supplier(r.id) = _party))
$$;
REVOKE ALL ON FUNCTION fin_private.statement_entries(uuid, text, text) FROM PUBLIC, anon, authenticated;
