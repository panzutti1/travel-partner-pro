create or replace function public.create_price_request(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; _ref text; h text;
begin
  perform public._require(array['owner','sales_manager','sales_employee']::public.app_role[]);
  _ref := 'PR-' || lpad(nextval('public.price_request_ref_seq')::text, 4, '0');
  insert into public.price_requests (ref, requested_by, hotel_id, destination, check_in, check_out, room_type, meal_plan,
    rooms, adults, children, client_id, requirements, expected_volume, response_deadline, notes, status)
  values (_ref, auth.uid(), nullif(p->>'hotel_id','')::uuid, coalesce(p->>'destination',''),
    (p->>'check_in')::date, (p->>'check_out')::date, trim(p->>'room_type'), coalesce(nullif(p->>'meal_plan',''),'RO'),
    coalesce((p->>'rooms')::int,1), coalesce((p->>'adults')::int,2), coalesce((p->>'children')::int,0),
    nullif(p->>'client_id','')::uuid, coalesce(p->>'requirements',''), coalesce(p->>'expected_volume',''),
    nullif(p->>'response_deadline','')::date, coalesce(p->>'notes',''), 'submitted')
  returning id into _id;
  select name into h from public.hotels where id = nullif(p->>'hotel_id','')::uuid;
  perform public._notify_roles(array['pricing_manager','pricing_employee']::public.app_role[], 'price_request',
    'New price request ' || _ref, coalesce(h, p->>'destination') || ' · ' || (p->>'check_in') || ' to ' || (p->>'check_out'),
    '/price-requests', 'pr_new:' || _id);
  perform public._audit('price_request_created', 'price_request', _id, p);
  return _id;
end $$;

create or replace function public.update_price_request_status(_id uuid, _status public.price_request_status, _note text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.price_requests; is_pricing boolean;
begin
  select * into r from public.price_requests where id = _id for update;
  is_pricing := public.has_any_role(array['owner','pricing_manager','pricing_employee']::public.app_role[]);
  if is_pricing and _status in ('under_review','more_info_required','rejected') then
    update public.price_requests set status = _status, response_notes = coalesce(_note, response_notes),
      assigned_to = coalesce(assigned_to, auth.uid()), updated_at = now() where id = _id;
    if _status <> 'under_review' then
      perform public._notify(r.requested_by, 'price_request_update', r.ref || ': ' || replace(_status::text, '_', ' '),
        coalesce(_note,''), '/price-requests', null);
    end if;
  elsif r.requested_by = auth.uid() and r.status = 'more_info_required' and _status = 'submitted' then
    update public.price_requests set status = 'submitted', notes = notes || E'\n' || coalesce(_note,''), updated_at = now()
      where id = _id;
    perform public._notify_roles(array['pricing_manager','pricing_employee']::public.app_role[], 'price_request',
      r.ref || ': more information added', coalesce(_note,''), '/price-requests', null);
  else
    raise exception 'You do not have permission for this action' using errcode = '42501';
  end if;
  perform public._audit('price_request_' || _status, 'price_request', _id, jsonb_build_object('note', _note));
end $$;

create or replace function public.respond_price_request(_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.price_requests; _rate uuid; payload jsonb;
begin
  perform public._require(array['owner','pricing_manager','pricing_employee']::public.app_role[]);
  select * into r from public.price_requests where id = _id for update;
  if r.status not in ('submitted','under_review','more_info_required') then
    raise exception 'This request is not open';
  end if;
  payload := p || jsonb_build_object('hotel_id', coalesce(nullif(p->>'hotel_id',''), r.hotel_id::text),
    'room_type', coalesce(nullif(p->>'room_type',''), r.room_type), 'meal_plan', coalesce(nullif(p->>'meal_plan',''), r.meal_plan),
    'source_request_id', _id);
  if payload->>'hotel_id' is null then raise exception 'Choose the hotel this price is for'; end if;
  _rate := public.save_rate(payload);
  update public.hotel_rates set status = 'pending_approval' where id = _rate;
  update public.price_requests set status = 'price_provided', hotel_id = (payload->>'hotel_id')::uuid,
    resulting_rate_id = _rate, responded_by = auth.uid(), responded_at = now(),
    response_notes = coalesce(p->>'response_notes',''), updated_at = now()
  where id = _id;
  perform public._notify_roles(array['pricing_manager','owner']::public.app_role[], 'rate_approval',
    'Special price awaiting approval: ' || r.ref, 'Approve to release it to sales', '/pricing', 'pr_rate:' || _rate);
  perform public._audit('price_request_responded', 'price_request', _id, payload);
  return _rate;
end $$;

create or replace function public.save_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid := nullif(p->>'id','')::uuid; can_credit boolean; cur public.clients;
begin
  perform public._require(array['owner','sales_manager','sales_employee','finance_manager','finance_employee']::public.app_role[]);
  can_credit := public.has_any_role(array['owner','finance_manager']::public.app_role[]);
  if coalesce(trim(p->>'name'),'') = '' or coalesce(trim(p->>'code'),'') = '' then
    raise exception 'Client code and name are required';
  end if;
  if _id is null then
    insert into public.clients (code, name, client_type, tax_id, registration_no, contact_name, phone, email,
      billing_address, credit_limit, payment_terms_days, notes, status, account_manager_id, created_by)
    values (upper(trim(p->>'code')), trim(p->>'name'), coalesce(nullif(p->>'client_type',''),'corporate')::public.client_type,
      coalesce(p->>'tax_id',''), coalesce(p->>'registration_no',''), coalesce(p->>'contact_name',''),
      coalesce(p->>'phone',''), coalesce(p->>'email',''), coalesce(p->>'billing_address',''),
      case when can_credit then coalesce((p->>'credit_limit')::numeric,0) else 0 end,
      case when can_credit then coalesce((p->>'payment_terms_days')::int,0) else 0 end,
      coalesce(p->>'notes',''), 'active', nullif(p->>'account_manager_id','')::uuid, auth.uid())
    returning id into _id;
    perform public._audit('client_created', 'client', _id, p);
  else
    select * into cur from public.clients where id = _id for update;
    update public.clients set code = upper(trim(p->>'code')), name = trim(p->>'name'),
      client_type = coalesce(nullif(p->>'client_type',''),'corporate')::public.client_type,
      tax_id = coalesce(p->>'tax_id',''), registration_no = coalesce(p->>'registration_no',''),
      contact_name = coalesce(p->>'contact_name',''), phone = coalesce(p->>'phone',''), email = coalesce(p->>'email',''),
      billing_address = coalesce(p->>'billing_address',''), notes = coalesce(p->>'notes',''),
      status = coalesce(nullif(p->>'status',''),'active')::public.record_status,
      account_manager_id = nullif(p->>'account_manager_id','')::uuid,
      credit_limit = case when can_credit then coalesce((p->>'credit_limit')::numeric,0) else cur.credit_limit end,
      payment_terms_days = case when can_credit then coalesce((p->>'payment_terms_days')::int,0) else cur.payment_terms_days end,
      updated_at = now()
    where id = _id;
    if can_credit and coalesce((p->>'credit_limit')::numeric,0) <> cur.credit_limit then
      perform public._audit('credit_limit_changed', 'client', _id,
        jsonb_build_object('from', cur.credit_limit, 'to', (p->>'credit_limit')::numeric));
    end if;
    perform public._audit('client_updated', 'client', _id, p);
  end if;
  return _id;
end $$;

create or replace function public.save_booking(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  _id uuid := nullif(p->>'id','')::uuid; cur public.bookings; r public.hotel_rates; c public.clients;
  _in date := (p->>'check_in')::date; _out date := (p->>'check_out')::date;
  _rooms int := coalesce((p->>'rooms')::int, 1); _adults int := coalesce((p->>'adults')::int, 2);
  _children int := coalesce((p->>'children')::int, 0);
  _units int; _sell numeric := (p->>'unit_sell_price')::numeric; _disc numeric := coalesce((p->>'discount')::numeric, 0);
  _total_sell numeric; _total_cost numeric; _min_total numeric;
  _prepaid numeric := coalesce((p->>'prepaid_amount')::numeric, 0); _credit numeric := coalesce((p->>'credit_amount')::numeric, 0);
  _below boolean := false; _ref text; is_mgr boolean;
begin
  perform public._require(array['owner','sales_manager','sales_employee']::public.app_role[]);
  is_mgr := public.has_any_role(array['owner','sales_manager']::public.app_role[]);
  if _id is not null then
    select * into cur from public.bookings where id = _id for update;
    if cur.id is null then raise exception 'Booking not found'; end if;
    if cur.sales_status not in ('draft','returned') then
      raise exception 'Only draft or returned bookings can be edited';
    end if;
    if cur.sales_employee_id <> auth.uid() and not is_mgr then
      raise exception 'You do not have permission for this action' using errcode = '42501';
    end if;
  end if;
  if _in is null or _out is null or _out <= _in then raise exception 'Check-out must be after check-in'; end if;
  if _in < public._today() then raise exception 'Check-in cannot be in the past'; end if;
  if _sell is null or _sell < 0 then raise exception 'Enter the selling price per unit'; end if;

  select * into r from public.hotel_rates where id = (p->>'rate_id')::uuid;
  if r.id is null or r.status <> 'active' then
    raise exception 'This rate is not active. Choose a valid rate or request a special price.';
  end if;
  if r.valid_from > _in or r.valid_to < _out - 1 then
    raise exception 'The selected rate does not cover these dates (valid % to %). Request a special price for the uncovered nights.', r.valid_from, r.valid_to;
  end if;
  select * into c from public.clients where id = (p->>'client_id')::uuid;
  if c.id is null or c.status <> 'active' then raise exception 'Choose an active client'; end if;
  if _credit > 0 and (c.client_type <> 'corporate' or c.credit_limit <= 0) then
    raise exception 'This client has no approved credit facility';
  end if;

  _units := public._units(r.pricing_unit, _rooms, _adults, _children, _out - _in);
  _total_cost := (r.supplier_cost + r.extra_charges) * _units;
  _total_sell := _sell * _units - _disc;
  _min_total := r.min_sell_price * _units;
  if _total_sell < _min_total then
    if coalesce((p->>'request_price_exception')::boolean, false) and coalesce(trim(p->>'price_exception_reason'),'') <> '' then
      _below := true;
    else
      raise exception 'Selling price is below the minimum of % % per unit (% total after discount). Raise the price or request a manager exception with a reason.',
        r.min_sell_price, r.currency, _min_total;
    end if;
  end if;
  if _prepaid + _credit > _total_sell then raise exception 'Prepaid and credit portions exceed the booking total'; end if;

  if _id is null then
    _ref := 'VX-' || nextval('public.booking_ref_seq');
    insert into public.bookings (ref, client_id, sales_employee_id, hotel_id, rate_id, price_request_id, check_in, check_out,
      room_type, meal_plan, rooms, adults, children, guest_names, special_requests, internal_notes, currency, pricing_unit,
      units, unit_cost, unit_extra, unit_min_price, unit_sell_price, discount, total_cost, total_sell,
      prepaid_amount, credit_amount, deposit_required, payment_due_date, expected_payment_method,
      below_min_requested, price_exception_reason)
    values (_ref, c.id, auth.uid(), r.hotel_id, r.id, r.source_request_id, _in, _out, r.room_type, r.meal_plan,
      _rooms, _adults, _children, coalesce(p->>'guest_names',''), coalesce(p->>'special_requests',''),
      coalesce(p->>'internal_notes',''), r.currency, r.pricing_unit, _units, r.supplier_cost, r.extra_charges,
      r.min_sell_price, _sell, _disc, _total_cost, _total_sell, _prepaid, _credit,
      coalesce((p->>'deposit_required')::numeric,0), nullif(p->>'payment_due_date','')::date,
      nullif(p->>'expected_payment_method','')::public.payment_method,
      _below, case when _below then trim(p->>'price_exception_reason') else '' end)
    returning id into _id;
    perform public._event(_id, 'created', '', jsonb_build_object('total_sell', _total_sell, 'total_cost', _total_cost));
    if r.source_request_id is not null then
      update public.price_requests set status = 'converted', updated_at = now() where id = r.source_request_id;
    end if;
  else
    update public.bookings set client_id = c.id, hotel_id = r.hotel_id, rate_id = r.id, price_request_id = r.source_request_id,
      check_in = _in, check_out = _out, room_type = r.room_type, meal_plan = r.meal_plan,
      rooms = _rooms, adults = _adults, children = _children, guest_names = coalesce(p->>'guest_names',''),
      special_requests = coalesce(p->>'special_requests',''), internal_notes = coalesce(p->>'internal_notes',''),
      currency = r.currency, pricing_unit = r.pricing_unit, units = _units, unit_cost = r.supplier_cost,
      unit_extra = r.extra_charges, unit_min_price = r.min_sell_price, unit_sell_price = _sell, discount = _disc,
      total_cost = _total_cost, total_sell = _total_sell, prepaid_amount = _prepaid, credit_amount = _credit,
      deposit_required = coalesce((p->>'deposit_required')::numeric,0), payment_due_date = nullif(p->>'payment_due_date','')::date,
      expected_payment_method = nullif(p->>'expected_payment_method','')::public.payment_method,
      below_min_requested = _below, price_exception_reason = case when _below then trim(p->>'price_exception_reason') else '' end,
      price_exception_approved_by = null, price_exception_approved_at = null,
      credit_override_approved_by = null, credit_override_approved_at = null, updated_at = now()
    where id = _id;
    perform public._event(_id, 'edited', '', jsonb_build_object('total_sell', _total_sell, 'total_cost', _total_cost));
  end if;
  perform public._audit('booking_saved', 'booking', _id, jsonb_build_object('total_sell', _total_sell, 'below_min', _below));
  return _id;
end $$;

create or replace function public.submit_booking(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; r public.hotel_rates;
begin
  perform public._require(array['owner','sales_manager','sales_employee']::public.app_role[]);
  select * into b from public.bookings where id = _id for update;
  if b.sales_status not in ('draft','returned') then raise exception 'Only draft or returned bookings can be submitted'; end if;
  if b.sales_employee_id <> auth.uid() and not public.has_any_role(array['owner','sales_manager']::public.app_role[]) then
    raise exception 'You do not have permission for this action' using errcode = '42501';
  end if;
  select * into r from public.hotel_rates where id = b.rate_id;
  if r.status <> 'active' and b.price_request_id is null then
    raise exception 'The rate on this booking is no longer active. Re-price it with a current rate.';
  end if;
  if b.check_in < public._today() then raise exception 'Check-in date has passed'; end if;
  update public.bookings set sales_status = 'finance_review', submitted_at = now(), updated_at = now() where id = _id;
  perform public._event(_id, 'submitted_to_finance');
  perform public._notify_roles(array['finance_manager','finance_employee']::public.app_role[], 'finance_review',
    'Booking ' || b.ref || ' awaiting finance review', 'Total ' || b.total_sell || ' ' || b.currency,
    '/bookings/' || _id, 'fin_review:' || _id || ':' || extract(epoch from now())::bigint);
  if b.below_min_requested and b.price_exception_approved_by is null then
    perform public._notify_roles(array['sales_manager','owner']::public.app_role[], 'price_exception',
      'Below-minimum price needs approval: ' || b.ref, b.price_exception_reason, '/bookings/' || _id,
      'price_exc:' || _id || ':' || extract(epoch from now())::bigint);
  end if;
  perform public._audit('booking_submitted', 'booking', _id);
end $$;

create or replace function public.decide_price_exception(_id uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  perform public._require(array['owner','sales_manager']::public.app_role[]);
  select * into b from public.bookings where id = _id for update;
  if not b.below_min_requested then raise exception 'No price exception was requested'; end if;
  if b.sales_employee_id = auth.uid() and not public.has_role('owner') then
    raise exception 'You cannot approve an exception on your own booking';
  end if;
  if _approve then
    update public.bookings set price_exception_approved_by = auth.uid(), price_exception_approved_at = now(), updated_at = now()
      where id = _id;
    perform public._event(_id, 'price_exception_approved', _note);
    perform public._audit('price_exception_approved', 'booking', _id, jsonb_build_object('note', _note));
  else
    update public.bookings set sales_status = 'returned', updated_at = now() where id = _id;
    perform public._event(_id, 'price_exception_declined', _note);
    perform public._audit('price_exception_declined', 'booking', _id, jsonb_build_object('note', _note));
  end if;
  perform public._notify(b.sales_employee_id, 'price_exception', 'Price exception ' ||
    case when _approve then 'approved' else 'declined' end || ': ' || b.ref, coalesce(_note,''), '/bookings/' || _id, null);
end $$;

create or replace function public.approve_credit_override(_id uuid, _note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner','finance_manager']::public.app_role[]);
  update public.bookings set credit_override_approved_by = auth.uid(), credit_override_approved_at = now(), updated_at = now()
    where id = _id;
  perform public._event(_id, 'credit_override_approved', _note);
  perform public._audit('credit_override_approved', 'booking', _id, jsonb_build_object('note', _note));
end $$;

create or replace function public.booking_credit_check(_id uuid)
returns table (client_balance numeric, prepaid_available numeric, credit_limit numeric, credit_in_use numeric,
               credit_after numeric, prepaid_ok boolean, credit_ok boolean)
language sql stable security definer set search_path = public as $$
  select cb.balance, cb.prepaid_available, c.credit_limit, cb.receivable,
    cb.receivable + b.credit_amount,
    b.prepaid_amount <= cb.prepaid_available,
    b.credit_amount = 0 or cb.receivable + b.credit_amount <= c.credit_limit or b.credit_override_approved_by is not null
  from public.bookings b join public.clients c on c.id = b.client_id
  join public.client_balances cb on cb.client_id = c.id
  where b.id = _id and public.has_any_role(array['owner','auditor','sales_manager','sales_employee','finance_manager','finance_employee']::public.app_role[]);
$$;

create or replace function public._reminders_for(_booking uuid) returns int
language plpgsql security definer set search_path = public as $$
declare b public.bookings; due numeric; days int; _kind text; n int := 0; h text;
begin
  select * into b from public.bookings where id = _booking;
  if b.sales_status <> 'approved' or b.reservation_status = 'cancelled' then return 0; end if;
  select greatest(b.total_sell - b.prepaid_amount - b.credit_amount - coalesce(sum(amount) filter (where status = 'verified'),0), 0)
    into due from public.payments where booking_id = _booking;
  if due <= 0 then return 0; end if;
  days := b.check_in - public._today();
  if days < 0 or days > 2 then return 0; end if;
  if days = 2 then _kind := 'two_days';
  elsif days = 1 and exists (select 1 from public.payment_reminders where booking_id = _booking and kind = 'two_days' and check_in = b.check_in)
    then _kind := 'one_day';
  elsif days = 1 then
    _kind := case when exists (select 1 from public.payment_reminders where booking_id = _booking and check_in = b.check_in)
      then 'one_day' else 'immediate' end;
  else _kind := 'immediate';
  end if;
  insert into public.payment_reminders (booking_id, kind, check_in, outstanding, notified_user)
  values (_booking, _kind, b.check_in, due, b.sales_employee_id) on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    select name into h from public.hotels where id = b.hotel_id;
    perform public._notify(b.sales_employee_id, 'payment_reminder',
      'Collect ' || due || ' ' || b.currency || ' on ' || b.ref || ' · check-in ' ||
        case days when 0 then 'today' when 1 then 'tomorrow' else 'in 2 days' end,
      h || ' · check-in ' || b.check_in || ' · total ' || b.total_sell || ' · collected ' ||
        (b.total_sell - due - b.credit_amount) || coalesce(' · due ' || b.payment_due_date, ''),
      '/bookings/' || _booking, 'reminder:' || _booking || ':' || _kind || ':' || b.check_in);
  end if;
  return n;
end $$;

create or replace function public.finance_review(_id uuid, _action text, _comment text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; bal numeric; lim numeric; prepaid_avail numeric; recv numeric;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  select * into b from public.bookings where id = _id for update;
  if b.sales_status <> 'finance_review' then raise exception 'This booking is not awaiting finance review'; end if;
  perform pg_advisory_xact_lock(hashtext('client:' || b.client_id));

  if _action = 'approve' then
    if b.below_min_requested and b.price_exception_approved_by is null then
      raise exception 'The below-minimum price has not been approved by a sales manager yet';
    end if;
    select coalesce(sum(amount),0) into bal from public.client_ledger where client_id = b.client_id;
    select credit_limit into lim from public.clients where id = b.client_id;
    prepaid_avail := greatest(-bal, 0); recv := greatest(bal, 0);
    if b.prepaid_amount > prepaid_avail then
      raise exception 'Prepaid portion (%) exceeds the client''s available prepaid balance (%)', b.prepaid_amount, prepaid_avail;
    end if;
    if b.credit_amount > 0 and recv + b.credit_amount > lim and b.credit_override_approved_by is null then
      raise exception 'Credit limit exceeded: % in use + % on this booking > limit %. A finance manager must approve an override.',
        recv, b.credit_amount, lim;
    end if;
    update public.bookings set sales_status = 'approved', reservation_status = 'awaiting_reservation',
      finance_reviewed_by = auth.uid(), finance_reviewed_at = now(), updated_at = now() where id = _id;
    insert into public.client_ledger (idempotency_key, client_id, entry_type, amount, booking_id, description, created_by)
    values ('charge:' || _id, b.client_id, 'booking_charge', b.total_sell, _id, 'Booking ' || b.ref, auth.uid())
    on conflict (idempotency_key) do nothing;
    perform public._refresh_payment_status(_id);
    perform public._event(_id, 'finance_approved', _comment);
    perform public._notify_roles(array['reservation_manager','reservation_employee']::public.app_role[], 'reservation',
      'Booking ' || b.ref || ' ready for hotel confirmation', b.room_type || ' · ' || b.check_in || ' to ' || b.check_out,
      '/bookings/' || _id, 'res_new:' || _id);
    perform public._notify(b.sales_employee_id, 'finance_decision', 'Finance approved ' || b.ref,
      coalesce(_comment,''), '/bookings/' || _id, 'fin_ok:' || _id);
    perform public._reminders_for(_id);
  elsif _action in ('return','reject') then
    if coalesce(trim(_comment),'') = '' then raise exception 'Please give a reason'; end if;
    update public.bookings set sales_status = case when _action = 'return' then 'returned' else 'rejected' end::public.sales_status,
      finance_reviewed_by = auth.uid(), finance_reviewed_at = now(), updated_at = now() where id = _id;
    perform public._event(_id, 'finance_' || _action || 'ed', _comment);
    perform public._notify(b.sales_employee_id, 'finance_decision',
      'Finance ' || case when _action = 'return' then 'returned ' else 'rejected ' end || b.ref, _comment,
      '/bookings/' || _id, null);
  else
    raise exception 'Unknown action';
  end if;
  perform public._audit('finance_' || _action, 'booking', _id, jsonb_build_object('comment', _comment));
end $$;
