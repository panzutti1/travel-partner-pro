-- Valley X: customer documents, booking date changes and supplier invoices. One DO block; ends by raising
-- the results, so everything is rolled back.
do $$
declare
  log text := '';
  u_sales uuid := gen_random_uuid(); u_smgr uuid := gen_random_uuid(); u_pmgr uuid := gen_random_uuid();
  u_fin uuid := gen_random_uuid(); u_fmgr uuid := gen_random_uuid(); u_res uuid := gen_random_uuid(); u_acc uuid := gen_random_uuid();
  d0 date := public._today();
  h1 uuid; r1 uuid; c1 uuid; b1 uuid; b2 uuid; q uuid; si uuid; n int; v numeric; v2 numeric; t text;
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, jsonb_build_object('full_name', email), '{}'::jsonb, now(), now()
  from (values (u_sales,'s@t.vx'),(u_smgr,'sm@t.vx'),(u_pmgr,'pm@t.vx'),(u_fin,'f@t.vx'),(u_fmgr,'fm@t.vx'),(u_res,'r@t.vx'),(u_acc,'a@t.vx')) x(id,email);
  -- the first auth user becomes owner by trigger only when no owner exists; make sure a real owner exists so the roles below are exact
  insert into public.user_roles (user_id, role) values (u_sales,'sales_employee'),(u_smgr,'sales_manager'),(u_pmgr,'pricing_manager'),
    (u_fin,'finance_employee'),(u_fmgr,'finance_manager'),(u_res,'reservation_employee'),(u_acc,'accountant') on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', u_pmgr)::text, true);
  h1 := public.save_hotel('{"code":"T1","name":"Test Resort","destination":"Hurghada","payment_terms_days":10}');
  r1 := public.save_rate(jsonb_build_object('hotel_id',h1,'room_type','Double','pricing_unit','per_room_night','supplier_cost',1000,'min_sell_price',1200,'valid_from',d0,'valid_to',d0+90));
  perform public.approve_rate(r1);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr)::text, true);
  c1 := public.save_client('{"code":"C1","name":"Credit Co","credit_limit":100000,"payment_terms_days":15}');

  -- Booking 1: 2 nights × 1,500 = 3,000 (cost 2,000)
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  b1 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r1,'check_in',d0+10,'check_out',d0+12,'unit_sell_price',1500));
  perform public.submit_booking(b1);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.finance_review(b1,'approve','');
  select count(*), max(amount), max(number) into n, v, t from public.customer_documents where booking_id = b1 and kind = 'invoice';
  log := log || case when n = 1 and v = 3000 and t like 'INV-%' then 'PASS' else 'FAIL' end || ' approval issues invoice ' || coalesce(t,'?') || ' for 3,000' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_res)::text, true);
  perform public.confirm_reservation(b1,'CONF-1',null,'');

  -- Date change requests
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  begin perform public.request_date_change(b1, jsonb_build_object('check_in',d0+10,'check_out',d0+13,'unit_sell_price',1000,'reason','x'));
    log := log || 'FAIL date change accepted below the minimum price' || E'\n';
  exception when others then log := log || 'PASS date change below the minimum price is refused' || E'\n'; end;
  begin perform public.request_date_change(b1, jsonb_build_object('check_in',d0+100,'check_out',d0+102,'reason','x'));
    log := log || 'FAIL date change accepted with no rate' || E'\n';
  exception when others then log := log || 'PASS date change outside any active rate is refused' || E'\n'; end;
  q := public.request_date_change(b1, jsonb_build_object('check_in',d0+10,'check_out',d0+13,'reason','Guest extends one night'));
  begin perform public.request_date_change(b1, jsonb_build_object('check_in',d0+11,'check_out',d0+13,'reason','again'));
    log := log || 'FAIL two pending changes on one booking' || E'\n';
  exception when others then log := log || 'PASS only one pending change per booking' || E'\n'; end;
  select check_out into t from public.bookings where id = b1;
  log := log || case when t::date = d0+12 then 'PASS' else 'FAIL' end || ' booking unchanged until finance approves' || E'\n';
  begin perform public.decide_date_change(q, true, null); log := log || 'FAIL sales approved its own change' || E'\n';
  exception when others then log := log || 'PASS sales cannot approve date changes' || E'\n'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.decide_date_change(q, true, 'ok');
  select total_sell, total_cost, reservation_status::text into v, v2, t from public.bookings where id = b1;
  log := log || case when v = 4500 and v2 = 3000 and t = 'awaiting_reservation' then 'PASS' else 'FAIL' end
    || ' approval reprices to 4,500 / cost 3,000 and sends it back to reservations (' || t || ')' || E'\n';
  select count(*) into n from public.customer_documents where booking_id = b1 and kind = 'invoice' and amount = 1500;
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' extra night issues a supplementary invoice for 1,500' || E'\n';
  select coalesce(sum(amount),0) into v from public.client_ledger where booking_id = b1;
  select coalesce(sum(amount),0) into v2 from public.hotel_ledger where booking_id = b1;
  log := log || case when v = 4500 and v2 = 3000 then 'PASS' else 'FAIL' end || ' client owes 4,500 and we owe the hotel 3,000' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc)::text, true);
  select coalesce(sum(amount) filter (where code = '4000'),0), coalesce(sum(amount) filter (where code = '5000'),0)
    into v, v2 from public.profit_and_loss(d0 - 1, d0 + 365);
  log := log || case when v = 4500 and v2 = 3000 then 'PASS' else 'FAIL' end || ' recognised revenue and cost follow the change (' || v || ' / ' || v2 || ')' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_res)::text, true);
  perform public.confirm_reservation(b1,'CONF-1B',null,'reconfirmed');
  select count(*) into n from public.hotel_ledger where booking_id = b1 and entry_type = 'booking_liability';
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' reconfirming does not create a second hotel liability' || E'\n';

  -- Shorten to 1 night: credit note for 3,000
  perform set_config('request.jwt.claims', json_build_object('sub', u_smgr)::text, true);
  q := public.request_date_change(b1, jsonb_build_object('check_in',d0+10,'check_out',d0+11,'reason','Guest shortens'));
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  begin perform public.decide_date_change(q, false, ''); log := log || 'FAIL rejection without a reason' || E'\n';
  exception when others then log := log || 'PASS rejection needs a reason' || E'\n'; end;
  perform public.decide_date_change(q, true, null);
  select count(*) into n from public.customer_documents where booking_id = b1 and kind = 'credit_note' and amount = 3000 and number like 'CN-%';
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' shorter stay issues a credit note for 3,000' || E'\n';

  -- Booking 2: approved, not yet confirmed, change then confirm
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  b2 := public.save_booking(jsonb_build_object('client_id',c1,'rate_id',r1,'check_in',d0+20,'check_out',d0+22,'unit_sell_price',1300));
  perform public.submit_booking(b2);
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.finance_review(b2,'approve','');
  perform set_config('request.jwt.claims', json_build_object('sub', u_sales)::text, true);
  q := public.request_date_change(b2, jsonb_build_object('check_in',d0+20,'check_out',d0+24,'reason','Group stays longer'));
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  perform public.decide_date_change(q, true, null);
  select count(*) into n from public.hotel_ledger where booking_id = b2;
  log := log || case when n = 0 then 'PASS' else 'FAIL' end || ' unconfirmed booking: no hotel adjustment before confirmation' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', u_res)::text, true);
  perform public.confirm_reservation(b2,'CONF-2',null,'');
  select coalesce(sum(amount),0) into v from public.hotel_ledger where booking_id = b2;
  log := log || case when v = 4000 then 'PASS' else 'FAIL' end || ' confirmation records the new 4-night cost of 4,000' || E'\n';

  -- Supplier invoices
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin)::text, true);
  si := public.record_supplier_invoice(jsonb_build_object('hotel_id',h1,'invoice_no','H-77','amount',1000,'booking_ids',jsonb_build_array(b1)));
  select status::text into t from public.supplier_invoices where id = si;
  log := log || case when t = 'matched' then 'PASS' else 'FAIL' end || ' invoice equal to what we owe is matched' || E'\n';
  begin perform public.record_supplier_invoice(jsonb_build_object('hotel_id',h1,'invoice_no','H-77','amount',4000,'booking_ids',jsonb_build_array(b2)));
    log := log || 'FAIL duplicate hotel invoice number accepted' || E'\n';
  exception when others then log := log || 'PASS duplicate hotel invoice number refused' || E'\n'; end;
  begin perform public.record_supplier_invoice(jsonb_build_object('hotel_id',h1,'invoice_no','H-78','amount',1000,'booking_ids',jsonb_build_array(b1)));
    log := log || 'FAIL booking billed twice' || E'\n';
  exception when others then log := log || 'PASS a booking can only be on one hotel invoice' || E'\n'; end;
  si := public.record_supplier_invoice(jsonb_build_object('hotel_id',h1,'invoice_no','H-79','amount',4250,'booking_ids',jsonb_build_array(b2)));
  select status::text, variance into t, v from public.supplier_invoices where id = si;
  log := log || case when t = 'variance' and v = 250 then 'PASS' else 'FAIL' end || ' invoice 250 above bookings flagged as a variance' || E'\n';
  begin perform public.decide_supplier_variance(si, true, 'ok'); log := log || 'FAIL finance employee accepted a variance' || E'\n';
  exception when others then log := log || 'PASS only a finance manager accepts invoice differences' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', u_fmgr)::text, true);
  perform public.decide_supplier_variance(si, true, 'City tax not in contract');
  select payable into v from public.hotel_balances where hotel_id = h1;
  log := log || case when v = 5250 then 'PASS' else 'FAIL' end || ' accepted difference added to what we owe the hotel (' || coalesce(v,-1) || ')' || E'\n';

  -- Cancel booking 1 with a 500 penalty: credit note for the rest
  perform set_config('request.jwt.claims', json_build_object('sub', u_smgr)::text, true);
  perform public.cancel_booking(b1,'Client cancelled',500,0);
  set constraints all immediate;
  select count(*) into n from public.customer_documents where booking_id = b1 and kind = 'credit_note' and amount = 1000;
  log := log || case when n = 1 then 'PASS' else 'FAIL' end || ' cancellation issues a credit note for 1,000 (penalty 500 kept)' || E'\n';

  -- Integrity
  perform set_config('request.jwt.claims', json_build_object('sub', u_acc)::text, true);
  select sum(debit), sum(credit) into v, v2 from public.trial_balance(d0 + 365);
  log := log || case when v = v2 then 'PASS' else 'FAIL' end || ' trial balance: debits ' || coalesce(v,-1) || ' = credits ' || coalesce(v2,-1) || E'\n';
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
  select coalesce(sum(case kind when 'invoice' then amount else -amount end),0) into v from public.customer_documents where client_id = c1;
  select coalesce(sum(amount),0) into v2 from public.client_ledger where client_id = c1 and entry_type in ('booking_charge','reversal','adjustment');
  log := log || case when v = v2 then 'PASS' else 'FAIL' end || ' invoices minus credit notes (' || v || ') equal the client''s booking charges (' || v2 || ')' || E'\n';
  select balance into v from public.trial_balance(d0 + 365) where code = '1300';
  log := log || case when coalesce(v,0) = 0 then 'PASS' else 'FAIL' end || ' no deferred hotel cost left after recognition (' || coalesce(v,0) || ')' || E'\n';

  raise exception E'DOCUMENTS & CHANGES TEST RESULTS (rolled back)\n%', coalesce(log, 'log was null');
end $$;
