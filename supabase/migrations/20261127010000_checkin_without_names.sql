-- Check-in no longer needs a receiver name for every room (owner 2026-11-27: «مش لازم يكتب اسم مستلم كل غرفة
-- … عادي ممكن من غير اسم يعمل تسكين»). The names stay optional and keep showing as missing; nothing else changes.
DO $mig$
DECLARE d text := pg_get_functiondef('ops_private.hb_check_in_base'::regproc);
  old text := E'  IF NOT ops_private.hb_names_complete(b.stay_id) THEN\n    RAISE EXCEPTION ''اكتب اسم مستلم كل غرفة قبل تأكيد التسكين'' USING ERRCODE = ''23514'';\n  END IF;\n';
BEGIN
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'checkin_without_names: hb_check_in_base changed'; END IF;
  EXECUTE replace(d, old, E'  -- receiver names are optional at check-in (owner 2026-11-27)\n');
END $mig$;
