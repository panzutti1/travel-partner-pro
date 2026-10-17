-- Phase 2 (continued): customer documents, booking date changes, supplier invoices.

-- ───────────────────────── Customer documents (invoice / credit note), numbered automatically
create sequence public.invoice_seq start 1;
create sequence public.credit_note_seq start 1;
create type public.document_kind as enum ('invoice','credit_note');

create table public.customer_documents (
  id uuid primary key default gen_random_uuid(),
  kind public.document_kind not null,
  number text not null unique,
  client_id uuid not null references public.clients(id),
  booking_id uuid references public.bookings(id),
  ledger_entry_id bigint unique references public.client_ledger(id),
  issue_date date not null,
  due_date date,
  amount numeric(14,2) not null check (amount > 0),
  currency char(3) not null default 'EGP',
  description text not null default '',
  created_at timestamptz not null default now()
);
create index on public.customer_documents (booking_id);
create index on public.customer_documents (client_id, issue_date);
alter table public.customer_documents enable row level security;
create policy "documents read" on public.customer_documents for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant','sales_manager']::public.app_role[])
  or exists (select 1 from public.bookings b where b.id = booking_id));

-- Every booking charge, cancellation or price change on a client account produces its document
create or replace function internal.on_client_ledger_document() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; c public.clients; k public.document_kind; num text; d text;
begin
  if new.booking_id is null or new.entry_type not in ('booking_charge','reversal','adjustment') then return null; end if;
  select * into b from public.bookings where id = new.booking_id;
  select * into c from public.clients where id = b.client_id;
  k := case when new.amount > 0 then 'invoice' else 'credit_note' end;
  if k = 'invoice' then
    num := 'INV-' || to_char(new.entry_date, 'YYYY') || '-' || lpad(nextval('public.invoice_seq')::text, 5, '0');
  else
    num := 'CN-' || to_char(new.entry_date, 'YYYY') || '-' || lpad(nextval('public.credit_note_seq')::text, 5, '0');
  end if;
  d := case new.entry_type
    when 'booking_charge' then 'Hotel booking ' || b.ref
    when 'reversal' then 'Cancellation of booking ' || b.ref
    else 'Change to booking ' || b.ref end;
  insert into public.customer_documents (kind, number, client_id, booking_id, ledger_entry_id, issue_date, due_date, amount, currency, description)
  values (k, num, b.client_id, b.id, new.id, new.entry_date,
    case when k = 'invoice' then coalesce(b.payment_due_date, new.entry_date + c.payment_terms_days) end,
    abs(new.amount), b.currency, d);
  return null;
end $$;
create trigger client_ledger_document after insert on public.client_ledger
  for each row execute function internal.on_client_ledger_document();

-- ───────────────────────── Ledger engine: adjustments (price changes, supplier invoice differences)
create or replace function internal.on_client_ledger() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; amt numeric := abs(new.amount); penalty numeric; rev text;
begin
  if new.booking_id is null then return null; end if;
  select * into b from public.bookings where id = new.booking_id;
  rev := case when b.revenue_recognized_at is null then 'unearned' else 'revenue' end;
  if new.entry_type = 'booking_charge' then
    perform internal.post('gl:charge:' || b.id, new.entry_date, 'Booking approved · ' || b.ref, 'booking', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct('ar'), b.total_sell, 0, b.ref, b.client_id),
        internal.line(internal.acct('unearned'), 0, b.total_sell, b.ref, b.client_id),
        internal.line(internal.acct('customer_deposits'), b.prepaid_amount, 0, b.ref || ' prepaid', b.client_id),
        internal.line(internal.acct('ar'), 0, b.prepaid_amount, b.ref || ' prepaid', b.client_id)));
  elsif new.entry_type = 'reversal' then
    penalty := b.total_sell - amt;
    perform internal.post('gl:cancel-client:' || b.id, new.entry_date, 'Booking cancelled · ' || b.ref, 'cancellation', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct(rev), b.total_sell, 0, b.ref, b.client_id),
        internal.line(internal.acct('ar'), 0, amt, b.ref, b.client_id),
        internal.line(internal.acct('cancellation_income'), 0, penalty, b.ref || ' penalty', b.client_id)));
  elsif new.entry_type = 'adjustment' then
    perform internal.post('gl:client-adj:' || new.id, new.entry_date, 'Booking changed · ' || b.ref, 'booking', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct('ar'), greatest(new.amount,0), greatest(-new.amount,0), b.ref, b.client_id),
        internal.line(internal.acct(rev), greatest(-new.amount,0), greatest(new.amount,0), b.ref, b.client_id)));
  end if;
  return null;
