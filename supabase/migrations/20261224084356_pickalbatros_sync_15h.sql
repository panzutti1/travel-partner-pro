create extension if not exists pg_net with schema extensions;
create schema contract_sync;
revoke all on schema contract_sync from public, anon, authenticated;
create table contract_sync.runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  status text not null default 'queued',
  digest text,
  report jsonb
);
create table contract_sync.versions (
  digest text primary key,
  payload jsonb not null
);

-- The minute tick checks elapsed time, including across midnight.
create function contract_sync.tick() returns void language plpgsql set search_path = '' as $$
declare token uuid;
begin
  if not pg_try_advisory_xact_lock(193783, 15) then return; end if;
  update contract_sync.runs set status='timeout', finished_at=clock_timestamp()
    where status in ('queued','reading') and started_at < clock_timestamp()-interval '5 minutes';
  if exists (select 1 from contract_sync.runs where started_at > clock_timestamp()-interval '15 hours') then return; end if;
  insert into contract_sync.runs default values returning id into token;
  perform net.http_post(
    url := 'https://xdirzjppdtluoovzhnul.supabase.co/functions/v1/hotel-contract-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-contract-run',token),
    timeout_milliseconds := 120000
  );
end $$;

create function public.claim_contract_sync(token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update contract_sync.runs set status='reading' where id=token and status='queued'
    and started_at > clock_timestamp()-interval '5 minutes';
  return found;
end $$;
create function public.fail_contract_sync(token uuid) returns void
language sql security definer set search_path = '' as $$
  update contract_sync.runs set status='failed', finished_at=clock_timestamp()
    where id=token and status='reading';
$$;

create function public.finish_contract_sync(token uuid, digest text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  m public.hotel_contract_mappings%rowtype;
  c public.stay_rate_rooms%rowtype;
  s public.stay_rate_rooms%rowtype;
  b public.corporate_rate_periods%rowtype;
  d1 date;
  d2 date;
  sale numeric;
  cost numeric;
  reason text;
  results jsonb := '[]';
  changed integer := 0;
  summary jsonb;
begin
  perform 1 from contract_sync.runs where id=token and status='reading'
    and started_at > clock_timestamp()-interval '5 minutes' for update;
  if not found then raise exception 'Invalid contract run'; end if;
  if payload->>'template' is distinct from 'pickalbatros-hrg' or jsonb_array_length(payload->'rates') = 0
      or payload->'rates' is null or digest !~ '^[a-f0-9]{64}$' then raise exception 'Invalid extract'; end if;
  insert into contract_sync.versions values (digest,payload) on conflict do nothing;

  for r in select value from jsonb_array_elements(payload->'rates') loop
    d1 := (r->>'from')::date;
    d2 := (r->>'to')::date;
    sale := (r#>>'{price,internal}')::numeric;
    cost := (r#>>'{price,cost}')::numeric;
    reason := null;
    select * into m from public.hotel_contract_mappings
      where template='pickalbatros-hrg' and source_hotel=r->>'hotel' and source_room=r->>'room'
      and source_room<>'' for share;
    if not found then reason := 'unmapped';
    elsif d2 < (now() at time zone 'Africa/Cairo')::date then reason := 'expired';
    elsif sale is null or cost is null or cost<=0 or sale<=0 or d1>d2 or r->>'currency'<>'EGP'
      or r->>'unit'<>'DBL_OR_UNIT' or r->>'status'<>'explicit' or r->>'meal' is null then reason := 'review';
    elsif m.room_type_id is null or m.internal_meal='' or m.corporate_meal='' or m.corporate_room='' then reason := 'incomplete_mapping';
    elsif not exists (select 1 from public.hotel_contract_mappings where template=m.template and source_hotel=m.source_hotel
        and source_room='' and accommodation_id=m.accommodation_id)
      or not exists (select 1 from public.accommodation_room_types where accommodation_id=m.accommodation_id and room_type_id=m.room_type_id and is_active)
      or exists (select 1 from public.hotel_contract_mappings x where x.template=m.template and x.accommodation_id=m.accommodation_id
        and (x.source_hotel,x.source_room)<>(m.source_hotel,m.source_room) and x.source_room<>''
        and ((x.room_type_id,x.internal_meal)=(m.room_type_id,m.internal_meal) or (x.corporate_room,x.corporate_meal)=(m.corporate_room,m.corporate_meal)))
      then reason := 'conflicting_mapping';
    elsif (select count(*) from jsonb_array_elements(payload->'rates') z where z->>'hotel'=m.source_hotel and z->>'room'=m.source_room
          and (z->>'from')::date<=d2 and (z->>'to')::date>=d1)<>1 then reason := 'overlap';
    elsif not exists (select 1 from public.hotel_contract_previews p, jsonb_array_elements(p.snapshot->'rates') z
        where p.template=m.template and p.source='https://drive.google.com/file/d/1rdVBzc_9tjOLNJ3E6JV1Z8T7_qnwvQvH/view'
          and z->>'hotel'=m.source_hotel and z->>'room'=m.source_room and z->>'meal'=r->>'meal'
          and z->>'from'=r->>'from' and z->>'to'=r->>'to') then reason := 'new_scope';
    end if;

    if reason is null then
      select rr.* into c from public.stay_rates a join public.stay_rate_rooms rr on rr.rate_id=a.id
        where a.accommodation_id=m.accommodation_id and rr.room_type_id=m.room_type_id
        and a.kind='cost' and a.source='contract' and a.status='active' and a.currency='EGP'
        and a.valid_from=d1 and a.valid_to=d2 and a.meal_plan=m.internal_meal
        and a.category_id is null and a.customer_party_id is null for update;
      if not found then reason := 'missing_cost'; end if;
    end if;
    if reason is null then
      select rr.* into s from public.stay_rates a join public.stay_rate_rooms rr on rr.rate_id=a.id
        where a.accommodation_id=m.accommodation_id and rr.room_type_id=m.room_type_id
        and a.kind='sell' and a.source='contract' and a.status='active' and a.currency='EGP'
        and a.valid_from=d1 and a.valid_to=d2 and a.meal_plan=m.internal_meal and a.cost_rate_id=c.rate_id
        and a.category_id is null and a.customer_party_id is null for update;
      if not found then reason := 'missing_sell'; end if;
    end if;
    if reason is null then
      select * into b from public.corporate_rate_periods
        where accommodation_id=m.accommodation_id and room_label=m.corporate_room and meal_plan=m.corporate_meal
        and date_from=d1 and date_to=d2 and active and currency='EGP' and dbl>0 for update;
      if not found then reason := 'missing_b2b';
      elsif (select count(*) from public.corporate_rate_periods where accommodation_id=m.accommodation_id
        and room_label=m.corporate_room and meal_plan=m.corporate_meal and active and currency='EGP'
        and date_from<=d2 and date_to>=d1)<>1
        or (select count(*) from public.stay_rates a join public.stay_rate_rooms rr on rr.rate_id=a.id
          where a.accommodation_id=m.accommodation_id and rr.room_type_id=m.room_type_id
          and a.status='active' and a.currency='EGP' and a.meal_plan=m.internal_meal
          and a.category_id is null and a.customer_party_id is null and a.valid_from<=d2 and a.valid_to>=d1)<>2
        or exists (select 1 from public.stay_rate_dates where rate_id in (c.rate_id,s.rate_id) and room_type_id=m.room_type_id)
        or c.weekday_price<>c.weekend_price or s.weekday_price<>s.weekend_price
        or s.min_weekday_price>sale or s.min_weekend_price>sale or c.min_weekday_price>cost or c.min_weekend_price>cost
        then reason := 'manual_review';
      elsif c.weekday_price=cost and s.weekday_price=sale and b.dbl=sale then reason := 'unchanged';
      end if;
    end if;
    if reason is null then
      update public.stay_rate_rooms set weekday_price=cost,weekend_price=cost where id=c.id;
      if not found then raise exception 'Missing cost'; end if;
      update public.stay_rate_rooms set weekday_price=sale,weekend_price=sale where id=s.id;
      if not found then raise exception 'Missing sale'; end if;
      update public.corporate_rate_periods set dbl=sale where id=b.id;
      if not found then raise exception 'Missing target'; end if;
      changed := changed+1;
      results := results || jsonb_build_object('source',r->>'source','status','updated',
        'targets',jsonb_build_array(c.id,s.id,b.id),'before',jsonb_build_array(c.weekday_price,s.weekday_price,b.dbl),
        'after',jsonb_build_array(cost,sale,sale));
    else
      results := results || jsonb_build_object('source',r->>'source','status',reason);
    end if;
  end loop;
  summary := jsonb_build_object('rows',jsonb_array_length(results),'updated',changed,'hotels',jsonb_array_length(payload->'hotels'));
  update contract_sync.runs set status='done',finished_at=clock_timestamp(),digest=finish_contract_sync.digest,
    report=summary || jsonb_build_object('details',results) where id=token;
  return summary;
end $$;

revoke all on function public.claim_contract_sync(uuid), public.fail_contract_sync(uuid),
  public.finish_contract_sync(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.claim_contract_sync(uuid), public.fail_contract_sync(uuid),
  public.finish_contract_sync(uuid,text,jsonb) to service_role;
select cron.schedule('vx-pickalbatros-15h','* * * * *','select contract_sync.tick()');
