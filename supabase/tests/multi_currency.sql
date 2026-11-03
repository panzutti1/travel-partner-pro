-- «العملات وأسعار الصرف»: rates, a dollar booking paid in pounds, currency exchange, revaluation. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f5111111-1111-4111-8111-111111111111','authenticated','authenticated','pt.sales@test.invalid','{"full_name":"PT Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5222222-2222-4222-8222-222222222222','authenticated','authenticated','pt.buy@test.invalid','{"full_name":"PT Buyer"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5333333-3333-4333-8333-333333333333','authenticated','authenticated','pt.cash@test.invalid','{"full_name":"PT Cashier"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5444444-4444-4444-8444-444444444444','authenticated','authenticated','pt.fin@test.invalid','{"full_name":"PT Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5555555-5555-4555-8555-555555555555','authenticated','authenticated','pt.gm@test.invalid','{"full_name":"PT GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f5111111-1111-4111-8111-111111111111','sales'), ('f5222222-2222-4222-8222-222222222222','purchasing'),
 ('f5333333-3333-4333-8333-333333333333','viewer'), ('f5444444-4444-4444-8444-444444444444','finance'), ('f5555555-5555-4555-8555-555555555555','general_manager');
-- the manager's approval limit is in pounds only; it covers dollars at the day's rate
INSERT INTO public.access_approval_limits(user_id, permission, currency, maximum_amount) VALUES
 ('f5555555-5555-4555-8555-555555555555', 'transactions.approve', 'EGP', 100000);
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'PT Sea Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'PT Sea', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TPT-1', 'CRPT-1' FROM public.parties p WHERE p.name='PT Sea Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.cash_accounts(code,name,kind,currency,custodian_id) VALUES
  ('PT-HRG','UB خزنة الغردقة','cashbox','EGP','f5333333-3333-4333-8333-333333333333'),
  ('PT-BK','PT Bank','bank','EGP',NULL),
  ('PT-USD','PT خزنة دولار','cashbox','USD','f5333333-3333-4333-8333-333333333333');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.money(_r uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('due', m.due, 'paid', m.paid,
    'sup_paid', fin_private.sup_paid(_r, ops_private.pay_supplier(_r), 'EGP'), 'stage', (SELECT stage FROM public.hotel_bookings WHERE reservation_id = _r))
  FROM ops_private.hb_money(_r) m $$;
CREATE FUNCTION pg_temp.book(_arrival numeric, _hotel numeric, _pay numeric) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.unified_booking_create(jsonb_build_object(
    'idem_key', gen_random_uuid(), 'currency', 'USD', 'notes', '',
    'new_customer', jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'kind', 'individual'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'),
       'check_in', ops_private.hb_today() + 20, 'check_out', ops_private.hb_today() + 22, 'meal_plan', 'BB',
       'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', '[[0]]'::jsonb)),
       'payment', jsonb_build_object('arrival', _arrival, 'hotel', _hotel))),
    'payment', jsonb_build_object('payments', CASE WHEN _pay > 0 THEN jsonb_build_array(jsonb_build_object(
       'account_id', current_setting('t.bank'), 'method_id', (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'),
       'amount', _pay, 'transfer_ref', 'TRX-PT-1')) ELSE '[]'::jsonb END))) $$;

DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='PT Sea'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='PT Sea');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
  VALUES ('cost',h,sup,'USD',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 20 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id)
  VALUES ('sell',h,'USD',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 30 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='PT Sea'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='PT-HRG'),true);
SELECT set_config('t.usd',(SELECT id::text FROM public.cash_accounts WHERE code='PT-USD'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='PT-BK'),true);




