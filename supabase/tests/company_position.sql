-- rollback-only: «المركز المالي» (public.company_position) reconciles with the existing screens, GM only
DO $t$
DECLARE r text := ''; j jsonb; n jsonb; cashb numeric; rcvb numeric; lastp jsonb; pf numeric; s_assets numeric; s_liab numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  j := public.company_position(60);
  n := j->'now';
  SELECT sum(fin_private.account_balance(a.id)) INTO cashb FROM public.cash_accounts a WHERE a.is_active AND a.code NOT LIKE 'NET-%' AND a.currency = 'EGP';
  SELECT coalesce(sum(outstanding), 0) INTO rcvb FROM ops_private.rcv_open() WHERE currency = 'EGP';
  r := r || CASE WHEN (n->'assets'->>'cash')::numeric = round(cashb, 2) THEN '1:ok ' ELSE '1:FAIL(cash) ' END;            -- cash = the cash board
  r := r || CASE WHEN (n->'assets'->>'customers')::numeric = round(rcvb, 2) THEN '2:ok ' ELSE '2:FAIL(customers) ' END;  -- customers = receivables
  lastp := j->'series'->(jsonb_array_length(j->'series') - 1);
  SELECT sum(v::numeric) INTO s_assets FROM jsonb_each_text(n->'assets') e(k, v);
  SELECT sum(v::numeric) INTO s_liab FROM jsonb_each_text(n->'liabilities') e(k, v);
  r := r || CASE WHEN (lastp->>'assets')::numeric = s_assets AND (lastp->>'liabilities')::numeric = s_liab
                  AND (lastp->>'net')::numeric = round(s_assets - s_liab, 2) THEN '3:ok ' ELSE '3:FAIL(series last <> now) ' END;
  SELECT sum((x->>'profit')::numeric) INTO pf FROM jsonb_array_elements(j->'profit') x;
  r := r || CASE WHEN pf IS NOT NULL THEN '4:ok ' ELSE '4:FAIL ' END;
  r := r || format('[now %s | profit sum %s | days %s] ', n::text, pf, jsonb_array_length(j->'series'));
  PERFORM set_config('request.jwt.claims', '{"sub":"ee115521-5bb9-473b-a97c-9de212895aa1","role":"authenticated"}', true);
  BEGIN PERFORM public.company_position(30); r := r || '5:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'المركز المالي للمدير العام فقط%' THEN '5:ok ' ELSE '5:FAIL ' END; END;
  RAISE EXCEPTION 'R:%', r;
END $t$;
