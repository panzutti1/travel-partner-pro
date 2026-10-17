-- Phase 2: company settings (one row per installation) and the double-entry ledger.
-- Internal helpers live in schema "internal", which the API does not expose.

create schema if not exists internal;
grant usage on schema internal to authenticated;

-- ───────────────────────── Company settings
create table public.company_settings (
  id int primary key default 1 check (id = 1),
  company_name text not null default 'Valley X',
  legal_name text not null default '',
  tax_id text not null default '',
  commercial_registration text not null default '',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  website text not null default '',
  logo_url text,
  base_currency char(3) not null default 'EGP',
  -- when booking revenue (and hotel cost) move to the P&L: on hotel confirmation or after check-out
  revenue_recognition text not null default 'on_confirmation' check (revenue_recognition in ('on_confirmation','on_checkout')),
  -- bookings approved less than 2 days before check-in: remind immediately
  immediate_followup boolean not null default true,
  invoice_footer text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
insert into public.company_settings (id) values (1) on conflict do nothing;
alter table public.company_settings enable row level security;
create policy "settings read" on public.company_settings for select to authenticated using (true);
create policy "settings read anon" on public.company_settings for select to anon using (true);

-- Public bucket for the company logo only
insert into storage.buckets (id, name, public) values ('branding', 'branding', true) on conflict (id) do nothing;
create policy "owner uploads branding" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.has_role('owner'));
create policy "anyone reads branding" on storage.objects for select to anon, authenticated
  using (bucket_id = 'branding');

-- ───────────────────────── Chart of accounts
create type public.account_type as enum ('asset','liability','equity','revenue','expense');

create table public.gl_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  account_type public.account_type not null,
  system_key text unique,          -- used by automatic postings; accountants may rename but not repurpose
  is_expense_category boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.gl_accounts (code, name, account_type, system_key, is_expense_category) values
  ('1010','Cash in transit','asset','cash_in_transit',false),
  ('1200','Accounts receivable – clients','asset','ar',false),
  ('1300','Deferred hotel costs','asset','deferred_cost',false),
  ('2100','Accounts payable – hotels','liability','ap',false),
  ('2200','Client prepaid deposits','liability','customer_deposits',false),
  ('2300','Unearned booking revenue','liability','unearned',false),
  ('2400','Other payables','liability','ap_other',false),
  ('3000','Opening balance equity','equity','opening_equity',false),
  ('3100','Retained earnings','equity','retained',false),
  ('4000','Booking revenue','revenue','revenue',false),
  ('4100','Cancellation income','revenue','cancellation_income',false),
  ('5000','Cost of hotel stays','expense','cogs',false),
  ('5100','Cancellation costs','expense','cancellation_cost',false),
  ('6000','Salaries and commissions','expense','exp_salaries',true),
  ('6100','Marketing','expense','exp_marketing',true),
  ('6200','Office and rent','expense','exp_office',true),
  ('6300','Transport','expense','exp_transport',true),
  ('6400','Software subscriptions','expense','exp_software',true),
  ('6500','Bank charges','expense','bank_fees',true),
  ('6900','Other operating expenses','expense','exp_other',true);

alter table public.bank_accounts add column gl_account_id uuid references public.gl_accounts(id);
alter table public.bookings add column revenue_recognized_at timestamptz;

-- ───────────────────────── Journal
create sequence public.journal_ref_seq start 10001;
create type public.journal_status as enum ('draft','posted','reversed');

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  idempotency_key text not null unique,
  entry_date date not null,
  description text not null default '',
  source text not null default 'manual',   -- booking, collection, deposit, transfer, supplier_payment, expense, refund, cancellation, recognition, opening, manual, reversal
  source_id uuid,
  booking_id uuid references public.bookings(id),
  status public.journal_status not null default 'draft',
  reversal_of uuid references public.journal_entries(id),
  reversed_by uuid references public.journal_entries(id),
  created_by uuid references public.profiles(id),
  posted_by uuid references public.profiles(id),
  posted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.journal_entries (entry_date);
create index on public.journal_entries (booking_id);

create table public.journal_lines (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.journal_entries(id),
  account_id uuid not null references public.gl_accounts(id),
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  memo text not null default '',
  client_id uuid references public.clients(id),
  hotel_id uuid references public.hotels(id),
  check ((debit = 0) <> (credit = 0))
);
create index on public.journal_lines (entry_id);
create index on public.journal_lines (account_id);

