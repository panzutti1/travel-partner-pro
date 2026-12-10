-- «إضافات وخصومات» on every service (flight, transport, hajj, umrah, visa, day trip, other): extras (cost + sell), a
-- customer discount and a supplier discount are folded into the line like an outside hotel; the gates, the minimum
-- profit and the edit path follow the net prices. Run after 20261210235809_service_addons_discounts. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e1111111-1111-4111-8111-111111111111','authenticated','authenticated','sa.sales@test.invalid','{"full_name":"Booker"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('e1111111-1111-4111-8111-111111111111','sales');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'SA Air Agency', id, true, '{agency}' FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'SA شركة العميل', id, true FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.r','',true),
       set_config('t.air',(SELECT id::text FROM public.parties WHERE name='SA Air Agency'),true),
       set_config('t.co',(SELECT id::text FROM public.parties WHERE name='SA شركة العميل'),true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
-- one service line in a new booking
CREATE FUNCTION pg_temp.mk(_kind text, _cost numeric, _sell numeric, _addons jsonb, _reason text DEFAULT NULL, _persons int DEFAULT 1) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p jsonb; t date := ops_private.hb_today(); pax jsonb := '[]';
BEGIN
  FOR i IN 1.._persons LOOP pax := pax || jsonb_build_array(jsonb_build_object('name', 'SA مسافر ' || i, 'phone', '', 'type', 'adult')); END LOOP;
  p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.co'),
    'passengers', pax, 'payment', jsonb_build_object('due_date', t + 5),
    'lines', jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('type', 'service', 'kind', _kind, 'supplier_id', current_setting('t.air'),
       'title', 'SA ' || _kind, 'service_date', t + 10, 'currency', 'EGP', 'cost', _cost, 'sell', _sell, 'details', '{}'::jsonb,
       'passengers', (SELECT jsonb_agg(i - 1) FROM generate_series(1, _persons) i), 'addons', _addons))));
  IF _reason IS NOT NULL THEN p := p || jsonb_build_object('below_reason', _reason); END IF;
  RETURN public.unified_booking_create(p);
