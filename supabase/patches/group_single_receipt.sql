-- Valley X — grouped booking: one financial receipt per physical payment.
-- REVIEW-ONLY PATCH. Do not apply on production before rollback-only integration tests.
-- This replaces only the group payment private implementation; other receipt flows stay untouched.
-- Bank transfer confirmation remains at the document level via ONE fin_transfer_checks row.
--
-- IMPORTANT: One receipt has ONE currency. An incoming payment that spans mixed
-- booking currencies is rejected explicitly rather than silently issuing multiple
-- documents or blending currencies without a traceable conversion.

create or replace function ops_private.booking_group_pay_base(
  _key uuid, _reservation uuid, _p jsonb
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  r public.reservations;
  rids uuid[];
  done jsonb;
  pay jsonb;
  left_cur numeric;
  doc_amt numeric;
  amt numeric;
  pass integer;
  i integer;
  rid uuid;
  mon record;
  pl public.reservation_payment_plans;
  a public.cash_accounts;
  method_ public.payment_methods;
  d public.fin_documents;
  cap numeric;
  fx numeric;
  n integer := 0;
  pre_n integer := 0;
  cur text;
  bal numeric;
  used numeric;
  total numeric := 0;
  planned jsonb;
  planned_for_rid numeric;
  entry record;
  customer uuid;
  key_for_receipt uuid;
  physical_amount numeric;
  docs jsonb := '[]'::jsonb;
begin
  if not (public.access_can('hotel_bookings.manage')
          or public.access_can('receipts.create')) then
    raise exception 'تسجيل الدفع لفريق الحجوزات أو المالية'
      using errcode = '42501';
  end if;
  if _key is null then
    raise exception 'مفتاح الدفعة مفقود؛ أعد تحميل الصفحة' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(_key::text, 11));
  select k.result into done from public.booking_pay_keys k where k.idem_key = _key;
  if done is not null then
    return done || jsonb_build_object('replayed', true);
  end if;

  select * into r from public.reservations where id = _reservation;
  if r.id is null then raise exception 'الحجز غير موجود' using errcode = '23503'; end if;
  customer := r.customer_party_id;
  if r.group_id is not null and exists (
    select 1 from public.reservations sibling
     where sibling.group_id = r.group_id
       and sibling.customer_party_id is distinct from customer
  ) then
    raise exception 'فترات المجموعة لا تخص نفس العميل' using errcode = '23514';
  end if;
  perform fin_private.lock_party(customer, 'customer');

  select array_agg(x.id order by x.start_d nulls last, x.ref) into rids
  from (
    select rr.id, rr.ref, coalesce(s.check_in, e.service_date) start_d
    from public.reservations rr
    join public.hotel_bookings h on h.reservation_id = rr.id
    left join public.reservation_stays s on s.id = h.stay_id
    left join public.reservation_extras e on e.id = h.extra_id
    where (rr.id = r.id or (r.group_id is not null and rr.group_id = r.group_id))
      and rr.customer_party_id = customer
      and h.stage in ('awaiting', 'hotel_confirmation', 'confirmed', 'checked_in')
  ) x;

  if rids is null then
    raise exception 'مفيش خدمة شغالة في الحجز ده' using errcode = '23514';
  end if;

  -- Lock all document idempotency keys before taking reservation/account row locks.
  -- This avoids acquiring new document locks after account locks for multiple payments.
  for pay in
    select value from jsonb_array_elements(coalesce(_p->'payments', '[]'::jsonb))
  loop
    physical_amount := coalesce(nullif(pay->>'amount','')::numeric, 0);
    continue when physical_amount <= 0;
    perform fin_private.check_amount(physical_amount);
    pre_n := pre_n + 1;
    key_for_receipt := md5(_key::text || ':' || pre_n || ':group-receipt')::uuid;
    d := fin_private.existing(key_for_receipt, 'receipt');
    if d.id is not null then
      raise exception 'مفتاح سند المجموعة مستخدم بالفعل بدون تسجيل العملية؛ راجع المالية'
        using errcode = '23505';
    end if;
  end loop;

  -- Lock all eligible periods before posting; revalidate operational stages.
  for i in 1 .. cardinality(rids) loop
    perform ops_private.hb_lock(rids[i], array['awaiting', 'hotel_confirmation', 'confirmed', 'checked_in']);
  end loop;

  -- Existing confirmed customer-credit allocation behavior, unchanged.
  if jsonb_typeof(_p->'use_balance') = 'object' then
    for cur, bal in
      select key, value::text::numeric from jsonb_each(_p->'use_balance')
    loop
      continue when bal is null or bal <= 0;
      for i in 1 .. cardinality(rids) loop
        exit when bal <= 0;
        continue when (ops_private.hb_money(rids[i])).currency <> cur;
        used := ops_private.pay_use_balance(rids[i], bal);
        bal := bal - used;
        total := total + used;
      end loop;
    end loop;
  end if;

  for pay in
    select value from jsonb_array_elements(coalesce(_p->'payments', '[]'::jsonb))
  loop
    physical_amount := coalesce(nullif(pay->>'amount','')::numeric, 0);
    if physical_amount > 0 then perform fin_private.check_amount(physical_amount); end if;
    continue when physical_amount <= 0;
    n := n + 1;

    -- The financial document is denominated in the booking's currency.
    -- There must be exactly one service currency for a single physical receipt.
    cur := null;
    for i in 1 .. cardinality(rids) loop
      select * into mon from ops_private.hb_money(rids[i]);
      if mon.currency is null then
        raise exception 'عملة إحدى فترات الحجز غير محددة' using errcode = '23514';
      end if;
      if cur is null then cur := mon.currency;
      elsif cur <> mon.currency then
        raise exception 'لا يمكن إصدار سند قبض واحد لفترات بعملات مختلفة. سجل دفعة منفصلة لكل عملة'
          using errcode = '23514';
      end if;
    end loop;

    select * into a from fin_private.active_account(nullif(pay->>'account_id','')::uuid, null);
    if a.code like 'NET-%' then
      raise exception 'اختر حساب الشركة أو الخزينة' using errcode = '23514';
    end if;
    method_ := fin_private.check_method(
      nullif(pay->>'method_id','')::uuid, coalesce(pay->>'transfer_ref',''), false
    );
    if a.kind = 'cashbox' then
      if method_.kind <> 'cash' then
        raise exception 'الدفع في الخزينة يكون نقديًا' using errcode = '23514';
      end if;
      if btrim(coalesce(pay->>'receiver','')) = '' then
        raise exception 'اكتب اسم مستلم المبلغ في الخزينة' using errcode = '23514';
      end if;
    else
      if method_.kind = 'cash' then
        raise exception 'اختر طريقة التحويل للحساب البنكي/المحفظة' using errcode = '23514';
      end if;
      if btrim(coalesce(pay->>'transfer_ref','')) = '' then
        raise exception 'اكتب رقم التحويل' using errcode = '23514';
      end if;
    end if;

    fx := case when cur = a.currency then 1
               else ops_private.fx_cross(cur, a.currency, ops_private.hb_today()) end;
    if fx is null or fx <= 0 then
      raise exception 'مفيش سعر صرف بين % و % — سجّله من أسعار الصرف',
        cur, a.currency using errcode = '23514';
    end if;

    doc_amt := round(physical_amount / fx, 2);
    perform fin_private.check_amount(doc_amt);
    left_cur := doc_amt;
    planned := '[]'::jsonb;

    -- Two-pass reservation order matches the original group-pay logic:
    -- first money not reserved for arrival/hotel, then arrival portions.
    for pass in 2 .. 3 loop
      for i in 1 .. cardinality(rids) loop
        exit when left_cur <= 0;
        rid := rids[i];
        select * into mon from ops_private.hb_money(rid);
        select * into pl from public.reservation_payment_plans
         where reservation_id = rid;

        select coalesce(sum((e->>'amount')::numeric), 0) into planned_for_rid
        from jsonb_array_elements(planned) e
        where (e->>'reservation_id')::uuid = rid;

        cap := case pass
          when 2 then mon.due - coalesce(pl.arrival_amount,0)
                       - coalesce(pl.hotel_amount,0) - mon.paid - planned_for_rid
          else mon.due - coalesce(pl.hotel_amount,0)
                    - mon.paid - planned_for_rid
        end;
        amt := least(left_cur, greatest(round(cap, 2), 0));
        continue when amt <= 0;
        planned := planned || jsonb_build_array(
          jsonb_build_object('reservation_id', rid, 'amount', amt)
        );
        left_cur := round(left_cur - amt, 2);
      end loop;
    end loop;

    if left_cur > 0 then
      raise exception 'الدفعة % أكبر من الباقي على الحجز بـ % %',
        n, round(left_cur * fx,2), a.currency using errcode = '23514';
    end if;

    key_for_receipt := md5(_key::text || ':' || n || ':group-receipt')::uuid;
    d := fin_private.insert_doc_fx(
      key_for_receipt, 'receipt', 'posted', customer, null,
      a.id, null, method_.id, cur, doc_amt,
      ops_private.hb_today(), coalesce(pay->>'transfer_ref',''),
      coalesce(pay->>'receiver',''),
      'دفعة واحدة للحجز المجمع — ' || r.ref
        || case when cur = a.currency then '' else
          ' (' || physical_amount || ' ' || a.currency || ' بسعر ' || round(fx, 4) || ')' end,
      '', '[]'::jsonb, null, case when cur = a.currency then null else fx end
    );

    -- Exactly one cash movement, even when the receipt is allocated across periods.
    perform fin_private.move(d.id, a, 1::smallint, physical_amount, d.doc_date);

    -- Collapse pass-2/pass-3 entries: fin_private.alloc refuses duplicate
    -- allocations for one document and reservation by design.
    for entry in
      select (x->>'reservation_id')::uuid as reservation_id,
             sum((x->>'amount')::numeric) as amount,
             min(array_position(rids, (x->>'reservation_id')::uuid)) as ord
      from jsonb_array_elements(planned) x
      group by (x->>'reservation_id')::uuid
      order by ord
    loop
      perform fin_private.alloc(d, entry.reservation_id,
          entry.amount, 'توزيع سند حجز مجمع');
    end loop;

    if a.kind <> 'cashbox' then
      -- Confirmation is document-wide. Period allocations are discoverable
      -- through fin_allocations; reservation_id here is a legacy anchor.
      insert into public.fin_transfer_checks(document_id, reservation_id, party_id)
      values (d.id, rids[1], customer);
    end if;

    total := total + physical_amount;
    docs := docs || jsonb_build_array(
      jsonb_build_object('id', d.id, 'ref', d.ref, 'amount', doc_amt,
                         'currency', cur, 'account_amount', physical_amount,
                         'account_currency', a.currency)
    );
  end loop;

  if total <= 0 then
    raise exception 'اكتب المبلغ اللي العميل دفعه' using errcode = '22023';
  end if;

  done := jsonb_build_object(
    'reservation', r.id, 'services', cardinality(rids),
    'payments', n, 'receipts', docs
  );
  insert into public.booking_pay_keys(idem_key, reservation_id, result)
  values (_key, r.id, done);
  return done;
end;
$$;
