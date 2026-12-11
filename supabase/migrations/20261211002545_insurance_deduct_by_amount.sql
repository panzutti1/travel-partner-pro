-- «اخصم من التأمين» by one amount (owner 2026-12-11, «روايه ان الغردقه»): instead of typing an amount on every
-- booking, finance / GM can type ONE amount. `supplier_pool_apply` (insurance only) takes a single item
-- {"auto": true, "amount": n} and spreads it itself: first the dues on the account (`adj_open`), then the
-- bookings we still owe him, earliest service first (cost − paid − open payment requests, never above it);
-- whatever is left (we owe him nothing, or less than the amount) stays his money and moves from the «تأمين»
-- pool to the «رصيد» pool (logged as an item {"balance": true}; no allocation, no ledger entry — the same
-- move «مديونية على الحساب» already makes). Everything else (permission, reason, idempotency, pool limit)
-- is the existing code. One more fix for both ways of deducting: a payment document already allocated on a
-- booking can't take a second allocation there (`fin_private.alloc` refuses), so a later deduction on the same
-- booking releases that allocation (`fin_private.release_allocation`, kept in the history) and allocates the sum. The supplier statement line now reads «خصم من التأمين مبلغ X بتاريخ D — اللي علينا
-- للمورد نقص X [— وY اتحولت لرصيدنا عند المورد] — السبب».
DO $mig$
DECLARE
  src text; n int; i int;
  pats text[][] := ARRAY[
    ARRAY['avail numeric; word text; acct numeric := 0;',
          'avail numeric; word text; acct numeric := 0; exp jsonb := ''[]''; rec record; rest numeric; prev public.fin_allocations;'],
    ARRAY['  PERFORM fin_private.lock_party(_party, ''supplier'');
',
          '  PERFORM fin_private.lock_party(_party, ''supplier'');
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_items) v WHERE v ? ''balance'') THEN
    RAISE EXCEPTION ''الصنف ده مش متاح'' USING ERRCODE = ''22023'';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_items) v WHERE coalesce(v->>''auto'', '''') = ''true'') THEN
    IF _pool <> ''insurance'' THEN RAISE EXCEPTION ''الخصم بمبلغ واحد للتأمين بس'' USING ERRCODE = ''23514''; END IF;
    IF jsonb_array_length(_items) <> 1 THEN RAISE EXCEPTION ''اكتب مبلغ واحد بس'' USING ERRCODE = ''22023''; END IF;
    rest := round(coalesce(nullif(_items->0->>''amount'', ''''), ''0'')::numeric, 2);
    IF rest <= 0 THEN RAISE EXCEPTION ''اكتب المبلغ اللي هيتخصم'' USING ERRCODE = ''23514''; END IF;
    IF rest > coalesce((SELECT x.insurance FROM ops_private.sup_pools(_party, cur) x), 0) + 0.004 THEN
      RAISE EXCEPTION ''التأمين اللي عند المورد مش مكفي (عنده % %)'',
        greatest(coalesce((SELECT x.insurance FROM ops_private.sup_pools(_party, cur) x), 0), 0), cur USING ERRCODE = ''23514'';
    END IF;
    -- 1) the dues on his account (opening balance / additions), 2) the bookings, earliest service first
    room := greatest(round(fin_private.adj_open(_party, ''supplier'', cur), 2), 0);
    take := least(rest, room);
    IF take > 0 THEN
      exp := exp || jsonb_build_array(jsonb_build_object(''account'', true, ''amount'', take));
      rest := rest - take;
    END IF;
    FOR rec IN
      SELECT r.id,
             round(sum(t.cost_total) - fin_private.sup_paid(r.id, _party, cur)
                   - coalesce((SELECT sum(q.amount) FROM public.transfer_requests q
                                WHERE q.reservation_id = r.id AND q.purpose = ''supplier_deposit''
                                  AND q.status IN (''pending'', ''approved'') AND q.currency::text = cur), 0), 2) AS open_
        FROM public.reservations r
        JOIN public.reservation_line_totals t ON t.reservation_id = r.id AND t.supplier_party_id = _party AND t.currency = cur
       GROUP BY r.id
       ORDER BY coalesce(ops_private.hb_start(r.id), r.created_at::date), r.created_at, r.id
    LOOP
      EXIT WHEN rest <= 0;
      CONTINUE WHEN rec.open_ <= 0;
      take := least(rest, rec.open_);
      exp := exp || jsonb_build_array(jsonb_build_object(''reservation'', rec.id, ''amount'', take));
      rest := rest - take;
    END LOOP;
    IF rest > 0 THEN
      exp := exp || jsonb_build_array(jsonb_build_object(''balance'', true, ''amount'', rest));
    END IF;
    _items := exp;
  END IF;