END $$;
CREATE FUNCTION pg_temp.tot(_rid uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.q(format('SELECT sell_total, cost_total FROM public.reservation_line_totals WHERE reservation_id = %L', _rid)) $$;
CREATE FUNCTION pg_temp.cnt() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT (SELECT count(*) FROM public.reservations) || '/' || (SELECT count(*) FROM public.reservation_extras) || '/' || (SELECT count(*) FROM public.price_approvals) $$;
SELECT set_config('t.before', pg_temp.cnt(), true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE res jsonb; rid uuid; k text; a jsonb; e text; d jsonb; g jsonb; off uuid; pl jsonb;
BEGIN
  -- the live minimum profits are not what is tested here: start from none
  g := public.min_margins_save('[{"kind":"hotel","amount":0},{"kind":"flight","amount":0},{"kind":"transport","amount":0},{"kind":"hajj","amount":0},{"kind":"umrah","amount":0},{"kind":"visa","amount":0},{"kind":"daytrip","amount":0},{"kind":"other","amount":0}]');
  a := '{"extras":[{"name":"شنطة زيادة","cost":100,"sell":200}],"customer_discount":50,"supplier_discount":30,"customer_discount_reason":"عميل دايم","supplier_discount_reason":"اتفاق"}';
  -- every kind: 1500 / 1000 + extras (200 / 100) − discounts (50 / 30) = 1650 / 1070
  FOREACH k IN ARRAY ARRAY['flight','transport','hajj','umrah','visa','daytrip','other'] LOOP
    res := pg_temp.mk(k, 1000, 1500, a);
    rid := (res->'bookings'->0->>'id')::uuid;
    PERFORM pg_temp.ok('01 ' || k || ': sell 1650, cost 1070 in the line totals',
      pg_temp.tot(rid) = '{"sell_total":1650.00,"cost_total":1070.00}'::jsonb, pg_temp.tot(rid)::text);
    d := public.hotel_booking_detail(rid);
    PERFORM pg_temp.ok('02 ' || k || ': detail shows both sides (sell side no cost, cost side has supplier discount)',
      (d->'addons'->>'customer_discount')::numeric = 50 AND (d->'addons'->'extras'->0->>'sell')::numeric = 200 AND NOT (d->'addons'->'extras'->0 ? 'cost')
      AND (d->'addons_cost'->>'supplier_discount')::numeric = 30 AND (d->'addons_cost'->'extras'->0->>'cost')::numeric = 100
      AND (d->>'due')::numeric = 1650, left(d::text, 300));
  END LOOP;

  -- no extras at all: nothing stored, price as typed
  res := pg_temp.mk('flight', 1000, 1500, NULL);
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM pg_temp.ok('03 no addons = the typed price, no keys', pg_temp.tot(rid) = '{"sell_total":1500.00,"cost_total":1000.00}'::jsonb
    AND NOT ((public.hotel_booking_detail(rid))->'service'->'details' ? 'addons'));

  e := pg_temp.err(format('SELECT pg_temp.mk(%L, 1000, 1500, %L::jsonb)', 'flight', '{"customer_discount":2000}'));
  PERFORM pg_temp.ok('04 customer discount bigger than the price is refused', e LIKE '%خصم العميل أكبر%', e);
  e := pg_temp.err(format('SELECT pg_temp.mk(%L, 1000, 1500, %L::jsonb)', 'flight', '{"supplier_discount":1500}'));
  PERFORM pg_temp.ok('05 supplier discount bigger than the cost is refused', e LIKE '%خصم المورّد أكبر%', e);
  e := pg_temp.err(format('SELECT pg_temp.mk(%L, 1000, 1500, %L::jsonb)', 'flight', '{"customer_discount":600}'));
  PERFORM pg_temp.ok('06 a discount taking the sell under the cost needs the GM', e LIKE '%أقل من التكلفة%' AND e LIKE '%محتاج موافقة المدير العام%', e);
  res := pg_temp.mk('flight', 1000, 1500, '{"customer_discount":600}', 'عميل مهم');
  PERFORM pg_temp.ok('07 with a reason it is held for the GM', jsonb_array_length(res->'held') = 1, res::text);
  e := pg_temp.err(format('SELECT pg_temp.mk(%L, 1000, 1500, %L::jsonb)', 'flight', '{"extras":[{"name":"","cost":5,"sell":5}]}'));
  PERFORM pg_temp.ok('08 an extra needs a name', e LIKE '%اسم كل إضافة%', e);

  -- the minimum profit (per person for a flight) follows both discounts
  g := public.min_margins_save('[{"kind":"flight","amount":200}]');
  e := pg_temp.err(format('SELECT pg_temp.mk(%L, 1000, 1500, %L::jsonb)', 'flight', '{"customer_discount":400}'));
  PERFORM pg_temp.ok('09 profit 100 under the 200 minimum after a customer discount → needs the GM', e LIKE '%الحد الأدنى للمكسب%', e);
  res := pg_temp.mk('flight', 1000, 1500, '{"customer_discount":400,"supplier_discount":200}');
  PERFORM pg_temp.ok('10 a supplier discount raises the margin back over the minimum (profit 300)',
    pg_temp.tot((res->'bookings'->0->>'id')::uuid) = '{"sell_total":1100.00,"cost_total":800.00}'::jsonb, res::text);

  -- an offer keeps its own minimum price: 9000 per person, minimum 8500, cost 8000
  off := public.service_offer_save(jsonb_build_object('kind','flight','title','SA عرض طيران','supplier_id', current_setting('t.air'),
    'currency','EGP','pricing','person','sell',9000,'min_sell',8500,'cost',8000));
  pl := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.co'),
    'passengers', '[{"name":"SA مسافر عرض","phone":"","type":"adult"}]'::jsonb, 'payment', jsonb_build_object('due_date', ops_private.hb_today() + 5));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', pl || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
        jsonb_build_object('type','service','offer_id',off,'service_date',ops_private.hb_today()+3,'passengers','[0]'::jsonb,'addons','{"customer_discount":600}'::jsonb)))));
  PERFORM pg_temp.ok('11 offer: a discount under the offer minimum needs the GM', e LIKE '%الحد الأدنى للعرض%', e);
  res := public.unified_booking_create(pl || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
        jsonb_build_object('type','service','offer_id',off,'service_date',ops_private.hb_today()+3,'passengers','[0]'::jsonb,'addons','{"customer_discount":400}'::jsonb))));
  PERFORM pg_temp.ok('12 offer: discount 400 stays over the minimum (8600 / 8000)', pg_temp.tot((res->'bookings'->0->>'id')::uuid) = '{"sell_total":8600.00,"cost_total":8000.00}'::jsonb, res::text);
  res := public.unified_booking_create(pl || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
        jsonb_build_object('type','service','offer_id',off,'service_date',ops_private.hb_today()+3,'passengers','[0]'::jsonb,'addons','{"customer_discount":600,"supplier_discount":200}'::jsonb))));
  PERFORM pg_temp.ok('13 offer: the supplier discount lowers the minimum by the same amount (8400 / 7800)', pg_temp.tot((res->'bookings'->0->>'id')::uuid) = '{"sell_total":8400.00,"cost_total":7800.00}'::jsonb, res::text);

  -- editing: extras on an existing booking, kept when not sent, cleared when sent empty
  res := pg_temp.mk('transport', 1000, 1500, NULL);
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM public.service_booking_update(rid, NULL, '{"addons_input":{"extras":[{"name":"مقعد زيادة","cost":100,"sell":200}],"customer_discount":50,"supplier_discount":30}}'::jsonb, NULL, NULL, 1000, 1500, 'إضافة', NULL);
  d := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('14 edit: extras added on top of the typed price (1650 / 1070), both sides stored',
    pg_temp.tot(rid) = '{"sell_total":1650.00,"cost_total":1070.00}'::jsonb AND (d->'addons'->>'customer_discount')::numeric = 50
    AND (d->'addons_cost'->>'supplier_discount')::numeric = 30, pg_temp.tot(rid)::text);
  PERFORM public.service_booking_update(rid, NULL, '{"note":"x"}'::jsonb, NULL, NULL, NULL, NULL, 'تفاصيل', NULL);
  d := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('15 edit: details saved without extras keep them and the price',
    pg_temp.tot(rid) = '{"sell_total":1650.00,"cost_total":1070.00}'::jsonb AND d->'addons' IS NOT NULL AND d->'addons_cost' IS NOT NULL, d::text);
  PERFORM public.service_booking_update(rid, NULL, '{"addons_input":{}}'::jsonb, NULL, NULL, 1000, 1500, 'شيل الإضافات', NULL);
  d := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('16 edit: empty extras clear them, price back to 1500 / 1000',
    pg_temp.tot(rid) = '{"sell_total":1500.00,"cost_total":1000.00}'::jsonb AND coalesce(d->'addons', 'null') = 'null' AND coalesce(d->'addons_cost', 'null') = 'null', (d->'addons')::text);
  PERFORM pg_temp.ok('17 edit is in the audit trail with before / after prices',
    EXISTS (SELECT 1 FROM public.reservation_events WHERE reservation_id = rid AND event = 'service_repriced'));
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
