-- Rollback-only, run with 20261207180000 in the same transaction before it is applied (passed 2026-12-07):
-- روايه ان الغردقه: open supplier dues R26-00017 750 + R26-00027 27,000 → after PY26-00025 (2,400) is deducted only
-- R26-00027 25,350 is left; «فرق التحصيل المباشر» recorded_extra = 3,000 (600 + 2,400).
-- R26-00024 at the hotel, 500 above what is left: the customer's booking closes and the supplier's other dues go down
-- (500 + the hotel's own excess, deducted by the existing auto offset).
DO $$ DECLARE x jsonb; BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
  x := ops_private.supplier_profile_p2('a08c4880-e8cb-4261-8d8b-7ddfb8a51ba8');
  RAISE EXCEPTION 'R: dues % | collect %',
    (SELECT json_agg(row_to_json(d)) FROM ops_private.supplier_open_dues('a08c4880-e8cb-4261-8d8b-7ddfb8a51ba8', 'EGP') d),
    x->'collect_direct';
END $$;
