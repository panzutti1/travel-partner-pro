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

create or replace function public.set_user_active(_user uuid, _active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner']::public.app_role[]);
  if _user = auth.uid() then raise exception 'You cannot deactivate yourself'; end if;
  update public.profiles set is_active = _active where id = _user;
  perform public._audit(case when _active then 'user_activated' else 'user_deactivated' end, 'profile', _user);
end $$;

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

create or replace function public.find_rates(_hotel uuid, _check_in date, _check_out date)
returns setof public.hotel_rates language sql stable security definer set search_path = public as $$
  select * from public.hotel_rates
  where public.is_staff() and hotel_id = _hotel and status = 'active'
    and valid_from <= _check_in and valid_to >= _check_out - 1
    and _check_in >= public._today()
  order by room_type, meal_plan, occupancy, priority desc;
$$;
