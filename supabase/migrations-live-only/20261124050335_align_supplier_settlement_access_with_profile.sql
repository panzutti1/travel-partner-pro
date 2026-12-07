-- Valley X: first additive, read-only group supplier settlement implementation.
-- IMPORTANT: reviewed on a Git branch only; DO NOT apply to production until tested.
-- This deliberately does not alter posted financial documents, booking stages, or ledgers.
--
-- One logical booking = COALESCE(reservations.group_id, reservations.id).
-- All amounts are returned in the requested ORIGINAL currency (no silent FX conversion).
-- "confirmed" excludes pending/rejected transfer checks; "planned" is only a forecast.
--
-- Apply with the normal reviewed migration process after verification on a staging database.

create or replace function ops_private.group_supplier_settlement(
  _reservation uuid, _supplier uuid, _currency text
) returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  _root uuid;
  _customer uuid;
  _row record;
  _cost numeric := 0;
  _sell numeric := 0;
  _supplier_paid numeric := 0;
  _direct_confirmed numeric := 0;
  _direct_planned numeric := 0;
  _missing_cost integer := 0;
  _service_count integer := 0;
  _outstanding numeric;
  _expected numeric;
begin
  if not (public.access_can('supplier_costs.view') and public.access_can('suppliers.view')) then
    raise exception 'لا توجد صلاحية لعرض تسوية المورد'
      using errcode = '42501';
  end if;

  if _supplier is null or _currency is null or btrim(_currency) = '' then
    raise exception 'يجب تحديد المورد والعملة'
      using errcode = '22023';
  end if;

  select coalesce(r.group_id, r.id), r.customer_party_id
    into _root, _customer
  from public.reservations r where r.id = _reservation;

  if _root is null then
    raise exception 'الحجز غير موجود' using errcode = 'P0002';
  end if;

  -- Group by service reservation, never by customer alone.
  -- The same supplier can serve several periods of one booking.
  for _row in
    select r.id rid, r.customer_party_id, r.status,
           count(t.line_id) lines,
           count(*) filter (where t.cost_total is null) missing_cost,
           sum(t.cost_total) cost,
           sum(t.sell_total) sell
    from public.reservations r
    join public.reservation_line_totals t on t.reservation_id = r.id
    where coalesce(r.group_id, r.id) = _root
      and t.supplier_party_id = _supplier
      and t.currency::text = _currency
      and r.status <> 'draft'
      and coalesce(ops_private.cancel_state(r.id), 'approved') = 'approved'
    group by r.id, r.customer_party_id, r.status
  loop
    if _row.customer_party_id is distinct from _customer then
      raise exception 'الحجز المجمع مرتبط بأكثر من عميل؛ لا يمكن تسويته'
        using errcode = '23514';
    end if;

    _service_count := _service_count + _row.lines;
    _missing_cost := _missing_cost + _row.missing_cost;
    _cost := _cost + coalesce(_row.cost, 0);
    _sell := _sell + coalesce(_row.sell, 0);

    -- A posted document alone isn't sufficient: bank transfers may await confirmation.
    select _supplier_paid + coalesce(sum(case when a.side = 'supplier' then a.amount else 0 end), 0),
           _direct_confirmed + coalesce(sum(case when a.side = 'direct' then a.amount else 0 end), 0)
      into _supplier_paid, _direct_confirmed
    from public.fin_allocations a
    join public.fin_documents d on d.id = a.document_id
    where a.reservation_id = _row.rid
      and a.supplier_party_id = _supplier
      and a.currency::text = _currency
      and a.status = 'active'
      and a.side in ('supplier', 'direct')
      and d.status = 'posted'
      and coalesce(fin_private.transfer_state(d.id), 'confirmed')
          not in ('pending', 'rejected');

    -- A planned hotel collection is not a confirmed payment.
    -- Existing helper avoids already recorded hotel-collection plans.
    if ops_private.pay_supplier(_row.rid) = _supplier then
      _direct_planned := _direct_planned
                         + coalesce(ops_private.sup_collect_planned(_row.rid), 0);
    end if;
  end loop;

  if _missing_cost > 0 then
    return jsonb_build_object(
      'group_id', _root, 'supplier_id', _supplier, 'currency', _currency,
      'status', 'incomplete_cost', 'services', _service_count,
      'missing_cost_lines', _missing_cost,
      'supplier_paid_confirmed', round(_supplier_paid, 2),
      'direct_collected_confirmed', round(_direct_confirmed, 2),
      'direct_collection_planned', round(_direct_planned, 2),
      'supplier_remaining_confirmed', null,
      'supplier_remaining_expected', null
    );
  end if;

  _outstanding := _cost - _supplier_paid - _direct_confirmed;
  _expected := _outstanding - _direct_planned;

  return jsonb_build_object(
    'group_id', _root, 'supplier_id', _supplier, 'currency', _currency,
    'status', case when _service_count = 0 then 'no_supplier_services' else 'ok' end,
    'services', _service_count,
    'sell_for_supplier_services', round(_sell, 2),
    'supplier_cost', round(_cost, 2),
    'supplier_paid_confirmed', round(_supplier_paid, 2),
    'direct_collected_confirmed', round(_direct_confirmed, 2),
    'direct_collection_planned', round(_direct_planned, 2),
    'supplier_remaining_confirmed', round(greatest(_outstanding, 0), 2),
    'our_credit_confirmed', round(greatest(-_outstanding, 0), 2),
    'supplier_remaining_expected', round(greatest(_expected, 0), 2),
    'our_credit_expected', round(greatest(-_expected, 0), 2),
    'missing_cost_lines', 0
  );
end;
$$;

revoke all on function ops_private.group_supplier_settlement(uuid, uuid, text)
  from public, anon;
grant execute on function ops_private.group_supplier_settlement(uuid, uuid, text)
  to authenticated;

-- Invoker wrapper follows the existing project's RPC convention.
create or replace function public.group_supplier_settlement(
  _reservation uuid, _supplier uuid, _currency text
) returns jsonb
language sql stable security invoker
set search_path = public
as $$
  select ops_private.group_supplier_settlement(_reservation, _supplier, _currency);
$$;
revoke all on function public.group_supplier_settlement(uuid, uuid, text)
  from public, anon;
grant execute on function public.group_supplier_settlement(uuid, uuid, text)
  to authenticated;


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
  if not (public.access_can('supplier_costs.view') and public.access_can('suppliers.view')) then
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
