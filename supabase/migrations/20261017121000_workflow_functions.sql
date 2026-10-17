-- Valley X — workflow functions. Every state change and money movement happens here,
-- inside one transaction, with role checks and server-side validation.

-- ───────────────────────── Internal helpers
create or replace function public._today() returns date language sql stable as $$
  select (now() at time zone 'Africa/Cairo')::date;
$$;

create or replace function public._require(_roles public.app_role[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_any_role(_roles) then
    raise exception 'You do not have permission for this action' using errcode = '42501';
  end if;
end $$;

create or replace function public._audit(_action text, _entity text, _id uuid, _details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), _action, _entity, _id, coalesce(_details, '{}'::jsonb));
$$;

create or replace function public._event(_booking uuid, _action text, _comment text default '', _details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.booking_events (booking_id, actor_id, action, comment, details)
  values (_booking, auth.uid(), _action, coalesce(_comment, ''), coalesce(_details, '{}'::jsonb));
$$;

create or replace function public._notify(_user uuid, _kind text, _title text, _body text, _link text, _dedupe text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  values (_user, _kind, _title, coalesce(_body, ''), _link, _dedupe)
  on conflict (user_id, dedupe_key) do nothing;
$$;

create or replace function public._notify_roles(_roles public.app_role[], _kind text, _title text, _body text, _link text, _dedupe text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  select distinct ur.user_id, _kind, _title, coalesce(_body, ''), _link, _dedupe
  from public.user_roles ur join public.profiles p on p.id = ur.user_id
  where ur.role = any(_roles) and p.is_active
  on conflict (user_id, dedupe_key) do nothing;
$$;

create or replace function public._units(_unit public.pricing_unit, _rooms int, _adults int, _children int, _nights int)
returns int language sql immutable as $$
  select case _unit
    when 'per_room_night' then _rooms * _nights
    when 'per_person_night' then (_adults + _children) * _nights
    else _rooms end;
$$;

-- Payment figures for one booking (verified money only reduces the balance)
create or replace function public.booking_money(_booking uuid)
returns table (total_sell numeric, prepaid_applied numeric, credit_covered numeric,
               verified_paid numeric, pending_paid numeric, collected numeric, due_now numeric, outstanding numeric)
language sql stable security definer set search_path = public as $$
  with b as (select * from public.bookings where id = _booking),
  p as (
    select coalesce(sum(amount) filter (where status = 'verified'), 0) as v,
           coalesce(sum(amount) filter (where status = 'pending_verification'), 0) as pend
    from public.payments where booking_id = _booking
  )
  select b.total_sell,
    case when b.sales_status = 'approved' then b.prepaid_amount else 0 end,
    case when b.sales_status = 'approved' then b.credit_amount else 0 end,
    p.v, p.pend,
    (case when b.sales_status = 'approved' then b.prepaid_amount else 0 end) + p.v,
    greatest(b.total_sell - b.prepaid_amount - b.credit_amount - p.v, 0),
    greatest(b.total_sell - (case when b.sales_status = 'approved' then b.prepaid_amount else 0 end) - p.v, 0)
  from b, p
  where exists (select 1 from public.bookings x where x.id = _booking
    and (x.sales_employee_id = auth.uid() or public.has_any_role(array['owner','auditor','sales_manager','finance_manager',
      'finance_employee','reservation_manager','reservation_employee','pricing_manager']::public.app_role[])
      or auth.uid() is null));
$$;

create or replace function public._refresh_payment_status(_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings; v numeric; pend numeric; collected numeric; covered numeric; st public.payment_status;
begin
  select * into b from public.bookings where id = _booking;
  select coalesce(sum(amount) filter (where status = 'verified'), 0),
         coalesce(sum(amount) filter (where status = 'pending_verification'), 0)
    into v, pend from public.payments where booking_id = _booking;
  collected := v + case when b.sales_status = 'approved' then b.prepaid_amount else 0 end;
  covered := collected + case when b.sales_status = 'approved' then b.credit_amount else 0 end;
  if collected >= b.total_sell then st := 'paid';
  elsif pend > 0 then st := 'pending_verification';
  elsif covered >= b.total_sell then st := 'on_credit';
  elsif b.payment_due_date is not null and b.payment_due_date < public._today() then st := 'overdue';
  elsif collected > 0 then st := 'partially_paid';
  else st := 'unpaid';
  end if;
  if st is distinct from b.payment_status then
    update public.bookings set payment_status = st, updated_at = now() where id = _booking;
  end if;
end $$;

-- ───────────────────────── Users & roles (owner)
create or replace function public.set_user_roles(_user uuid, _roles public.app_role[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner']::public.app_role[]);
  if _user = auth.uid() and not ('owner' = any(_roles)) then
    raise exception 'You cannot remove your own Owner role';
  end if;
  delete from public.user_roles where user_id = _user and role <> all(_roles);
  insert into public.user_roles (user_id, role) select _user, r from unnest(_roles) r
    on conflict (user_id, role) do nothing;
  perform public._audit('roles_changed', 'profile', _user, jsonb_build_object('roles', _roles));
end $$;

create or replace function public.set_user_active(_user uuid, _active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner']::public.app_role[]);
  if _user = auth.uid() then raise exception 'You cannot deactivate yourself'; end if;
  update public.profiles set is_active = _active where id = _user;
  perform public._audit(case when _active then 'user_activated' else 'user_deactivated' end, 'profile', _user);
end $$;

-- ───────────────────────── Hotels
create or replace function public.save_hotel(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid := nullif(p->>'id', '')::uuid;
begin
  perform public._require(array['owner','pricing_manager','pricing_employee']::public.app_role[]);
  if coalesce(trim(p->>'name'), '') = '' or coalesce(trim(p->>'code'), '') = '' or coalesce(trim(p->>'destination'), '') = '' then
    raise exception 'Hotel code, name and destination are required';
  end if;
  if _id is null then
    insert into public.hotels (code, name, destination, address, category, contact_name, phone, email,
      is_contracted, contract_ref, contract_start, contract_end, payment_terms_days, currency, notes, status, created_by)
    values (upper(trim(p->>'code')), trim(p->>'name'), trim(p->>'destination'), coalesce(p->>'address',''),
      coalesce(p->>'category',''), coalesce(p->>'contact_name',''), coalesce(p->>'phone',''), coalesce(p->>'email',''),
      coalesce((p->>'is_contracted')::boolean, false), nullif(p->>'contract_ref',''),
      nullif(p->>'contract_start','')::date, nullif(p->>'contract_end','')::date,
      coalesce((p->>'payment_terms_days')::int, 0), coalesce(nullif(p->>'currency',''), 'EGP'),
      coalesce(p->>'notes',''), coalesce(nullif(p->>'status',''), 'active')::public.record_status, auth.uid())
    returning id into _id;
    perform public._audit('hotel_created', 'hotel', _id, p);
  else
    update public.hotels set code = upper(trim(p->>'code')), name = trim(p->>'name'), destination = trim(p->>'destination'),
      address = coalesce(p->>'address',''), category = coalesce(p->>'category',''),
      contact_name = coalesce(p->>'contact_name',''), phone = coalesce(p->>'phone',''), email = coalesce(p->>'email',''),
      is_contracted = coalesce((p->>'is_contracted')::boolean, false), contract_ref = nullif(p->>'contract_ref',''),
      contract_start = nullif(p->>'contract_start','')::date, contract_end = nullif(p->>'contract_end','')::date,
      payment_terms_days = coalesce((p->>'payment_terms_days')::int, 0),
      currency = coalesce(nullif(p->>'currency',''), 'EGP'), notes = coalesce(p->>'notes',''),
      status = coalesce(nullif(p->>'status',''), 'active')::public.record_status, updated_at = now()
    where id = _id;
    perform public._audit('hotel_updated', 'hotel', _id, p);
  end if;
  return _id;
end $$;

-- ───────────────────────── Rates
create or replace function public.save_rate(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid := nullif(p->>'id', '')::uuid; cur public.hotel_rates;
begin
  perform public._require(array['owner','pricing_manager','pricing_employee']::public.app_role[]);
  if _id is not null then
    select * into cur from public.hotel_rates where id = _id for update;
    if cur.status not in ('draft','pending_approval') then
      raise exception 'Active or historical rates cannot be edited. Archive it and create a new rate.';
    end if;
    update public.hotel_rates set
      hotel_id = (p->>'hotel_id')::uuid, room_type = trim(p->>'room_type'),
      meal_plan = coalesce(nullif(trim(p->>'meal_plan'),''), 'RO'), occupancy = coalesce((p->>'occupancy')::int, 2),
      pricing_unit = coalesce(nullif(p->>'pricing_unit',''), 'per_room_night')::public.pricing_unit,
      supplier_cost = (p->>'supplier_cost')::numeric, extra_charges = coalesce((p->>'extra_charges')::numeric, 0),
      min_sell_price = (p->>'min_sell_price')::numeric, currency = coalesce(nullif(p->>'currency',''), 'EGP'),
      valid_from = (p->>'valid_from')::date, valid_to = (p->>'valid_to')::date,
      cancellation_terms = coalesce(p->>'cancellation_terms',''), taxes_note = coalesce(p->>'taxes_note',''),
      notes = coalesce(p->>'notes',''), priority = coalesce((p->>'priority')::int, 0),
      supplier_quote_ref = nullif(p->>'supplier_quote_ref',''),
      status = 'draft', updated_by = auth.uid(), updated_at = now()
    where id = _id;
    perform public._audit('rate_updated', 'hotel_rate', _id, p);
  else
    insert into public.hotel_rates (hotel_id, room_type, meal_plan, occupancy, pricing_unit, supplier_cost, extra_charges,
      min_sell_price, currency, valid_from, valid_to, cancellation_terms, taxes_note, notes, priority, supplier_quote_ref,
      source_request_id, status, created_by, updated_by)
    values ((p->>'hotel_id')::uuid, trim(p->>'room_type'), coalesce(nullif(trim(p->>'meal_plan'),''), 'RO'),
      coalesce((p->>'occupancy')::int, 2), coalesce(nullif(p->>'pricing_unit',''), 'per_room_night')::public.pricing_unit,
      (p->>'supplier_cost')::numeric, coalesce((p->>'extra_charges')::numeric, 0), (p->>'min_sell_price')::numeric,
      coalesce(nullif(p->>'currency',''), 'EGP'), (p->>'valid_from')::date, (p->>'valid_to')::date,
      coalesce(p->>'cancellation_terms',''), coalesce(p->>'taxes_note',''), coalesce(p->>'notes',''),
      coalesce((p->>'priority')::int, 0), nullif(p->>'supplier_quote_ref',''), nullif(p->>'source_request_id','')::uuid,
      'draft', auth.uid(), auth.uid())
    returning id into _id;
    perform public._audit('rate_created', 'hotel_rate', _id, p);
  end if;
  return _id;
exception when check_violation then
  raise exception 'Check the figures: minimum selling price must be at least cost plus extra charges, and the end date on or after the start date';
end $$;

create or replace function public.submit_rate(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hotel_rates; h text;
begin
  perform public._require(array['owner','pricing_manager','pricing_employee']::public.app_role[]);
  select * into r from public.hotel_rates where id = _id for update;
  if r.status <> 'draft' then raise exception 'Only draft rates can be submitted'; end if;
  update public.hotel_rates set status = 'pending_approval', updated_at = now() where id = _id;
  select name into h from public.hotels where id = r.hotel_id;
  perform public._notify_roles(array['pricing_manager','owner']::public.app_role[], 'rate_approval',
    'Rate awaiting approval', h || ' · ' || r.room_type || ' · ' || r.valid_from || ' to ' || r.valid_to,
    '/pricing', 'rate_submit:' || _id || ':' || extract(epoch from now())::bigint);
  perform public._audit('rate_submitted', 'hotel_rate', _id);
end $$;

create or replace function public.approve_rate(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hotel_rates; req public.price_requests; h text;
begin
  perform public._require(array['owner','pricing_manager']::public.app_role[]);
  select * into r from public.hotel_rates where id = _id for update;
  if r.status not in ('draft','pending_approval') then raise exception 'This rate is not awaiting approval'; end if;
  if r.valid_to < public._today() then raise exception 'This rate has already expired'; end if;
  begin
    update public.hotel_rates set status = 'active', approved_by = auth.uid(), approved_at = now(), updated_at = now()
    where id = _id;
  exception when exclusion_violation then
    raise exception 'This rate overlaps another active rate for the same hotel, room, meal plan and occupancy. Archive the other rate or give this one a different priority.';
  end;
  perform public._audit('rate_approved', 'hotel_rate', _id);
  if r.source_request_id is not null then
    update public.price_requests set status = 'approved', updated_at = now()
      where id = r.source_request_id returning * into req;
    select name into h from public.hotels where id = r.hotel_id;
    perform public._notify(req.requested_by, 'price_ready', 'Special price ready: ' || req.ref,
      h || ' · ' || r.room_type || ' · minimum ' || r.min_sell_price || ' ' || r.currency || ' per unit',
      '/price-requests', 'price_ready:' || req.id);
  end if;
end $$;

create or replace function public.archive_rate(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner','pricing_manager']::public.app_role[]);
  update public.hotel_rates set status = 'archived', updated_at = now(), updated_by = auth.uid() where id = _id;
  perform public._audit('rate_archived', 'hotel_rate', _id);
end $$;

create or replace function public.return_rate_to_draft(_id uuid, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hotel_rates;
begin
  perform public._require(array['owner','pricing_manager']::public.app_role[]);
  update public.hotel_rates set status = 'draft', updated_at = now() where id = _id and status = 'pending_approval'
    returning * into r;
  if r.id is null then raise exception 'Rate is not pending approval'; end if;
  if r.created_by is not null then
    perform public._notify(r.created_by, 'rate_returned', 'Rate returned to draft', coalesce(_note,''), '/pricing', null);
  end if;
  perform public._audit('rate_returned', 'hotel_rate', _id, jsonb_build_object('note', _note));
end $$;

-- Active rates that cover every night of the stay
create or replace function public.find_rates(_hotel uuid, _check_in date, _check_out date)
returns setof public.hotel_rates language sql stable security definer set search_path = public as $$
  select * from public.hotel_rates
  where public.is_staff() and hotel_id = _hotel and status = 'active'
    and valid_from <= _check_in and valid_to >= _check_out - 1
    and _check_in >= public._today()
  order by room_type, meal_plan, occupancy, priority desc;
$$;

-- ───────────────────────── Special price requests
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

-- Pricing replies with cost, minimum price and validity → creates a rate awaiting approval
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

-- ───────────────────────── Clients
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

-- ───────────────────────── Bookings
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

-- Credit check used by the UI and by finance approval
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
    -- The client account is charged once for the booking (idempotent key)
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

-- ───────────────────────── Customer payments
create or replace function public.record_payment(_booking uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; _id uuid; _amt numeric := (p->>'amount')::numeric; _key text := p->>'idempotency_key';
  _method public.payment_method := coalesce(nullif(p->>'method',''),'bank_transfer')::public.payment_method;
  _acct uuid := nullif(p->>'bank_account_id','')::uuid; room numeric;
begin
  perform public._require(array['owner','sales_manager','sales_employee','finance_manager','finance_employee']::public.app_role[]);
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select id into _id from public.payments where idempotency_key = _key;
  if _id is not null then return _id; end if;  -- retried click: return the payment already recorded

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
  if pm.status = 'verified' and _verify then return; end if;  -- already done (retry-safe)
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

-- ───────────────────────── Reservations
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
  -- Valley X now owes the hotel the agreed cost (created once)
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
  -- Reverse the client charge (keep any penalty) and the hotel liability (keep any supplier penalty). Originals stay.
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

-- ───────────────────────── Treasury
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
  -- A deposit is a liability to the client (prepaid credit), not revenue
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

-- ───────────────────────── Payment reminders (2 days and 1 day before check-in)
create or replace function public._reminders_for(_booking uuid) returns int
language plpgsql security definer set search_path = public as $$
declare b public.bookings; due numeric; days int; _kind text; n int := 0; h text;
begin
  select * into b from public.bookings where id = _booking;
  if b.sales_status <> 'approved' or b.reservation_status = 'cancelled' then return 0; end if;
  select greatest(b.total_sell - b.prepaid_amount - b.credit_amount - coalesce(sum(amount) filter (where status = 'verified'),0), 0)
    into due from public.payments where booking_id = _booking;
  if due <= 0 then return 0; end if;   -- fully paid or covered by approved credit
  days := b.check_in - public._today();
  if days < 0 or days > 2 then return 0; end if;
  if days = 2 then _kind := 'two_days';
  elsif days = 1 and exists (select 1 from public.payment_reminders where booking_id = _booking and kind = 'two_days' and check_in = b.check_in)
    then _kind := 'one_day';
  elsif days = 1 then
    -- approved too late for the 2-day reminder: immediate follow-up, then still the 1-day one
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

-- ───────────────────────── Permissions on functions
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.has_role, public.has_any_role, public.is_staff, public.list_receiving_accounts, public.booking_money,
  public.set_user_roles, public.set_user_active, public.save_hotel, public.save_rate, public.submit_rate, public.approve_rate,
  public.archive_rate, public.return_rate_to_draft, public.find_rates, public.create_price_request,
  public.update_price_request_status, public.respond_price_request, public.save_client, public.save_booking,
  public.submit_booking, public.decide_price_exception, public.approve_credit_override, public.booking_credit_check,
  public.finance_review, public.record_payment, public.verify_payment, public.reservation_action,
  public.confirm_reservation, public.cancel_booking, public.save_bank_account, public.client_deposit,
  public.bank_transfer, public.pay_supplier
to authenticated;
