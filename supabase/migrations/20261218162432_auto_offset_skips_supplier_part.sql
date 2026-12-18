-- The customer auto-offset (2026-12-14) spends a customer's confirmed balance only on what he pays US
-- (owner 2026-12-18: «المقاصة التلقائية تصرف الرصيد على اللي العميل هيدفعه لينا بس، وتسيب الجزء المتخطط عند الفندق؟ اوافق»).
-- Before, it took `customer_open_dues` (due − paid) whole, so a booking agreed «يدفع كله في الفندق» got the balance
-- by itself: the hotel then collected the full amount, the same money came back as «زيادة عند المورد» and the supplier
-- «عليه لينا» — a round trip nobody asked for. Now each booking takes at most due − paid − what is still planned at the
-- supplier (`ops_private.sup_collect_planned`, the same rule as the statements, payables and «المركز المالي»).
-- Only `ops_private.customer_auto_offset` changes; the manual «اخصم من رصيده» and the triggers are unchanged.
CREATE OR REPLACE FUNCTION ops_private.customer_auto_offset(_party uuid, _currency text, _skip uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE o record; left_ numeric; got numeric; used numeric := 0; ours numeric;
BEGIN
  IF _party IS NULL OR _currency IS NULL THEN RETURN 0; END IF;
  PERFORM fin_private.lock_party(_party, NULL);
  left_ := fin_private.confirmed_credit(_party, _currency);
  IF left_ <= 0.005 THEN RETURN 0; END IF;
  FOR o IN SELECT * FROM ops_private.customer_open_dues(_party, _currency) d
            WHERE _skip IS NULL OR d.reservation_id <> _skip LOOP
    EXIT WHEN left_ <= 0.005;
    -- only our share: the part planned at the hotel / supplier stays his to pay there (owner 2026-12-18)
    ours := round(o.owed - coalesce(ops_private.sup_collect_planned(o.reservation_id), 0), 2);
    CONTINUE WHEN ours <= 0.005;
    got := ops_private.pay_use_balance(o.reservation_id, least(left_, ours));
    IF got > 0 THEN
      used := used + got;
      left_ := left_ - got;
      INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'balance_used', 'مقاصة تلقائية من رصيد العميل',
              jsonb_build_object('amount', got, 'currency', _currency, 'auto', true), auth.uid());
    END IF;
  END LOOP;
  RETURN used;
END $function$;

REVOKE ALL ON FUNCTION ops_private.customer_auto_offset(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
