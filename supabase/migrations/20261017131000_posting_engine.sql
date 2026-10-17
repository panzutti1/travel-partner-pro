-- Automatic double-entry postings. Every business event already writes to a sub-ledger
-- (bank, client, hotel); triggers on those ledgers post the matching journal entry.
-- Each posting has an idempotency key, so the same event can never post twice.

create or replace function internal.acct(_key text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare a uuid;
begin
  select id into a from public.gl_accounts where system_key = _key;
  if a is null then raise exception 'Chart of accounts is missing the % account', _key; end if;
  return a;
end $$;

-- Every bank account gets its own ledger account (11xx)
create or replace function internal.bank_acct(_bank uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a uuid; b public.bank_accounts; n int;
begin
  select * into b from public.bank_accounts where id = _bank;
  if b.gl_account_id is not null then return b.gl_account_id; end if;
  select count(*) + 1 into n from public.gl_accounts where code like '11%';
  insert into public.gl_accounts (code, name, account_type, system_key)
  values ('11' || lpad(n::text, 2, '0'), b.bank_name || ' – ' || b.account_name, 'asset', 'bank:' || b.id)
  returning id into a;
  update public.bank_accounts set gl_account_id = a where id = _bank;
  return a;
end $$;

-- Post a balanced entry. _lines: [{account, debit, credit, memo, client_id, hotel_id}], zero lines skipped.
create or replace function internal.post(_key text, _date date, _desc text, _source text, _source_id uuid, _booking uuid, _lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; l jsonb;
begin
  select id into e from public.journal_entries where idempotency_key = _key;
  if e is not null then return e; end if;
  insert into public.journal_entries (ref, idempotency_key, entry_date, description, source, source_id, booking_id, status, created_by)
  values ('JE-' || nextval('public.journal_ref_seq'), _key, _date, coalesce(_desc,''), _source, _source_id, _booking, 'draft', auth.uid())
  returning id into e;
  for l in select * from jsonb_array_elements(_lines) loop
    if coalesce((l->>'debit')::numeric, 0) > 0 or coalesce((l->>'credit')::numeric, 0) > 0 then
      insert into public.journal_lines (entry_id, account_id, debit, credit, memo, client_id, hotel_id)
      values (e, (l->>'account')::uuid, round(coalesce((l->>'debit')::numeric,0), 2), round(coalesce((l->>'credit')::numeric,0), 2),
        coalesce(l->>'memo',''), nullif(l->>'client_id','')::uuid, nullif(l->>'hotel_id','')::uuid);
    end if;
  end loop;
  update public.journal_entries set status = 'posted', posted_by = auth.uid(), posted_at = now() where id = e;
  return e;
end $$;

create or replace function internal.line(_acct uuid, _debit numeric, _credit numeric, _memo text default '', _client uuid default null, _hotel uuid default null)
returns jsonb language sql immutable as $$
  select jsonb_build_object('account', _acct, 'debit', coalesce(_debit,0), 'credit', coalesce(_credit,0), 'memo', coalesce(_memo,''),
    'client_id', _client, 'hotel_id', _hotel);
$$;

-- Revenue recognition: unearned → revenue, deferred cost → cost of stays
create or replace function internal.recognize(_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = _booking for update;
  if b.revenue_recognized_at is not null or b.sales_status <> 'approved' or b.reservation_status <> 'confirmed' then return; end if;
  perform internal.post('gl:recognize:' || b.id, greatest(public._today(), b.check_in), 'Revenue recognised · ' || b.ref, 'recognition', b.id, b.id,
    jsonb_build_array(
      internal.line(internal.acct('unearned'), b.total_sell, 0, b.ref, b.client_id),
      internal.line(internal.acct('revenue'), 0, b.total_sell, b.ref, b.client_id),
      internal.line(internal.acct('cogs'), b.total_cost, 0, b.ref, null, b.hotel_id),
      internal.line(internal.acct('deferred_cost'), 0, b.total_cost, b.ref, null, b.hotel_id)));
  update public.bookings set revenue_recognized_at = now() where id = _booking;
end $$;

-- ───────────────────────── Bank accounts: ledger account + opening balance
create or replace function internal.on_bank_account() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid; diff numeric;
begin
  a := internal.bank_acct(new.id);
  diff := new.opening_balance - case when tg_op = 'UPDATE' then old.opening_balance else 0 end;
  if diff <> 0 then
    perform internal.post('gl:opening:' || new.id || ':' || extract(epoch from clock_timestamp())::text, new.opening_date,
      'Opening balance · ' || new.bank_name, 'opening', new.id, null,
      jsonb_build_array(
        internal.line(a, greatest(diff,0), greatest(-diff,0), 'Opening balance'),
        internal.line(internal.acct('opening_equity'), greatest(-diff,0), greatest(diff,0), 'Opening balance')));
  end if;
  return null;
end $$;
create trigger bank_accounts_gl after insert or update of opening_balance on public.bank_accounts
  for each row execute function internal.on_bank_account();

-- ───────────────────────── Bank movements
create or replace function internal.on_bank_txn() returns trigger
language plpgsql security definer set search_path = public as $$
declare bank uuid := internal.bank_acct(new.bank_account_id); lines jsonb; src text := new.txn_type::text; d text;
begin
  d := coalesce(nullif(new.description,''), replace(src,'_',' ')) || ' · ' || new.ref;
  if new.txn_type = 'customer_collection' then
    lines := jsonb_build_array(internal.line(bank, new.amount, 0, new.ref), internal.line(internal.acct('ar'), 0, new.amount, new.ref, new.client_id));
  elsif new.txn_type = 'client_deposit' then
    lines := jsonb_build_array(internal.line(bank, new.amount, 0, new.ref), internal.line(internal.acct('customer_deposits'), 0, new.amount, new.ref, new.client_id));
  elsif new.txn_type = 'supplier_payment' then
    lines := jsonb_build_array(internal.line(internal.acct('ap'), new.amount, 0, new.ref, null, new.hotel_id), internal.line(bank, 0, new.amount, new.ref));
  elsif new.txn_type = 'internal_transfer' and new.direction = 'out' then
    lines := jsonb_build_array(internal.line(internal.acct('cash_in_transit'), new.amount, 0, new.ref), internal.line(bank, 0, new.amount, new.ref));
  elsif new.txn_type = 'internal_transfer' and new.direction = 'in' then
    lines := jsonb_build_array(internal.line(bank, new.amount, 0, new.ref), internal.line(internal.acct('cash_in_transit'), 0, new.amount, new.ref));
  elsif new.txn_type = 'bank_fee' then
    lines := jsonb_build_array(internal.line(internal.acct('bank_fees'), new.amount, 0, new.ref), internal.line(bank, 0, new.amount, new.ref));
  else
    return null; -- expense payments and refunds post their own entries
  end if;
  perform internal.post('gl:bank:' || new.id, new.txn_date, d, src, new.id, new.booking_id, lines);
  return null;
end $$;
create trigger bank_transactions_gl after insert on public.bank_transactions
  for each row execute function internal.on_bank_txn();

-- ───────────────────────── Client ledger: booking charges and cancellations
create or replace function internal.on_client_ledger() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; amt numeric := abs(new.amount); penalty numeric;
begin
  if new.booking_id is null then return null; end if;
  select * into b from public.bookings where id = new.booking_id;
  if new.entry_type = 'booking_charge' then
    perform internal.post('gl:charge:' || b.id, new.entry_date, 'Booking approved · ' || b.ref, 'booking', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct('ar'), b.total_sell, 0, b.ref, b.client_id),
        internal.line(internal.acct('unearned'), 0, b.total_sell, b.ref, b.client_id),
        -- part paid from the client's prepaid balance
        internal.line(internal.acct('customer_deposits'), b.prepaid_amount, 0, b.ref || ' prepaid', b.client_id),
        internal.line(internal.acct('ar'), 0, b.prepaid_amount, b.ref || ' prepaid', b.client_id)));
  elsif new.entry_type = 'reversal' then
    penalty := b.total_sell - amt;
    perform internal.post('gl:cancel-client:' || b.id, new.entry_date, 'Booking cancelled · ' || b.ref, 'cancellation', b.id, b.id,
      jsonb_build_array(
        internal.line(internal.acct(case when b.revenue_recognized_at is null then 'unearned' else 'revenue' end), b.total_sell, 0, b.ref, b.client_id),
        internal.line(internal.acct('ar'), 0, amt, b.ref, b.client_id),
        internal.line(internal.acct('cancellation_income'), 0, penalty, b.ref || ' penalty', b.client_id)));
  end if;
  return null;
end $$;
create trigger client_ledger_gl after insert on public.client_ledger
  for each row execute function internal.on_client_ledger();

-- ───────────────────────── Hotel ledger: liabilities and cancellations
create or replace function internal.on_hotel_ledger() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings; amt numeric := abs(new.amount); policy text;
begin
  if new.booking_id is null then return null; end if;
  select * into b from public.bookings where id = new.booking_id;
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
        internal.line(internal.acct(case when b.revenue_recognized_at is null then 'deferred_cost' else 'cogs' end), 0, b.total_cost, b.ref, null, b.hotel_id)));
  end if;
  return null;
