create or replace function public._units(_unit public.pricing_unit, _rooms int, _adults int, _children int, _nights int)
returns int language sql immutable as $$
  select case _unit
    when 'per_room_night' then _rooms * _nights
    when 'per_person_night' then (_adults + _children) * _nights
    else _rooms end;
$$;