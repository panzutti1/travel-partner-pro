-- Owner 2026-12-06: «اعملها 100,900 رصيد ليها عندنا كرصيد افتتاحي» — «بسمة الشريف» (IND-0031): an opening in her
-- favour (she has 100,900 with us), dated as her first opening (2026-12-01), entered as the general manager (عاطف البيه).
-- Applied on 2026-12-06 (receipt RC26-00029 + its pair on NET-EGP); idempotent by key.
DO $fix$
DECLARE p uuid := (SELECT id FROM public.parties WHERE code = 'IND-0031');
BEGIN
  IF p IS NULL THEN RETURN; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'e4902204-e23b-4e4e-b899-d18a0564ec87', true);
  PERFORM ops_private.party_opening_add('7d1c6a10-6b2e-4f8e-9c11-0a9e3b100900'::uuid, p, 'customer', 'credit', 'EGP', 100900,
    '2026-12-01'::date, 'رصيد ليها عندنا (تصحيح المديونية اللي اتسجلت بالغلط)');
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $fix$;
