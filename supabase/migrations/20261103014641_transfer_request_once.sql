-- One open transfer request per thing: a booking can't get a second supplier-deposit request while one
-- is waiting for approval or for the transfer, and a customer can't get a second withdrawal request.
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.tr_create(text,text,text,uuid,uuid,text,numeric,text,text,uuid,text,text,text)'::regprocedure);
  nw := replace(src, $a$    IF l.ref IS NULL THEN RAISE EXCEPTION 'اختر الحجز' USING ERRCODE = '23503'; END IF;$a$,
                     $a$    IF l.ref IS NULL THEN RAISE EXCEPTION 'اختر الحجز' USING ERRCODE = '23503'; END IF;
    PERFORM 1 FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
    SELECT * INTO q FROM public.transfer_requests
     WHERE reservation_id = _reservation AND purpose = 'supplier_deposit' AND status IN ('pending', 'approved') LIMIT 1;
    IF q.id IS NOT NULL THEN
      RAISE EXCEPTION 'فيه طلب تحويل مفتوح على الحجز % (الطلب %)؛ استنى لما يتحوّل أو يتلغي', l.ref, q.ref USING ERRCODE = '23505';
    END IF;$a$);
  nw := replace(nw, $a$    p := fin_private.lock_party(_party, 'customer');$a$,
                    $a$    p := fin_private.lock_party(_party, 'customer');
    SELECT * INTO q FROM public.transfer_requests
     WHERE party_id = p.id AND purpose = 'customer_withdrawal' AND status IN ('pending', 'approved') LIMIT 1;
    IF q.id IS NOT NULL THEN
      RAISE EXCEPTION 'فيه طلب سحب مفتوح للعميل ده (الطلب %)؛ استنى لما يتحوّل أو يتلغي', q.ref USING ERRCODE = '23505';
    END IF;$a$);
  IF nw = src OR position('الطلب %)؛ استنى' in nw) = 0 OR position('طلب سحب مفتوح' in nw) = 0 THEN
    RAISE EXCEPTION 'tr_create patch failed';
  END IF;
  EXECUTE nw;
END $patch$;
