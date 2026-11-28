-- FX-1 (20261124200000_fx_rate_approval): a manual exchange rate is used only after a General Manager approves it,
-- never by its creator (H4 / J4). Rollback-only: the block always ends with an exception — 'R:ok …' when every
-- check passed, 'R:FAIL …' otherwise. Nothing stays in the database.
DO $$
DECLARE
  gm1 uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; gm2 uuid := 'e4902204-e23b-4e4e-b899-d18a0564ec87';
  fin uuid := gen_random_uuid(); sales uuid := gen_random_uuid();
  d date := ops_private.ledger_today(); a date; b date;
  res jsonb; r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; st text; msg text; n int; ok boolean;
  auto_eur numeric; docs_before bigint := -1; docs_after bigint := -1; lines_before bigint := -1; lines_after bigint := -1;
  log text := ''; fails int := 0;
BEGIN
  a := d - 200; b := d - 199;
  IF to_regclass('public.fin_documents') IS NOT NULL THEN EXECUTE 'SELECT count(*) FROM public.fin_documents' INTO docs_before; END IF;
  IF to_regclass('public.ledger_lines') IS NOT NULL THEN EXECUTE 'SELECT count(*) FROM public.ledger_lines' INTO lines_before; END IF;

  -- test users (rolled back): one finance employee, one sales employee
  INSERT INTO auth.users(instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
    ('00000000-0000-0000-0000-000000000000', fin, 'authenticated', 'authenticated', 'fx.fin@test.invalid', '{"full_name":"FX Finance"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', sales, 'authenticated', 'authenticated', 'fx.sales@test.invalid', '{"full_name":"FX Sales"}', now(), now());
  INSERT INTO public.access_assignments(user_id, role_code) VALUES (fin, 'finance'), (sales, 'sales');
  -- a known automatic EUR rate for today
  INSERT INTO public.fx_rates(currency, rate_date, rate, source) VALUES ('EUR', d, 52.7, 'auto') ON CONFLICT DO NOTHING;
  SELECT rate INTO auto_eur FROM public.fx_rates WHERE currency = 'EUR' AND rate_date = d;

  -- 1. no manual rate without an approved request (precondition held, CHECK in force)
  ok := NOT EXISTS (SELECT 1 FROM public.fx_rates WHERE source = 'manual' AND request_id IS NULL);
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 1 no unapproved manual rows'; fails := fails + (NOT ok)::int;

  -- 2. sales cannot ask for a rate
  PERFORM set_config('request.jwt.claims', json_build_object('sub', sales, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', sales::text, true);
  st := ''; BEGIN PERFORM public.fx_rate_request_submit('USD', a, b, 99, 'test'); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 2 sales refused (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 3. finance asks: pending, nothing written to fx_rates
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', fin::text, true);
  res := public.fx_rate_request_submit('USD', a, b, 99, 'بنك'); r1 := (res->>'id')::uuid;
  ok := res->>'status' = 'pending' AND NOT EXISTS (SELECT 1 FROM public.fx_rates WHERE currency = 'USD' AND rate_date BETWEEN a AND b AND rate = 99)
        AND coalesce(ops_private.fx_rate('USD', a), 0) <> 99;
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 3 pending is not used'; fails := fails + (NOT ok)::int;

  -- 4. a second pending request for the same days is refused
  st := ''; BEGIN PERFORM public.fx_rate_request_submit('USD', b, b, 98, 'x'); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '23514'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 4 overlapping pending refused (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 5. finance cannot decide
  st := ''; BEGIN PERFORM public.fx_rate_request_decide(r1, true, ''); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 5 finance cannot approve (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 6. today: the check-in conversion rate stays the automatic one while a request waits
  res := public.fx_rate_set('EUR', d, 77); r4 := (res->>'request_id')::uuid;
  ok := res->>'status' = 'pending' AND ops_private.fx_today_rate('EUR') = auto_eur
        AND (SELECT source FROM public.fx_rates WHERE currency = 'EUR' AND rate_date = d) = 'auto';
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 6 fx_rate_set only asks; fx_today_rate keeps the automatic rate'; fails := fails + (NOT ok)::int;
  -- the same click again returns the same request
  res := public.fx_rate_set('EUR', d, 77);
  ok := (res->>'request_id')::uuid = r4; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 6b repeated click, same request'; fails := fails + (NOT ok)::int;

  -- 7. a GM never approves his own request
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm1, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm1::text, true);
  res := public.fx_rate_request_submit('SAR', a, a, 13.1, 'GM request'); r2 := (res->>'id')::uuid;
  st := ''; BEGIN PERFORM public.fx_rate_request_decide(r2, true, ''); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501' AND (SELECT status FROM public.fx_rate_requests WHERE id = r2) = 'pending';
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 7 own request refused (' || st || ')'; fails := fails + (NOT ok)::int;
  -- the table refuses it too
  st := ''; BEGIN UPDATE public.fx_rate_requests SET status = 'approved', decided_by = gm1, decided_at = now() WHERE id = r2;
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '23514'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 7b CHECK decided_by <> created_by (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 8. the other GM approves: rate written for every day, old row kept in history
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm2::text, true);
  res := public.fx_rate_request_decide(r1, true, 'ok');
  ok := res->>'status' = 'approved' AND (res->>'days_written')::int = 2
        AND (SELECT count(*) FROM public.fx_rates WHERE currency = 'USD' AND rate_date BETWEEN a AND b AND rate = 99 AND source = 'manual' AND request_id = r1) = 2
        AND (SELECT count(*) FROM public.fx_rate_history WHERE request_id = r1) = 2
        AND ops_private.fx_rate('USD', a) = 99;
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 8 other GM approves: written + history'; fails := fails + (NOT ok)::int;

  -- 9. today's approval feeds the check-in conversion; the automatic row is in the history
  res := public.fx_rate_request_decide(r4, true, '');
  ok := ops_private.fx_today_rate('EUR') = 77
        AND EXISTS (SELECT 1 FROM public.fx_rate_history WHERE request_id = r4 AND old_source = 'auto' AND old_rate = auto_eur);
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 9 approved today -> fx_today_rate uses it'; fails := fails + (NOT ok)::int;
  -- the automatic fetch never overwrites it
  INSERT INTO public.fx_rates(currency, rate_date, rate, source, updated_at) VALUES ('EUR', d, 60, 'auto', now())
  ON CONFLICT (currency, rate_date) DO UPDATE SET rate = EXCLUDED.rate, updated_at = now(), updated_by = NULL WHERE public.fx_rates.source = 'auto';
  ok := ops_private.fx_today_rate('EUR') = 77; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 9b automatic fetch keeps the approved rate'; fails := fails + (NOT ok)::int;

  -- 10. an approved window is changed only by a revision (supersedes)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', fin::text, true);
  st := ''; BEGIN PERFORM public.fx_rate_request_submit('USD', b, b + 1, 97, 'x'); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '23514'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 10 overlap with an approved rate refused (' || st || ')'; fails := fails + (NOT ok)::int;
  res := public.fx_rate_request_submit('USD', b, b + 1, 97, 'تعديل', r1); r3 := (res->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm1, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm1::text, true);
  res := public.fx_rate_request_decide(r3, true, '');
  ok := (SELECT status FROM public.fx_rate_requests WHERE id = r1) = 'superseded'
        AND ops_private.fx_rate('USD', b) = 97 AND ops_private.fx_rate('USD', b + 1) = 97 AND ops_private.fx_rate('USD', a) = 99
        AND EXISTS (SELECT 1 FROM public.fx_rate_history WHERE request_id = r3 AND rate_date = b AND old_request_id = r1 AND old_rate = 99);
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 10b revision approved; old one superseded'; fails := fails + (NOT ok)::int;

  -- 11. reject needs a reason and writes nothing
  st := ''; BEGIN PERFORM public.fx_rate_request_decide(r2, false, ''); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm2::text, true);
  st := ''; BEGIN PERFORM public.fx_rate_request_decide(r2, false, ''); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  res := public.fx_rate_request_decide(r2, false, 'السعر مش مظبوط');
  ok := st = '23514' AND res->>'status' = 'rejected'
        AND NOT EXISTS (SELECT 1 FROM public.fx_rates WHERE currency = 'SAR' AND rate_date = a AND source = 'manual');
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 11 reject: reason required, nothing written'; fails := fails + (NOT ok)::int;
  st := ''; BEGIN PERFORM public.fx_rate_request_decide(r2, true, ''); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '23514'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 11b decided once only (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 12. no code path writes an unapproved manual rate
  st := ''; BEGIN INSERT INTO public.fx_rates(currency, rate_date, rate, source) VALUES ('SAR', a - 1, 14, 'manual'); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 12 manual row without request refused (' || st || ')'; fails := fails + (NOT ok)::int;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', fin::text, true);
  res := public.fx_rate_request_submit('SAR', a - 1, a - 1, 14, 'x'); r5 := (res->>'id')::uuid;
  st := ''; BEGIN INSERT INTO public.fx_rates(currency, rate_date, rate, source, request_id) VALUES ('SAR', a - 1, 14, 'manual', r5); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 12b manual row with a PENDING request refused (' || st || ')'; fails := fails + (NOT ok)::int;
  st := ''; BEGIN UPDATE public.fx_rates SET source = 'manual', request_id = r1 WHERE currency = 'SAR' AND rate_date = d; EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 12c another request''s approval cannot be reused (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 13. requests and history are permanent
  st := ''; BEGIN DELETE FROM public.fx_rate_requests WHERE id = r2; EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 13 request not deleted (' || st || ')'; fails := fails + (NOT ok)::int;
  st := ''; BEGIN UPDATE public.fx_rate_requests SET rate = 1 WHERE id = r3; EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 13b approved rate not edited (' || st || ')'; fails := fails + (NOT ok)::int;
  st := ''; BEGIN DELETE FROM public.fx_rate_history WHERE request_id = r1; EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 13c history not deleted (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 14. the creator cancels his pending request; a future day is refused
  res := public.fx_rate_request_cancel(r5, 'غلط');
  ok := res->>'status' = 'cancelled'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 14 cancel own pending'; fails := fails + (NOT ok)::int;
  st := ''; BEGIN PERFORM public.fx_rate_request_submit('USD', d + 1, d + 1, 50, 'x'); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := st = '22023'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 14b future day refused (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 15. reading: finance sees the list; sales does not
  ok := jsonb_array_length(public.fx_rate_requests_list('', 60)) >= 5;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', sales, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', sales::text, true);
  st := ''; BEGIN PERFORM public.fx_rate_requests_list('', 60); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := ok AND st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 15 list: finance yes, sales no'; fails := fails + (NOT ok)::int;

  -- 16. anon cannot call any of it; GM role is required, not only the permission
  ok := NOT has_function_privilege('anon', 'public.fx_rate_request_decide(uuid, boolean, text)', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.fx_rate_request_submit(text, date, date, numeric, text, uuid, uuid)', 'EXECUTE')
        AND NOT has_table_privilege('authenticated', 'public.fx_rate_requests', 'INSERT');
  INSERT INTO public.access_permissions(role_code, permission) VALUES ('finance', 'fx.approve') ON CONFLICT DO NOTHING;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm1, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm1::text, true);
  res := public.fx_rate_request_submit('SAR', a - 2, a - 2, 15, 'x'); r5 := (res->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', fin::text, true);
  st := ''; BEGIN PERFORM public.fx_rate_request_decide(r5, true, ''); EXCEPTION WHEN OTHERS THEN st := SQLSTATE; END;
  ok := ok AND st = '42501'; log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 16 anon closed; fx.approve without the GM role refused (' || st || ')'; fails := fails + (NOT ok)::int;

  -- 17. no money document or ledger line was created or changed
  IF docs_before >= 0 THEN EXECUTE 'SELECT count(*) FROM public.fin_documents' INTO docs_after; END IF;
  IF lines_before >= 0 THEN EXECUTE 'SELECT count(*) FROM public.ledger_lines' INTO lines_after; END IF;
  ok := docs_after = docs_before AND lines_after = lines_before;
  log := log || E'\n' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END || ' 17 documents / ledger lines unchanged'; fails := fails + (NOT ok)::int;

  IF fails > 0 THEN RAISE EXCEPTION 'R:FAIL % check(s)%', fails, log; END IF;
  RAISE EXCEPTION 'R:ok all checks passed%', log;
END $$;