end $$;

create or replace function internal.on_hotel_ledger() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; amt numeric := abs(new.amount); policy text; cost text;
begin
  if new.booking_id is null then return null; end if;  -- booking-less adjustments post their own entry
  select * into b from public.bookings where id = new.booking_id;
  cost := case when b.revenue_recognized_at is null then 'deferred_cost' else 'cogs' end;
  if new.entry_type = 'booking_liability' then
    perform internal.post('gl:liability:' || b.id, new.entry_date, 'Hotel confirmed · ' || b.ref, 'booking', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct('deferred_cost'), b.total_cost, 0, b.ref, null, b.hotel_id),
        internal.line(internal.acct('ap'), 0, b.total_cost, b.ref, null, b.hotel_id)));
    select revenue_recognition into policy from public.company_settings where id = 1;
    if coalesce(policy, 'on_confirmation') = 'on_confirmation' then perform internal.recognize(b.id); end if;
  elsif new.entry_type = 'reversal' then
    perform internal.post('gl:cancel-hotel:' || b.id, new.entry_date, 'Hotel booking cancelled · ' || b.ref, 'cancellation', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct('ap'), amt, 0, b.ref, null, b.hotel_id),
        internal.line(internal.acct('cancellation_cost'), b.total_cost - amt, 0, b.ref || ' hotel penalty', null, b.hotel_id),
        internal.line(internal.acct(cost), 0, b.total_cost, b.ref, null, b.hotel_id)));
  elsif new.entry_type = 'adjustment' then
    perform internal.post('gl:hotel-adj:' || new.id, new.entry_date, 'Hotel cost changed · ' || b.ref, 'booking', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct(cost), greatest(new.amount,0), greatest(-new.amount,0), b.ref, null, b.hotel_id),
        internal.line(internal.acct('ap'), greatest(-new.amount,0), greatest(new.amount,0), b.ref, null, b.hotel_id)));
  end if;
  return null;
end $$;

-- ───────────────────────── Booking date changes: sales requests, finance approves
create type public.change_status as enum ('pending','approved','rejected');

create table public.booking_change_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  requested_by uuid not null references public.profiles(id),
  reason text not null,
  old_check_in date not null,
  old_check_out date not null,
  old_rate_id uuid not null references public.hotel_rates(id),
  old_total_sell numeric(14,2) not null,
  old_total_cost numeric(14,2) not null,
  new_check_in date not null,
  new_check_out date not null,
  new_rate_id uuid not null references public.hotel_rates(id),
  new_unit_sell_price numeric(14,2) not null,
  new_units int not null,
  new_total_sell numeric(14,2) not null,
  new_total_cost numeric(14,2) not null,
  status public.change_status not null default 'pending',
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  check (new_check_out > new_check_in)
);
create unique index booking_change_one_pending on public.booking_change_requests (booking_id) where status = 'pending';
alter table public.booking_change_requests enable row level security;
create policy "change requests read" on public.booking_change_requests for select to authenticated using (
  exists (select 1 from public.bookings b where b.id = booking_id));

