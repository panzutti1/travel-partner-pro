-- gm_inbox.transfers carries the party id too (owner 2026-11-22: the GM's transfer card warns when the supplier
-- is also a customer who owes us — «اعمل مقاصة بدل ما تحوّله فلوس»). Only adds one key; nothing else changes.
DO $$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('ops_private.gm_inbox()'::regprocedure);
  IF position('''party_id'', t.party_id' in def) = 0 THEN
    def := replace(def, '''party'', pa.name, ''booking'', r.ref,', '''party'', pa.name, ''party_id'', t.party_id, ''booking'', r.ref,');
    IF position('''party_id'', t.party_id' in def) = 0 THEN
      RAISE EXCEPTION 'gm_inbox: transfer block not found';
    END IF;
    EXECUTE def;
  END IF;
END $$;
