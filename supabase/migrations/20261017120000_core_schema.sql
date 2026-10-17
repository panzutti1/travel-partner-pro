-- Valley X — core schema (Phase 1)
-- Money is numeric(14,2). All business writes go through SECURITY DEFINER functions
-- (see later migrations); tables are read through RLS.

create extension if not exists btree_gist with schema extensions;

-- ───────────────────────── Enums
create type public.app_role as enum (
  'owner',
  'pricing_manager','pricing_employee',
  'sales_manager','sales_employee',
  'finance_manager','finance_employee',
  'reservation_manager','reservation_employee',
  'auditor'
);
create type public.record_status as enum ('active','inactive','archived');
create type public.pricing_unit as enum ('per_room_night','per_person_night','per_room_stay');
create type public.rate_status as enum ('draft','pending_approval','active','expired','archived');
create type public.price_request_status as enum (
  'draft','submitted','under_review','more_info_required','price_provided',
  'approved','rejected','expired','converted');
create type public.client_type as enum ('corporate','individual');
create type public.sales_status as enum ('draft','submitted','returned','finance_review','approved','rejected','cancelled');
create type public.reservation_status as enum (
  'not_started','awaiting_reservation','contacting_hotel','awaiting_hotel_response',
  'confirmed','unavailable','alternative_required','cancelled');
create type public.payment_status as enum ('unpaid','partially_paid','pending_verification','on_credit','paid','overdue','refunded');
create type public.payment_method as enum ('bank_transfer','cash');
create type public.payment_record_status as enum ('pending_verification','verified','rejected');
create type public.bank_direction as enum ('in','out');
create type public.bank_txn_type as enum (
  'customer_collection','client_deposit','supplier_payment','expense_payment','employee_payment',
  'refund','bank_fee','internal_transfer','deposit','withdrawal','adjustment');
create type public.client_entry_type as enum ('opening','deposit','booking_charge','payment','refund','adjustment','reversal');
create type public.hotel_entry_type as enum ('opening','booking_liability','payment','adjustment','reversal');

-- ───────────────────────── People & roles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

-- Role check helpers (security definer so RLS policies can call them without recursion)
create or replace function public.has_role(_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = _role and p.is_active
  );
$$;

create or replace function public.has_any_role(_roles public.app_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = any(_roles) and p.is_active
  );
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and p.is_active
  );
$$;

-- Audit log & notifications
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  entity text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_log (entity, entity_id);
create index on public.audit_log (created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index on public.notifications (user_id, read_at, created_at desc);

-- ───────────────────────── Hotels & rates
create table public.hotels (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  destination text not null,
  address text not null default '',
  category text not null default '',
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  is_contracted boolean not null default false,
  contract_ref text,
  contract_start date,
  contract_end date,
  payment_terms_days int not null default 0 check (payment_terms_days >= 0),
  currency char(3) not null default 'EGP',
  account_manager_id uuid references public.profiles(id),
  notes text not null default '',
  status public.record_status not null default 'active',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (contract_end is null or contract_start is null or contract_end >= contract_start)
);
create index on public.hotels (destination);

create table public.price_requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  requested_by uuid not null references public.profiles(id),
  hotel_id uuid references public.hotels(id),
  destination text not null default '',
  check_in date not null,
  check_out date not null,
  room_type text not null,
  meal_plan text not null default 'RO',
  rooms int not null default 1 check (rooms > 0),
  adults int not null default 2 check (adults >= 0),
  children int not null default 0 check (children >= 0),
  client_id uuid,
  requirements text not null default '',
  expected_volume text not null default '',
  response_deadline date,
  notes text not null default '',
  status public.price_request_status not null default 'submitted',
  assigned_to uuid references public.profiles(id),
  responded_by uuid references public.profiles(id),
  responded_at timestamptz,
  response_notes text not null default '',
  resulting_rate_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in)
);