'],
    ARRAY['      PERFORM fin_private.alloc(d, rid, take, ''خصم من '' || word || '' — '' || left(why, 200));',
          '      SELECT * INTO prev FROM public.fin_allocations fa
       WHERE fa.document_id = d.id AND fa.reservation_id = rid AND fa.status = ''active'';
      IF prev.id IS NOT NULL THEN
        -- the same payment already sits on this booking (an earlier deduction): release it and allocate the sum
        PERFORM fin_private.release_allocation(prev.id, ''ضم خصم جديد على نفس الحجز — '' || left(why, 150));
        PERFORM fin_private.alloc(d, rid, prev.amount + take, ''خصم من '' || word || '' — '' || left(why, 200));
      ELSE
        PERFORM fin_private.alloc(d, rid, take, ''خصم من '' || word || '' — '' || left(why, 200));
      END IF;'],
    ARRAY['    rid := nullif(it->>''reservation'', '''')::uuid;',
          '    IF coalesce(it->>''balance'', '''') = ''true'' THEN
      amt := round(coalesce(nullif(it->>''amount'', ''''), ''0'')::numeric, 2);
      CONTINUE WHEN amt = 0;
      total := total + amt;
      done := done || jsonb_build_array(jsonb_build_object(''balance'', true, ''ref'', ''رصيدنا عند المورد'', ''amount'', amt));
      CONTINUE;
    END IF;
    rid := nullif(it->>''reservation'', '''')::uuid;']
  ];
BEGIN
  IF position('exp jsonb' in pg_get_functiondef('ops_private.supplier_pool_apply(uuid,uuid,text,text,jsonb,text)'::regprocedure)) > 0 THEN RETURN; END IF;
  src := pg_get_functiondef('ops_private.supplier_pool_apply(uuid,uuid,text,text,jsonb,text)'::regprocedure);
  FOR i IN 1 .. array_length(pats, 1) LOOP
    n := (length(src) - length(replace(src, pats[i][1], ''))) / length(pats[i][1]);
    IF n <> 1 THEN RAISE EXCEPTION 'deduct by amount patch %: % matches', i, n; END IF;
    src := replace(src, pats[i][1], pats[i][2]);
  END LOOP;
  EXECUTE src;

  -- the statement line: amount, date, and what it did to what we owe him
  src := pg_get_functiondef('fin_private.statement_entries_base(uuid,text,text)'::regprocedure);
  IF position('بتاريخ' in src) = 0 THEN
    pats := ARRAY[
      ARRAY['|| '' '' || to_char(u.amount, ''FM999,999,999,990.##'') || '' '' || u.currency, nullif(u.reason, '''')',
            '|| '' مبلغ '' || to_char(u.amount, ''FM999,999,999,990.00'') || '' '' || u.currency
                          || '' بتاريخ '' || to_char((u.created_at AT TIME ZONE ''Africa/Cairo'')::date, ''DD/MM/YYYY''),
                 CASE WHEN o.owed > 0 THEN ''اللي علينا للمورد نقص '' || to_char(o.owed, ''FM999,999,999,990.00'') || '' '' || u.currency END,
                 CASE WHEN o.bal > 0 THEN to_char(o.bal, ''FM999,999,999,990.00'') || '' '' || u.currency || '' اتحولت لرصيدنا عند المورد'' END,
                 nullif(u.reason, '''')'],
      ARRAY['FROM public.supplier_insurance_uses u WHERE _side = ''supplier''',
            'FROM public.supplier_insurance_uses u
    CROSS JOIN LATERAL (SELECT coalesce(sum((x->>''amount'')::numeric) FILTER (WHERE coalesce(x->>''balance'', '''') <> ''true''), 0) AS owed,
                               coalesce(sum((x->>''amount'')::numeric) FILTER (WHERE x->>''balance'' = ''true''), 0) AS bal
                          FROM jsonb_array_elements(u.items) x) o
    WHERE _side = ''supplier''']
    ];
    FOR i IN 1 .. array_length(pats, 1) LOOP
      n := (length(src) - length(replace(src, pats[i][1], ''))) / length(pats[i][1]);
      IF n <> 1 THEN RAISE EXCEPTION 'statement patch %: % matches', i, n; END IF;
      src := replace(src, pats[i][1], pats[i][2]);
    END LOOP;
    EXECUTE src;
  END IF;
END
$mig$;
