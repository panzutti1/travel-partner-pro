-- ردود الخروج المبكر في «ردود الطلبات» (owner 2026-11-22): الموظف يشوف قرار المدير العام وإيه اللي اتنفذ في الحجز
-- (البيع والتكلفة واتعدلوا لوحدهم) ورقم طلب التحويل لو العميل له فلوس.
ALTER TABLE public.room_early_exit_requests ADD COLUMN IF NOT EXISTS refund_ref text;

DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_early_exit_decide(uuid,boolean,numeric,numeric,text)'::regprocedure);
  d2 := replace(d, 'refund_amount = coalesce((ref->>''amount'')::numeric, 0) WHERE id = q.id;',
                   'refund_amount = coalesce((ref->>''amount'')::numeric, 0), refund_ref = ref->>''ref'' WHERE id = q.id;');
  IF d2 = d THEN RAISE EXCEPTION 'early exit decide patch did not match'; END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.my_replies()'::regprocedure);
  d2 := replace(d, $a$SELECT jsonb_build_object('kind', 'price',$a$,
$b$SELECT jsonb_build_object('kind', 'early_exit', 'id', q.id, 'at', coalesce(q.decided_at, q.created_at), 'ref', r.ref, 'reservation_id', q.reservation_id,
             'amount', q.refund_amount, 'currency', q.currency,
             'status', CASE q.status WHEN 'approved' THEN 'done' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END,
             'title', 'خروج مبكر للحجز ' || r.ref,
             'detail', CASE q.status
                         WHEN 'approved' THEN 'المدير العام وافق ونفّذ — اتخصم ' || q.nights_cut || ' ليلة من العميل والفندق'
                              || CASE WHEN q.customer_fee > 0 THEN '، وغرامة العميل ' || q.customer_fee || ' ' || q.currency ELSE '' END
                              || CASE WHEN q.hotel_fee > 0 THEN '، وغرامة الفندق ' || q.hotel_fee || ' ' || q.currency || ' اتسجلت في حساب الفندق' ELSE '' END
                              || CASE WHEN q.refund_amount > 0 THEN ' — راجع للعميل ' || q.refund_amount || ' ' || q.currency
                                      || CASE WHEN q.refund_ref IS NOT NULL THEN ' (طلب تحويل ' || q.refund_ref || ')' ELSE '' END ELSE '' END
                         WHEN 'rejected' THEN 'اترفض: ' || q.decision_note ELSE 'مستني قرار المدير العام' END,
             'next', CASE q.status WHEN 'approved' THEN 'الحجز اتعدل لوحده (حساب العميل وحساب الفندق)'
                                   WHEN 'rejected' THEN 'ابعت الطلب تاني لو لسه محتاجه' ELSE '' END) AS x
      FROM public.room_early_exit_requests q JOIN public.reservations r ON r.id = q.reservation_id
     WHERE q.created_by = me AND q.created_at > now() - interval '60 days'
    UNION ALL
    SELECT jsonb_build_object('kind', 'price',$b$);
  IF d2 = d THEN RAISE EXCEPTION 'my_replies patch did not match'; END IF;
  EXECUTE d2;
END $m$;
