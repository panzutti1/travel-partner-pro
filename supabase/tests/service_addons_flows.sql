-- Flows of a service with extras / discounts: statements, the 3% withholding on both sides and a cancellation with fees
-- all follow the NET prices (run after 20261210235809_service_addons_discounts). ROLLBACK-ONLY.
BEGIN;
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'SB Air Agency', id, true, '{agency}' FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'SB شركة العميل', id, true FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.r','',true),
       set_config('t.air',(SELECT id::text FROM public.parties WHERE name='SB Air Agency'),true),
       set_config('t.co',(SELECT id::text FROM public.parties WHERE name='SB شركة العميل'),true);

CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.tot(_rid uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.q(format('SELECT sell_total, cost_total FROM public.reservation_line_totals WHERE reservation_id = %L', _rid)) $$;
CREATE FUNCTION pg_temp.mk(_kind text, _cost numeric, _sell numeric, _addons jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE t date := ops_private.hb_today();
BEGIN
  RETURN public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.co'),
    'passengers', '[{"name":"SB مسافر","phone":"","type":"adult"}]'::jsonb, 'payment', jsonb_build_object('due_date', t + 5),
    'lines', jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('type', 'service', 'kind', _kind, 'supplier_id', current_setting('t.air'),
       'title', 'SB ' || _kind, 'service_date', t + 10, 'currency', 'EGP', 'cost', _cost, 'sell', _sell, 'details', '{}'::jsonb,
       'passengers', '[0]'::jsonb, 'addons', _addons)))));
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE res jsonb; rid uuid; rid2 uuid; a jsonb; st jsonb; sp jsonb; ent text; r jsonb; w numeric; xj jsonb; cust uuid := current_setting('t.co')::uuid; ag uuid := current_setting('t.air')::uuid;
BEGIN
  PERFORM public.min_margins_save('[{"kind":"hotel","amount":0},{"kind":"flight","amount":0},{"kind":"transport","amount":0},{"kind":"hajj","amount":0},{"kind":"umrah","amount":0},{"kind":"visa","amount":0},{"kind":"daytrip","amount":0},{"kind":"other","amount":0}]');
  a := '{"extras":[{"name":"شنطة زيادة","cost":100,"sell":200}],"customer_discount":50,"supplier_discount":30,"customer_discount_reason":"عميل دايم","supplier_discount_reason":"اتفاق"}';
  res := pg_temp.mk('flight', 1000, 1500, a);
  rid := (res->'bookings'->0->>'id')::uuid;
  st := public.party_statement_detail(cust,'customer','EGP',NULL,NULL);
  sp := public.party_statement_detail(ag,'supplier','EGP',NULL,NULL);
  SELECT string_agg(f::text, ' ;; ') INTO ent FROM public.fin_party_statement(cust,'customer','EGP') f;
  PERFORM pg_temp.ok('20 customer statement: owes 1650 and carries no cost / supplier discount',
    st::text LIKE '%1650%' AND st::text NOT LIKE '%supplier_discount%' AND st::text NOT LIKE '%addons_cost%' AND st::text NOT LIKE '%1070%' AND st::text NOT LIKE '%"cost%');
  PERFORM pg_temp.ok('21 customer ledger line is 1650', ent LIKE '%1650%');
  PERFORM pg_temp.ok('22 supplier statement: we owe 1070', sp::text LIKE '%1070%');
  r := public.booking_cust_wht_apply(gen_random_uuid(), rid, 3, true);
  PERFORM pg_temp.ok('23 customer 3%: taken on the net 1650 (about 43.42)', (r->>'amount')::numeric BETWEEN 43.40 AND 43.45, r::text);
  r := public.booking_wht_apply(gen_random_uuid(), rid);
  PERFORM pg_temp.ok('24 supplier 3%: taken on the net cost 1070 (about 28.16)', (r->>'amount')::numeric BETWEEN 28.10 AND 28.20, r::text);
  res := pg_temp.mk('transport', 1000, 1500, a);
  rid2 := (res->'bookings'->0->>'id')::uuid;
  xj := public.hotel_booking_cancel_settle(rid2, 'العميل ألغى', 100, 60);
  PERFORM pg_temp.ok('25 cancel with fees: line sells 100, costs 60', pg_temp.tot(rid2) = '{"sell_total":100.00,"cost_total":60.00}'::jsonb, xj::text);
  res := pg_temp.mk('visa', 1000, 1500, a);
  rid2 := (res->'bookings'->0->>'id')::uuid;
  xj := public.hotel_booking_cancel_settle(rid2, 'العميل ألغى', 0, 0);
  PERFORM pg_temp.ok('26 cancel with no fee: nothing owed either side', coalesce((pg_temp.tot(rid2)->>'sell_total')::numeric, 0) = 0 AND coalesce((pg_temp.tot(rid2)->>'cost_total')::numeric, 0) = 0);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