create or replace function public.request_date_change(_booking uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bookings; r public.hotel_rates; _in date := (p->>'check_in')::date; _out date := (p->>'check_out')::date;
  _units int; _sell numeric; _tsell numeric; _tcost numeric; _id uuid;
begin
  perform public._require(array['owner','sales_manager','sales_employee']::public.app_role[]);
  select * into b from public.bookings where id = _booking for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.sales_employee_id <> auth.uid() and not public.has_any_role(array['owner','sales_manager']::public.app_role[]) then
    raise exception 'You do not have permission for this action' using errcode = '42501';
  end if;
  if b.sales_status <> 'approved' then
    raise exception 'Only finance-approved bookings need a change request. Edit drafts and returned bookings directly.';
  end if;
  if coalesce(trim(p->>'reason'),'') = '' then raise exception 'Give the reason for the change'; end if;
  if _in is null or _out is null or _out <= _in then raise exception 'Check-out must be after check-in'; end if;
  if _in < public._today() then raise exception 'Check-in cannot be in the past'; end if;
  select * into r from public.hotel_rates where id = coalesce(nullif(p->>'rate_id','')::uuid, b.rate_id);
  if r.hotel_id <> b.hotel_id then raise exception 'The new rate must be for the same hotel'; end if;
  if r.status <> 'active' or r.valid_from > _in or r.valid_to < _out - 1 then
    raise exception 'No active rate covers the new dates. Request a special price for them first.';
  end if;
  _units := public._units(r.pricing_unit, b.rooms, b.adults, b.children, _out - _in);
  _sell := coalesce(nullif(p->>'unit_sell_price','')::numeric, b.unit_sell_price);
  _tsell := _sell * _units - b.discount;
  _tcost := (r.supplier_cost + r.extra_charges) * _units;
  if _tsell < r.min_sell_price * _units then
    raise exception 'The new price is below the minimum of % per unit for these dates', r.min_sell_price;
  end if;
  if _tsell < b.prepaid_amount + b.credit_amount then
    raise exception 'The new total is less than the prepaid and credit portions on this booking';
  end if;
  insert into public.booking_change_requests (booking_id, requested_by, reason, old_check_in, old_check_out, old_rate_id,
    old_total_sell, old_total_cost, new_check_in, new_check_out, new_rate_id, new_unit_sell_price, new_units, new_total_sell, new_total_cost)
  values (b.id, auth.uid(), trim(p->>'reason'), b.check_in, b.check_out, b.rate_id, b.total_sell, b.total_cost,
    _in, _out, r.id, _sell, _units, _tsell, _tcost)
  returning id into _id;
  perform public._event(b.id, 'date_change_requested', trim(p->>'reason'),
    jsonb_build_object('check_in', _in, 'check_out', _out, 'total_sell', _tsell));
  perform public._notify_roles(array['finance_manager','finance_employee']::public.app_role[], 'date_change',
    'Date change to approve: ' || b.ref, b.check_in || ' → ' || _in || ' · new total ' || _tsell, '/bookings/' || b.id, 'chg:' || _id);
  perform public._audit('date_change_requested', 'booking', b.id, p);
  return _id;
exception when unique_violation then
  raise exception 'This booking already has a change waiting for finance';
end $$;

create or replace function public.decide_date_change(_request uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare q public.booking_change_requests; b public.bookings; r public.hotel_rates; h public.hotels; d_sell numeric; d_cost numeric; was_confirmed boolean;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  select * into q from public.booking_change_requests where id = _request for update;
  if q.status <> 'pending' then raise exception 'This change has already been decided'; end if;
  select * into b from public.bookings where id = q.booking_id for update;
  if not _approve then
    if coalesce(trim(_note),'') = '' then raise exception 'Please give a reason'; end if;
    update public.booking_change_requests set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = _note where id = q.id;
    perform public._event(b.id, 'date_change_rejected', _note);
    perform public._notify(q.requested_by, 'date_change', 'Date change rejected: ' || b.ref, _note, '/bookings/' || b.id, null);
    perform public._audit('date_change_rejected', 'booking', b.id, jsonb_build_object('request', q.id, 'note', _note));
    return;
  end if;
  if b.sales_status <> 'approved' or b.check_in <> q.old_check_in or b.check_out <> q.old_check_out or b.total_sell <> q.old_total_sell then
    raise exception 'The booking changed after this request was made. Ask sales to request the change again.';
  end if;
  select * into r from public.hotel_rates where id = q.new_rate_id;
  select * into h from public.hotels where id = b.hotel_id;
  d_sell := q.new_total_sell - b.total_sell;
  d_cost := q.new_total_cost - b.total_cost;
  was_confirmed := b.reservation_status = 'confirmed';
  update public.bookings set check_in = q.new_check_in, check_out = q.new_check_out, rate_id = r.id, room_type = r.room_type,
    meal_plan = r.meal_plan, pricing_unit = r.pricing_unit, units = q.new_units, unit_cost = r.supplier_cost, unit_extra = r.extra_charges,
    unit_min_price = r.min_sell_price, unit_sell_price = q.new_unit_sell_price, total_sell = q.new_total_sell, total_cost = q.new_total_cost,
    reservation_status = case when reservation_status in ('cancelled') then reservation_status else 'awaiting_reservation' end,
    updated_at = now()
  where id = b.id;
  if d_sell <> 0 then
    insert into public.client_ledger (idempotency_key, client_id, entry_type, amount, booking_id, description, created_by)
    values ('change:' || q.id || ':client', b.client_id, 'adjustment', d_sell, b.id, 'Date change ' || b.ref, auth.uid());
  end if;
  if d_cost <> 0 and exists (select 1 from public.hotel_ledger where idempotency_key = 'liability:' || b.id) then
    insert into public.hotel_ledger (idempotency_key, hotel_id, entry_type, amount, due_date, booking_id, description, created_by)
    values ('change:' || q.id || ':hotel', b.hotel_id, 'adjustment', d_cost, q.new_check_in + h.payment_terms_days, b.id,
      'Date change ' || b.ref, auth.uid());
  end if;
  update public.booking_change_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = _note where id = q.id;
  perform public._refresh_payment_status(b.id);
  perform public._reminders_for(b.id);
  perform public._event(b.id, 'date_change_approved', coalesce(_note,''),
    jsonb_build_object('from', q.old_check_in, 'to', q.new_check_in, 'difference', d_sell));
  perform public._notify(q.requested_by, 'date_change', 'Date change approved: ' || b.ref,
    'New dates ' || q.new_check_in || ' to ' || q.new_check_out, '/bookings/' || b.id, null);
  perform public._notify_roles(array['reservation_manager','reservation_employee']::public.app_role[], 'reservation',
    case when was_confirmed then 'Reconfirm with the hotel: ' else 'New dates for ' end || b.ref,
    h.name || ' · ' || q.new_check_in || ' to ' || q.new_check_out ||
      case when was_confirmed then ' · previous confirmation ' || coalesce(b.hotel_confirmation_ref,'') else '' end,
    '/bookings/' || b.id, 'chg-res:' || q.id);
  perform public._audit('date_change_approved', 'booking', b.id, jsonb_build_object('request', q.id, 'difference', d_sell));
end $$;

-- Reconfirming after a date change must not create a second liability; the original plus the adjustment already cover it.
-- confirm_reservation already inserts the liability with ON CONFLICT DO NOTHING, so nothing else is needed.

-- ───────────────────────── Supplier (hotel) invoices
create type public.supplier_invoice_status as enum ('matched','variance','variance_accepted','disputed');

create table public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id),
  invoice_no text not null,
  invoice_date date not null,
  due_date date,
  amount numeric(14,2) not null check (amount > 0),
  currency char(3) not null default 'EGP',
  expected_amount numeric(14,2) not null,
  variance numeric(14,2) generated always as (amount - expected_amount) stored,
  status public.supplier_invoice_status not null,
  attachment_path text,
  notes text not null default '',
  recorded_by uuid references public.profiles(id),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  unique (hotel_id, invoice_no)
);
create table public.supplier_invoice_bookings (
  invoice_id uuid not null references public.supplier_invoices(id),
  booking_id uuid not null unique references public.bookings(id),   -- a booking is billed once
  owed numeric(14,2) not null,
  primary key (invoice_id, booking_id)
);
alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_bookings enable row level security;
create policy "supplier invoices read" on public.supplier_invoices for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant','reservation_manager']::public.app_role[]));
create policy "supplier invoice bookings read" on public.supplier_invoice_bookings for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant','reservation_manager']::public.app_role[]));

