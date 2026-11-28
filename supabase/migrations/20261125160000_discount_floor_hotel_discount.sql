-- Owner 2026-11-25: «خصم من الفندق يخصم من التكلفة ويكون ذكي ويعرف هل بالخصم ده هيكون أقل من الحد الأدنى ولا لا».
-- A customer discount is checked against the minimum LESS what the hotel took off our cost: the profit the minimum
-- protects is still there. Under it → the same GM path (reason → held → GM desk). Selling under cost stays gated.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_set_addons'::regproc); n text;
BEGIN
  n := replace(s, $x$    minv := minv + coalesce((x->>'extras_sell')::numeric, 0);
    IF t.sell_total < minv THEN
      PERFORM ops_private.below_gate(format('بعد خصم العميل سعر البيع (%s %s) أقل من الحد الأدنى للبيع (%s)', t.sell_total, t.currency, minv));$x$,
  $x$    minv := minv + coalesce((x->>'extras_sell')::numeric, 0) - coalesce((x->>'supplier_discount')::numeric, 0);
    IF t.sell_total < minv THEN
      PERFORM ops_private.below_gate(format('بعد خصم العميل سعر البيع (%s %s) أقل من الحد الأدنى للبيع (%s)%s', t.sell_total, t.currency, minv,
        CASE WHEN coalesce((x->>'supplier_discount')::numeric, 0) > 0
             THEN format(' بعد خصم الفندق %s', (x->>'supplier_discount')::numeric) ELSE '' END));$x$);
  IF n = s OR position('supplier_discount'')::numeric, 0) > 0' in n) = 0 THEN
    RAISE EXCEPTION 'hb_set_addons not patched';
  END IF;
  EXECUTE n;
END $do$;
