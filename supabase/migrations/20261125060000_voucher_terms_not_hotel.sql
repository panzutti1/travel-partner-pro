-- A transport (or any non-hotel) voucher must read as that service, never as a hotel (owner 2026-11-25: «عايز
-- تتأكد إن الفاوتشر … للحاجات النقل بتطلع اسمها نقل فعلا، مش فندق» — a customer complained). The general terms
-- («all») carry the hotel check-in rule (rooms from 2 pm, out at 11), which printed on transport vouchers too.
-- `checkin` from the general terms now goes on hotel and whole-trip vouchers only; a kind's own `checkin` still shows.
CREATE OR REPLACE FUNCTION ops_private.voucher_terms_for(_kind text, _lang text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT (coalesce((SELECT terms FROM public.voucher_terms WHERE kind = 'all' AND lang = _lang), '{}'::jsonb)
          - CASE WHEN _kind IN ('hotel', 'package') THEN '' ELSE 'checkin' END)
      || coalesce((SELECT jsonb_strip_nulls(terms) FROM public.voucher_terms WHERE kind = _kind AND lang = _lang), '{}'::jsonb)
$$;
