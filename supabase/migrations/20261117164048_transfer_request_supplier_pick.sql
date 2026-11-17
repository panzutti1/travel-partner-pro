-- «رصيد عند مورد» from «طلبات التحويل» (owner 2026-11-17): every employee may ask for a balance top-up for
-- a supplier, so the form needs to find suppliers (names only) and show the saved account it will go to.
CREATE OR REPLACE FUNCTION ops_private.tr_suppliers(_q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q text := btrim(coalesce(_q, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
            'currency', coalesce(p.default_currency, 'EGP')) ORDER BY p.name), '[]')
    FROM (SELECT * FROM public.parties p
           WHERE p.status = 'active' AND (p.is_supplier OR EXISTS (SELECT 1 FROM public.accommodations a
                   WHERE a.supplier_party_id = p.id OR a.intermediary_party_id = p.id))
             AND (q = '' OR p.name ILIKE '%' || q || '%' OR p.code ILIKE '%' || q || '%')
           ORDER BY p.name LIMIT 30) p);
END $$;
REVOKE ALL ON FUNCTION ops_private.tr_suppliers(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.tr_suppliers(text) TO authenticated;
CREATE OR REPLACE FUNCTION public.transfer_request_suppliers(_q text DEFAULT '')
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.tr_suppliers(_q) $$;
REVOKE ALL ON FUNCTION public.transfer_request_suppliers(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_request_suppliers(text) TO authenticated;

-- The saved account a supplier request (balance / insurance) will go to, masked like the deposit preview.
CREATE OR REPLACE FUNCTION ops_private.tr_supplier_preview(_party uuid, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE pa public.party_payout_accounts; num text; full_ boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  pa := ops_private.tr_payout_for(_party, upper(btrim(coalesce(_currency, ''))));
  full_ := public.access_can('finance.view') OR public.access_can('transfer_requests.approve')
        OR public.access_can('suppliers.edit') OR public.access_can('hotels.manage');
  num := ops_private.tr_payout_number(pa);
  RETURN jsonb_build_object(
    'account', CASE WHEN pa.id IS NULL THEN NULL ELSE jsonb_build_object(
      'holder', pa.holder_name, 'bank', ops_private.tr_payout_bank(pa), 'label', pa.label, 'currency', pa.currency,
      'number', CASE WHEN full_ THEN num ELSE '••••' || right(regexp_replace(coalesce(num, ''), '\s', '', 'g'), 4) END) END);
END $$;
REVOKE ALL ON FUNCTION ops_private.tr_supplier_preview(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.tr_supplier_preview(uuid, text) TO authenticated;
CREATE OR REPLACE FUNCTION public.transfer_request_supplier_preview(_party uuid, _currency text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.tr_supplier_preview(_party, _currency) $$;
REVOKE ALL ON FUNCTION public.transfer_request_supplier_preview(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_request_supplier_preview(uuid, text) TO authenticated;
