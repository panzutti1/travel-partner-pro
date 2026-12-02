-- «كشف حساب موحّد» for a party that is customer AND supplier (owner 2026-12-02: «في مشكلة في كشف الحساب الموحد لو هو
-- عميل ومورد في نفس الوقت»). `ops_private.party_net` added opening balances / manual additions only to the
-- currencies that already had bookings or money, so a party whose whole account is an opening balance
-- (روز ترافيل 427,000, بينو 60,000, بلاي تريب, المانورا, ايوتا, ليتس …) got NO currency: the net bar showed nothing
-- and «كشف حساب موحّد» stayed disabled. Now every currency with a live adjustment on either side is listed too,
-- starting from zero. Same formula as before for the currencies that already existed. Read-only.
CREATE OR REPLACE FUNCTION ops_private.party_net(_party uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b jsonb := ops_private.party_net_p1(_party); cur jsonb; out jsonb := '[]'; c text; co numeric; so numeric; dn numeric;
  base jsonb;
  zero jsonb := '{"net": 0, "nettable": 0, "sup_owed": 0, "cust_owes": 0, "cust_credit": 0, "our_balance": 0,
                  "sup_planned": 0, "cust_pending": 0, "net_expected": 0, "cust_expected": 0, "our_insurance": 0,
                  "sup_planned_extra": 0, "sup_fees_unapproved": 0, "cust_fees_unapproved": 0}';
BEGIN
  IF b->'currencies' IS NULL OR jsonb_typeof(b->'currencies') <> 'array' THEN RETURN b; END IF;
  FOR c IN
    SELECT x.cur FROM (
      SELECT e->>'currency' AS cur FROM jsonb_array_elements(b->'currencies') e
      UNION
      SELECT a.currency FROM public.party_adjustments a WHERE a.party_id = _party AND a.cancelled_at IS NULL
    ) x ORDER BY x.cur
  LOOP
    base := (SELECT e FROM jsonb_array_elements(b->'currencies') e WHERE e->>'currency' = c LIMIT 1);
    co := fin_private.adj_open(_party, 'customer', c);
    so := fin_private.adj_open(_party, 'supplier', c);
    IF base IS NULL THEN
      -- a currency that only has an opening balance / addition: nothing to show when it is fully covered
      IF co <= 0.005 AND so <= 0.005 THEN CONTINUE; END IF;
      base := zero || jsonb_build_object('currency', c);
    END IF;
    dn := co - so;
    out := out || jsonb_build_array(base || jsonb_build_object(
      'cust_owes', coalesce((base->>'cust_owes')::numeric, 0) + co,
      'sup_owed', coalesce((base->>'sup_owed')::numeric, 0) + so,
      'our_balance', coalesce((base->>'our_balance')::numeric, 0),
      'cust_additions', fin_private.adj_total(_party, 'customer', c),
      'sup_additions', fin_private.adj_total(_party, 'supplier', c),
      'net', round(coalesce((base->>'net')::numeric, 0) + dn, 2),
      'net_expected', round(coalesce((base->>'net_expected')::numeric, (base->>'net')::numeric, 0) + dn, 2)));
  END LOOP;
  RETURN jsonb_set(b, '{currencies}', out);
END $function$;
