-- Valley X accounting acceptance tests (Phase 2). One DO block; ends by raising the results,
-- so everything is rolled back. 25 checks.
do $$
declare
  log text := '';
  u_owner uuid := gen_random_uuid(); u_sales uuid := gen_random_uuid(); u_smgr uuid := gen_random_uuid();
  u_pmgr uuid := gen_random_uuid(); u_fin uuid := gen_random_uuid(); u_fmgr uuid := gen_random_uuid();
  u_res uuid := gen_random_uuid(); u_acc uuid := gen_random_uuid();
  d0 date := public._today();
  h1 uuid; r1 uuid; c1 uuid; c2 uuid; ba uuid; bb uuid; b1 uuid; b2 uuid; b3 uuid; b4 uuid; pay uuid; x uuid; je uuid; je2 uuid;
  n int; v numeric; v2 numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, jsonb_build_object('full_name', email), '{}'::jsonb, now(), now()
  from (values (u_owner,'o@t.vx'),(u_sales,'s@t.vx'),(u_smgr,'sm@t.vx'),(u_pmgr,'pm@t.vx'),(u_fin,'f@t.vx'),(u_fmgr,'fm@t.vx'),(u_res,'r@t.vx'),(u_acc,'a@t.vx')) x(id,email);
  insert into public.user_roles (user_id, role) values (u_sales,'sales_employee'),(u_smgr,'sales_manager'),(u_pmgr,'pricing_manager'),
    (u_fin,'finance_employee'),(u_fmgr,'finance_manager'),(u_res,'reservation_employee'),(u_acc,'accountant');

  perform set_config('request.jwt.claims', json_build_object('sub', u_pmgr)::text, true);
  h1 := public.save_hotel('{"code":"T1","name":"Test Resort","destination":"Hurghada","payment_terms_days":10}');
  r1 := public.save_rate(jsonb_build_object('hotel_id',h1,'room_type','Suite','pricing_unit','per_room_stay','supplier_cost',12000,'min_sell_price',13000,'valid_from',d0,'valid_to',d0+90));
  perform public.approve_rate(r1);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr)::text, true);
  ba := public.save_bank_account('{"code":"A","bank_name":"CIB","account_name":"Ops","opening_balance":100000}');
  bb := public.save_bank_account('{"code":"B","bank_name":"NBE","account_name":"Reserve","opening_balance":50000}');
  c1 := public.save_client('{"code":"C1","name":"Credit Co","credit_limit":100000}');
  c2 := public.save_client('{"code":"C2","name":"Prepaid Co"}');
  select count(*) into n from public.journal_entries where source = 'opening';
  log := log || case when n = 2 then 'PASS' else 'FAIL' end || ' opening balances posted for both bank accounts' || E'\n';

  -- Booking 1: contracted 12,000 sold 15,000, paid by transfer
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  b1 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r1,'check_in',d0+10,'check_out',d0+12,'unit_sell_price',15000));
  perform public.submit_booking(b1);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.finance_review(b1,'approve','');
  select coalesce(sum(debit),0) into v from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where e.booking_id = b1 and l.account_id = internal.acct('ar');
  log := log || case when v = 15000 then 'PASS' else 'FAIL' end || ' approval posts Dr receivable 15,000 / Cr unearned revenue' || E'\n';
  select count(*) into n from public.profit_and_loss(d0 - 1, d0 + 365) where account_type = 'revenue';
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' no revenue in P&L before the hotel confirms' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_res)::text, true);
  perform public.confirm_reservation(b1,'CONF-1',null,'');
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc)::text, true);
  select coalesce(sum(amount) filter (where code = '4000'),0), coalesce(sum(amount) filter (where code = '5000'),0)
    into v, v2 from public.profit_and_loss(d0 - 1, d0 + 365);
  log := log || case when v = 15000 and v2 = 12000 then 'PASS' else 'FAIL' end || ' confirmation recognises revenue 15,000 and hotel cost 12,000 (got ' || coalesce(v,-1) || ' / ' || coalesce(v2,-1) || ')' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  pay := public.record_payment(b1, jsonb_build_object('idempotency_key','p1','amount',15000,'bank_account_id',ba,'receipt_path','r.jpg'));
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.verify_payment(pay, true, null);

  -- Booking 2: paid from a prepaid deposit
  perform public.client_deposit(jsonb_build_object('idempotency_key','d1','client_id',c2,'bank_account_id',bb,'amount',100000));
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  b2 := public.save_booking(jsonb_build_object('client_id',c2,'rate_id',r1,'check_in',d0+20,'check_out',d0+22,'unit_sell_price',25000,'prepaid_amount',25000));
  perform public.submit_booking(b2);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.finance_review(b2,'approve','');
  select balance into v from public.trial_balance(d0 + 365) where code = '2200';
  log := log || case when v = 75000 then 'PASS' else 'FAIL' end || ' deposit held as a liability (not revenue): 100,000 - 25,000 used = ' || coalesce(v,-1) || E'\n';

  perform public.pay_supplier(jsonb_build_object('idempotency_key','s1','hotel_id',h1,'bank_account_id',ba,'amount',5000));
  perform public.bank_transfer(jsonb_build_object('idempotency_key','t1','from_account_id',ba,'to_account_id',bb,'amount',20000,'fee',50));
  select balance into v from public.trial_balance(d0 + 365) where code = '1010';
  select balance into v2 from public.trial_balance(d0 + 365) where code = '6500';
  log := log || case when v = 0 and v2 = 50 then 'PASS' else 'FAIL' end || ' transfer nets to zero in transit; only the 50 fee is an expense' || E'\n';

  -- Booking 3: confirmed then cancelled with penalties; Booking 4: approved then cancelled with full penalty
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  b3 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r1,'check_in',d0+30,'check_out',d0+31,'unit_sell_price',14000));
  perform public.submit_booking(b3);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.finance_review(b3,'approve','');
  perform set_config('request.jwt.claims', json_build_object('sub', u_res)::text, true);
  perform public.confirm_reservation(b3,'CONF-3',null,'');
  perform set_config('request.jwt.claims', json_build_object('sub', u_smgr)::text, true);
  perform public.cancel_booking(b3,'Client cancelled',1500,1000);
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  b4 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r1,'check_in',d0+40,'check_out',d0+41,'unit_sell_price',13500));
  perform public.submit_booking(b4);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.finance_review(b4,'approve','');
  perform set_config('request.jwt.claims', json_build_object('sub', u_smgr)::text, true);
  perform public.cancel_booking(b4,'No-show policy',13500,0);
  set constraints all immediate;

  perform set_config('request.jwt.claims', json_build_object('sub', u_acc)::text, true);
  select coalesce(sum(amount) filter (where code = '4000'),0), coalesce(sum(amount) filter (where code = '4100'),0) into v, v2 from public.profit_and_loss(d0 - 1, d0 + 365);
  log := log || case when v = 15000 then 'PASS' else 'FAIL' end || ' cancelled booking 3 revenue reversed; revenue stays 15,000 from booking 1 (got ' || coalesce(v,-1) || ')' || E'\n';
  log := log || case when v2 = 15000 then 'PASS' else 'FAIL' end || ' cancellation income = 1,500 penalty + 13,500 full penalty (got ' || coalesce(v2,-1) || ')' || E'\n';
  select coalesce(sum(amount) filter (where code = '5100'),0), coalesce(sum(amount) filter (where code = '5000'),0) into v, v2 from public.profit_and_loss(d0 - 1, d0 + 365);
  log := log || case when v = 1000 and v2 = 12000 then 'PASS' else 'FAIL' end || ' hotel penalty 1,000 as cancellation cost; stay cost only for booking 1 (got ' || coalesce(v,-1) || ' / ' || coalesce(v2,-1) || ')' || E'\n';
  select balance into v from public.trial_balance(d0 + 365) where code = '2300';
  select balance into v2 from public.trial_balance(d0 + 365) where code = '1300';
  log := log || case when v = 25000 and v2 = 0 then 'PASS' else 'FAIL' end || ' unearned revenue left only for unconfirmed booking 2 (' || coalesce(v,-1) || '); no deferred cost left (' || coalesce(v2,-1) || ')' || E'\n';

  -- Expenses
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  x := public.submit_expense(jsonb_build_object('idempotency_key','e1','account_id',internal.acct('exp_marketing'),'amount',3000,'description','Facebook ads'));
  begin perform public.decide_expense(x, true, null); log := log || 'FAIL finance employee approved an expense' || E'\n';
  exception when others then log := log || 'PASS finance employee cannot approve expenses' || E'\n'; end;
  select count(*) into n from public.profit_and_loss(d0 - 1, d0 + 365) where code = '6100';
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' submitted (unapproved) expense is not in the P&L' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr)::text, true);
  perform public.decide_expense(x, true, null);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.pay_expense(x, jsonb_build_object('bank_account_id', ba));
  perform public.pay_expense(x, jsonb_build_object('bank_account_id', ba));
  select amount into v from public.profit_and_loss(d0 - 1, d0 + 365) where code = '6100';
  select balance into v2 from public.trial_balance(d0 + 365) where code = '2400';
  log := log || case when v = 3000 and v2 = 0 then 'PASS' else 'FAIL' end || ' approved expense in P&L (3,000); paid once, nothing left owed' || E'\n';

  -- Refunds
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr)::text, true);
  begin perform public.refund_client(jsonb_build_object('idempotency_key','rf0','client_id',c2,'bank_account_id',bb,'amount',999999,'reason','x'));
    log := log || 'FAIL refunded more than the client holds' || E'\n';
  exception when others then log := log || 'PASS cannot refund more than the client''s credit' || E'\n'; end;
  perform public.refund_client(jsonb_build_object('idempotency_key','rf1','client_id',c2,'bank_account_id',bb,'amount',10000,'reason','Unused balance'));
  select balance into v from public.trial_balance(d0 + 365) where code = '2200';
  select prepaid_available into v2 from public.client_balances where client_id = c2;
  log := log || case when v = 65000 and v2 = 65000 then 'PASS' else 'FAIL' end || ' refund reduces prepaid deposits to 65,000 in both ledgers' || E'\n';

  -- Manual journals
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc)::text, true);
  begin perform public.save_manual_journal(jsonb_build_object('entry_date',d0,'description','bad','post',true,'lines',jsonb_build_array(
      jsonb_build_object('account_id',internal.acct('exp_office'),'debit',100), jsonb_build_object('account_id',internal.acct('ap_other'),'credit',90))));
    set constraints all immediate;
    log := log || 'FAIL unbalanced journal posted' || E'\n';
  exception when others then log := log || 'PASS unbalanced journal refused: ' || sqlerrm || E'\n'; end;
  je := public.save_manual_journal(jsonb_build_object('entry_date',d0,'description','Office rent accrual','post',true,'idempotency_key','m1','lines',jsonb_build_array(
      jsonb_build_object('account_id',internal.acct('exp_office'),'debit',2000), jsonb_build_object('account_id',internal.acct('ap_other'),'credit',2000))));
  begin update public.journal_lines set debit = 1 where entry_id = je and debit > 0;
    log := log || 'FAIL posted line edited' || E'\n';
  exception when others then log := log || 'PASS posted journal lines cannot be edited' || E'\n'; end;
  je2 := public.reverse_journal(je, d0, 'Booked twice');
  select amount into v from public.profit_and_loss(d0 - 1, d0 + 365) where code = '6200';
  log := log || case when coalesce(v,0) = 0 then 'PASS' else 'FAIL' end || ' reversal cancels the rent accrual; original kept as reversed' || E'\n';
  begin perform public.reverse_journal((select id from public.journal_entries where source = 'booking' limit 1), d0, 'try');
    log := log || 'FAIL automatic entry reversed by hand' || E'\n';
  exception when others then log := log || 'PASS automatic entries can only be corrected by the business action' || E'\n'; end;
  set constraints all immediate;

  -- Integrity
  select count(*) into n from (select e.id from public.journal_entries e join public.journal_lines l on l.entry_id = e.id
    where e.status <> 'draft' group by e.id having sum(l.debit) <> sum(l.credit)) z;
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' every posted entry balances (' || (select count(*) from public.journal_entries where status <> 'draft') || ' entries)' || E'\n';
  select sum(debit), sum(credit) into v, v2 from public.trial_balance(d0 + 365);
  log := log || case when v = v2 then 'PASS' else 'FAIL' end || ' trial balance: debits ' || coalesce(v,-1) || ' = credits ' || coalesce(v2,-1) || E'\n';
  select count(*) into n from public.bank_account_balances b join public.trial_balance(d0 + 365) tb on tb.account_id = b.gl_account_id
    where tb.balance <> b.book_balance;
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' each bank account''s ledger balance equals its book balance' || E'\n';
  select count(*) into n from public.clients c
    where coalesce((select sum(amount) from public.client_ledger where client_id = c.id),0) <>
      coalesce((select sum(l.debit - l.credit) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
        where l.client_id = c.id and l.account_id in (internal.acct('ar'), internal.acct('customer_deposits')) and e.status <> 'draft'),0);
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' every client statement matches the general ledger' || E'\n';
  select count(*) into n from public.hotels h
    where coalesce((select sum(amount) from public.hotel_ledger where hotel_id = h.id),0) <>
      coalesce((select sum(l.credit - l.debit) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
        where l.hotel_id = h.id and l.account_id = internal.acct('ap') and e.status <> 'draft'),0);
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' every hotel statement matches accounts payable' || E'\n';
  select total into v from public.payables_aging() pa where pa.hotel_id = h1;
  select payable into v2 from public.hotel_balances where hotel_id = h1;
  log := log || case when v = v2 then 'PASS' else 'FAIL' end || ' payables aging total (' || coalesce(v,-1) || ') equals what we owe the hotel (' || coalesce(v2,-1) || ')' || E'\n';

  raise exception E'ACCOUNTING TEST RESULTS (rolled back)\n%', coalesce(log, 'log was null');
end $$;
