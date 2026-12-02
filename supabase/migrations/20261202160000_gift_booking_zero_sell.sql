-- Gift booking (owner 2026-12-02): a customer discount may bring the selling price down to exactly 0
-- (a gift to the customer). Below 0 stays refused. Selling at 0 is below cost, so the booking waits for
-- the general manager with a reason like any booking under cost; a 0/0 service waits too.
-- Ledger: ledger_insert skips 0 lines, so only the cost (us -> supplier) is posted; commission needs sell > 0.
DO $mig$
DECLARE
  src text; n int;
  pats text[][] := ARRAY[
    ARRAY['ops_private.svc_validate(text,jsonb,numeric,numeric)',
          'IF _sell IS NULL OR _sell <= 0 OR _sell <> round(_sell, 2) THEN',
          'IF _sell IS NULL OR _sell < 0 OR _sell <> round(_sell, 2) THEN'],
    ARRAY['ops_private.svc_validate(text,jsonb,numeric,numeric)',
          'IF _sell < _cost THEN PERFORM ops_private.below_gate(''سعر البيع أقل من التكلفة''); END IF;',
          'IF _sell < _cost THEN PERFORM ops_private.below_gate(''سعر البيع أقل من التكلفة''); END IF;
  IF _sell = 0 AND _cost = 0 THEN PERFORM ops_private.below_gate(''سعر البيع صفر''); END IF;'],
    ARRAY['ops_private.ub_create(jsonb)',
          'IF sell <= 0 THEN RAISE EXCEPTION ''خصم العميل أكبر من سعر الفندق''',
          'IF sell < 0 THEN RAISE EXCEPTION ''خصم العميل أكبر من سعر الفندق'''],
    ARRAY['ops_private.hb_amend_external(uuid,jsonb,text)',
          'IF sell <= 0 THEN RAISE EXCEPTION ''خصم العميل أكبر من سعر الفندق''',
          'IF sell < 0 THEN RAISE EXCEPTION ''خصم العميل أكبر من سعر الفندق''']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(pats, 1) LOOP
    src := pg_get_functiondef(pats[i][1]::regprocedure);
    n := (length(src) - length(replace(src, pats[i][2], ''))) / length(pats[i][2]);
    IF n <> 1 THEN RAISE EXCEPTION 'gift patch %: % matches in %', i, n, pats[i][1]; END IF;
    EXECUTE replace(src, pats[i][2], pats[i][3]);
  END LOOP;
END
$mig$;