-- Record a hotel's invoice against the confirmed bookings it covers; compare with what we booked
create or replace function public.record_supplier_invoice(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; h public.hotels; ids uuid[]; bid uuid; owed numeric; expected numeric := 0; amt numeric := (p->>'amount')::numeric; st public.supplier_invoice_status;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  select * into h from public.hotels where id = (p->>'hotel_id')::uuid;
  if h.id is null then raise exception 'Choose the hotel'; end if;
  if coalesce(trim(p->>'invoice_no'),'') = '' then raise exception 'Enter the hotel''s invoice number'; end if;
  if amt is null or amt <= 0 then raise exception 'Enter the invoice amount'; end if;
  select array_agg(x::uuid) into ids from jsonb_array_elements_text(coalesce(p->'booking_ids','[]'::jsonb)) x;
  if ids is null or array_length(ids,1) = 0 then raise exception 'Choose the bookings this invoice covers'; end if;
  insert into public.supplier_invoices (hotel_id, invoice_no, invoice_date, due_date, amount, currency, expected_amount, status,
    attachment_path, notes, recorded_by)
  values (h.id, trim(p->>'invoice_no'), coalesce(nullif(p->>'invoice_date','')::date, public._today()), nullif(p->>'due_date','')::date,
    amt, h.currency, 0, 'matched', nullif(p->>'attachment_path',''), coalesce(p->>'notes',''), auth.uid())
  returning id into _id;
  foreach bid in array ids loop
    if not exists (select 1 from public.bookings where id = bid and hotel_id = h.id) then
      raise exception 'A selected booking is not with this hotel';
    end if;
    select coalesce(sum(amount),0) into owed from public.hotel_ledger
      where booking_id = bid and entry_type in ('booking_liability','adjustment','reversal');
    if not exists (select 1 from public.hotel_ledger where booking_id = bid and entry_type = 'booking_liability') then
      raise exception 'A selected booking has not been confirmed with the hotel yet';
    end if;
    insert into public.supplier_invoice_bookings (invoice_id, booking_id, owed) values (_id, bid, owed);
    expected := expected + owed;
  end loop;
  st := case when abs(amt - expected) < 0.01 then 'matched' else 'variance' end;
  update public.supplier_invoices set expected_amount = expected, status = st where id = _id;
  if st = 'variance' then
    perform public._notify_roles(array['finance_manager','owner']::public.app_role[], 'supplier_invoice',
      'Hotel invoice differs from bookings: ' || h.name, 'Invoice ' || trim(p->>'invoice_no') || ' · ' || amt || ' vs expected ' || expected,
      '/supplier-invoices', 'sinv:' || _id);
  end if;
  perform public._audit('supplier_invoice_recorded', 'supplier_invoice', _id, p);
  return _id;
exception when unique_violation then
  raise exception 'This invoice number is already recorded for this hotel, or a booking is already on another invoice';
end $$;

-- Accept the difference (it becomes part of our cost and of what we owe) or dispute it
create or replace function public.decide_supplier_variance(_id uuid, _accept boolean, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare i public.supplier_invoices; h public.hotels;
begin
  perform public._require(array['owner','finance_manager']::public.app_role[]);
  select * into i from public.supplier_invoices where id = _id for update;
  if i.status not in ('variance','disputed') then raise exception 'This invoice has no open difference'; end if;
  if coalesce(trim(_note),'') = '' then raise exception 'Please add a note'; end if;
  select * into h from public.hotels where id = i.hotel_id;
  if _accept then
    insert into public.hotel_ledger (idempotency_key, hotel_id, entry_type, amount, due_date, description, created_by)
    values ('sinv:' || i.id, i.hotel_id, 'adjustment', i.variance, i.due_date, 'Invoice ' || i.invoice_no || ' difference', auth.uid());
    perform internal.post('gl:sinv:' || i.id, public._today(), 'Hotel invoice difference · ' || h.name || ' ' || i.invoice_no,
      'supplier_invoice', i.id, null,
      jsonb_build_array(
        internal.line(internal.acct('cogs'), greatest(i.variance,0), greatest(-i.variance,0), i.invoice_no, null, i.hotel_id),
        internal.line(internal.acct('ap'), greatest(-i.variance,0), greatest(i.variance,0), i.invoice_no, null, i.hotel_id)));
    update public.supplier_invoices set status = 'variance_accepted', decided_by = auth.uid(), decided_at = now(), decision_note = _note where id = _id;
  else
    update public.supplier_invoices set status = 'disputed', decided_by = auth.uid(), decided_at = now(), decision_note = _note where id = _id;
  end if;
  perform public._audit(case when _accept then 'supplier_variance_accepted' else 'supplier_invoice_disputed' end, 'supplier_invoice', _id,
    jsonb_build_object('note', _note, 'variance', i.variance));
end $$;

grant execute on function public.request_date_change, public.decide_date_change, public.record_supplier_invoice,
  public.decide_supplier_variance to authenticated;