CREATE FUNCTION pg_temp.entry(_doc uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object(
    'per_cur', (SELECT jsonb_object_agg(c, s) FROM (SELECT currency::text c, sum(debit - credit) s FROM public.ledger_lines l
                JOIN public.ledger_entries e ON e.id = l.entry_id WHERE e.document_id = _doc GROUP BY 1) x),
    'base', (SELECT sum(base_debit - base_credit) FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id WHERE e.document_id = _doc),
    'cust', (SELECT jsonb_build_object('cur', l.currency, 'amt', l.debit - l.credit, 'base', l.base_debit - l.base_credit)
             FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
             WHERE e.document_id = _doc AND l.account_id = ops_private.ledger_key('customers')),
    'pos_base', (SELECT sum(base_debit - base_credit) FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
                 WHERE e.document_id = _doc AND l.account_id = ops_private.ledger_key('fx_position'))) $$;
CREATE FUNCTION pg_temp.lacc(_cash uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_cash_account(_cash) $$;
CREATE FUNCTION pg_temp.lkey(_k text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_key(_k) $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_today() $$;
CREATE FUNCTION pg_temp.cust(_r uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT customer_party_id::text FROM public.reservations WHERE id = _r $$;
CREATE FUNCTION pg_temp.fxdiff(_e uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT sum(base_debit - base_credit) FROM public.ledger_lines WHERE entry_id = _e AND account_id = ops_private.ledger_key('fx_diff') $$;
CREATE FUNCTION pg_temp.cash(_acc uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT fin_private.account_balance(_acc) $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f5333333-3333-4333-8333-333333333333', true);
SELECT pg_temp.ok('01 only finance types an exchange rate',
  pg_temp.err(format('SELECT public.fx_rate_set(%L, NULL, 50)', 'USD')) LIKE '%الحسابات%');
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT public.fx_rate_set('USD', NULL, 50);
SELECT pg_temp.ok('02 the typed rate is today''s; quotes both ways',
  public.fx_quote('USD', 'EGP') = 50 AND public.fx_quote('EGP', 'USD') = 0.02
  AND (SELECT x->>'source' = 'manual' FROM jsonb_array_elements(public.fx_overview()->'currencies') x WHERE x->>'code' = 'USD'));

SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT set_config('t.r1', (pg_temp.book(0, 0, 0)->'bookings'->0->>'id'), true);
SELECT set_config('t.doc', (public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.r1')::uuid, 1500,
  current_setting('t.bank')::uuid, (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'), 'TRX-FX-1', '', NULL, '')->>'id'), true);
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('03 a dollar booking paid 1,500 pounds into the pounds bank: 30 USD paid, the bank got 1,500 EGP',
  (pg_temp.money(current_setting('t.r1')::uuid)->>'paid')::numeric = 30
  AND (SELECT currency = 'USD' AND amount = 30 AND fx_rate = 50 FROM public.fin_documents WHERE id = current_setting('t.doc')::uuid)
  AND pg_temp.cash(current_setting('t.bank')::uuid) = 1500,
  pg_temp.money(current_setting('t.r1')::uuid)::text);
SELECT count(*) FROM public.ledger_trial_balance(NULL, NULL, 'ALL');
SELECT pg_temp.ok('04 its entry balances per currency and in pounds; the customer is credited 30 USD = 1,500 EGP; nothing stays on «تحويل العملات»',
  (SELECT (e->'per_cur'->>'EGP')::numeric = 0 AND (e->'per_cur'->>'USD')::numeric = 0 AND (e->>'base')::numeric = 0
          AND e->'cust'->>'cur' = 'USD' AND (e->'cust'->>'amt')::numeric = -30 AND (e->'cust'->>'base')::numeric = -1500
          AND (e->>'pos_base')::numeric = 0
   FROM (SELECT pg_temp.entry(current_setting('t.doc')::uuid) e) z),
  pg_temp.entry(current_setting('t.doc')::uuid)::text);
SELECT pg_temp.ok('05 the money checks stay clean',
  NOT EXISTS (SELECT 1 FROM public.fin_reconcile() r WHERE (to_jsonb(r)->>'count')::int > 0 AND to_jsonb(r)->>'severity' = 'error'
              AND to_jsonb(r)->'refs' ? (SELECT ref FROM public.fin_documents WHERE id = current_setting('t.doc')::uuid)));
SELECT set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', true);
SELECT public.fin_reverse(gen_random_uuid(), current_setting('t.doc')::uuid, 'تجربة');
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT count(*) FROM public.ledger_trial_balance(NULL, NULL, 'ALL');
SELECT pg_temp.ok('06 reversing it gives back the 1,500 EGP, the booking owes 60 USD again, the reversal entry balances',
  (pg_temp.money(current_setting('t.r1')::uuid)->>'paid')::numeric = 0 AND pg_temp.cash(current_setting('t.bank')::uuid) = 0
  AND (SELECT (e->>'base')::numeric = 0 AND (e->>'pos_base')::numeric = 0 AND (e->'cust'->>'base')::numeric = 1500
       FROM (SELECT pg_temp.entry((SELECT id FROM public.fin_documents WHERE reversal_of = current_setting('t.doc')::uuid)) e) z));
SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.r1')::uuid, 1500,
  current_setting('t.bank')::uuid, (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'), 'TRX-FX-2', '', NULL, '');
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT set_config('t.ex', (public.fx_exchange(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.usd')::uuid, 1000, 20)->>'id'), true);
SELECT pg_temp.ok('07 exchange 1,000 EGP for 20 USD between the bank and the dollar cashbox',
  pg_temp.cash(current_setting('t.bank')::uuid) = 500 AND pg_temp.cash(current_setting('t.usd')::uuid) = 20
  AND pg_temp.err(format('SELECT public.fx_exchange(gen_random_uuid(), %L, %L, 10, 10)', current_setting('t.bank'), current_setting('t.bank'))) IS NOT NULL);
SELECT count(*) FROM public.ledger_trial_balance(NULL, NULL, 'ALL');
SELECT pg_temp.ok('08 the exchange entry balances and the dollar cashbox is worth 1,000 EGP',
  (SELECT (e->>'base')::numeric = 0 AND (e->'per_cur'->>'USD')::numeric = 0 AND (e->'per_cur'->>'EGP')::numeric = 0
   FROM (SELECT pg_temp.entry(current_setting('t.ex')::uuid) e) z)
  AND (SELECT balance FROM public.ledger_accounts_list(NULL, 'ALL') WHERE id = pg_temp.lacc(current_setting('t.usd')::uuid)) = 1000
  AND (SELECT balance FROM public.ledger_accounts_list(NULL, 'USD') WHERE id = pg_temp.lacc(current_setting('t.usd')::uuid)) = 20);
SELECT public.fx_rate_set('USD', NULL, 52);
SELECT pg_temp.ok('09 at 52 the dollar cashbox gains 40 and the customer advance (30 USD) 60 more owed back',
  (SELECT count(*) = 2 AND sum((x->>'diff')::numeric) = -20
          AND bool_or(x->>'party_id' IS NULL AND (x->>'diff')::numeric = 40)
          AND bool_or(x->>'party_id' IS NOT NULL AND (x->>'diff')::numeric = -60)
   FROM jsonb_array_elements(public.fx_revalue_preview(pg_temp.today())->'rows') x
   WHERE x->>'account_id' = pg_temp.lacc(current_setting('t.usd')::uuid)::text
      OR x->>'party_id' = pg_temp.cust(current_setting('t.r1')::uuid)),
  (public.fx_revalue_preview(pg_temp.today())->'rows')::text);
SELECT set_config('t.rv', public.fx_revalue(gen_random_uuid(), pg_temp.today())::text, true);
SELECT pg_temp.ok('10 the revaluation is posted to «فروق العملة»; run again there is nothing left',
  pg_temp.fxdiff(current_setting('t.rv')::uuid) = 20
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.fx_revalue_preview(pg_temp.today())->'rows') x
                  WHERE x->>'account_id' = pg_temp.lacc(current_setting('t.usd')::uuid)::text)
  AND (SELECT balance FROM public.ledger_accounts_list(NULL, 'ALL') WHERE id = pg_temp.lacc(current_setting('t.usd')::uuid)) = 1040);
SELECT pg_temp.ok('11 everything in pounds still balances',
  (SELECT sum(closing) = 0 FROM public.ledger_trial_balance(NULL, NULL, 'ALL')));
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
