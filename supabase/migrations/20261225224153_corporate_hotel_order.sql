create table ops_private.corp_hotel_orders (
  destination text primary key,
  slugs text[] not null,
  revision integer not null default 1
);
revoke all on ops_private.corp_hotel_orders from public, anon, authenticated;

-- The empty scope is the default catalog order. Individual destinations can override it.
create or replace function ops_private.corp_site_catalog()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('today', ops_private.corp_today(),
    'contact', (select jsonb_build_object('whatsapp', whatsapp, 'phone', phone, 'email', email)
                from public.corporate_settings where id = 1),
    'people', coalesce((select jsonb_agg(jsonb_build_object('kind', p.kind, 'name', p.name,
                          'phone', p.phone, 'whatsapp', p.whatsapp, 'note', p.note)
                          order by p.sort_no, p.name)
                          from public.corporate_contacts p where p.active and (p.kind in ('management', 'financial')
                            or (p.kind = 'reservation' and p.show_on_site))), '[]'),
    'order_revisions', coalesce((select jsonb_object_agg(destination, revision)
                                  from ops_private.corp_hotel_orders), '{}'),
    'hotels', coalesce((select jsonb_agg(
                          ops_private.corp_site_hotel_json(c.accommodation_id, false)
                          || jsonb_build_object('destination_rank', array_position(local_order.slugs, c.slug))
                          order by array_position(global_order.slugs, c.slug), c.sort_no, a.name, c.slug)
                        from public.corporate_hotels c
                        join public.accommodations a on a.id = c.accommodation_id
                        left join public.destinations d on d.id = a.destination_id
                        left join ops_private.corp_hotel_orders global_order on global_order.destination = ''
                        left join ops_private.corp_hotel_orders local_order on local_order.destination = d.name
                        where ops_private.corp_live(c.accommodation_id)), '[]'))
$$;

create function ops_private.corp_hotel_order_save(_destination text, _slugs text[], _revision integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  available text[];
  previous text[];
  current_revision integer;
  merged text[];
begin
  perform ops_private.corp_guard();
  if auth.uid() is null then raise exception 'سجّل الدخول الأول' using errcode = '42501'; end if;
  if _destination is null or _revision is null or coalesce(cardinality(_slugs), 0) = 0 then
    raise exception 'اختار الوجهة والفنادق';
  end if;

  perform pg_advisory_xact_lock(hashtext('corp_hotel_orders'), hashtext(_destination));
  select slugs, revision into previous, current_revision
    from ops_private.corp_hotel_orders where destination = _destination;
  if coalesce(current_revision, 0) <> _revision then
    raise exception 'الترتيب اتغيّر. افتح ترتيب الظهور من جديد وراجع التعديلات';
  end if;

  select array_agg(c.slug order by c.slug) into available
    from public.corporate_hotels c
    join public.accommodations a on a.id = c.accommodation_id
    left join public.destinations d on d.id = a.destination_id
    where (_destination = '' or d.name = _destination)
      and ops_private.corp_live(c.accommodation_id)
      and exists (select 1 from public.corporate_rate_periods p
                  where p.accommodation_id = c.accommodation_id and p.active
                    and p.date_to >= ops_private.corp_today());
  if available is distinct from array(select slug from unnest(_slugs) as slug order by slug) then
    raise exception 'قائمة الفنادق اتغيّرت. افتح ترتيب الظهور من جديد';
  end if;

  -- Keep the slots of temporarily unavailable hotels when the visible list is reordered.
  with slots as (
    select slug, pos, sum((slug = any(available))::int) over (order by pos) as visible_index
    from unnest(previous) with ordinality as old(slug, pos)
  )
  select coalesce(array_agg(case when slug = any(available) then _slugs[visible_index] else slug end
                            order by pos), '{}')
         || _slugs[(coalesce(max(visible_index), 0) + 1):]
    into merged from slots;

  insert into ops_private.corp_hotel_orders(destination, slugs, revision)
    values (_destination, merged, _revision + 1)
    on conflict (destination) do update set slugs = excluded.slugs, revision = excluded.revision;
end
$$;

create function public.corp_hotel_order_save(_destination text, _slugs text[], _revision integer)
returns void language sql security invoker set search_path = public as $$
  select ops_private.corp_hotel_order_save(_destination, _slugs, _revision)
$$;
revoke all on function ops_private.corp_hotel_order_save(text, text[], integer),
  public.corp_hotel_order_save(text, text[], integer) from public, anon, authenticated;
grant execute on function ops_private.corp_hotel_order_save(text, text[], integer),
  public.corp_hotel_order_save(text, text[], integer) to authenticated;
