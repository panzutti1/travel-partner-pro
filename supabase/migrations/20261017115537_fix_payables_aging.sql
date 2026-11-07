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