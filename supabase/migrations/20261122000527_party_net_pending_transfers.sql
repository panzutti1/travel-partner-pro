-- party_net: a transfer finance hasn't confirmed doesn't lower what he owes (owner's rule 2026-11-19, same as his
-- statement); it is returned apart as cust_pending.
CREATE OR REPLACE FUNCTION ops_private.party_net(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; out jsonb;
BEGIN
  IF NOT ((public.access_can('finance.view') OR public.access_can('transfer_requests.approve'))
          AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'صافي حساب العميل والمورد للحسابات والمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  WITH cur AS (
    SELECT DISTINCT c FROM (
      SELECT t.currency::text c FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
       WHERE r.customer_party_id = _party
      UNION SELECT t.currency::text FROM public.reservation_line_totals t WHERE t.supplier_party_id = _party
      UNION SELECT d.currency::text FROM public.fin_documents d WHERE d.party_id = _party
    ) x WHERE c IS NOT NULL),
  v AS (
    SELECT c AS currency,
           coalesce((SELECT sum(owed) FROM ops_private.customer_open_dues(_party, c)), 0) AS open_owes,
           coalesce((SELECT sum(a.amount) FROM public.fin_allocations a
                       JOIN public.fin_documents d ON d.id = a.document_id
                       JOIN public.reservations r ON r.id = a.reservation_id
                      WHERE r.customer_party_id = _party AND a.side = 'customer' AND a.status = 'active'
                        AND a.currency = c AND d.status = 'posted' AND r.status NOT IN ('draft', 'cancelled')
                        AND fin_private.transfer_state(d.id) = 'pending'), 0) AS cust_pending,
           greatest(coalesce(fin_private.confirmed_credit(_party, c), 0), 0) AS cust_credit,
           coalesce((SELECT sum(owed) FROM ops_private.supplier_open_dues(_party, c)), 0) AS sup_owed,
           (SELECT balance FROM ops_private.sup_pools(_party, c)) AS our_balance,
           (SELECT insurance FROM ops_private.sup_pools(_party, c)) AS our_insurance
      FROM cur),
  w AS (SELECT *, open_owes + cust_pending AS cust_owes FROM v)
  SELECT jsonb_build_object(
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
                                'is_customer', p.is_customer, 'is_supplier', p.is_supplier),
    'can_net', public.access_can('receipts.create') AND public.access_can('supplier_payments.create'),
    'currencies', coalesce(jsonb_agg(jsonb_build_object(
        'currency', currency,
        'cust_owes', round(cust_owes, 2),
        'cust_pending', round(cust_pending, 2),
        'cust_credit', round(cust_credit, 2),
        'sup_owed', round(sup_owed, 2),
        'our_balance', round(coalesce(our_balance, 0), 2),
        'our_insurance', round(coalesce(our_insurance, 0), 2),
        'net', round(cust_owes + coalesce(our_balance, 0) - sup_owed - cust_credit, 2),
        'nettable', round(least(open_owes, sup_owed), 2))
      ORDER BY currency) FILTER (WHERE cust_owes + cust_credit + sup_owed + coalesce(our_balance, 0) + coalesce(our_insurance, 0) > 0.005),
      '[]'::jsonb))
  INTO out FROM w;
  RETURN out;
END $$;
