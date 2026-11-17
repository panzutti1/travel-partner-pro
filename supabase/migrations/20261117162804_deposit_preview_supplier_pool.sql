-- The supplier-deposit form shows finance / GM our balance and insurance with that supplier, so they can
-- deduct from the balance instead of (or before) asking for a transfer (owner 2026-11-17).
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;
DO $do$
BEGIN
  EXECUTE pg_temp.rep(pg_get_functiondef('ops_private.tr_deposit_preview'::regproc),
    $a$  RETURN jsonb_build_object(
    'reason',$a$,
    $a$  RETURN jsonb_build_object(
    'supplier_id', l.supplier,
    'pool', CASE WHEN public.access_can('supplier_payments.create') THEN
      (SELECT jsonb_build_object('balance', x.balance, 'insurance', x.insurance) FROM ops_private.sup_pools(l.supplier, l.currency) x) END,
    'reason',$a$);
END $do$;
