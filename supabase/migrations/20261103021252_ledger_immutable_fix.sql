-- ledger_immutable: only look at «reversed_by» on ledger_entries (lines have no such field).
CREATE OR REPLACE FUNCTION ops_private.ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ledger_entries' AND TG_OP = 'UPDATE' THEN
    IF (to_jsonb(OLD)->>'reversed_by') IS NULL AND (to_jsonb(NEW)->>'reversed_by') IS NOT NULL
       AND (to_jsonb(NEW) - 'reversed_by') = (to_jsonb(OLD) - 'reversed_by') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'القيود لا تُعدّل ولا تُحذف — اعمل قيد عكسي' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION ops_private.ledger_immutable() FROM PUBLIC, anon, authenticated;
