ALTER FUNCTION public.booking_collection_schedule_set(uuid,jsonb,text,uuid) SET SCHEMA ops_private;
ALTER FUNCTION public.booking_collection_options(uuid,jsonb) SET SCHEMA ops_private;
REVOKE ALL ON FUNCTION ops_private.booking_collection_schedule_set(uuid,jsonb,text,uuid),ops_private.booking_collection_options(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_collection_schedule_set(uuid,jsonb,text,uuid),ops_private.booking_collection_options(uuid,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.booking_collection_schedule_set(_reservation uuid,_items jsonb,_note text DEFAULT '',_box uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql SET search_path=public AS $$ SELECT ops_private.booking_collection_schedule_set(_reservation,_items,_note,_box) $$;
CREATE OR REPLACE FUNCTION public.booking_collection_options(_reservation uuid DEFAULT NULL,_lines jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE sql STABLE SET search_path=public AS $$ SELECT ops_private.booking_collection_options(_reservation,_lines) $$;
REVOKE ALL ON FUNCTION public.booking_collection_schedule_set(uuid,jsonb,text,uuid),public.booking_collection_options(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_collection_schedule_set(uuid,jsonb,text,uuid),public.booking_collection_options(uuid,jsonb) TO authenticated;
DO $$ DECLARE f text:=pg_get_functiondef('ops_private.collection_schedule(uuid[],jsonb,boolean)'::regprocedure);
BEGIN
 f:=replace(f,'PERFORM ops_private.res_event(rid,''installments_set'',NULL,NULL,coalesce(_pay->>''note'',''''),jsonb_build_object(''collection_explicit'',true,''before'',before_,''items'',normal)) FROM unnest(_rids) rid;', 'PERFORM ops_private.res_event(x.id,''installments_set'',NULL,NULL,coalesce(_pay->>''note'',''''),jsonb_build_object(''collection_explicit'',true,''before'',before_,''items'',normal)) FROM unnest(_rids) AS x(id);');
 EXECUTE f;
END $$;