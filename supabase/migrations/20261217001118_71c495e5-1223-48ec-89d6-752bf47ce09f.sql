CREATE TABLE ops_private.collection_schedule_keys (key uuid PRIMARY KEY,actor uuid NOT NULL,anchor uuid NOT NULL,payload_hash text NOT NULL,answer jsonb,created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON ops_private.collection_schedule_keys TO service_role;
ALTER TABLE ops_private.collection_schedule_keys ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION ops_private.collection_version(_anchor uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT md5(jsonb_build_object('plans',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.reservation_id) FROM public.reservation_payment_plans p JOIN public.reservations r ON r.id=p.reservation_id WHERE coalesce(r.group_id,r.id)=_anchor),'items',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.customer_installments i WHERE i.anchor_id=_anchor AND i.replaced_at IS NULL),'lines',(SELECT jsonb_agg(jsonb_build_object('id',r.id,'supplier',ops_private.collection_supplier(r.id),'money',to_jsonb(m)) ORDER BY r.id) FROM public.reservations r CROSS JOIN LATERAL ops_private.hb_money(r.id) m WHERE coalesce(r.group_id,r.id)=_anchor))::text) $$;
REVOKE ALL ON FUNCTION ops_private.collection_version(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION ops_private.booking_collection_schedule_save(_key uuid,_reservation uuid,_items jsonb,_note text,_box uuid,_version text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a uuid; c ops_private.collection_schedule_keys; answer_ jsonb; hash_ text:=md5(jsonb_build_array(_reservation,_items,_note,_box)::text);
BEGIN
 IF auth.uid() IS NULL OR NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN RAISE EXCEPTION 'ليس لديك صلاحية تعديل الدفع' USING ERRCODE='42501'; END IF;
 a:=ops_private.inst_anchor(_reservation); IF a IS NULL OR _key IS NULL THEN RAISE EXCEPTION 'الحجز أو مفتاح الحفظ غير صحيح'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('inst:'||a::text));
 SELECT * INTO c FROM ops_private.collection_schedule_keys WHERE key=_key;
 IF FOUND THEN IF c.actor<>auth.uid() OR c.anchor<>a OR c.payload_hash<>hash_ THEN RAISE EXCEPTION 'طلب الحفظ اتغير — أعد المحاولة'; END IF; RETURN c.answer; END IF;
 IF _version IS NULL OR _version<>ops_private.collection_version(a) THEN RAISE EXCEPTION 'الحجز اتغير بعد فتح الدفعات — حدّث البيانات وراجع التوزيع' USING ERRCODE='40001'; END IF;
 answer_:=ops_private.booking_collection_schedule_set(_reservation,_items,_note,_box);
 INSERT INTO ops_private.collection_schedule_keys(key,actor,anchor,payload_hash,answer) VALUES(_key,auth.uid(),a,hash_,answer_);
 RETURN answer_;
END $$;
REVOKE ALL ON FUNCTION ops_private.booking_collection_schedule_save(uuid,uuid,jsonb,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_collection_schedule_save(uuid,uuid,jsonb,text,uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.booking_collection_schedule_save(_key uuid,_reservation uuid,_items jsonb,_note text DEFAULT '',_box uuid DEFAULT NULL,_version text DEFAULT NULL) RETURNS jsonb LANGUAGE sql SET search_path=public AS $$ SELECT ops_private.booking_collection_schedule_save(_key,_reservation,_items,_note,_box,_version) $$;
REVOKE ALL ON FUNCTION public.booking_collection_schedule_save(uuid,uuid,jsonb,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_collection_schedule_save(uuid,uuid,jsonb,text,uuid,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.booking_collection_schedule_set(uuid,jsonb,text,uuid) FROM authenticated;
DO $$ DECLARE f text;
BEGIN
 f:=pg_get_functiondef('ops_private.booking_collection_options(uuid,jsonb)'::regprocedure);
 f:=replace(f,'RETURN outj;',E'IF _reservation IS NOT NULL THEN SELECT coalesce(jsonb_agg(e || jsonb_build_object(\'version\',ops_private.collection_version(ops_private.inst_anchor(_reservation)))),\'[]\') INTO outj FROM jsonb_array_elements(outj) e; END IF;\n RETURN outj;'); EXECUTE f;
 f:=pg_get_functiondef('ops_private.inst_sync(uuid)'::regprocedure);
 IF position('collection_explicit' in f)=0 THEN f:=replace(f,'BEGIN',E'BEGIN\n IF coalesce((s->>\'collection_explicit\')::boolean,false) THEN\n UPDATE public.reservations r SET customer_due_date=(SELECT min((e->>\'date\')::date) FROM jsonb_array_elements(s->\'items\') e WHERE (e->>\'left\')::numeric>0.005 AND (e->>\'way\'<>\'hotel\' OR EXISTS(SELECT 1 FROM jsonb_array_elements(e->\'targets\') t WHERE t->>\'reservation_id\'=r.id::text AND (t->>\'left\')::numeric>0.005))), customer_pay_way=coalesce((SELECT e->>\'way\' FROM jsonb_array_elements(s->\'items\') e WHERE (e->>\'left\')::numeric>0.005 AND (e->>\'way\'<>\'hotel\' OR EXISTS(SELECT 1 FROM jsonb_array_elements(e->\'targets\') t WHERE t->>\'reservation_id\'=r.id::text AND (t->>\'left\')::numeric>0.005)) ORDER BY e->>\'date\' LIMIT 1),\'\') WHERE r.id IN (SELECT (x #>> \'{}\')::uuid FROM jsonb_array_elements(s->\'reservations\') x);\n RETURN; END IF;'); EXECUTE f; END IF;
END $$;