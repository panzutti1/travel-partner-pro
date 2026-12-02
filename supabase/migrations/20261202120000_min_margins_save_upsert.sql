-- «الحد الأدنى للمكسب» (owner 2026-12-02: «تسعير الحد الأدنى مش بيسمع في الحجز»): the table had lost its eight rows,
-- so the page showed every kind at 0, «حفظ» said «اتحفظ» and min_margins_save (UPDATE only) changed nothing — the
-- booking found no minimum and let any price through. Put the kinds back (0 = no minimum, the meaning they had) and
-- make the save write a row that is missing. No booking or money changes.
INSERT INTO public.min_margins(kind, amount)
SELECT k, 0 FROM unnest(ARRAY['hotel','flight','transport','visa','umrah','hajj','daytrip','other']) k
ON CONFLICT (kind) DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.min_margins_save(_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE it jsonb; a numeric; k text;
BEGIN
  IF NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'الحد الأدنى للمكسب بيحطه المدير العام' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'بيانات غير صالحة' USING ERRCODE = '22023'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    k := it->>'kind';
    IF k IS NULL OR k NOT IN ('hotel','flight','transport','visa','umrah','hajj','daytrip','other') THEN
      RAISE EXCEPTION 'نوع خدمة غير معروف' USING ERRCODE = '22023'; END IF;
    a := round(coalesce(nullif(it->>'amount', '')::numeric, 0), 2);
    IF a < 0 THEN RAISE EXCEPTION 'المبلغ لا يكون بالسالب' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.min_margins(kind, amount, updated_at, updated_by) VALUES (k, a, now(), auth.uid())
    ON CONFLICT (kind) DO UPDATE SET amount = EXCLUDED.amount, updated_at = now(), updated_by = auth.uid()
      WHERE public.min_margins.amount IS DISTINCT FROM EXCLUDED.amount;
  END LOOP;
  RETURN ops_private.min_margins_get();
END $function$;
