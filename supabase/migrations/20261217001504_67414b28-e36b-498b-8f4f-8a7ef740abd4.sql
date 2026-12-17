CREATE OR REPLACE FUNCTION ops_private.ub_create_collection(_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE res jsonb; p jsonb:=coalesce(_payload->'payment','{}'); send jsonb; items jsonb:='[]'; item jsonb; target jsonb; targets jsonb; rid uuid; a uuid; ids uuid[]; i int;
BEGIN
 IF nullif(_payload->>'into','') IS NULL OR NOT coalesce((p->>'collection_explicit')::boolean,false) THEN RETURN ops_private.ub_create_now(_payload); END IF;
 IF auth.uid() IS NULL OR NOT public.access_can('hotel_bookings.manage') THEN RAISE EXCEPTION 'ليس لديك صلاحية إضافة خدمة' USING ERRCODE='42501'; END IF;
 a:=ops_private.inst_anchor((_payload->>'into')::uuid); IF a IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('inst:'||a::text));
 send:=jsonb_set(_payload,'{payment}',jsonb_build_object('payments','[]'::jsonb,'due_date',coalesce(nullif(p->>'due_date',''),ops_private.hb_today()::text),'rest_way',coalesce(p->>'rest_way','')));
 res:=ops_private.ub_create_now(send);
 IF coalesce((res->>'replayed')::boolean,false) THEN RETURN res; END IF;
 IF jsonb_array_length(coalesce(p->'payments','[]'))>0 OR EXISTS(SELECT 1 FROM jsonb_each_text(coalesce(p->'use_balance','{}')) e WHERE e.value::numeric>0) THEN PERFORM ops_private.booking_group_pay(md5((_payload->>'idem_key')||':collection-payment')::uuid,(_payload->>'into')::uuid,p); END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(coalesce(p->'collection_items','[]')) LOOP
  targets:='[]'; FOR target IN SELECT value FROM jsonb_array_elements(coalesce(item->'targets','[]')) LOOP
   i:=(target->>'line_index')::int; rid:=nullif(res->'bookings'->i->>'id','')::uuid; IF rid IS NULL THEN RAISE EXCEPTION 'خدمة الدفع عند المورد غير موجودة'; END IF;
   targets:=targets||jsonb_build_array((target-'line_index')||jsonb_build_object('reservation_id',rid));
  END LOOP; items:=items||jsonb_build_array(item||jsonb_build_object('targets',targets));
 END LOOP;
 SELECT array_agg(r.id ORDER BY r.id) INTO ids FROM public.reservations r JOIN public.hotel_bookings h ON h.reservation_id=r.id WHERE coalesce(r.group_id,r.id)=a AND h.stage<>'cancelled' AND r.status<>'cancelled';
 PERFORM ops_private.collection_schedule(ids,jsonb_build_object('collection_items',items,'extra_box',p->>'extra_box','note','إضافة خدمات وتوزيع الدفع'),false);
 RETURN res;
END $$;
REVOKE ALL ON FUNCTION ops_private.ub_create_collection(jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.unified_booking_create(_payload jsonb) RETURNS jsonb LANGUAGE sql SET search_path=public AS $$ SELECT ops_private.ub_create_collection(_payload) $$;