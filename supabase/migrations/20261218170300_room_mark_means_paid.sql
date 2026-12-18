-- «سكن» on rooms with nothing typed = the customer paid what was agreed at the hotel / supplier (owner 2026-12-18:
-- «مجرد ما يقول سكن لو في فلوس هيدفعها عند الفندق وعمل سكن من غير ما يكتب السعر ولا حاجة، يبقى هو كده معناه إن دفع
-- السعر اللي هو كان كاتبه اللي هيدفعه عند الفندق وخلاص، ما تسجلش تاني») — the same rule as «تم التسكين» on the whole
-- booking (`hb_check_in` → `pay_hotel_part` records the planned part as paid).
-- Before, a plain room mark (`public.hotel_room_mark`) recorded nothing, so the part planned at the supplier stayed
-- «planned» after the rooms were in. Now it records these rooms' share of it first (`checkin_marks_preview.hotel_share`,
-- the last rooms take all that is left) through the unchanged `pay_hotel_amount` — the same documents as an amount
-- typed in «دفع كام هناك؟». Recorded once: a later whole check-in records only what is still planned (nothing).
-- An answered amount (`hotel_room_mark_collect`, 0 included = «لأ، مادفعش») keeps its own rule (see
-- 20261218170200_supplier_short_to_customer). Clearing / no-show / postponed marks record nothing.
CREATE OR REPLACE FUNCTION ops_private.hb_room_mark_paid(_reservation uuid, _marks jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE pv jsonb; share numeric; units jsonb;
BEGIN
  PERFORM ops_private.hb_require();
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_marks, '[]')) m WHERE m->>'status' = 'in')
     AND ops_private.sup_collect_planned(_reservation) > 0.005 THEN
    pv := public.checkin_marks_preview(_reservation, _marks);
    share := round(coalesce((pv->>'hotel_share')::numeric, 0), 2);
    IF share > 0.005 THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object('room_type_id', m->>'room_type_id', 'unit_idx', (m->>'unit_idx')::int)), '[]')
        INTO units FROM jsonb_array_elements(_marks) m WHERE m->>'status' = 'in';
      PERFORM ops_private.pay_hotel_amount(_reservation, share, units,
        'اتسكن من غير مبلغ = العميل دفع المتفق عند المورد');
    END IF;
  END IF;
  RETURN ops_private.hb_room_mark(_reservation, _marks);
END $function$;

REVOKE ALL ON FUNCTION ops_private.hb_room_mark_paid(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_room_mark_paid(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_room_mark(_reservation uuid, _marks jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$ SELECT ops_private.hb_room_mark_paid(_reservation, _marks) $function$;
