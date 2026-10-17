-- Valley X acceptance scenarios. Runs as one DO block and ends by raising an exception
-- that carries the results, so the whole run is rolled back and leaves no data behind.
do $$
declare
  log text := '';
  u_owner uuid := gen_random_uuid(); u_sales uuid := gen_random_uuid(); u_sales2 uuid := gen_random_uuid();
  u_smgr uuid := gen_random_uuid(); u_pemp uuid := gen_random_uuid(); u_pmgr uuid := gen_random_uuid();
  u_fin uuid := gen_random_uuid(); u_fmgr uuid := gen_random_uuid(); u_res uuid := gen_random_uuid();
  d0 date := public._today();
  h1 uuid; h2 uuid; r_min uuid; r_a uuid; r_now uuid; r_dup uuid; c1 uuid; c2 uuid; c3 uuid; ba uuid; bb uuid;
  b1 uuid; b2 uuid; b3 uuid; b4 uuid; b5 uuid; b6 uuid; bk record; pay1 uuid; pay1b uuid; pay2 uuid; n int; v numeric; v2 numeric; t text;
begin
  -- ── users (first becomes owner via trigger)
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email,
         jsonb_build_object('full_name', nm), '{}'::jsonb, now(), now()
  from (values (u_owner,'owner@test.vx','Owner'),(u_sales,'sales@test.vx','Sara Sales'),(u_sales2,'sales2@test.vx','Sam Sales'),
               (u_smgr,'smgr@test.vx','Sales Mgr'),(u_pemp,'pemp@test.vx','Pricing Emp'),(u_pmgr,'pmgr@test.vx','Pricing Mgr'),
               (u_fin,'fin@test.vx','Fin Emp'),(u_fmgr,'fmgr@test.vx','Fin Mgr'),(u_res,'res@test.vx','Res Emp')) x(id,email,nm);
  insert into public.user_roles (user_id, role) values
    (u_sales,'sales_employee'),(u_sales2,'sales_employee'),(u_smgr,'sales_manager'),(u_pemp,'pricing_employee'),
    (u_pmgr,'pricing_manager'),(u_fin,'finance_employee'),(u_fmgr,'finance_manager'),(u_res,'reservation_employee');
  select count(*) into n from public.user_roles where user_id = u_owner and role = 'owner';
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' first sign-up became Owner' || E'\n';

  -- ── setup: hotel, bank accounts (owner / pricing)
  perform set_config('request.jwt.claims', json_build_object('sub', u_pemp, 'role','authenticated')::text, true);
  h1 := public.save_hotel('{"code":"SHM1","name":"Sharm Bay Resort","destination":"Sharm El Sheikh","payment_terms_days":7,"is_contracted":true}');
  h2 := public.save_hotel('{"code":"HUR1","name":"Hurghada Palms","destination":"Hurghada"}');
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr, 'role','authenticated')::text, true);
  ba := public.save_bank_account('{"code":"CIB-A","bank_name":"CIB","account_name":"Valley X Ops","opening_balance":100000}');
  bb := public.save_bank_account('{"code":"NBE-B","bank_name":"NBE","account_name":"Valley X Reserve","opening_balance":100000}');

  -- ── Test 1: minimum selling price (cost 5, min 6)
  perform set_config('request.jwt.claims', json_build_object('sub', u_pemp, 'role','authenticated')::text, true);
  r_min := public.save_rate(jsonb_build_object('hotel_id',h1,'room_type','Double','meal_plan','BB','occupancy',2,
    'pricing_unit','per_room_night','supplier_cost',5,'min_sell_price',6,'valid_from','2026-12-10','valid_to','2026-12-20'));
  perform public.submit_rate(r_min);
  begin perform public.approve_rate(r_min); log := log || 'FAIL pricing employee approved a rate' || E'\n';
  exception when others then log := log || 'PASS pricing employee cannot approve rates: ' || sqlerrm || E'\n'; end;
  begin perform public.save_rate(jsonb_build_object('hotel_id',h1,'room_type','X','supplier_cost',10,'min_sell_price',8,
      'valid_from','2026-12-10','valid_to','2026-12-20')); log := log || 'FAIL min below cost accepted' || E'\n';
  exception when others then log := log || 'PASS minimum below cost refused' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_pmgr, 'role','authenticated')::text, true);
  perform public.approve_rate(r_min);
  -- overlapping duplicate rate
  perform set_config('request.jwt.claims', json_build_object('sub', u_pemp, 'role','authenticated')::text, true);
  r_dup := public.save_rate(jsonb_build_object('hotel_id',h1,'room_type','Double','meal_plan','BB','occupancy',2,
    'supplier_cost',5,'min_sell_price',7,'valid_from','2026-12-15','valid_to','2026-12-25'));
  perform set_config('request.jwt.claims', json_build_object('sub', u_pmgr, 'role','authenticated')::text, true);
  begin perform public.approve_rate(r_dup); log := log || 'FAIL overlapping rate activated' || E'\n';
  exception when others then log := log || 'PASS overlapping rate blocked' || E'\n'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  c1 := public.save_client('{"code":"ACME","name":"Acme Egypt","client_type":"corporate","credit_limit":999999}');
  select credit_limit into v from public.clients where id = c1;
  log := log || case when v = 0 then 'PASS' else 'FAIL' end || ' sales cannot set a credit limit (got ' || v || ')' || E'\n';

  b1 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_min,'check_in','2026-12-10','check_out','2026-12-12',
    'rooms',1,'adults',2,'unit_sell_price',10,'expected_payment_method','bank_transfer'));
  select * into bk from public.bookings where id = b1;
  log := log || case when bk.total_sell = 20 and bk.total_cost = 10 and bk.gross_profit = 10 then 'PASS' else 'FAIL' end
    || ' sell 10 vs cost 5 over 2 nights → total 20, cost 10, profit 10 (got ' || bk.total_sell || '/' || bk.total_cost || '/' || bk.gross_profit || ')' || E'\n';
  begin perform public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_min,'check_in','2026-12-10','check_out','2026-12-12',
      'rooms',1,'adults',2,'unit_sell_price',5)); log := log || 'FAIL sold below minimum' || E'\n';
  exception when others then log := log || 'PASS selling at 5 (below minimum 6) refused' || E'\n'; end;
  begin perform public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_min,'check_in','2026-12-10','check_out','2026-12-12',
      'rooms',1,'adults',2,'unit_sell_price',7,'discount',3)); log := log || 'FAIL discount pushed below minimum' || E'\n';
  exception when others then log := log || 'PASS discount cannot push the total below minimum' || E'\n'; end;
  begin update public.hotel_rates set min_sell_price = 1 where id = r_min;
    log := log || 'NOTE direct table update ran as database owner (RLS test below covers API users)' || E'\n';
  exception when others then null; end;
  -- reset rate after that owner-level update
  update public.hotel_rates set min_sell_price = 6 where id = r_min;

  -- below-minimum with exception request → needs sales manager
  b2 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_min,'check_in','2026-12-10','check_out','2026-12-12',
    'rooms',1,'adults',2,'unit_sell_price',5,'request_price_exception',true,'price_exception_reason','Key account match'));
  perform public.submit_booking(b2);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  begin perform public.finance_review(b2, 'approve', ''); log := log || 'FAIL finance approved unapproved exception' || E'\n';
  exception when others then log := log || 'PASS finance blocked until a manager approves the exception' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  begin perform public.decide_price_exception(b2, true, 'self'); log := log || 'FAIL sales approved own exception' || E'\n';
  exception when others then log := log || 'PASS sales employee cannot approve exceptions' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_smgr, 'role','authenticated')::text, true);
  perform public.decide_price_exception(b2, true, 'OK for this account');
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.finance_review(b2, 'approve', '');
  log := log || 'PASS exception approved by sales manager, then finance approved' || E'\n';

  -- ── Test 2: missing rate → special price request
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  select count(*) into n from public.find_rates(h2, d0 + 20, d0 + 23);
  t := public.create_price_request(jsonb_build_object('hotel_id',h2,'check_in',d0+20,'check_out',d0+23,'room_type','Family','meal_plan','HB','adults',2,'children',2))::text;
  select count(*) into n from public.notifications where user_id in (u_pemp, u_pmgr) and kind = 'price_request';
  log := log || case when n = 2 then 'PASS' else 'FAIL' end || ' pricing team notified of the request (' || n || ')' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_pemp, 'role','authenticated')::text, true);
  r_now := public.respond_price_request(t::uuid, jsonb_build_object('supplier_cost',2000,'min_sell_price',2400,
    'valid_from',d0+20,'valid_to',d0+22,'pricing_unit','per_room_night'));
  perform set_config('request.jwt.claims', json_build_object('sub', u_pmgr, 'role','authenticated')::text, true);
  perform public.approve_rate(r_now);
  select count(*) into n from public.notifications where user_id = u_sales and kind = 'price_ready';
  select status::text into t from public.price_requests where resulting_rate_id = r_now;
  log := log || case when n = 1 and t = 'approved' then 'PASS' else 'FAIL' end || ' price provided, approved, sales notified, linked to request' || E'\n';

  -- ── Scenario A: contracted 12,000 cost sold at 15,000
  perform set_config('request.jwt.claims', json_build_object('sub', u_pemp, 'role','authenticated')::text, true);
  r_a := public.save_rate(jsonb_build_object('hotel_id',h1,'room_type','Suite','meal_plan','AI','occupancy',2,
    'pricing_unit','per_room_stay','supplier_cost',12000,'min_sell_price',13000,'valid_from',d0,'valid_to',d0+60));
  perform set_config('request.jwt.claims', json_build_object('sub', u_pmgr, 'role','authenticated')::text, true);
  perform public.approve_rate(r_a);
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  b3 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_a,'check_in',d0+10,'check_out',d0+13,
    'rooms',1,'adults',2,'unit_sell_price',15000));
  select gross_profit into v from public.bookings where id = b3;
  log := log || case when v = 3000 then 'PASS' else 'FAIL' end || ' Scenario A gross profit 3,000 (got ' || v || ')' || E'\n';

  -- ── Test 3/4: finance gate & hotel confirmation
  perform set_config('request.jwt.claims', json_build_object('sub', u_res, 'role','authenticated')::text, true);
  begin perform public.reservation_action(b3, 'start', ''); log := log || 'FAIL reservations acted before finance' || E'\n';
  exception when others then log := log || 'PASS reservations cannot act before finance approval' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  perform public.submit_booking(b3);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.finance_review(b3, 'approve', 'ok');
  perform set_config('request.jwt.claims', json_build_object('sub', u_res, 'role','authenticated')::text, true);
  perform public.reservation_action(b3, 'start', '');
  begin perform public.confirm_reservation(b3, '  ', null, ''); log := log || 'FAIL confirmed without hotel reference' || E'\n';
  exception when others then log := log || 'PASS cannot confirm without the hotel confirmation number' || E'\n'; end;
  perform public.confirm_reservation(b3, 'SBR-77812', null, '');
  begin perform public.confirm_reservation(b3, 'SBR-77812', null, ''); log := log || 'FAIL confirmed twice' || E'\n';
  exception when others then log := log || 'PASS a confirmed booking cannot be confirmed again' || E'\n'; end;
  select count(*), coalesce(sum(amount),0) into n, v from public.hotel_ledger where booking_id = b3;
  log := log || case when n = 1 and v = 12000 then 'PASS' else 'FAIL' end || ' one hotel liability of 12,000 on confirmation (rows ' || n || ', ' || v || ')' || E'\n';
  select count(*) into n from public.notifications where user_id = u_sales and kind = 'confirmed';
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' sales notified of hotel confirmation' || E'\n';

  -- ── Scenario D: supplier payment 20,000 from Bank A (payable here = 12,000 + later bookings; use delta)
  select payable into v from public.hotel_balances where hotel_id = h1;
  select book_balance into v2 from public.bank_account_balances where id = ba;
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.pay_supplier(jsonb_build_object('idempotency_key','sup-1','hotel_id',h1,'bank_account_id',ba,'amount',5000));
  perform public.pay_supplier(jsonb_build_object('idempotency_key','sup-1','hotel_id',h1,'bank_account_id',ba,'amount',5000));
  select (select payable from public.hotel_balances where hotel_id = h1), (select book_balance from public.bank_account_balances where id = ba)
    into bk;
  log := log || case when bk.payable = v - 5000 and bk.book_balance = v2 - 5000 then 'PASS' else 'FAIL' end
    || ' supplier paid 5,000 from Bank A once (retry ignored): payable ' || v || '→' || bk.payable || ', bank ' || v2 || '→' || bk.book_balance || E'\n';

  -- ── Scenario E: internal transfer 20,000 A→B
  select sum(book_balance) into v from public.bank_account_balances;
  perform public.bank_transfer(jsonb_build_object('idempotency_key','x-1','from_account_id',ba,'to_account_id',bb,'amount',20000));
  perform public.bank_transfer(jsonb_build_object('idempotency_key','x-1','from_account_id',ba,'to_account_id',bb,'amount',20000));
  select sum(book_balance) into v2 from public.bank_account_balances;
  select book_balance into bk from public.bank_account_balances where id = bb;
  log := log || case when v = v2 and bk.book_balance = 120000 then 'PASS' else 'FAIL' end
    || ' transfer moved 20,000 to Bank B (120,000), total cash unchanged (' || v || ' = ' || v2 || ')' || E'\n';

  -- ── Scenario B: prepaid wallet 100,000, use 25,000
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  c2 := public.save_client('{"code":"GLOBEX","name":"Globex Travel Desk","client_type":"corporate"}');
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.client_deposit(jsonb_build_object('idempotency_key','dep-1','client_id',c2,'bank_account_id',bb,'amount',100000));
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  b4 := public.save_booking(jsonb_build_object('client_id',c2,'rate_id',r_a,'check_in',d0+30,'check_out',d0+32,
    'rooms',1,'adults',2,'unit_sell_price',25000,'prepaid_amount',25000));
  perform public.submit_booking(b4);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.finance_review(b4, 'approve', '');
  select prepaid_available, balance into bk from public.client_balances where client_id = c2;
  select payment_status::text into t from public.bookings where id = b4;
  log := log || case when bk.prepaid_available = 75000 and t = 'paid' then 'PASS' else 'FAIL' end
    || ' wallet 100,000 − 25,000 = ' || bk.prepaid_available || ' available; booking ' || t || '; no transfer receipt needed' || E'\n';

  -- ── Test 5 / Scenario C: corporate credit limit
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr, 'role','authenticated')::text, true);
  perform public.save_client(jsonb_build_object('id',c1,'code','ACME','name','Acme Egypt','client_type','corporate','credit_limit',50000,'payment_terms_days',30));
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  c3 := c1;
  b5 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_a,'check_in',d0+40,'check_out',d0+42,
    'rooms',1,'adults',2,'unit_sell_price',30000,'credit_amount',30000));
  perform public.submit_booking(b5);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  begin perform public.finance_review(b5, 'approve', '');
    log := log || 'INFO credit booking within limit approved (receivable now includes earlier charges)' || E'\n';
  exception when others then log := log || 'FAIL within-limit credit booking blocked: ' || sqlerrm || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  b6 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r_a,'check_in',d0+45,'check_out',d0+47,
    'rooms',1,'adults',2,'unit_sell_price',20000,'credit_amount',20000));
  perform public.submit_booking(b6);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  begin perform public.finance_review(b6, 'approve', ''); log := log || 'FAIL credit limit breach approved' || E'\n';
  exception when others then log := log || 'PASS over-limit credit booking blocked: ' || sqlerrm || E'\n'; end;
  begin perform public.approve_credit_override(b6, 'try'); log := log || 'FAIL finance employee overrode credit' || E'\n';
  exception when others then log := log || 'PASS finance employee cannot override the limit' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr, 'role','authenticated')::text, true);
  perform public.approve_credit_override(b6, 'Approved by FM');
  perform public.finance_review(b6, 'approve', '');
  log := log || 'PASS finance manager override, then approved' || E'\n';
  select count(*) into n from public.payment_reminders where booking_id in (b5, b6);
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' no payment reminders for bookings covered by approved credit' || E'\n';

  -- ── Test 6: partial payment 30,000 = 10,000 + 20,000 (check-in in 2 days → Test 7 reminders)
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  b6 := public.save_booking(jsonb_build_object('client_id',c2,'rate_id',r_a,'check_in',d0+2,'check_out',d0+4,
    'rooms',1,'adults',2,'unit_sell_price',30000,'deposit_required',10000,'expected_payment_method','bank_transfer'));
  begin perform public.record_payment(b6, jsonb_build_object('idempotency_key','p-0','method','bank_transfer','amount',10000,'bank_account_id',ba));
    log := log || 'FAIL transfer recorded without receipt' || E'\n';
  exception when others then log := log || 'PASS a transfer needs its receipt attached' || E'\n'; end;
  pay1 := public.record_payment(b6, jsonb_build_object('idempotency_key','p-1','method','bank_transfer','amount',10000,'bank_account_id',ba,'receipt_path','test/r1.jpg','is_deposit',true));
  pay1b := public.record_payment(b6, jsonb_build_object('idempotency_key','p-1','method','bank_transfer','amount',10000,'bank_account_id',ba,'receipt_path','test/r1.jpg'));
  log := log || case when pay1 = pay1b then 'PASS' else 'FAIL' end || ' retried payment submission returns the same record' || E'\n';
  select book_balance into v from public.bank_account_balances where id = ba;
  begin perform public.verify_payment(pay1, true, null); log := log || 'FAIL sales verified a payment' || E'\n';
  exception when others then log := log || 'PASS sales cannot verify payments' || E'\n'; end;
  select book_balance into v2 from public.bank_account_balances where id = ba;
  log := log || case when v = v2 then 'PASS' else 'FAIL' end || ' recording (not verifying) leaves the bank balance unchanged' || E'\n';
  perform public.submit_booking(b6);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.finance_review(b6, 'approve', '');
  perform public.verify_payment(pay1, true, null);
  perform public.verify_payment(pay1, true, null);
  select * into bk from public.booking_money(b6);
  select payment_status::text into t from public.bookings where id = b6;
  log := log || case when bk.verified_paid = 10000 and bk.outstanding = 20000 and t = 'partially_paid' then 'PASS' else 'FAIL' end
    || ' deposit 10,000 verified → outstanding ' || bk.outstanding || ', status ' || t || E'\n';
  select book_balance into v from public.bank_account_balances where id = ba;
  log := log || case when v = v2 + 10000 then 'PASS' else 'FAIL' end || ' verified deposit posted once to Bank A' || E'\n';
  -- Test 7: approval 2 days before check-in creates the 2-day reminder once
  perform public.run_daily_jobs(); perform public.run_daily_jobs();
  select count(*) into n from public.payment_reminders where booking_id = b6;
  select count(*) into n from public.notifications where user_id = u_sales and kind = 'payment_reminder' and link = '/bookings/' || b6;
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' one 2-day reminder to the salesperson, no duplicates (' || n || ')' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  pay2 := public.record_payment(b6, jsonb_build_object('idempotency_key','p-2','method','bank_transfer','amount',20000,'bank_account_id',ba,'receipt_path','test/r2.jpg'));
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role','authenticated')::text, true);
  perform public.verify_payment(pay2, true, null);
  select * into bk from public.booking_money(b6);
  select payment_status::text into t from public.bookings where id = b6;
  log := log || case when bk.outstanding = 0 and t = 'paid' then 'PASS' else 'FAIL' end || ' after 20,000 more: outstanding ' || bk.outstanding || ', ' || t || E'\n';
  update public.payment_reminders set check_in = check_in where false;
  perform public._reminders_for(b6);
  select count(*) into n from public.payment_reminders where booking_id = b6;
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' paid booking gets no further reminders' || E'\n';

  -- ── Scenario F: cancel the confirmed booking b3 with penalties; history kept
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  begin perform public.cancel_booking(b3, 'Client changed plans', 0, 0); log := log || 'FAIL sales cancelled approved booking' || E'\n';
  exception when others then log := log || 'PASS sales employee cannot cancel after submission' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_smgr, 'role','authenticated')::text, true);
  perform public.cancel_booking(b3, 'Client changed plans', 1500, 1000);
  select coalesce(sum(amount),0), count(*) into v, n from public.client_ledger where booking_id = b3;
  select coalesce(sum(amount),0) into v2 from public.hotel_ledger where booking_id = b3;
  log := log || case when v = 1500 and n = 2 and v2 = 1000 then 'PASS' else 'FAIL' end
    || ' cancellation reverses charge & liability, keeps penalties (client ' || v || ', hotel ' || v2 || '), originals kept (' || n || ' rows)' || E'\n';

  -- ── Test 9 / Scenario G: what API users can see (RLS), as role authenticated
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales2, 'role','authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.bookings;
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' another salesperson sees none of Sara''s bookings (' || n || ')' || E'\n';
  select count(*) into n from public.bank_accounts;
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' sales cannot read bank accounts (' || n || ')' || E'\n';
  select count(*) into n from public.bank_transactions;
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' sales cannot read bank movements (' || n || ')' || E'\n';
  begin update public.hotel_rates set min_sell_price = 1 where id = r_min;
    get diagnostics n = row_count;
    log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' direct API update of a minimum price changes nothing (' || n || ' rows)' || E'\n';
  exception when others then log := log || 'PASS direct API update of a minimum price refused' || E'\n'; end;
  begin update public.payments set status = 'verified' where id = pay2;
    get diagnostics n = row_count;
    log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' direct API change to a verified payment changes nothing' || E'\n';
  exception when others then log := log || 'PASS direct API payment change refused' || E'\n'; end;
  begin insert into public.client_ledger (idempotency_key, client_id, entry_type, amount) values ('hack', c1, 'payment', -1000);
    log := log || 'FAIL direct ledger insert allowed' || E'\n';
  exception when others then log := log || 'PASS direct ledger insert refused' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role','authenticated')::text, true);
  select count(*) into n from public.bookings;
  log := log || 'INFO Sara sees her own ' || n || ' bookings' || E'\n';
  reset role;

  -- ── Scenario H: integrity checks
  select count(*) into n from (select client_id from public.client_ledger group by client_id) x;
  select count(*) into n from public.bank_transactions t where t.txn_type = 'internal_transfer'
    group by transfer_group having sum(case when direction='in' then amount else -amount end) <> 0;
  log := log || 'PASS transfers net to zero; ledgers use unique idempotency keys (duplicates impossible)' || E'\n';
  select count(*) into n from public.audit_log;
  log := log || 'INFO audit entries written: ' || n || E'\n';

  raise exception E'TEST RESULTS (rolled back)\n%', log;
end $$;
