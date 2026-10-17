-- Phase 2 business functions: settings, expenses, refunds, manual journals, reconciliation, reports.

-- ───────────────────────── Settings (owner)
create or replace function public.save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner']::public.app_role[]);
  if coalesce(trim(p->>'company_name'),'') = '' then raise exception 'Company name is required'; end if;
  update public.company_settings set
    company_name = trim(p->>'company_name'), legal_name = coalesce(p->>'legal_name',''), tax_id = coalesce(p->>'tax_id',''),
    commercial_registration = coalesce(p->>'commercial_registration',''), address = coalesce(p->>'address',''),
    phone = coalesce(p->>'phone',''), email = coalesce(p->>'email',''), website = coalesce(p->>'website',''),
    logo_url = nullif(p->>'logo_url',''), base_currency = coalesce(nullif(p->>'base_currency',''),'EGP'),
    revenue_recognition = coalesce(nullif(p->>'revenue_recognition',''),'on_confirmation'),
    immediate_followup = coalesce((p->>'immediate_followup')::boolean, true),
    invoice_footer = coalesce(p->>'invoice_footer',''), updated_at = now(), updated_by = auth.uid()
  where id = 1;
  perform public._audit('settings_changed', 'settings', null, p);
end $$;

-- ───────────────────────── Chart of accounts (accountants add accounts; system accounts can be renamed only)
create or replace function public.save_gl_account(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid := nullif(p->>'id','')::uuid;
begin
  perform public._require(array['owner','finance_manager','accountant']::public.app_role[]);
  if _id is null then
    insert into public.gl_accounts (code, name, account_type, is_expense_category)
    values (trim(p->>'code'), trim(p->>'name'), (p->>'account_type')::public.account_type,
      coalesce((p->>'is_expense_category')::boolean, (p->>'account_type') = 'expense'))
    returning id into _id;
    perform public._audit('gl_account_created', 'gl_account', _id, p);
  else
    update public.gl_accounts set name = trim(p->>'name'), is_active = coalesce((p->>'is_active')::boolean, true),
      is_expense_category = coalesce((p->>'is_expense_category')::boolean, is_expense_category)
    where id = _id;
    perform public._audit('gl_account_updated', 'gl_account', _id, p);
  end if;
  return _id;
end $$;

-- ───────────────────────── Expenses
create or replace function public.submit_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; _key text := p->>'idempotency_key'; a public.gl_accounts;
begin
  if not public.is_staff() then raise exception 'You do not have permission for this action' using errcode = '42501'; end if;
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select id into _id from public.expenses where idempotency_key = _key;
  if _id is not null then return _id; end if;
  select * into a from public.gl_accounts where id = (p->>'account_id')::uuid;
  if a.id is null or not a.is_expense_category or not a.is_active then raise exception 'Choose an expense category'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Enter a positive amount'; end if;
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the expense'; end if;
  insert into public.expenses (ref, idempotency_key, account_id, expense_date, amount, currency, supplier_name, description, receipt_path, submitted_by)
  values ('EXP-' || nextval('public.expense_ref_seq'), _key, a.id, coalesce(nullif(p->>'expense_date','')::date, public._today()),
    (p->>'amount')::numeric, coalesce(nullif(p->>'currency',''),'EGP'), coalesce(p->>'supplier_name',''), trim(p->>'description'),
    nullif(p->>'receipt_path',''), auth.uid())
  returning id into _id;
  perform public._notify_roles(array['finance_manager','owner']::public.app_role[], 'expense', 'Expense to approve',
    a.name || ' · ' || (p->>'amount') || ' · ' || trim(p->>'description'), '/expenses', 'exp:' || _id);
  perform public._audit('expense_submitted', 'expense', _id, p);
  return _id;
end $$;

-- Approval recognises the expense (accrual): Dr expense / Cr other payables
create or replace function public.decide_expense(_id uuid, _approve boolean, _reason text) returns void
language plpgsql security definer set search_path = public as $$
declare x public.expenses;
begin
  perform public._require(array['owner','finance_manager']::public.app_role[]);
  select * into x from public.expenses where id = _id for update;
  if x.status <> 'submitted' then raise exception 'This expense is not waiting for approval'; end if;
  if x.submitted_by = auth.uid() and not public.has_role('owner') then raise exception 'You cannot approve your own expense'; end if;
  if _approve then
    update public.expenses set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = _id;
    perform internal.post('gl:expense:' || x.id, x.expense_date, 'Expense ' || x.ref || ' · ' || x.description, 'expense', x.id, null,
      jsonb_build_array(internal.line(x.account_id, x.amount, 0, x.supplier_name), internal.line(internal.acct('ap_other'), 0, x.amount, x.supplier_name)));
  else
    if coalesce(trim(_reason),'') = '' then raise exception 'Please give a reason'; end if;
    update public.expenses set status = 'rejected', approved_by = auth.uid(), approved_at = now(), rejection_reason = _reason where id = _id;
  end if;
  if x.submitted_by is not null then
    perform public._notify(x.submitted_by, 'expense', 'Expense ' || x.ref || case when _approve then ' approved' else ' rejected' end,
      coalesce(_reason,''), '/expenses', null);
  end if;
  perform public._audit(case when _approve then 'expense_approved' else 'expense_rejected' end, 'expense', _id, jsonb_build_object('reason', _reason));
end $$;

create or replace function public.pay_expense(_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare x public.expenses; _txn uuid; _d date := coalesce(nullif(p->>'paid_on','')::date, public._today()); bank uuid;
begin
  perform public._require(array['owner','finance_manager','finance_employee']::public.app_role[]);
  select * into x from public.expenses where id = _id for update;
  if x.status = 'paid' then return; end if;
  if x.status <> 'approved' then raise exception 'Only approved expenses can be paid'; end if;
  bank := (p->>'bank_account_id')::uuid;
  insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date, external_ref, description, created_by)
  values ('BT-' || nextval('public.bank_txn_ref_seq'), 'expense:' || x.id, bank, 'out', x.amount, 'expense_payment', _d,
    coalesce(p->>'external_ref',''), 'Expense ' || x.ref || ' · ' || x.description, auth.uid())
  returning id into _txn;
  perform internal.post('gl:expense-pay:' || x.id, _d, 'Expense paid ' || x.ref, 'expense', x.id, null,
    jsonb_build_array(internal.line(internal.acct('ap_other'), x.amount, 0, x.ref), internal.line(internal.bank_acct(bank), 0, x.amount, x.ref)));
  update public.expenses set status = 'paid', paid_from = bank, paid_on = _d, paid_by = auth.uid(), bank_txn_id = _txn where id = _id;
  perform public._audit('expense_paid', 'expense', _id, p);
end $$;

-- ───────────────────────── Client refunds (money we hold for the client goes back)
create or replace function public.refund_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _key text := p->>'idempotency_key'; _amt numeric := (p->>'amount')::numeric; c public.clients; bal numeric; dep numeric;
  _txn uuid; bank uuid := (p->>'bank_account_id')::uuid; _d date := coalesce(nullif(p->>'txn_date','')::date, public._today()); from_dep numeric;
begin
  perform public._require(array['owner','finance_manager']::public.app_role[]);
  if coalesce(_key,'') = '' then raise exception 'Missing idempotency key'; end if;
  select id into _txn from public.bank_transactions where idempotency_key = 'refund:' || _key;
  if _txn is not null then return _txn; end if;
  select * into c from public.clients where id = (p->>'client_id')::uuid;
  if c.id is null then raise exception 'Client not found'; end if;
  if _amt is null or _amt <= 0 then raise exception 'Enter a positive amount'; end if;
  if coalesce(trim(p->>'reason'),'') = '' then raise exception 'Please give a reason'; end if;
  perform pg_advisory_xact_lock(hashtext('client:' || c.id));
  select coalesce(sum(amount),0) into bal from public.client_ledger where client_id = c.id;
  if -bal < _amt then raise exception 'The client only has % in credit with us', greatest(-bal, 0); end if;
  insert into public.bank_transactions (ref, idempotency_key, bank_account_id, direction, amount, txn_type, txn_date, client_id, booking_id,
    external_ref, description, created_by)
  values ('BT-' || nextval('public.bank_txn_ref_seq'), 'refund:' || _key, bank, 'out', _amt, 'refund', _d, c.id,
    nullif(p->>'booking_id','')::uuid, coalesce(p->>'external_ref',''), 'Refund to ' || c.name, auth.uid())
  returning id into _txn;
  insert into public.client_ledger (idempotency_key, client_id, entry_type, amount, entry_date, booking_id, bank_txn_id, description, created_by)
  values ('refund:' || _key, c.id, 'refund', _amt, _d, nullif(p->>'booking_id','')::uuid, _txn, 'Refund · ' || trim(p->>'reason'), auth.uid());
  -- refund prepaid deposits first, then any overpayment held in receivables
  select coalesce(sum(credit - debit), 0) into dep from public.journal_lines
    where account_id = internal.acct('customer_deposits') and client_id = c.id;
  from_dep := least(greatest(dep, 0), _amt);
  perform internal.post('gl:refund:' || _txn, _d, 'Refund to ' || c.name, 'refund', _txn, nullif(p->>'booking_id','')::uuid,
    jsonb_build_array(
      internal.line(internal.acct('customer_deposits'), from_dep, 0, trim(p->>'reason'), c.id),
      internal.line(internal.acct('ar'), _amt - from_dep, 0, trim(p->>'reason'), c.id),
      internal.line(internal.bank_acct(bank), 0, _amt, trim(p->>'reason'))));
  perform public._audit('client_refund', 'client', c.id, p);
  return _txn;
end $$;

-- ───────────────────────── Manual journals (accountants)
create or replace function public.save_manual_journal(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; l jsonb; n int := 0;
begin
  perform public._require(array['owner','finance_manager','accountant']::public.app_role[]);
  if coalesce(trim(p->>'description'),'') = '' then raise exception 'Describe the entry'; end if;
  insert into public.journal_entries (ref, idempotency_key, entry_date, description, source, status, created_by)
  values ('JE-' || nextval('public.journal_ref_seq'), 'manual:' || coalesce(nullif(p->>'idempotency_key',''), gen_random_uuid()::text),
    (p->>'entry_date')::date, trim(p->>'description'), 'manual', 'draft', auth.uid())
  on conflict (idempotency_key) do nothing
  returning id into _id;
  if _id is null then  -- retried submission
    select id into _id from public.journal_entries where idempotency_key = 'manual:' || (p->>'idempotency_key');
    return _id;
  end if;
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]'::jsonb)) loop
    if coalesce((l->>'debit')::numeric,0) > 0 or coalesce((l->>'credit')::numeric,0) > 0 then
      insert into public.journal_lines (entry_id, account_id, debit, credit, memo, client_id, hotel_id)
      values (_id, (l->>'account_id')::uuid, coalesce((l->>'debit')::numeric,0), coalesce((l->>'credit')::numeric,0),
        coalesce(l->>'memo',''), nullif(l->>'client_id','')::uuid, nullif(l->>'hotel_id','')::uuid);
      n := n + 1;
    end if;
  end loop;
  if n < 2 then raise exception 'An entry needs at least two lines'; end if;
  if coalesce((p->>'post')::boolean, false) then
    update public.journal_entries set status = 'posted', posted_by = auth.uid(), posted_at = now() where id = _id;
  end if;
  perform public._audit('journal_saved', 'journal_entry', _id, p);
  return _id;
end $$;

create or replace function public.post_journal(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require(array['owner','finance_manager','accountant']::public.app_role[]);
  update public.journal_entries set status = 'posted', posted_by = auth.uid(), posted_at = now()
    where id = _id and status = 'draft' and source = 'manual';
  if not found then raise exception 'Only draft manual entries can be posted'; end if;
  perform public._audit('journal_posted', 'journal_entry', _id);
end $$;

-- Reversal: a new posted entry with debits and credits swapped; the original is kept and marked reversed
create or replace function public.reverse_journal(_id uuid, _date date, _reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare e public.journal_entries; r uuid;
begin
  perform public._require(array['owner','finance_manager','accountant']::public.app_role[]);
  select * into e from public.journal_entries where id = _id for update;
  if e.status <> 'posted' then raise exception 'Only posted entries can be reversed'; end if;
  if e.source <> 'manual' then
    raise exception 'Automatic entries are corrected through the business action (cancel, refund, reject payment), not by reversing the journal';
  end if;
  if coalesce(trim(_reason),'') = '' then raise exception 'Please give a reason'; end if;
  insert into public.journal_entries (ref, idempotency_key, entry_date, description, source, source_id, status, reversal_of, created_by)
  values ('JE-' || nextval('public.journal_ref_seq'), 'reversal:' || e.id, coalesce(_date, public._today()),
    'Reversal of ' || e.ref || ' · ' || _reason, 'reversal', e.id, 'draft', e.id, auth.uid())
  returning id into r;
  insert into public.journal_lines (entry_id, account_id, debit, credit, memo, client_id, hotel_id)
  select r, account_id, credit, debit, memo, client_id, hotel_id from public.journal_lines where entry_id = e.id;
  update public.journal_entries set status = 'posted', posted_by = auth.uid(), posted_at = now() where id = r;
  update public.journal_entries set status = 'reversed', reversed_by = r where id = e.id;
  perform public._audit('journal_reversed', 'journal_entry', _id, jsonb_build_object('reason', _reason, 'reversal', r));
  return r;
end $$;

-- ───────────────────────── Bank reconciliation
create or replace function public.set_reconciled(_ids uuid[], _value boolean) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public._require(array['owner','finance_manager','finance_employee','accountant']::public.app_role[]);
  update public.bank_transactions set is_reconciled = _value where id = any(_ids);
  get diagnostics n = row_count;
  perform public._audit(case when _value then 'reconciled' else 'unreconciled' end, 'bank_transactions', null, jsonb_build_object('ids', _ids));
  return n;
end $$;

-- ───────────────────────── Reports (finance, accounting, owner, auditor)
create or replace function internal.can_report() returns boolean language sql stable security definer set search_path = public as $$
  select public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant']::public.app_role[]);
$$;

create or replace function public.trial_balance(_to date)
returns table (account_id uuid, code text, name text, account_type public.account_type, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.name, a.account_type,
    coalesce(sum(l.debit),0)::numeric(14,2), coalesce(sum(l.credit),0)::numeric(14,2),
    (case when a.account_type in ('asset','expense') then coalesce(sum(l.debit - l.credit),0) else coalesce(sum(l.credit - l.debit),0) end)::numeric(14,2)
  from public.gl_accounts a
  left join public.journal_lines l on l.account_id = a.id
    and exists (select 1 from public.journal_entries e where e.id = l.entry_id and e.status in ('posted','reversed') and e.entry_date <= _to)
  where internal.can_report()
  group by a.id order by a.code;
$$;

create or replace function public.profit_and_loss(_from date, _to date)
returns table (account_id uuid, code text, name text, account_type public.account_type, amount numeric)
language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.name, a.account_type,
    (case when a.account_type = 'revenue' then coalesce(sum(l.credit - l.debit),0) else coalesce(sum(l.debit - l.credit),0) end)::numeric(14,2)
  from public.gl_accounts a
  join public.journal_lines l on l.account_id = a.id
  join public.journal_entries e on e.id = l.entry_id and e.status in ('posted','reversed') and e.entry_date between _from and _to
  where internal.can_report() and a.account_type in ('revenue','expense')
  group by a.id order by a.code;
$$;

create or replace function public.general_ledger(_account uuid, _from date, _to date)
returns table (entry_id uuid, ref text, entry_date date, description text, source text, booking_id uuid, memo text,
               debit numeric, credit numeric, running numeric, status public.journal_status)
language sql stable security definer set search_path = public as $$
  with acct as (select account_type from public.gl_accounts where id = _account),
  opening as (
    select coalesce(sum(case when (select account_type from acct) in ('asset','expense') then l.debit - l.credit else l.credit - l.debit end), 0) v
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
    where l.account_id = _account and e.status in ('posted','reversed') and e.entry_date < _from
  )
  select e.id, e.ref, e.entry_date, e.description, e.source, e.booking_id, l.memo, l.debit, l.credit,
    ((select v from opening) + sum(case when (select account_type from acct) in ('asset','expense') then l.debit - l.credit else l.credit - l.debit end)
      over (order by e.entry_date, e.ref, l.id))::numeric(14,2),
    e.status
  from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
  where internal.can_report() and l.account_id = _account and e.status in ('posted','reversed') and e.entry_date between _from and _to
  order by e.entry_date, e.ref, l.id;
$$;

-- What each client owes, by how late it is (due date = balance due date, else check-in)
create or replace function public.receivables_aging()
returns table (client_id uuid, client_name text, current_due numeric, d1_30 numeric, d31_60 numeric, d61_90 numeric, d90_plus numeric, total numeric)
language sql stable security definer set search_path = public as $$
  with open_b as (
    select b.client_id, coalesce(b.payment_due_date, b.check_in) as due,
      greatest(b.total_sell - b.prepaid_amount - coalesce((select sum(amount) from public.payments p where p.booking_id = b.id and p.status = 'verified'),0), 0) as owed
    from public.bookings b where b.sales_status = 'approved'
  )
  select c.id, c.name,
    sum(case when public._today() - due <= 0 then owed else 0 end)::numeric(14,2),
    sum(case when public._today() - due between 1 and 30 then owed else 0 end)::numeric(14,2),
    sum(case when public._today() - due between 31 and 60 then owed else 0 end)::numeric(14,2),
    sum(case when public._today() - due between 61 and 90 then owed else 0 end)::numeric(14,2),
    sum(case when public._today() - due > 90 then owed else 0 end)::numeric(14,2),
    sum(owed)::numeric(14,2)
  from open_b ob join public.clients c on c.id = ob.client_id
  where internal.can_report() and ob.owed > 0
  group by c.id order by sum(owed) desc;
$$;

-- What we owe each hotel, by how late it is. Payments settle the oldest liabilities first.
create or replace function public.payables_aging()
returns table (hotel_id uuid, hotel_name text, not_due numeric, d1_30 numeric, d31_60 numeric, d61_90 numeric, d90_plus numeric, total numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare h record; l record; paid numeric; rem numeric; age int;
begin
  if not internal.can_report() then return; end if;
  for h in select hh.id, hh.name from public.hotels hh where exists (select 1 from public.hotel_ledger x where x.hotel_id = hh.id) loop
    select coalesce(-sum(hl.amount),0) into paid from public.hotel_ledger hl where hl.hotel_id = h.id and hl.amount < 0;
    hotel_id := h.id; hotel_name := h.name; not_due := 0; d1_30 := 0; d31_60 := 0; d61_90 := 0; d90_plus := 0; total := 0;
    for l in select hl.amount, coalesce(hl.due_date, hl.entry_date) due from public.hotel_ledger hl
             where hl.hotel_id = h.id and hl.amount > 0 order by coalesce(hl.due_date, hl.entry_date) loop
      rem := greatest(l.amount - paid, 0); paid := greatest(paid - l.amount, 0);
      if rem > 0 then
        age := public._today() - l.due;
        if age <= 0 then not_due := not_due + rem;
        elsif age <= 30 then d1_30 := d1_30 + rem;
        elsif age <= 60 then d31_60 := d31_60 + rem;
        elsif age <= 90 then d61_90 := d61_90 + rem;
        else d90_plus := d90_plus + rem; end if;
        total := total + rem;
      end if;
    end loop;
    if total > 0 then return next; end if;
  end loop;
end $$;

-- Cash in and out by type for a period (internal transfers excluded: they are not cash flow)
create or replace function public.cash_flow(_from date, _to date)
returns table (txn_type public.bank_txn_type, cash_in numeric, cash_out numeric)
language sql stable security definer set search_path = public as $$
  select t.txn_type,
    coalesce(sum(t.amount) filter (where t.direction = 'in'),0)::numeric(14,2),
    coalesce(sum(t.amount) filter (where t.direction = 'out'),0)::numeric(14,2)
  from public.bank_transactions t
  where internal.can_report() and t.txn_type <> 'internal_transfer' and t.txn_date between _from and _to
  group by t.txn_type order by t.txn_type;
$$;

-- ───────────────────────── Daily jobs: add revenue recognition after check-out
create or replace function public.run_daily_jobs() returns jsonb
language plpgsql security definer set search_path = public as $$
declare sent int := 0; expired int; recog int := 0; x record; policy text;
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
  select revenue_recognition into policy from public.company_settings where id = 1;
  for x in select id from public.bookings
    where sales_status = 'approved' and reservation_status = 'confirmed' and revenue_recognized_at is null
      and (policy = 'on_confirmation' or check_out <= public._today())
  loop
    perform internal.recognize(x.id); recog := recog + 1;
  end loop;
  return jsonb_build_object('reminders_sent', sent, 'rates_expired', expired, 'revenue_recognised', recog);
end $$;

grant execute on function public.save_settings, public.save_gl_account, public.submit_expense, public.decide_expense,
  public.pay_expense, public.refund_client, public.save_manual_journal, public.post_journal, public.reverse_journal,
  public.set_reconciled, public.trial_balance, public.profit_and_loss, public.general_ledger, public.receivables_aging,
  public.payables_aging, public.cash_flow to authenticated;
