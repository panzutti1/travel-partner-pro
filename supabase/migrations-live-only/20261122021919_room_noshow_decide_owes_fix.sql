DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_noshow_decide(uuid,boolean,numeric,numeric,text,date)'::regprocedure);
  d2 := replace(d, 'owes = round(owes, 2)
   WHERE id = q.id;', 'owes = round(decide_owes, 2)
   WHERE id = q.id;');
  d2 := replace(d2, 'used_total numeric := 0; owes numeric := 0;', 'used_total numeric := 0; decide_owes numeric := 0;');
  d2 := replace(d2, 'owes := owes + (nsum - have);', 'decide_owes := decide_owes + (nsum - have);');
  d2 := replace(d2, 'IF owes > 0.005 AND cardinality(rids) > 0', 'IF decide_owes > 0.005 AND cardinality(rids) > 0');
  d2 := replace(d2, '''owes'', round(owes, 2)', '''owes'', round(decide_owes, 2)');
  IF d2 = d OR position('decide_owes' in d2) = 0 THEN RAISE EXCEPTION 'patch did not match'; END IF;
  EXECUTE d2;
END $m$;