create table public.hotel_rates (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id),
  room_type text not null,
  meal_plan text not null default 'RO',
  occupancy int not null default 2 check (occupancy > 0),
  pricing_unit public.pricing_unit not null default 'per_room_night',
  supplier_cost numeric(14,2) not null check (supplier_cost >= 0),
  extra_charges numeric(14,2) not null default 0 check (extra_charges >= 0),
  min_sell_price numeric(14,2) not null check (min_sell_price >= 0),
  currency char(3) not null default 'EGP',
  valid_from date not null,
  valid_to date not null,
  cancellation_terms text not null default '',
  taxes_note text not null default '',
  notes text not null default '',
  priority int not null default 0,
  status public.rate_status not null default 'draft',
  supplier_quote_ref text,
  source_request_id uuid references public.price_requests(id),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_to >= valid_from),
  check (min_sell_price >= supplier_cost + extra_charges),
  -- Two ACTIVE rates for the same hotel/room/meal/occupancy may not overlap at the same priority
  constraint hotel_rates_no_overlap exclude using gist (
    hotel_id with =, room_type with =, meal_plan with =, occupancy with =, priority with =,
    daterange(valid_from, valid_to, '[]') with &&
  ) where (status = 'active')
);
create index on public.hotel_rates (hotel_id, status, valid_from, valid_to);
alter table public.price_requests
  add constraint price_requests_rate_fk foreign key (resulting_rate_id) references public.hotel_rates(id);

-- ───────────────────────── Clients
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  client_type public.client_type not null default 'corporate',
  tax_id text not null default '',
  registration_no text not null default '',
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  billing_address text not null default '',
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),
  payment_terms_days int not null default 0 check (payment_terms_days >= 0),
  account_manager_id uuid references public.profiles(id),
  status public.record_status not null default 'active',
  notes text not null default '',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.price_requests
  add constraint price_requests_client_fk foreign key (client_id) references public.clients(id);

-- ───────────────────────── Bank accounts
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  bank_name text not null,
  account_name text not null,
  account_last4 text not null default '',
  currency char(3) not null default 'EGP',
  opening_balance numeric(14,2) not null default 0,
  opening_date date not null default current_date,
  statement_balance numeric(14,2),
  statement_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ───────────────────────── Bookings
create sequence public.booking_ref_seq start 1001;
create sequence public.price_request_ref_seq start 101;
create sequence public.payment_ref_seq start 5001;
create sequence public.bank_txn_ref_seq start 9001;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  client_id uuid not null references public.clients(id),
  sales_employee_id uuid not null references public.profiles(id),
  hotel_id uuid not null references public.hotels(id),
  rate_id uuid not null references public.hotel_rates(id),
  price_request_id uuid references public.price_requests(id),
  check_in date not null,
  check_out date not null,
  nights int generated always as (check_out - check_in) stored,
  room_type text not null,
  meal_plan text not null,
  rooms int not null check (rooms > 0),
  adults int not null check (adults >= 0),
  children int not null default 0 check (children >= 0),
  guest_names text not null default '',
  special_requests text not null default '',
  internal_notes text not null default '',
  -- immutable price snapshot, taken from the rate at save time
  currency char(3) not null default 'EGP',
  pricing_unit public.pricing_unit not null,
  units int not null check (units > 0),
  unit_cost numeric(14,2) not null,
  unit_extra numeric(14,2) not null default 0,
  unit_min_price numeric(14,2) not null,
  unit_sell_price numeric(14,2) not null check (unit_sell_price >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total_cost numeric(14,2) not null,
  total_sell numeric(14,2) not null,
  gross_profit numeric(14,2) generated always as (total_sell - total_cost) stored,
  -- payment arrangement
  prepaid_amount numeric(14,2) not null default 0 check (prepaid_amount >= 0),
  credit_amount numeric(14,2) not null default 0 check (credit_amount >= 0),
  deposit_required numeric(14,2) not null default 0 check (deposit_required >= 0),
  payment_due_date date,
  expected_payment_method public.payment_method,
  -- exceptions
  below_min_requested boolean not null default false,
  price_exception_reason text not null default '',
  price_exception_approved_by uuid references public.profiles(id),
  price_exception_approved_at timestamptz,
  credit_override_approved_by uuid references public.profiles(id),
  credit_override_approved_at timestamptz,
  -- statuses (independent)
  sales_status public.sales_status not null default 'draft',
  reservation_status public.reservation_status not null default 'not_started',
  payment_status public.payment_status not null default 'unpaid',
  -- finance
  submitted_at timestamptz,
  finance_reviewed_by uuid references public.profiles(id),
  finance_reviewed_at timestamptz,
  -- reservation
  reservation_assignee uuid references public.profiles(id),
  hotel_confirmation_ref text,
  hotel_confirmation_path text,
  hotel_confirmed_by uuid references public.profiles(id),
  hotel_confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in),
  check (prepaid_amount + credit_amount <= total_sell)
);
create index on public.bookings (sales_employee_id);
create index on public.bookings (client_id);
create index on public.bookings (hotel_id);
create index on public.bookings (check_in);
create index on public.bookings (sales_status, reservation_status, payment_status);

