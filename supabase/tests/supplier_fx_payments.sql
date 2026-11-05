-- «الدفع للموردين بعملة تانية»: a SAR hotel deposit paid from an EGP bank at what the bank deducted (+ bank charge),
-- the difference to «فروق العملة»; the hotel's refund of a cancelled booking received into the EGP bank. ROLLBACK-ONLY.
-- Booking (awaiting, so it can be cancelled): SX Makkah, 1 DBL × 2 nights, cost 700 SAR/night, sell 1000 SAR/night.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f7111111-1111-4111-8111-111111111111','authenticated','authenticated','sx.sales@test.invalid','{"full_name":"SX Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f7222222-2222-4222-8222-222222222222','authenticated','authenticated','sx.fin@test.invalid','{"full_name":"SX Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f7555555-5555-4555-8555-555555555555','authenticated','authenticated','sx.gm@test.invalid','{"full_name":"SX GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f7111111-1111-4111-8111-111111111111','sales'), ('f7222222-2222-4222-8222-222222222222','finance'),
 ('f7555555-5555-4555-8555-555555555555','general_manager');
INSERT INTO public.access_approval_limits(user_id, permission, currency, maximum_amount) VALUES
 ('f7555555-5555-4555-8555-555555555555', 'transactions.approve', 'EGP', 1000000);
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'SX عميل', id, true, 'SAR' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'SX Hotel Own', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'SX Makkah', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TSX-1', 'CRSX-1' FROM public.parties p WHERE p.name='SX Hotel Own';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'SX Makkah';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'SX Makkah';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('SXBOX','SX خزينة ريال','cashbox','SAR'), ('SXBK','SX بنك جنيه','bank','EGP');
DO $$ DECLARE h record; s uuid; t date := ops_private.hb_today();
BEGIN
  SELECT id, supplier_party_id INTO h FROM public.accommodations WHERE name = 'SX Makkah';
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h.id,h.supplier_party_id,'SAR',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h.id,'SAR',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='SX Makkah'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='SX عميل'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='SXBOX'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='SXBK'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
-- pounds per riyal today, and what "the bank" deducted: 1% worse than the day's rate
SELECT set_config('t.rate', ops_private.fx_cross('SAR', 'EGP', ops_private.hb_today())::text, true);
SELECT set_config('t.paid', round(1000 * current_setting('t.rate')::numeric * 1.01, 2)::text, true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'f7111111-1111-4111-8111-111111111111'
    WHEN 'fin' THEN 'f7222222-2222-4222-8222-222222222222' ELSE 'f7555555-5555-4555-8555-555555555555' END, true) $$;
CREATE FUNCTION pg_temp.bal(_acc text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _acc::uuid $$;
CREATE FUNCTION pg_temp.doc(_id text) RETURNS public.fin_documents LANGUAGE sql SECURITY DEFINER AS $$
  SELECT * FROM public.fin_documents WHERE id = _id::uuid $$;
CREATE FUNCTION pg_temp.entry_line(_doc text, _key text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.base_debit - l.base_credit), 0) FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id WHERE e.document_id = _doc::uuid AND a.system_key = _key $$;
CREATE FUNCTION pg_temp.entry_cur(_doc text, _key text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.debit - l.credit), 0) FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id WHERE e.document_id = _doc::uuid AND a.system_key = _key $$;
CREATE FUNCTION pg_temp.alloc(_doc text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(amount), 0) FROM public.fin_allocations WHERE document_id = _doc::uuid AND side = 'supplier' AND currency = 'SAR' AND status = 'active' $$;
CREATE FUNCTION pg_temp.sync() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_sync() $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('fin');
SELECT public.fin_opening_balance(gen_random_uuid(), current_setting('t.bank')::uuid, 100000, ops_private.hb_today() - 30, 'test');
SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; t date := ops_private.hb_today();
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 10, t + 12, 'BB', 'SAR',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', jsonb_build_array('ضيف'))),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.p', res->>'id', true);
  res := public.transfer_request_create('supplier_deposit', 1000, 'جدية بالريال', 'bank', _reservation => current_setting('t.p')::uuid, _payee_account => 'SA-1');
  PERFORM set_config('t.q', res->>'id', true);
