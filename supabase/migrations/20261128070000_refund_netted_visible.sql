-- «أعرف إن ده بيظهر عندنا في السيستم إنه اتخصم من مديونية كذا بسبب كذا» (owner 2026-11-28). An amendment that gives
-- money back (hotel, outside hotel, service) refunds only what the customer may withdraw (`confirmed_credit`); the rest
-- stays against his debt (an opening debit balance, or transfers finance hasn't confirmed). That part was silent.
--  1) the booking's log (المتابعة) now says it: event `refund_netted`, its text
--     «رجع 400 EGP للعميل — اتخصموا من مديونيته (رصيد مدين سابق 427,000) بدل ما يترد، بسبب: …»
--     (and when part was refunded: «اترد منهم X بطلب رد، و Y اتخصموا …»);
--  2) the amend / service results return `refund_netted` so the screen tells the employee;
--  3) when nothing at all can be refunded, the refund account + pledge are not asked for.

CREATE OR REPLACE FUNCTION ops_private.refund_netted_log(_reservation uuid, _party uuid, _back numeric, _refunded numeric,
  _cur text, _why text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE adj numeric := coalesce(fin_private.adj_total(_party, 'customer', _cur), 0);
        netted numeric := round(greatest(_back - coalesce(_refunded, 0), 0), 2); txt text;
BEGIN
  IF netted <= 0.005 THEN RETURN; END IF;
  txt := 'رجع ' || to_char(round(_back, 2), 'FM999,999,999,990.00') || ' ' || _cur || ' للعميل — '
      || CASE WHEN coalesce(_refunded, 0) > 0.005
              THEN 'اترد منهم ' || to_char(round(_refunded, 2), 'FM999,999,999,990.00') || ' بطلب رد، و'
                   || to_char(netted, 'FM999,999,999,990.00') || ' '
              ELSE '' END
      || 'اتخصموا من مديونيته ('
      || CASE WHEN adj > 0.005 THEN 'رصيد مدين سابق ' || to_char(round(adj, 2), 'FM999,999,999,990.00') || ' ' || _cur
              ELSE 'تحويلات لسه مستنية تأكيد الحسابات' END
      || ') بدل ما يترد'
      || CASE WHEN btrim(coalesce(_why, '')) <> '' THEN '، بسبب: ' || btrim(_why) ELSE '' END;
  PERFORM ops_private.res_event(_reservation, 'refund_netted', NULL, NULL, left(txt, 1000),
    jsonb_build_object('back', round(_back, 2), 'refunded', round(coalesce(_refunded, 0), 2), 'netted', netted,
                       'currency', _cur, 'debt', round(adj, 2)));
END $function$;

REVOKE ALL ON FUNCTION ops_private.refund_netted_log(uuid, uuid, numeric, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.refund_netted_log(uuid, uuid, numeric, numeric, text, text) TO authenticated;

DO $mig$
DECLARE d text; n text; f text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend_refund(uuid,numeric,text,jsonb,text)'::regprocedure);
  -- nothing can be refunded → say so, no account asked
  n := replace(d, $a$  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN$a$, $a$  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF coalesce(fin_private.confirmed_credit(r.customer_party_id, _cur), 0) <= 0.005 THEN
    PERFORM ops_private.refund_netted_log(_reservation, r.customer_party_id, _back, 0, _cur, _why);
    RETURN jsonb_build_object('amount', 0, 'netted', round(_back, 2));
  END IF;
  IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN$a$);
  n := replace(n, $a$  IF amt <= 0 THEN RETURN jsonb_build_object('amount', 0); END IF;$a$,
$a$  PERFORM ops_private.refund_netted_log(_reservation, p.id, _back, greatest(amt, 0), _cur, _why);
  IF amt <= 0 THEN RETURN jsonb_build_object('amount', 0, 'netted', round(_back, 2)); END IF;$a$);
  n := replace(n, $a$  RETURN jsonb_build_object('amount', amt, 'ref', qref);$a$,
                  $a$  RETURN jsonb_build_object('amount', amt, 'ref', qref, 'netted', round(greatest(_back - amt, 0), 2));$a$);
  IF (length(n) - length(replace(n, 'refund_netted_log', ''))) / length('refund_netted_log') <> 2
     OR position($a$'netted', round(greatest(_back - amt, 0), 2)$a$ in n) = 0 THEN
    RAISE EXCEPTION 'hb_amend_refund: anchors not found';
  END IF;
  EXECUTE n;

  -- the amend / service results carry it
  FOREACH f IN ARRAY ARRAY['ops_private.hb_amend(uuid,jsonb,text)', 'ops_private.hb_amend_external(uuid,jsonb,text)',
                           'ops_private.svc_update(uuid,date,jsonb,integer,jsonb,numeric,numeric,text,jsonb)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    n := replace(d, $a$'refund_request', rf->>'ref', 'refund_amount', rf->'amount'$a$,
                    $a$'refund_request', rf->>'ref', 'refund_amount', rf->'amount', 'refund_netted', rf->'netted'$a$);
    IF n = d THEN RAISE EXCEPTION '%: anchor not found', f; END IF;
    EXECUTE n;
  END LOOP;
END $mig$;