create table public.booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  action text not null,
  comment text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.booking_events (booking_id, created_at);

-- ───────────────────────── Payments (customer collections against a booking)
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  idempotency_key text not null unique,
  booking_id uuid not null references public.bookings(id),
  client_id uuid not null references public.clients(id),
  method public.payment_method not null,
  amount numeric(14,2) not null check (amount > 0),
  paid_on date not null,
  bank_account_id uuid references public.bank_accounts(id),
  bank_ref text not null default '',
  receipt_path text,
  is_deposit boolean not null default false,
  status public.payment_record_status not null default 'pending_verification',
  recorded_by uuid not null references public.profiles(id),
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  check (method <> 'bank_transfer' or bank_account_id is not null)
);
create index on public.payments (booking_id);
create index on public.payments (status);

-- ───────────────────────── Bank ledger (only posted movements change balances)
create table public.bank_transactions (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  idempotency_key text not null unique,
  bank_account_id uuid not null references public.bank_accounts(id),
  direction public.bank_direction not null,
  amount numeric(14,2) not null check (amount > 0),
  txn_type public.bank_txn_type not null,
  txn_date date not null,
  client_id uuid references public.clients(id),
  hotel_id uuid references public.hotels(id),
  booking_id uuid references public.bookings(id),
  payment_id uuid references public.payments(id),
  transfer_group uuid,
  external_ref text not null default '',
  description text not null default '',
  created_by uuid references public.profiles(id),
  is_reconciled boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.bank_transactions (bank_account_id, txn_date);

-- ───────────────────────── Sub-ledgers
-- Client ledger: positive = client owes Valley X; negative = client credit (prepaid wallet)
create table public.client_ledger (
  id bigint generated always as identity primary key,
  idempotency_key text not null unique,
  client_id uuid not null references public.clients(id),
  entry_type public.client_entry_type not null,
  amount numeric(14,2) not null check (amount <> 0),
  entry_date date not null default current_date,
  booking_id uuid references public.bookings(id),
  payment_id uuid references public.payments(id),
  bank_txn_id uuid references public.bank_transactions(id),
  description text not null default '',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.client_ledger (client_id, entry_date);

-- Hotel (supplier) ledger: positive = Valley X owes the hotel
create table public.hotel_ledger (
  id bigint generated always as identity primary key,
  idempotency_key text not null unique,
  hotel_id uuid not null references public.hotels(id),
  entry_type public.hotel_entry_type not null,
  amount numeric(14,2) not null check (amount <> 0),
  entry_date date not null default current_date,
  due_date date,
  booking_id uuid references public.bookings(id),
  bank_txn_id uuid references public.bank_transactions(id),
  description text not null default '',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index on public.hotel_ledger (hotel_id, entry_date);

-- Reminder history (one row per booking per reminder kind → no duplicates)
create table public.payment_reminders (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  kind text not null check (kind in ('two_days','one_day','immediate')),
  check_in date not null,
  outstanding numeric(14,2) not null,
  notified_user uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (booking_id, kind, check_in)
);

-- ───────────────────────── Balance views (security_invoker → respect caller's RLS)
create view public.bank_account_balances with (security_invoker = true) as
select a.*,
  a.opening_balance
    + coalesce(sum(case when t.direction = 'in' then t.amount else -t.amount end), 0) as book_balance
from public.bank_accounts a
left join public.bank_transactions t on t.bank_account_id = a.id
group by a.id;

create view public.client_balances with (security_invoker = true) as
select c.id as client_id,
  coalesce(sum(l.amount), 0)::numeric(14,2) as balance,
  greatest(-coalesce(sum(l.amount), 0), 0)::numeric(14,2) as prepaid_available,
  greatest(coalesce(sum(l.amount), 0), 0)::numeric(14,2) as receivable
from public.clients c
left join public.client_ledger l on l.client_id = c.id
group by c.id;

create view public.hotel_balances with (security_invoker = true) as
select h.id as hotel_id, coalesce(sum(l.amount), 0)::numeric(14,2) as payable
from public.hotels h
left join public.hotel_ledger l on l.hotel_id = h.id
group by h.id;

-- ───────────────────────── Row Level Security
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.audit_log enable row level security;
alter table public.notifications enable row level security;
alter table public.hotels enable row level security;
alter table public.hotel_rates enable row level security;
alter table public.price_requests enable row level security;
alter table public.clients enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_events enable row level security;
alter table public.payments enable row level security;
alter table public.bank_transactions enable row level security;
alter table public.client_ledger enable row level security;
alter table public.hotel_ledger enable row level security;
alter table public.payment_reminders enable row level security;

-- Profiles: staff see colleagues' names; you always see yourself
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff());
create policy "profiles self update name" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "roles read" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role('owner'));

create policy "audit read" on public.audit_log for select to authenticated
  using (public.has_any_role(array['owner','auditor','finance_manager']::public.app_role[]));

create policy "notifications own read" on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "notifications own mark read" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Reference data: all staff read
create policy "hotels read" on public.hotels for select to authenticated using (public.is_staff());
create policy "rates read" on public.hotel_rates for select to authenticated using (public.is_staff());
create policy "clients read" on public.clients for select to authenticated using (public.is_staff());

-- Price requests: requester, pricing team, sales managers, owner, auditor
create policy "price requests read" on public.price_requests for select to authenticated using (
  requested_by = auth.uid()
  or public.has_any_role(array['owner','auditor','pricing_manager','pricing_employee','sales_manager']::public.app_role[])
);

-- Bookings: sales employees see their own; every other team sees all
create policy "bookings read" on public.bookings for select to authenticated using (
  sales_employee_id = auth.uid()
  or public.has_any_role(array['owner','auditor','sales_manager','finance_manager','finance_employee',
     'reservation_manager','reservation_employee','pricing_manager']::public.app_role[])
);
create policy "booking events read" on public.booking_events for select to authenticated using (
  exists (select 1 from public.bookings b where b.id = booking_id)
);
create policy "payments read" on public.payments for select to authenticated using (
  exists (select 1 from public.bookings b where b.id = booking_id)
);

-- Treasury & ledgers: finance, owner, auditor only
create policy "bank accounts read" on public.bank_accounts for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee']::public.app_role[])
);
create policy "bank txns read" on public.bank_transactions for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee']::public.app_role[])
);
create policy "client ledger read" on public.client_ledger for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','sales_manager']::public.app_role[])
  or exists (select 1 from public.bookings b where b.client_id = client_ledger.client_id and b.sales_employee_id = auth.uid())
);
create policy "hotel ledger read" on public.hotel_ledger for select to authenticated using (
  public.has_any_role(array['owner','auditor','finance_manager','finance_employee','reservation_manager']::public.app_role[])
);
create policy "reminders read" on public.payment_reminders for select to authenticated using (
  exists (select 1 from public.bookings b where b.id = booking_id)
);

-- No INSERT/UPDATE/DELETE policies on business tables: writes happen only through
-- the workflow functions, which check roles and validate amounts server-side.

-- Bank account names are needed by sales to pick "which account received the transfer"
-- (selecting an account never changes its balance).
create or replace function public.list_receiving_accounts()
returns table (id uuid, code text, bank_name text, account_name text, currency char(3))
language sql stable security definer set search_path = public as $$
  select id, code, bank_name, account_name, currency from public.bank_accounts
  where is_active and public.is_staff() order by bank_name;
$$;

-- ───────────────────────── Storage for receipts & confirmations (private)
insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
  on conflict (id) do nothing;
create policy "staff upload documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.is_staff());
create policy "staff read documents" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.is_staff());

-- ───────────────────────── New sign-ups get a profile; the very first user becomes Owner
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), coalesce(new.email, ''));
  if not exists (select 1 from public.user_roles where role = 'owner') then
    insert into public.user_roles (user_id, role) values (new.id, 'owner');
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
