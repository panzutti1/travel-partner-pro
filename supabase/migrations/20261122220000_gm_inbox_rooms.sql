-- طلبات تسوية الغرف تظهر في مكتب المدير العام (قسم «الإلغاء») وتتعدّ مع العدّاد.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.gm_inbox'::regproc);
  d2 := replace(d, E'      FROM public.cancellation_settlements c WHERE c.status = ''pending''), ''[]''::jsonb));\n  END IF;',
    E'      FROM public.cancellation_settlements c WHERE c.status = ''pending''), ''[]''::jsonb));\n    out := out || jsonb_build_object(''rooms'', ops_private.hb_room_noshow_list(''pending''));\n  END IF;');
  IF d2 = d THEN RAISE EXCEPTION 'gm_inbox patch did not match'; END IF;
  EXECUTE d2;
END $m$;
