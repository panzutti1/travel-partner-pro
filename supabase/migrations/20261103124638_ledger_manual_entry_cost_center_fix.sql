-- Manual entries: the cost centre was appended as a separate empty element instead of being merged into its
-- line (jsonb array || object || object). Merge it into the line; ledger_insert skips elements without an amount.
DO $do$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.ledger_manual_entry(uuid, date, text, text, jsonb)'::regprocedure);
  fixed := replace(def,
$a$    x := x || ops_private.ledger_line(a.id, coalesce((l->>'debit')::numeric, 0) - coalesce((l->>'credit')::numeric, 0),
                                      coalesce(_currency, 'EGP'), nullif(l->>'party', '')::uuid, NULL, NULL, coalesce(l->>'memo', ''))
         || jsonb_strip_nulls(jsonb_build_object('cost_center', nullif(l->>'cost_center', '')));$a$,
$a$    x := x || (ops_private.ledger_line(a.id, coalesce((l->>'debit')::numeric, 0) - coalesce((l->>'credit')::numeric, 0),
                                      coalesce(_currency, 'EGP'), nullif(l->>'party', '')::uuid, NULL, NULL, coalesce(l->>'memo', ''))
               || jsonb_strip_nulls(jsonb_build_object('cost_center', nullif(l->>'cost_center', ''))));$a$);
  IF fixed = def THEN RAISE EXCEPTION 'ledger_manual_entry patch failed'; END IF;
  EXECUTE fixed;

  def := pg_get_functiondef('ops_private.ledger_insert(date, text, uuid, uuid, uuid, text, jsonb, uuid, uuid)'::regprocedure);
  fixed := replace(def, '    CONTINUE WHEN amt = 0;', '    CONTINUE WHEN coalesce(amt, 0) = 0;');
  IF fixed = def THEN RAISE EXCEPTION 'ledger_insert patch failed'; END IF;
  EXECUTE fixed;
END $do$;
