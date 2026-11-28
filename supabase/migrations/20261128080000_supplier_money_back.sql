-- «لو احنا دفعنا فلوس لمورد على حجز والحجز اتعدل أو اتلغى … بتظهر ازاي» (owner 2026-11-28). Money we paid a supplier
-- above what a booking now costs (amended or cancelled) is unallocated = «رصيدنا عنده», and the system already
-- spends it on his next bookings (`supplier_auto_offset`). The «مستحق على الموردين» list of a cancelled booking's
-- deposit did not know that:
--  1) it asked for the WHOLE deposit back — now only what is still with him: the deposit minus the cancellation fee
--     he keeps and minus what was already spent on his other bookings (`tr_refund_amount`); nothing left = not listed;
--  2) recording the refund released EVERY allocation of that payment — including the fee he keeps and the parts
--     spent on other bookings (they would have turned unpaid again) — now it records only what came back;
--  3) when part of a deposit is spent on another booking, the cancelled booking's log says so (`deposit_offset`);
--  4) «رصيدنا عند الموردين» per supplier / currency is listed on the same tab (`supplier_balances_due`) so finance
--     sees every supplier holding our money, not only cancelled deposits.

-- what is still with the supplier from a deposit: its payment minus what is allocated (fee kept, other bookings)
CREATE OR REPLACE FUNCTION ops_private.tr_refund_amount(_q public.transfer_requests)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT round(greatest(d.amount - fin_private.doc_allocated(d.id), 0), 2)
    FROM public.fin_documents d WHERE d.id = _q.document_id AND d.status = 'posted'
$function$;

REVOKE ALL ON FUNCTION ops_private.tr_refund_amount(public.transfer_requests) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.tr_refund_amount(public.transfer_requests) TO authenticated;

DO $mig$
DECLARE d text; n text;
BEGIN
  -- 1) due only while something is left with him
  d := pg_get_functiondef('ops_private.tr_refund_due(public.transfer_requests)'::regprocedure);
  n := replace(d, $a$b.stage = 'cancelled')$a$, $a$b.stage = 'cancelled')
     AND coalesce(ops_private.tr_refund_amount(_q), 0) > 0.005$a$);
  IF n = d THEN RAISE EXCEPTION 'tr_refund_due: anchor not found'; END IF;
  EXECUTE n;

  -- the list shows that amount (in `available` for a refund row)
  d := pg_get_functiondef('ops_private.tr_list(text,text)'::regprocedure);
  n := replace(d, $a$         CASE WHEN NOT mgr OR q.status NOT IN ('pending','approved') THEN NULL$a$,
                  $a$         CASE WHEN ops_private.tr_refund_due(q) THEN ops_private.tr_refund_amount(q)
              WHEN NOT mgr OR q.status NOT IN ('pending','approved') THEN NULL$a$);
  IF n = d THEN RAISE EXCEPTION 'tr_list: anchor not found'; END IF;
  EXECUTE n;

  -- 2) the refund records what came back and touches no allocation
  d := pg_get_functiondef('ops_private.tr_refund_receive_fx(uuid,uuid,uuid,uuid,text,date,text,numeric)'::regprocedure);
  n := replace(d, $a$fx numeric; acur text;$a$, $a$fx numeric; acur text; ramt numeric;$a$);
  n := replace(n, $a$  IF NOT ops_private.tr_refund_due(q) THEN RAISE EXCEPTION 'لا يوجد مبلغ مستحق على المورد لهذا الطلب' USING ERRCODE = '23514'; END IF;$a$,
                  $a$  IF NOT ops_private.tr_refund_due(q) THEN RAISE EXCEPTION 'لا يوجد مبلغ مستحق على المورد لهذا الطلب' USING ERRCODE = '23514'; END IF;
  ramt := ops_private.tr_refund_amount(q);  -- the fee he keeps and what other bookings took stay allocated$a$);
  n := regexp_replace(n, $r$  FOR al IN SELECT \* FROM public\.fin_allocations WHERE document_id = q\.document_id AND status = 'active' FOR UPDATE LOOP.*?END LOOP;\n$r$, '', 's');
  n := replace(n, 'q.amount', 'ramt');
  IF position('ramt := ops_private.tr_refund_amount(q)' in n) = 0 OR position('FOR al IN' in n) > 0 OR position('q.amount' in n) > 0 THEN
    RAISE EXCEPTION 'tr_refund_receive_fx: anchors not found';
  END IF;
  EXECUTE n;

  -- 3) the cancelled booking's log says where its deposit went
  d := pg_get_functiondef('ops_private.supplier_auto_offset(uuid,text,uuid)'::regprocedure);
  n := replace(d, $a$'مقاصة تلقائية من رصيدنا عند المورد على حجز ' || o.ref);$a$,
                  $a$'مقاصة تلقائية من رصيدنا عند المورد على حجز ' || o.ref);
      PERFORM ops_private.res_event(q2.reservation_id, 'deposit_offset', NULL, NULL,
                'اتخصم ' || to_char(take, 'FM999,999,999,990.00') || ' ' || _cur || ' من الجدية ' || q2.ref
                || ' (فلوسنا عند المورد) لحجز ' || o.ref,
                jsonb_build_object('request', q2.ref, 'amount', take, 'currency', _cur, 'to', o.ref))
         FROM public.transfer_requests q2
        WHERE q2.document_id = d.id AND q2.reservation_id IS NOT NULL AND q2.reservation_id <> o.reservation_id;$a$);
  IF n = d THEN RAISE EXCEPTION 'supplier_auto_offset: anchor not found'; END IF;
  EXECUTE n;
END $mig$;

-- 4) «رصيدنا عند الموردين»: every supplier holding our money (not insurance), per currency
CREATE OR REPLACE FUNCTION ops_private.supplier_balances_due()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.access_can('transfer_requests.execute') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'للحسابات' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('supplier_id', p.id, 'supplier', p.name, 'currency', x.cur,
             'balance', pool.balance, 'insurance', pool.insurance,
             'last_offset', (SELECT max(l.created_at) FROM public.supplier_offset_log l
                              WHERE l.supplier_party_id = p.id AND l.currency = x.cur))
           ORDER BY pool.balance DESC)
      FROM public.parties p
      CROSS JOIN LATERAL (SELECT DISTINCT d.currency::text AS cur FROM public.fin_documents d
                           WHERE d.party_id = p.id AND d.kind = 'supplier_payment' AND d.status = 'posted') x
      CROSS JOIN LATERAL ops_private.sup_pools(p.id, x.cur) pool
     WHERE p.is_supplier AND pool.balance > 0.005), '[]'::jsonb);
END $function$;

REVOKE ALL ON FUNCTION ops_private.supplier_balances_due() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_balances_due() TO authenticated;

CREATE OR REPLACE FUNCTION public.supplier_balances_due()
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$ SELECT ops_private.supplier_balances_due() $function$;

REVOKE ALL ON FUNCTION public.supplier_balances_due() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_balances_due() TO authenticated;
