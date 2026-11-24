-- Read-only batch view of booking-group settlements for one supplier.
-- Values remain separated by currency. A planned payment never becomes confirmed cash.
create or replace function ops_private.supplier_group_settlements(_supplier uuid)
returns jsonb
language plpgsql stable security definer set search_path=public
as $$
declare
  _row record;
  _items jsonb := '[]'::jsonb;
begin
  if _supplier is null then
    raise exception 'المورد مطلوب' using errcode='22023';
  end if;
  if not ((public.access_can('finance.view')
        or public.access_can('transfer_requests.approve'))
        and public.access_can('supplier_costs.view')) then
    raise exception 'لا توجد صلاحية لعرض تسوية المورد'
      using errcode='42501';
  end if;
  for _row in
    select min(r.id::text)::uuid as rid, t.currency::text as currency
    from public.reservation_line_totals t
    join public.reservations r on r.id=t.reservation_id
    where t.supplier_party_id=_supplier
      and r.status <> 'draft'
      and coalesce(ops_private.cancel_state(r.id),'approved')='approved'
    group by coalesce(r.group_id,r.id), t.currency::text
    order by t.currency::text, min(r.id::text)
  loop
    _items := _items || jsonb_build_array(
      ops_private.group_supplier_settlement(_row.rid,_supplier,_row.currency)
    );
  end loop;
  return _items;
end;
$$;
revoke all on function ops_private.supplier_group_settlements(uuid) from public,anon;
grant execute on function ops_private.supplier_group_settlements(uuid) to authenticated;

create or replace function public.supplier_group_settlements(_supplier uuid)
returns jsonb
language sql stable security invoker set search_path=public
as $$
  select ops_private.supplier_group_settlements(_supplier);
$$;
revoke all on function public.supplier_group_settlements(uuid) from public,anon;
grant execute on function public.supplier_group_settlements(uuid) to authenticated;
