create or replace function public.record_payment(_booking uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; _id uuid; _amt numeric := (p->>'amount')::numeric; _key text := p->>'idempotency_key';
  _method public.payment_method := coalesce(nullif(p->>'method',''),'bank_transfer')::public.payment_method;
  _acct uuid := nullif(p->>'bank_account_id','')::uuid; room numeric;
begin
  perform public._require(array['owner','sales_manager','sales_employee','finance_manager','finance_employee']::public.app_role[]);
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select id into _id from public.payments where idempotency_key = _key;
  if _id is not null then return _id; end if;

  select * into b from public.bookings where id = _booking for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.sales_status in ('rejected','cancelled') then raise exception 'Cannot record a payment on a % booking', b.sales_status; end if;
  if b.sales_employee_id <> auth.uid() and not public.has_any_role(
      array['owner','sales_manager','finance_manager','finance_employee']::public.app_role[]) then
    raise exception 'You do not have permission for this action' using errcode = '42501';
  end if;
  if _amt is null or _amt <= 0 then raise exception 'Enter a positive amount'; end if;
  if _acct is null then raise exception 'Choose the company account that received the money'; end if;
  if _method = 'bank_transfer' and coalesce(p->>'receipt_path','') = '' then
    raise exception 'Attach the transfer receipt';
  end if;
  select b.total_sell - b.prepaid_amount - coalesce(sum(amount) filter (where status in ('verified','pending_verification')), 0)
    into room from public.payments where booking_id = _booking;
  if _amt > room then raise exception 'Amount exceeds what is still due on this booking (%)', room; end if;

  insert into public.payments (ref, idempotency_key, booking_id, client_id, method, amount, paid_on, bank_account_id,
    bank_ref, receipt_path, is_deposit, status, recorded_by)
  values ('RCV-' || nextval('public.payment_ref_seq'), _key, _booking, b.client_id, _method, _amt,
    coalesce(nullif(p->>'paid_on','')::date, public._today()), _acct, coalesce(p->>'bank_ref',''), nullif(p->>'receipt_path',''),
    coalesce((p->>'is_deposit')::boolean, false), 'pending_verification', auth.uid())
  returning id into _id;
  perform public._refresh_payment_status(_booking);
  perform public._event(_booking, 'payment_recorded', '', jsonb_build_object('amount', _amt, 'payment_id', _id));
  perform public._notify_roles(array['finance_manager','finance_employee']::public.app_role[], 'payment_verification',
    'Payment to verify on ' || b.ref, _amt || ' ' || b.currency || ' by ' || _method, '/bookings/' || _booking, 'pay_new:' || _id);
  perform public._audit('payment_recorded', 'payment', _id, p);
  return _id;
end $$;

create or replace function public.verify_payment(_payment uuid, _verify boolean, _reason text) returns void
language plpgsql security definer set search_path = public as $$
declare pm public.payments; b public.bookings; _txn uuid;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  select * into pm from public.payments where id = _payment for update;
  if pm.id is null then raise exception 'Payment not found'; end if;
  if pm.status = 'verified' and _verify then return; end if;
  if pm.status <> 'pending_verification' then raise exception 'This payment is not pending verification'; end if;
  select * into b from public.bookings where id = pm.booking_id;
  if _verify then
    insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date,
      client_id, booking_id, payment_id, external_ref, description, created_by)
    values ('BT-' || nextval('public.bank_txn_ref_seq'), 'payment:' || pm.id, pm.bank_account_id, 'in', pm.amount,
      'customer_collection', pm.paid_on, pm.client_id, pm.booking_id, pm.id, pm.bank_ref,
      'Collection ' || pm.ref || ' for ' || b.ref, auth.uid())
    returning id into _txn;
    insert into public.client_ledger (idempotency_key, client_id, entry_type, amount, entry_date, booking_id, payment_id,
      bank_txn_id, description, created_by)
    values ('payment:' || pm.id, pm.client_id, 'payment', -pm.amount, pm.paid_on, pm.booking_id, pm.id, _txn,
      'Payment ' || pm.ref, auth.uid());
    update public.payments set status = 'verified', verified_by = auth.uid(), verified_at = now() where id = _payment;
    perform public._event(pm.booking_id, 'payment_verified', '', jsonb_build_object('amount', pm.amount));
  else
    if coalesce(trim(_reason),'') = '' then raise exception 'Please give a reason'; end if;
    update public.payments set status = 'rejected', verified_by = auth.uid(), verified_at = now(), rejection_reason = _reason
      where id = _payment;
    perform public._event(pm.booking_id, 'payment_rejected', _reason, jsonb_build_object('amount', pm.amount));
  end if;
  perform public._refresh_payment_status(pm.booking_id);
  perform public._notify(b.sales_employee_id, 'payment_verification',
    'Payment ' || case when _verify then 'verified' else 'rejected' end || ' on ' || b.ref,
    pm.amount || ' ' || b.currency || coalesce(' · ' || _reason, ''), '/bookings/' || b.id, 'pay_done:' || pm.id);
  perform public._audit(case when _verify then 'payment_verified' else 'payment_rejected' end, 'payment', _payment,
    jsonb_build_object('reason', _reason));