end $$;
create trigger hotel_ledger_gl after insert on public.hotel_ledger
  for each row execute function internal.on_hotel_ledger();

-- Full penalties insert no reversal row (nothing to reverse), so settle the deferred amounts at commit:
-- a hotel that kept the full cost → cancellation cost; a client charged the full price → cancellation income.
-- Runs at commit, after cancel_booking has written any partial reversals.
create or replace function internal.on_booking_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sales_status <> 'cancelled' or old.sales_status = 'cancelled' or new.revenue_recognized_at is not null then
    return null;
  end if;
  if exists (select 1 from public.hotel_ledger where idempotency_key = 'liability:' || new.id)
     and not exists (select 1 from public.hotel_ledger where idempotency_key = 'cancel:' || new.id) then
    perform internal.post('gl:cancel-hotel:' || new.id, public._today(), 'Hotel kept full cost · ' || new.ref, 'cancellation', new.id, new.id,
      jsonb_build_array(
        internal.line(internal.acct('cancellation_cost'), new.total_cost, 0, new.ref, null, new.hotel_id),
        internal.line(internal.acct('deferred_cost'), 0, new.total_cost, new.ref, null, new.hotel_id)));
  end if;
  if exists (select 1 from public.client_ledger where idempotency_key = 'charge:' || new.id)
     and not exists (select 1 from public.client_ledger where idempotency_key = 'cancel:' || new.id) then
    perform internal.post('gl:cancel-client:' || new.id, public._today(), 'Client charged full penalty · ' || new.ref, 'cancellation', new.id, new.id,
      jsonb_build_array(
        internal.line(internal.acct('unearned'), new.total_sell, 0, new.ref, new.client_id),
        internal.line(internal.acct('cancellation_income'), 0, new.total_sell, new.ref, new.client_id)));
  end if;
  return null;
end $$;
create constraint trigger bookings_cancel_gl after update of sales_status on public.bookings
  deferrable initially deferred for each row execute function internal.on_booking_cancelled();
