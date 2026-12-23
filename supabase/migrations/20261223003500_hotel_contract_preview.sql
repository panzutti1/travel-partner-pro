-- Contract intake staging. The browser retains the existing RLS for comparisons.
create table public.hotel_contract_previews (
  id uuid primary key default gen_random_uuid(),
  template text not null,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  source_kind text not null check (source_kind in ('drive', 'upload')),
  source text not null check (length(source) between 1 and 500),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (template, digest)
);

create table public.hotel_contract_mappings (
  template text not null,
  source_hotel text not null check (length(source_hotel) between 1 and 250),
  source_room text not null default '' check (length(source_room) <= 180),
  accommodation_id uuid not null references public.accommodations(id),
  room_type_id uuid references public.room_types(id),
  corporate_room text not null default '',
  corporate_meal text not null default '',
  internal_meal text not null default '',
  primary key (template, source_hotel, source_room),
  check ((source_room = '' and room_type_id is null) or
    (source_room <> '' and (room_type_id is not null or corporate_meal <> '')))
);

alter table public.hotel_contract_previews enable row level security;
alter table public.hotel_contract_mappings enable row level security;
revoke all on public.hotel_contract_previews, public.hotel_contract_mappings from public, anon, authenticated;
grant select, insert on public.hotel_contract_previews to authenticated;
grant select, insert, update on public.hotel_contract_mappings to authenticated;

create policy hotel_contract_previews_read on public.hotel_contract_previews
  for select to authenticated using ((select public.access_can('corporate.manage')));
create policy hotel_contract_previews_insert on public.hotel_contract_previews
  for insert to authenticated with check (
    created_by = (select auth.uid()) and (select public.access_can('corporate.manage'))
  );
create policy hotel_contract_mappings_read on public.hotel_contract_mappings
  for select to authenticated using ((select public.access_can('corporate.manage')));
create policy hotel_contract_mappings_insert on public.hotel_contract_mappings
  for insert to authenticated with check (
    (select public.access_can('corporate.manage')) and
    (room_type_id is null or exists (
      select 1 from public.accommodation_room_types r
      where r.accommodation_id = hotel_contract_mappings.accommodation_id
        and r.room_type_id = hotel_contract_mappings.room_type_id and r.is_active
    ))
  );
create policy hotel_contract_mappings_update on public.hotel_contract_mappings
  for update to authenticated using ((select public.access_can('corporate.manage'))) with check (
    (select public.access_can('corporate.manage')) and
    (room_type_id is null or exists (
      select 1 from public.accommodation_room_types r
      where r.accommodation_id = hotel_contract_mappings.accommodation_id
        and r.room_type_id = hotel_contract_mappings.room_type_id and r.is_active
    ))
  );