-- Posted entries must balance (checked at commit, so all lines of an entry are in place first)
create or replace function internal.check_entry_balanced() returns trigger
language plpgsql security definer set search_path = public as $$
declare e uuid := coalesce(new.entry_id, old.entry_id); st public.journal_status; d numeric; c numeric; n int;
begin
  select status into st from public.journal_entries where id = e;
  if st in ('posted','reversed') then
    select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*) into d, c, n from public.journal_lines where entry_id = e;
    if n < 2 or d <> c then
      raise exception 'Journal entry is not balanced (debits %, credits %)', d, c;
    end if;
  end if;
  return null;
end $$;
create constraint trigger journal_lines_balanced after insert or update on public.journal_lines
  deferrable initially deferred for each row execute function internal.check_entry_balanced();

create or replace function internal.check_entry_posting() returns trigger
language plpgsql security definer set search_path = public as $$
declare d numeric; c numeric; n int;
begin
  if new.status = 'posted' and old.status = 'draft' then
    select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*) into d, c, n from public.journal_lines where entry_id = new.id;
    if n < 2 or d <> c then raise exception 'Journal entry is not balanced (debits %, credits %)', d, c; end if;
  end if;
  return new;
end $$;
create trigger journal_entries_posting before update on public.journal_entries
  for each row execute function internal.check_entry_posting();

-- Posted history is immutable: lines of posted entries can't change; entries can only go posted → reversed
create or replace function internal.guard_posted_lines() returns trigger
language plpgsql security definer set search_path = public as $$
declare st public.journal_status;
begin
  select status into st from public.journal_entries where id = old.entry_id;
  if st <> 'draft' then raise exception 'Posted journal lines cannot be changed. Reverse the entry instead.'; end if;
  return new;
end $$;
-- (Removal is already impossible through the API: there is no RLS policy that allows it.)
create trigger journal_lines_guard before update on public.journal_lines
  for each row execute function internal.guard_posted_lines();

create or replace function internal.guard_posted_entries() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'posted' and (new.status <> 'reversed' or new.entry_date <> old.entry_date or new.description <> old.description) then
    raise exception 'Posted journal entries cannot be edited. Reverse them instead.';
  end if;
  if old.status = 'reversed' and row(new.*) is distinct from row(old.*) then
    raise exception 'Reversed journal entries cannot be changed.';
  end if;
  return new;
end $$;
create trigger journal_entries_guard before update on public.journal_entries
  for each row execute function internal.guard_posted_entries();

-- ───────────────────────── Expenses
create sequence public.expense_ref_seq start 3001;
create type public.expense_status as enum ('submitted','approved','rejected','paid');

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  idempotency_key text not null unique,
  account_id uuid not null references public.gl_accounts(id),
  expense_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  currency char(3) not null default 'EGP',
  supplier_name text not null default '',
  description text not null,
  receipt_path text,
  status public.expense_status not null default 'submitted',
  submitted_by uuid references public.profiles(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  rejection_reason text,
  paid_from uuid references public.bank_accounts(id),
  paid_on date,
  paid_by uuid references public.profiles(id),
  bank_txn_id uuid references public.bank_transactions(id),
  created_at timestamptz not null default now()
);
create index on public.expenses (status, expense_date);

-- ───────────────────────── RLS
alter table public.gl_accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;
alter table public.expenses enable row level security;

create policy "gl accounts read" on public.gl_accounts for select to authenticated using (public.is_staff());
create policy "journal read" on public.journal_entries for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant']::public.app_role[]));
create policy "journal lines read" on public.journal_lines for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant']::public.app_role[]));
create policy "expenses read" on public.expenses for select to authenticated using (
  submitted_by = auth.uid()
  or public.has_any_role(array['owner','auditor','finance_manager','finance_employee','accountant']::public.app_role[]));

-- Finance & accounting can see treasury and ledgers too (accountant role added)
create policy "accountant bank accounts" on public.bank_accounts for select to authenticated using (public.has_role('accountant'));
create policy "accountant bank txns" on public.bank_transactions for select to authenticated using (public.has_role('accountant'));
create policy "accountant client ledger" on public.client_ledger for select to authenticated using (public.has_role('accountant'));
create policy "accountant hotel ledger" on public.hotel_ledger for select to authenticated using (public.has_role('accountant'));
create policy "accountant bookings" on public.bookings for select to authenticated using (public.has_role('accountant'));
create policy "accountant audit" on public.audit_log for select to authenticated using (public.has_role('accountant'));
