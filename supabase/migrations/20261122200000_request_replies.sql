-- «ردود الطلبات» (owner 2026-11-22): داخل «حجز فنادق» قسم فيه كل رد على طلب الموظف: تحويل اتنفذ (برقمه)، إلغاء اتقفل،
-- تسوية غرف اتوافق عليها أو اترفضت، سعر أقل اتوافق عليه، دفعة وصلت من عميل — ومعاها اللي يكمل بيه.
CREATE TABLE IF NOT EXISTS public.request_replies_seen (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.request_replies_seen ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION ops_private.my_replies()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE me uuid := auth.uid(); seen timestamptz; items jsonb;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT seen_at INTO seen FROM public.request_replies_seen WHERE user_id = me;
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'at') DESC), '[]'::jsonb) INTO items FROM (
    -- طلبات التحويل (رد لعميل، دفعة لمورد...)
    SELECT jsonb_build_object('kind', 'transfer', 'id', t.id, 'at', coalesce(t.executed_at, t.decided_at, t.created_at),
             'ref', t.ref, 'reservation_id', t.reservation_id, 'amount', t.amount, 'currency', t.currency,
             'status', CASE WHEN t.status = 'executed' THEN 'done' WHEN t.status = 'approved' THEN 'approved'
                            WHEN t.status = 'cancelled' AND t.decided_by IS NOT NULL THEN 'rejected' WHEN t.status = 'cancelled' THEN 'cancelled' ELSE 'pending' END,
             'title', CASE t.purpose WHEN 'customer_withdrawal' THEN 'رد للعميل ' || coalesce(p.name, '')
                                     WHEN 'supplier_deposit' THEN 'عربون للمورد ' || coalesce(p.name, '')
                                     WHEN 'supplier_insurance' THEN 'تأمين للمورد ' || coalesce(p.name, '')
                                     WHEN 'supplier_balance' THEN 'رصيد مورد ' || coalesce(p.name, '')
                                     ELSE 'تحويل: ' || t.category END,
             'detail', CASE WHEN t.status = 'executed' THEN 'تم التحويل' || CASE WHEN t.payee_name <> '' THEN ' إلى ' || t.payee_name ELSE '' END
                                  || CASE WHEN coalesce(nullif(d.transfer_ref, ''), d.ref) IS NOT NULL THEN ' — رقم التحويل ' || coalesce(nullif(d.transfer_ref, ''), d.ref) ELSE '' END
                            WHEN t.status = 'approved' THEN 'المدير العام وافق — مستني تنفيذ الحسابات'
                            WHEN t.status = 'cancelled' AND t.decided_by IS NOT NULL THEN 'اترفض: ' || t.decision_note
                            WHEN t.status = 'cancelled' THEN 'اتلغى' ELSE 'مستني موافقة المدير العام' END,
             'next', CASE WHEN t.status = 'executed' AND t.purpose = 'customer_withdrawal' THEN 'الفلوس رجعت للعميل — كمّل الحجز'
                          WHEN t.status = 'cancelled' AND t.decided_by IS NOT NULL THEN 'عدّل الطلب وابعته تاني لو لسه محتاجه' ELSE '' END) AS x
      FROM public.transfer_requests t
      LEFT JOIN public.parties p ON p.id = t.party_id
      LEFT JOIN public.fin_documents d ON d.id = t.document_id
     WHERE t.created_by = me AND t.created_at > now() - interval '60 days'
    UNION ALL
    -- تسوية الغرف (لم يسكن / أجّل)
    SELECT jsonb_build_object('kind', 'rooms', 'id', q.id, 'at', coalesce(q.decided_at, q.created_at), 'ref', r.ref, 'reservation_id', q.reservation_id,
             'amount', q.refund_amount, 'currency', q.currency,
             'status', CASE q.status WHEN 'approved' THEN 'done' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END,
             'title', 'تسوية غرف الحجز ' || r.ref,
             'detail', CASE q.status WHEN 'approved' THEN 'المدير العام وافق ونفّذ' || CASE WHEN q.owes > 0 THEN ' — متبقي على العميل ' || q.owes || ' ' || q.currency ELSE '' END
                                      WHEN 'rejected' THEN 'اترفضت: ' || q.decision_note ELSE 'مستنية قرار المدير العام' END,
             'next', CASE q.status WHEN 'approved' THEN CASE WHEN jsonb_array_length(q.postponed) > 0 THEN 'الغرف المؤجلة بقت حجز جديد في نفس المجموعة — هتلاقيه في كل الحجوزات وفي كشف الوصول' ELSE 'الغرف اتسوّت' END
                                    WHEN 'rejected' THEN 'علّم الغرف وابعت التسوية تاني من كشف الوصول' ELSE '' END) AS x
      FROM public.room_noshow_requests q JOIN public.reservations r ON r.id = q.reservation_id
     WHERE q.created_by = me AND q.created_at > now() - interval '60 days'
    UNION ALL
    -- سعر أقل من الحد (موافقة السعر)
    SELECT jsonb_build_object('kind', 'price', 'id', a.id, 'at', coalesce(a.decided_at, a.requested_at), 'ref', r.ref, 'reservation_id', a.reservation_id,
             'status', CASE a.status WHEN 'approved' THEN 'done' WHEN 'rejected' THEN 'rejected' ELSE 'pending' END,
             'title', 'سعر أقل للحجز ' || coalesce(r.ref, ''),
             'detail', CASE a.status WHEN 'approved' THEN 'اتوافق على السعر' || CASE WHEN a.note <> '' THEN ': ' || a.note ELSE '' END
                                     WHEN 'rejected' THEN 'اترفض: ' || a.note ELSE 'مستني الموافقة' END,
             'next', CASE a.status WHEN 'approved' THEN 'افتح الحجز من «حجز فنادق» وكمّله' ELSE '' END) AS x
      FROM public.price_approvals a LEFT JOIN public.reservations r ON r.id = a.reservation_id
     WHERE a.requested_by = me AND a.requested_at > now() - interval '60 days'
    UNION ALL
    -- تسوية الإلغاء
    SELECT jsonb_build_object('kind', 'cancel', 'id', c.reservation_id, 'at', coalesce(c.decided_at, c.created_at), 'ref', r.ref, 'reservation_id', c.reservation_id,
             'amount', c.refund_amount, 'currency', c.currency,
             'status', CASE c.status WHEN 'done' THEN 'done' ELSE 'pending' END,
             'title', 'إلغاء الحجز ' || r.ref,
             'detail', CASE c.status WHEN 'done' THEN 'المدير العام قفل التسوية' || CASE WHEN coalesce(c.refund_amount, 0) > 0 THEN ' — راجع للعميل ' || c.refund_amount || ' ' || c.currency ELSE '' END
                                     ELSE 'مستنية قرار المدير العام' END,
             'next', CASE WHEN c.status = 'done' AND coalesce(c.refund_amount, 0) > 0 THEN 'متابعة التحويل في «طلبات التحويل» تحت رد العميل' ELSE '' END) AS x
      FROM public.cancellation_settlements c JOIN public.reservations r ON r.id = c.reservation_id
     WHERE c.created_by = me AND c.created_at > now() - interval '60 days'
    UNION ALL
    -- دفعة وصلت من عميل على حجز أنا صاحبه
    SELECT jsonb_build_object('kind', 'receipt', 'id', d.id, 'at', d.posted_at, 'ref', d.ref, 'reservation_id', NULL, 'amount', d.amount, 'currency', d.currency,
             'status', 'done', 'title', 'وصلت دفعة من ' || coalesce(p.name, 'عميل'),
             'detail', 'اتأكدت ' || d.amount || ' ' || d.currency || ' (إيصال ' || d.ref || ')',
             'next', 'الرصيد بقى متاح على حجوزات العميل — كمّل الحجز') AS x
      FROM public.fin_documents d JOIN public.parties p ON p.id = d.party_id
     WHERE d.kind = 'receipt' AND d.status = 'posted' AND d.posted_at > now() - interval '30 days' AND d.created_by IS DISTINCT FROM me
       AND EXISTS (SELECT 1 FROM public.reservations r2 WHERE r2.customer_party_id = d.party_id AND (r2.created_by = me OR r2.owner_id = me))
  ) q;
  RETURN jsonb_build_object('seen_at', seen, 'items', items);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.my_replies_seen()
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM ops_private.hb_require();
  INSERT INTO public.request_replies_seen(user_id, seen_at) VALUES (auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE SET seen_at = now();
END $function$;

CREATE OR REPLACE FUNCTION public.my_request_replies() RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.my_replies() $f$;
CREATE OR REPLACE FUNCTION public.my_request_replies_seen() RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.my_replies_seen() $f$;
REVOKE ALL ON FUNCTION public.my_request_replies(), public.my_request_replies_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_request_replies(), public.my_request_replies_seen() TO authenticated;