END $$;
SELECT pg_temp.as_('gm');
SELECT public.transfer_request_decide(current_setting('t.q')::uuid, true);
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text; res jsonb;
BEGIN
  PERFORM pg_temp.ok('01 the request is in riyals', (SELECT currency FROM public.transfer_requests WHERE id = current_setting('t.q')::uuid) = 'SAR');
  e := pg_temp.err(format('SELECT public.transfer_request_execute(gen_random_uuid(), %L, %L, %L, %L, _receipt_path => %L)',
         current_setting('t.q'), current_setting('t.trf'), current_setting('t.bank'), 'TRX-1', current_setting('t.q') || '/r.jpg'));
  PERFORM pg_temp.ok('02 from a pounds bank the amount that left must be typed', e LIKE '%اكتب المبلغ%', e);
  e := pg_temp.err(format('SELECT public.transfer_request_pay(gen_random_uuid(), %L, %L, %L, %L, _receipt_path => %L, _paid => 1000)',
         current_setting('t.q'), current_setting('t.trf'), current_setting('t.bank'), 'TRX-1', current_setting('t.q') || '/r.jpg'));
  PERFORM pg_temp.ok('03 a typo far from the day''s rate is refused', e LIKE '%بعيد عن سعر%', e);
  res := public.transfer_request_pay(gen_random_uuid(), current_setting('t.q')::uuid, current_setting('t.trf')::uuid, current_setting('t.bank')::uuid,
           'TRX-1', _receipt_path => current_setting('t.q') || '/r.jpg', _paid => current_setting('t.paid')::numeric, _fee => 150);
  PERFORM set_config('t.d', res->>'id', true);
  PERFORM set_config('t.fee', res->>'fee_ref', true);
  PERFORM pg_temp.ok('04 paid: the document is 1000 SAR, the bank lost what it deducted + 150 charge',
    (pg_temp.doc(current_setting('t.d'))).currency = 'SAR' AND (pg_temp.doc(current_setting('t.d'))).amount = 1000
    AND pg_temp.bal(current_setting('t.bank')) = 100000 - current_setting('t.paid')::numeric - 150 AND res->>'fee_ref' IS NOT NULL,
    pg_temp.bal(current_setting('t.bank'))::text);
  PERFORM pg_temp.ok('05 1000 SAR allocated to the hotel on the booking', pg_temp.alloc(current_setting('t.d')) = 1000);
END $$;
SELECT pg_temp.sync();
SELECT pg_temp.ok('06 books: suppliers Dr 1000 SAR, bank Cr in pounds, the 1% goes to «فروق العملة»',
  pg_temp.entry_cur(current_setting('t.d'), 'suppliers') = 1000
  AND abs(pg_temp.entry_line(current_setting('t.d'), 'fx_diff') - (current_setting('t.paid')::numeric - round(1000 * current_setting('t.rate')::numeric, 2))) <= 0.02,
  pg_temp.entry_line(current_setting('t.d'), 'fx_diff')::text);
SELECT pg_temp.ok('07 the bank charge is an expense on «مصاريف بنكية»',
  (SELECT a.system_key = 'bank_fees' AND d.amount = 150 AND d.currency = 'EGP' FROM public.fin_documents d JOIN public.ledger_accounts a ON a.id = d.expense_account_id
   WHERE d.ref = current_setting('t.fee')));
SELECT pg_temp.as_('sales');
SELECT public.hotel_booking_cancel(current_setting('t.p')::uuid, 'العميل ألغى');
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text; res jsonb; got numeric := round(1000 * current_setting('t.rate')::numeric * 0.995, 2); before numeric := pg_temp.bal(current_setting('t.bank'));
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_refund(gen_random_uuid(), %L, %L, %L, %L)', current_setting('t.q'), current_setting('t.bank'), current_setting('t.trf'), 'RF-1'));
  PERFORM pg_temp.ok('08 the hotel''s refund into the pounds bank needs the amount received', e LIKE '%اكتب المبلغ%', e);
  res := public.transfer_request_refund_in(gen_random_uuid(), current_setting('t.q')::uuid, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid,
           'RF-1', _received => got);
  PERFORM pg_temp.ok('09 refund received: 1000 SAR document, the bank got the pounds',
    (pg_temp.doc(res->>'id')).currency = 'SAR' AND (pg_temp.doc(res->>'id')).amount = 1000 AND (pg_temp.doc(res->>'id')).kind = 'supplier_refund'
    AND pg_temp.bal(current_setting('t.bank')) = before + got);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
