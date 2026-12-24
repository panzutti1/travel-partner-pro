-- Create or attach a room type in one transaction, under the caller's existing RLS.
create or replace function public.contract_attach_room(
  _hotel uuid, _existing uuid, _code text, _name text, _occupancy integer, _children integer
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  room_id uuid;
begin
  if not coalesce(public.access_can('corporate.manage'), false)
     or not coalesce(public.access_can('hotels.manage'), false) then
    raise exception 'مطلوب صلاحية إدارة الفنادق وأسعار الشركات.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.accommodations where id = _hotel) then
    raise exception 'الفندق غير متاح.';
  end if;

  if _existing is not null then
    select id into room_id from public.room_types where id = _existing and is_active;
    if room_id is null then raise exception 'نوع الغرفة غير متاح.'; end if;
  else
    insert into public.room_types(code, name_ar, base_occupancy, max_children, sort_order, is_active)
    values (upper(btrim(_code)), btrim(_name), _occupancy, _children, 100, true)
    on conflict (code) do nothing returning id into room_id;
    if room_id is null then
      select id into room_id from public.room_types
      where code = upper(btrim(_code)) and name_ar = btrim(_name)
        and base_occupancy = _occupancy and max_children = _children and is_active;
      if room_id is null then
        raise exception 'الكود مستخدم لنوع مختلف أو غير نشط. اختار نوع موجود أو استخدم كود تاني.';
      end if;
    end if;
  end if;

  insert into public.accommodation_room_types(accommodation_id, room_type_id, is_active)
  values (_hotel, room_id, true)
  on conflict (accommodation_id, room_type_id) do update set is_active = true
    where not accommodation_room_types.is_active;
  return room_id;
end;
$$;

revoke all on function public.contract_attach_room(uuid,uuid,text,text,integer,integer) from public, anon;
grant execute on function public.contract_attach_room(uuid,uuid,text,text,integer,integer) to authenticated;
