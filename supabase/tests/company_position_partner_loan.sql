-- rollback-only: the partner's loan is a liability of «المركز المالي», today and on past days
DO $t$
DECLARE r text := ''; today date := (now() AT TIME ZONE 'Africa/Cairo')::date; owed numeric; j jsonb; p jsonb; x jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  SELECT coalesce(sum((v->>'owed')::numeric), 0) INTO owed FROM jsonb_array_elements(ops_private.partner_loans()) v;
  j := ops_private.cp_at(today);
  r := r || CASE WHEN (j->'liabilities'->>'partner_loan')::numeric = owed THEN '1:ok ' ELSE '1:FAIL ' END || format('[owed %s] ', owed);
  -- nothing before the account existed
  r := r || CASE WHEN (ops_private.cp_at('2026-12-18')->'liabilities'->>'partner_loan')::numeric = 0 THEN '2:ok ' ELSE '2:FAIL ' END;
  r := r || CASE WHEN (ops_private.cp_at('2026-12-22')->'liabilities'->>'partner_loan')::numeric = 300000 THEN '3:ok ' ELSE '3:FAIL ' END;
  -- the page: the line, and today's point adds up
  p := ops_private.company_position(30);
  x := p->'series'->-1;
  r := r || CASE WHEN (p->'now'->'liabilities'->>'partner_loan')::numeric = owed
                  AND (x->>'liabilities')::numeric = (SELECT sum(v::numeric) FROM jsonb_each_text(p->'now'->'liabilities') e(k, v))
                  AND (x->>'net')::numeric = round((x->>'assets')::numeric - (x->>'liabilities')::numeric, 2) THEN '4:ok ' ELSE '4:FAIL ' END;
  r := r || format('[today assets %s liab %s net %s] ', x->>'assets', x->>'liabilities', x->>'net');
  RAISE EXCEPTION 'R:%', r;
END $t$;
