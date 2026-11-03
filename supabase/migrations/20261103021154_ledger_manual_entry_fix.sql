-- ledger_manual_entry: the totals query used the loop variable's name as its alias.
DO $$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.ledger_manual_entry(uuid, date, text, text, jsonb)'::regprocedure);
  fixed := replace(def,
    $a$SELECT sum(coalesce((l->>'debit')::numeric, 0)), sum(coalesce((l->>'credit')::numeric, 0))
    INTO dsum, csum FROM jsonb_array_elements(_lines) l;$a$,
    $b$SELECT sum(coalesce((j->>'debit')::numeric, 0)), sum(coalesce((j->>'credit')::numeric, 0))
    INTO dsum, csum FROM jsonb_array_elements(_lines) j;$b$);
  IF fixed = def THEN RAISE EXCEPTION 'ledger_manual_entry: text not found'; END IF;
  EXECUTE fixed;
END $$;
