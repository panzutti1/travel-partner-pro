-- Owner's decision (2026-11-08): a hotel's tax number, commercial registration and its three
-- documents (commercial register, tax card, contract) are optional everywhere — when the hotel is
-- registered and before its cost prices are entered. When a number IS typed it must still be unique
-- (two hotels can't share a tax number or a registration). Missing papers are only shown as
-- «ورق ناقص» on the hotel so contracting can complete them later.

CREATE OR REPLACE FUNCTION md_private.accommodation_identity()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE other text;
BEGIN
  IF TG_OP = 'INSERT' OR public.md_ident_key(NEW.tax_id) IS DISTINCT FROM public.md_ident_key(OLD.tax_id)
     OR public.md_ident_key(NEW.commercial_registration) IS DISTINCT FROM public.md_ident_key(OLD.commercial_registration) THEN
    IF public.md_ident_key(NEW.tax_id) <> '' THEN
      SELECT name || ' (' || code || ')' INTO other FROM public.accommodations
       WHERE id <> NEW.id AND tax_key = public.md_ident_key(NEW.tax_id) LIMIT 1;
      IF other IS NOT NULL THEN
        RAISE EXCEPTION 'الرقم الضريبي مسجل بالفعل للفندق: %', other USING ERRCODE = '23505';
      END IF;
    END IF;
    IF public.md_ident_key(NEW.commercial_registration) <> '' THEN
      SELECT name || ' (' || code || ')' INTO other FROM public.accommodations
       WHERE id <> NEW.id AND cr_key = public.md_ident_key(NEW.commercial_registration) LIMIT 1;
      IF other IS NOT NULL THEN
        RAISE EXCEPTION 'رقم السجل التجاري مسجل بالفعل للفندق: %', other USING ERRCODE = '23505';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- Cost prices no longer wait for the papers (the trigger stays, doing nothing, so nothing is dropped).
CREATE OR REPLACE FUNCTION ops_private.stay_rate_hotel_ready()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
BEGIN
  RETURN NEW;
END $function$;