end $$;

create or replace function public.reservation_action(_id uuid, _action text, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; ns public.reservation_status;
begin
  perform public._require(array['owner','reservation_manager','reservation_employee']::public.app_role[]);
  select * into b from public.bookings where id = _id for update;
  if b.sales_status <> 'approved' then raise exception 'Finance has not approved this booking'; end if;
  if b.reservation_status in ('confirmed','cancelled') then raise exception 'This reservation is already %', b.reservation_status; end if;
  ns := case _action
    when 'start' then 'contacting_hotel'
    when 'awaiting_response' then 'awaiting_hotel_response'
    when 'unavailable' then 'unavailable'
    when 'alternative_required' then 'alternative_required'
    else null end::public.reservation_status;
  if ns is null then raise exception 'Unknown action'; end if;
  update public.bookings set reservation_status = ns, reservation_assignee = coalesce(reservation_assignee, auth.uid()),
    updated_at = now() where id = _id;
  perform public._event(_id, 'reservation_' || ns, _note);
  if ns in ('unavailable','alternative_required') then
    perform public._notify(b.sales_employee_id, 'reservation', 'Hotel issue on ' || b.ref,
      replace(ns::text,'_',' ') || coalesce(' · ' || _note, ''), '/bookings/' || _id, null);
    perform public._notify_roles(array['finance_manager','sales_manager']::public.app_role[], 'reservation',
      'Hotel issue on ' || b.ref, replace(ns::text,'_',' ') || coalesce(' · ' || _note, ''), '/bookings/' || _id, null);
  end if;
  perform public._audit('reservation_' || ns, 'booking', _id, jsonb_build_object('note', _note));
end $$;

create or replace function public.confirm_reservation(_id uuid, _confirmation_ref text, _doc_path text, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; h public.hotels;
begin
  perform public._require(array['owner','reservation_manager','reservation_employee']::public.app_role[]);
  select * into b from public.bookings where id = _id for update;
  if b.sales_status <> 'approved' then raise exception 'Finance has not approved this booking'; end if;
  if b.reservation_status in ('confirmed','cancelled') then raise exception 'This reservation is already %', b.reservation_status; end if;
  if coalesce(trim(_confirmation_ref),'') = '' then
    raise exception 'Enter the hotel''s confirmation number. A booking can only be confirmed once the hotel has confirmed it.';
  end if;
  select * into h from public.hotels where id = b.hotel_id;
  update public.bookings set reservation_status = 'confirmed', hotel_confirmation_ref = trim(_confirmation_ref),
    hotel_confirmation_path = nullif(_doc_path,''), hotel_confirmed_by = auth.uid(), hotel_confirmed_at = now(),
    updated_at = now() where id = _id;
  insert into public.hotel_ledger (idempotency_key, hotel_id, entry_type, amount, due_date, booking_id, description, created_by)
  values ('liability:' || _id, b.hotel_id, 'booking_liability', b.total_cost, b.check_in + h.payment_terms_days, _id,
    'Booking ' || b.ref || ' · conf ' || trim(_confirmation_ref), auth.uid())
  on conflict (idempotency_key) do nothing;
  perform public._event(_id, 'hotel_confirmed', _note, jsonb_build_object('confirmation_ref', _confirmation_ref));
  perform public._notify(b.sales_employee_id, 'confirmed', 'Hotel confirmed ' || b.ref,
    h.name || ' · confirmation ' || trim(_confirmation_ref), '/bookings/' || _id, 'confirmed:' || _id);
  perform public._reminders_for(_id);
  perform public._audit('hotel_confirmed', 'booking', _id, jsonb_build_object('confirmation_ref', _confirmation_ref));
end $$;

create or replace function public.cancel_booking(_id uuid, _reason text, _client_penalty numeric default 0, _supplier_penalty numeric default 0)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings; charged boolean; liable boolean;
begin
  perform public._require(array['owner','sales_manager','sales_employee','finance_manager']::public.app_role[]);
  select * into b from public.bookings where id = _id for update;
  if b.sales_status = 'cancelled' then return; end if;
  if public.has_role('sales_employee') and not public.has_any_role(array['owner','sales_manager','finance_manager']::public.app_role[]) then
    if b.sales_employee_id <> auth.uid() or b.sales_status not in ('draft','returned') then
      raise exception 'Only a manager can cancel a booking after it is submitted' using errcode = '42501';
    end if;
  end if;
  if coalesce(trim(_reason),'') = '' then raise exception 'Please give a reason'; end if;
  if _client_penalty < 0 or _client_penalty > b.total_sell or _supplier_penalty < 0 or _supplier_penalty > b.total_cost then
    raise exception 'Penalty amounts are out of range';
  end if;
  update public.bookings set sales_status = 'cancelled',
    reservation_status = case when reservation_status = 'not_started' then reservation_status else 'cancelled' end,
    cancelled_at = now(), cancel_reason = _reason, updated_at = now() where id = _id;
  select exists(select 1 from public.client_ledger where idempotency_key = 'charge:' || _id) into charged;
  if charged and b.total_sell - _client_penalty > 0 then
    insert into public.client_ledger (idempotency_key, client_id, entry_type, amount, booking_id, description, created_by)
    values ('cancel:' || _id, b.client_id, 'reversal', -(b.total_sell - _client_penalty), _id,
      'Cancellation ' || b.ref || case when _client_penalty > 0 then ' (penalty ' || _client_penalty || ' kept)' else '' end, auth.uid())
    on conflict (idempotency_key) do nothing;
  end if;
  select exists(select 1 from public.hotel_ledger where idempotency_key = 'liability:' || _id) into liable;
  if liable and b.total_cost - _supplier_penalty > 0 then
    insert into public.hotel_ledger (idempotency_key, hotel_id, entry_type, amount, booking_id, description, created_by)
    values ('cancel:' || _id, b.hotel_id, 'reversal', -(b.total_cost - _supplier_penalty), _id,
      'Cancellation ' || b.ref || case when _supplier_penalty > 0 then ' (hotel penalty ' || _supplier_penalty || ')' else '' end, auth.uid())
    on conflict (idempotency_key) do nothing;
  end if;
  perform public._event(_id, 'cancelled', _reason,
    jsonb_build_object('client_penalty', _client_penalty, 'supplier_penalty', _supplier_penalty));
  perform public._notify(b.sales_employee_id, 'cancelled', 'Booking cancelled: ' || b.ref, _reason, '/bookings/' || _id, null);
  if b.reservation_status <> 'not_started' then
    perform public._notify_roles(array['reservation_manager','reservation_employee','finance_manager']::public.app_role[],
      'cancelled', 'Booking cancelled: ' || b.ref, 'Inform the hotel if it was already contacted. ' || _reason,
      '/bookings/' || _id, 'cancel:' || _id);
  end if;
  perform public._audit('booking_cancelled', 'booking', _id,
    jsonb_build_object('reason', _reason, 'client_penalty', _client_penalty, 'supplier_penalty', _supplier_penalty));
end $$;

create or replace function public.save_bank_account(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid := nullif(p->>'id','')::uuid; has_txn boolean;
begin
  perform public._require(array['owner','finance_manager']::public.app_role[]);
  if _id is null then
    insert into public.bank_accounts (code, bank_name, account_name, account_last4, currency, opening_balance, opening_date, is_active)
    values (upper(trim(p->>'code')), trim(p->>'bank_name'), trim(p->>'account_name'), coalesce(p->>'account_last4',''),
      coalesce(nullif(p->>'currency',''),'EGP'), coalesce((p->>'opening_balance')::numeric,0),
      coalesce(nullif(p->>'opening_date','')::date, public._today()), true)
    returning id into _id;
    perform public._audit('bank_account_created', 'bank_account', _id, p);
  else
    select exists(select 1 from public.bank_transactions where bank_account_id = _id) into has_txn;
    update public.bank_accounts set bank_name = trim(p->>'bank_name'), account_name = trim(p->>'account_name'),
      account_last4 = coalesce(p->>'account_last4',''), is_active = coalesce((p->>'is_active')::boolean, true),
      statement_balance = nullif(p->>'statement_balance','')::numeric, statement_date = nullif(p->>'statement_date','')::date,
      opening_balance = case when has_txn then opening_balance else coalesce((p->>'opening_balance')::numeric, opening_balance) end
    where id = _id;
    perform public._audit('bank_account_updated', 'bank_account', _id, p);
  end if;
  return _id;
end $$;

create or replace function public.client_deposit(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _txn uuid; _key text := p->>'idempotency_key'; _amt numeric := (p->>'amount')::numeric; c public.clients;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select id into _txn from public.bank_transactions where idempotency_key = 'deposit:' || _key;
  if _txn is not null then return _txn; end if;
  if _amt is null or _amt <= 0 then raise exception 'Enter a positive amount'; end if;
  select * into c from public.clients where id = (p->>'client_id')::uuid;
  if c.id is null then raise exception 'Client not found'; end if;
  insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date,
    client_id, external_ref, description, created_by)
  values ('BT-' || nextval('public.bank_txn_ref_seq'), 'deposit:' || _key, (p->>'bank_account_id')::uuid, 'in', _amt,
    'client_deposit', coalesce(nullif(p->>'txn_date','')::date, public._today()), c.id, coalesce(p->>'external_ref',''),
    'Prepaid deposit from ' || c.name, auth.uid())
  returning id into _txn;
  insert into public.client_ledger (idempotency_key, client_id, entry_type, amount, entry_date, bank_txn_id, description, created_by)
  values ('deposit:' || _key, c.id, 'deposit', -_amt, coalesce(nullif(p->>'txn_date','')::date, public._today()), _txn,
    'Prepaid deposit', auth.uid());
  perform public._audit('client_deposit', 'client', c.id, p);
  return _txn;
end $$;

create or replace function public.bank_transfer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _grp uuid; _key text := p->>'idempotency_key'; _amt numeric := (p->>'amount')::numeric;
  _from uuid := (p->>'from_account_id')::uuid; _to uuid := (p->>'to_account_id')::uuid; _d date;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select transfer_group into _grp from public.bank_transactions where idempotency_key = 'xfer-out:' || _key;
  if _grp is not null then return _grp; end if;
  if _from = _to then raise exception 'Choose two different accounts'; end if;
  if _amt is null or _amt <= 0 then raise exception 'Enter a positive amount'; end if;
  _grp := gen_random_uuid(); _d := coalesce(nullif(p->>'txn_date','')::date, public._today());
  insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date,
    transfer_group, external_ref, description, created_by)
  values ('BT-' || nextval('public.bank_txn_ref_seq'), 'xfer-out:' || _key, _from, 'out', _amt, 'internal_transfer', _d, _grp,
    coalesce(p->>'external_ref',''), coalesce(nullif(p->>'description',''), 'Internal transfer'), auth.uid()),
    ('BT-' || nextval('public.bank_txn_ref_seq'), 'xfer-in:' || _key, _to, 'in', _amt, 'internal_transfer', _d, _grp,
    coalesce(p->>'external_ref',''), coalesce(nullif(p->>'description',''), 'Internal transfer'), auth.uid());
  if coalesce((p->>'fee')::numeric, 0) > 0 then
    insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date,
      transfer_group, description, created_by)
    values ('BT-' || nextval('public.bank_txn_ref_seq'), 'xfer-fee:' || _key, _from, 'out', (p->>'fee')::numeric, 'bank_fee',
      _d, _grp, 'Transfer fee', auth.uid());
  end if;
  perform public._audit('bank_transfer', 'bank_account', _from, p);
  return _grp;
end $$;

create or replace function public.pay_supplier(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _txn uuid; _key text := p->>'idempotency_key'; _amt numeric := (p->>'amount')::numeric; h public.hotels; _d date;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select id into _txn from public.bank_transactions where idempotency_key = 'supplier:' || _key;
  if _txn is not null then return _txn; end if;
  if _amt is null or _amt <= 0 then raise exception 'Enter a positive amount'; end if;
  select * into h from public.hotels where id = (p->>'hotel_id')::uuid;
  if h.id is null then raise exception 'Hotel not found'; end if;
  _d := coalesce(nullif(p->>'txn_date','')::date, public._today());
  insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date,
    hotel_id, external_ref, description, created_by)
  values ('BT-' || nextval('public.bank_txn_ref_seq'), 'supplier:' || _key, (p->>'bank_account_id')::uuid, 'out', _amt,
    'supplier_payment', _d, h.id, coalesce(p->>'external_ref',''), 'Payment to ' || h.name, auth.uid())
  returning id into _txn;
  insert into public.hotel_ledger (idempotency_key, hotel_id, entry_type, amount, entry_date, bank_txn_id, description, created_by)
  values ('supplier:' || _key, h.id, 'payment', -_amt, _d, _txn, coalesce(nullif(p->>'description',''), 'Payment'), auth.uid());
  perform public._audit('supplier_payment', 'hotel', h.id, p);
  return _txn;
end $$;

create or replace function public.run_daily_jobs() returns jsonb
language plpgsql security definer set search_path = public as $$
declare sent int := 0; expired int; x record;
begin
  update public.hotel_rates set status = 'expired', updated_at = now()
    where status = 'active' and valid_to < public._today();
  get diagnostics expired = row_count;
  update public.price_requests set status = 'expired', updated_at = now()
    where status in ('submitted','under_review','more_info_required') and check_in < public._today();
  for x in select id from public.bookings
    where sales_status = 'approved' and reservation_status <> 'cancelled' and check_in between public._today() and public._today() + 2
  loop
    sent := sent + public._reminders_for(x.id);
  end loop;
  for x in select id from public.bookings where sales_status = 'approved' and payment_status not in ('paid','refunded') loop
    perform public._refresh_payment_status(x.id);
  end loop;
  return jsonb_build_object('reminders_sent', sent, 'rates_expired', expired);
end $$;

create extension if not exists pg_cron;
select cron.schedule('valleyx-daily-jobs', '5 * * * *', $cron$ select public.run_daily_jobs(); $cron$);
