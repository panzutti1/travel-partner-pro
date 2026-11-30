-- «حفظ الدوام» (الحضور) and «إعدادات الفاوتشر» did nothing (owner 2026-11-30: «مش رادي لما أغيرها يعمل حفظ»):
-- both update a one-row settings table with no WHERE, and the API refuses that («UPDATE requires a WHERE clause»,
-- pg_safeupdate). Same bodies, only `WHERE id` added (the single row's key is the boolean `id = true`).
CREATE OR REPLACE FUNCTION ops_private.hr_config_save(_settings jsonb, _location jsonb, _holiday jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF _settings IS NOT NULL THEN
    UPDATE public.hr_settings SET work_start = coalesce((_settings->>'work_start')::time, work_start), work_end = coalesce((_settings->>'work_end')::time, work_end),
      grace_min = coalesce((_settings->>'grace_min')::int, grace_min), max_accuracy_m = coalesce((_settings->>'max_accuracy_m')::int, max_accuracy_m),
      payroll_days = coalesce((_settings->>'payroll_days')::int, payroll_days), absence_days = coalesce((_settings->>'absence_days')::numeric, absence_days),
      late_mode = coalesce(_settings->>'late_mode', late_mode),
      weekend_days = CASE WHEN _settings ? 'weekend_days' THEN ARRAY(SELECT jsonb_array_elements_text(_settings->'weekend_days')::smallint) ELSE weekend_days END,
      updated_at = now(), updated_by = auth.uid()
    WHERE id;
  END IF;
  IF _location IS NOT NULL THEN
    IF nullif(_location->>'id', '') IS NULL THEN
      INSERT INTO public.hr_locations(name, lat, lng, radius_m) VALUES (_location->>'name', (_location->>'lat')::float8, (_location->>'lng')::float8, coalesce((_location->>'radius_m')::int, 150));
    ELSE
      UPDATE public.hr_locations SET name = coalesce(_location->>'name', name), lat = coalesce((_location->>'lat')::float8, lat), lng = coalesce((_location->>'lng')::float8, lng),
        radius_m = coalesce((_location->>'radius_m')::int, radius_m), is_active = coalesce((_location->>'is_active')::boolean, is_active) WHERE id = (_location->>'id')::uuid;
    END IF;
  END IF;
  IF _holiday IS NOT NULL THEN
    IF coalesce((_holiday->>'remove')::boolean, false) THEN DELETE FROM public.hr_holidays WHERE day = (_holiday->>'day')::date;
    ELSE INSERT INTO public.hr_holidays(day, name) VALUES ((_holiday->>'day')::date, _holiday->>'name') ON CONFLICT (day) DO UPDATE SET name = excluded.name; END IF;
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.voucher_settings_save(_default_lang text, _emergency_phone text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.access_can('settings.edit') THEN RAISE EXCEPTION 'ليس لديك صلاحية تعديل الإعدادات' USING ERRCODE = '42501'; END IF;
  IF _default_lang NOT IN ('ar','en') THEN RAISE EXCEPTION 'لغة غير معروفة' USING ERRCODE = '22023'; END IF;
  UPDATE public.voucher_settings SET default_lang = _default_lang, emergency_phone = left(btrim(coalesce(_emergency_phone, '')), 40),
         updated_at = now(), updated_by = auth.uid()
  WHERE id;
END $function$;
