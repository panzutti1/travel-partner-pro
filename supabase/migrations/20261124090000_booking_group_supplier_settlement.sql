-- One commercial booking = one booking group (reservations.group_id; a booking without a group is its
-- own group). Its periods stay separate reservations for operations (dates, rooms, stages, check-in),
-- but what we owe the supplier is settled per (booking group × supplier × currency).
--
-- Root causes fixed (audit 2026-11-24, example R26-00771 / 00772 / 00773, cost 55,000, planned
-- collection at the hotel 36,900 → expected payable 18,100):
--   1. tr_deposit_room / tr_create capped and de-duplicated supplier requests per period, so
--      R26-00773 offered 24,000 and three periods could each get a request.
--   2. supplier_payables() and the profile's «مستحق ندفعه» listed one row per period.
--   3. pay_hotel_part sent what the hotel collected above a period's cost to the supplier's oldest
--      bookings (any customer) instead of the other periods of the same booking first.
--   4. group_supplier_settlement / supplier_group_settlements existed only in the live database
--      (no migration) and nothing that creates a payment used them.
--
-- Nothing posted is rewritten: no document, allocation or ledger row is changed by this migration.
-- Requests already open keep their amounts; they are counted against the group from now on.

-- ------------------------------------------------------------------ 1. the one formula
CREATE OR REPLACE FUNCTION ops_private.group_settle_core(_root uuid, _supplier uuid, _currency text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
-- No permission check here: internal. Callers decide who sees what.
-- Periods counted: not draft, sent to the supplier (stage <> 'awaiting'), and not cancelled unless the
-- cancellation was settled («تمام» in «الإلغاء»; its supplier fee is then owed).
DECLARE
  c record; cust uuid; mixed boolean := false; days int;
  v_cost numeric := 0; v_sell numeric := 0; v_company numeric := 0; v_direct numeric := 0; v_offset numeric := 0;
  v_planned numeric := 0; v_requests numeric := 0; v_missing int := 0; v_lines int := 0;
  x_company numeric; x_direct numeric; x_offset numeric;
  v_cust_due numeric := 0; v_cust_paid numeric := 0; v_cust_pending numeric := 0;
  ids uuid[] := '{}'; refs text[] := '{}'; rep uuid; rep_ref text; rep_title text;
  v_due date; v_start date; v_end date; live int := 0; outst numeric; expct numeric; st text; ok boolean;
BEGIN
  SELECT payment_due_days INTO days FROM public.parties WHERE id = _supplier;
  FOR c IN
    SELECT r.id rid, r.ref, r.customer_party_id cust, coalesce(hb.stage, r.status) stage, hb.supplier_due_date fixed,
           coalesce(s.check_in, e.service_date) sd, coalesce(s.check_out, e.service_date) ed,
           CASE WHEN hb.kind = 'hotel' THEN a.name
                WHEN e.service_kind = 'hotel' THEN coalesce(nullif(e.details->>'hotel_name', ''), e.description)
                ELSE e.description END title,
           count(t.line_id) lines, count(*) FILTER (WHERE t.cost_total IS NULL) missing,
           sum(t.cost_total) cost, sum(t.sell_total) sell
      FROM public.reservations r
      JOIN public.reservation_line_totals t
        ON t.reservation_id = r.id AND t.supplier_party_id = _supplier AND t.currency::text = _currency
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
      LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
     WHERE coalesce(r.group_id, r.id) = _root
       AND r.status <> 'draft'
       AND coalesce(hb.stage, '') <> 'awaiting'
       AND coalesce(ops_private.cancel_state(r.id), 'approved') = 'approved'
     GROUP BY r.id, r.ref, r.customer_party_id, hb.stage, r.status, hb.supplier_due_date,
              s.check_in, s.check_out, e.service_date, hb.kind, a.name, e.description, e.service_kind, e.details
     ORDER BY coalesce(s.check_in, e.service_date) NULLS LAST, r.ref
  LOOP
    IF cust IS NULL THEN cust := c.cust; ELSIF cust IS DISTINCT FROM c.cust THEN mixed := true; END IF;
    ids := ids || c.rid; refs := refs || c.ref;
    v_lines := v_lines + c.lines; v_missing := v_missing + c.missing;
    v_cost := v_cost + coalesce(c.cost, 0); v_sell := v_sell + coalesce(c.sell, 0);
    v_start := least(v_start, c.sd); v_end := greatest(v_end, c.ed);
    rep_title := coalesce(rep_title, c.title);
    -- the period a new request is attached to: the first one still to be executed
    IF c.stage NOT IN ('checked_in', 'cancelled') THEN
      live := live + 1;
      IF rep IS NULL THEN rep := c.rid; rep_ref := c.ref; END IF;
    END IF;
    v_due := least(v_due, coalesce(c.fixed, (ops_private.sup_schedule(c.rid)->'next'->>'due_date')::date,
                                   c.sd - coalesce(days, 3)));

    -- confirmed money towards his cost, by what it is (a planned collection is never in here):
    --   company: transfers / cash we paid him; direct: what the guest paid him (direct payment, or our
    --   NET supplier_payment for the part above a period's cost — method hotel_cash); offset: netting.
    SELECT coalesce(sum(al.amount) FILTER (WHERE al.side = 'supplier' AND coalesce(pm.code, '') NOT IN ('hotel_cash', 'netting')), 0),
           coalesce(sum(al.amount) FILTER (WHERE al.side = 'direct' OR (al.side = 'supplier' AND pm.code = 'hotel_cash')), 0),
           coalesce(sum(al.amount) FILTER (WHERE al.side = 'supplier' AND pm.code = 'netting'), 0)
      INTO x_company, x_direct, x_offset
      FROM public.fin_allocations al
      JOIN public.fin_documents d ON d.id = al.document_id
      LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
     WHERE al.reservation_id = c.rid AND al.supplier_party_id = _supplier AND al.currency::text = _currency
       AND al.status = 'active' AND al.side IN ('supplier', 'direct') AND d.status = 'posted'
       AND coalesce(fin_private.transfer_state(d.id), 'confirmed') NOT IN ('pending', 'rejected');
    v_company := v_company + x_company; v_direct := v_direct + x_direct; v_offset := v_offset + x_offset;

    IF ops_private.pay_supplier(c.rid) = _supplier THEN
      v_planned := v_planned + coalesce(ops_private.sup_collect_planned(c.rid), 0);
    END IF;
    v_requests := v_requests + coalesce((
      SELECT sum(q.amount) FROM public.transfer_requests q
       WHERE q.reservation_id = c.rid AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved')
         AND q.currency::text = _currency), 0);
  END LOOP;

  -- the customer side of the whole booking (every supplier), same currency
  SELECT coalesce(sum(fin_private.cust_due(r.id, _currency)), 0), coalesce(sum(fin_private.cust_paid(r.id, _currency)), 0),
         coalesce(sum(fin_private.cust_pending(r.id, _currency)), 0)
    INTO v_cust_due, v_cust_paid, v_cust_pending
    FROM public.reservations r
   WHERE coalesce(r.group_id, r.id) = _root AND r.status <> 'draft';

  st := CASE WHEN coalesce(array_length(ids, 1), 0) = 0 THEN 'no_supplier_services'
             WHEN mixed THEN 'mixed_customers'
             WHEN v_missing > 0 THEN 'incomplete_cost'
             ELSE 'ok' END;
  ok := st = 'ok';
  -- Owner's rule 2026-11-24 (one number everywhere): what the customer pays the hotel directly, as agreed,
  -- is not our liability from day one. Payable = cost − our payments − collections recorded − offsets −
  -- the agreed collection not recorded yet. «لينا عنده» only from money actually recorded.
  outst := v_cost - v_company - v_direct - v_offset;      -- recorded money only
  expct := outst - v_planned;                               -- the one number
  RETURN jsonb_build_object(
    'group_id', _root, 'supplier_id', _supplier, 'currency', _currency, 'status', st,
    'services', v_lines, 'periods', coalesce(array_length(ids, 1), 0), 'live_periods', live,
    'reservation_ids', to_jsonb(ids), 'refs', to_jsonb(refs),
    'request_reservation_id', coalesce(rep, ids[1]), 'request_ref', coalesce(rep_ref, refs[1]),
    'customer_id', cust, 'customer_name', (SELECT name FROM public.parties WHERE id = cust),
    'title', rep_title, 'hotel_name', rep_title, 'start', v_start, 'end', v_end, 'due_date', v_due,
    'sell_for_supplier_services', round(v_sell, 2),
    'supplier_cost', CASE WHEN v_missing = 0 THEN round(v_cost, 2) END,
    'gross_profit', CASE WHEN v_missing = 0 THEN round(v_sell - v_cost, 2) END,
    'supplier_paid_confirmed', round(v_company, 2),
    'direct_collected_confirmed', round(v_direct, 2),
    'offset_confirmed', round(v_offset, 2),
    'direct_collection_planned', round(v_planned, 2),
    'customer_pays_hotel', round(v_planned, 2),
    'requests_open', round(v_requests, 2),
    'supplier_payable', CASE WHEN ok THEN round(greatest(expct, 0), 2) END,
    'our_credit', CASE WHEN ok THEN round(greatest(-outst, 0), 2) END,
    -- older keys, kept equal to the one number (no «مؤكد / متوقع» split any more)
    'supplier_remaining_confirmed', CASE WHEN ok THEN round(greatest(expct, 0), 2) END,
    'supplier_remaining_expected', CASE WHEN ok THEN round(greatest(expct, 0), 2) END,
    'our_credit_confirmed', CASE WHEN ok THEN round(greatest(-outst, 0), 2) END,
    'our_credit_expected', CASE WHEN ok THEN round(greatest(-outst, 0), 2) END,
    'request_room', CASE WHEN ok THEN round(greatest(expct - v_requests, 0), 2) END,
    'missing_cost_lines', v_missing,
    'customer_due', round(v_cust_due, 2),
    'customer_paid_confirmed', round(v_cust_paid - v_cust_pending, 2),
    'customer_pending', round(v_cust_pending, 2),
    'customer_remaining', round(greatest(v_cust_due - v_cust_paid, 0), 2));
END $function$;
REVOKE ALL ON FUNCTION ops_private.group_settle_core(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Fields an older screen reads (supplier_payables shape), added to a settlement.
CREATE OR REPLACE FUNCTION ops_private.group_settle_compat(s jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $function$
  SELECT s || jsonb_build_object(
    'reservation_id', s->'request_reservation_id', 'ref', s->'request_ref',
    'customer', s->'customer_name', 'start_date', s->'start',
    'cost', s->'supplier_cost',
    'paid', coalesce((s->>'supplier_paid_confirmed')::numeric, 0) + coalesce((s->>'direct_collected_confirmed')::numeric, 0)
            + coalesce((s->>'offset_confirmed')::numeric, 0),
    'requested', s->'requests_open',
    'remaining', coalesce((s->>'supplier_remaining_expected')::numeric, 0))
$function$;

-- ------------------------------------------------------------------ 2. the readers, now on the core
-- (these two existed only in the live database; recorded here, same permission as before)
CREATE OR REPLACE FUNCTION ops_private.group_supplier_settlement(_reservation uuid, _supplier uuid, _currency text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE _root uuid;
BEGIN
  IF NOT (public.access_can('supplier_costs.view') AND public.access_can('suppliers.view')) THEN
    RAISE EXCEPTION 'لا توجد صلاحية لعرض تسوية المورد' USING ERRCODE = '42501';
  END IF;
  IF _supplier IS NULL OR _currency IS NULL OR btrim(_currency) = '' THEN
    RAISE EXCEPTION 'يجب تحديد المورد والعملة' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(r.group_id, r.id) INTO _root FROM public.reservations r WHERE r.id = _reservation;
  IF _root IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  RETURN ops_private.group_settle_core(_root, _supplier, _currency);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.supplier_group_settlements(_supplier uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF _supplier IS NULL THEN RAISE EXCEPTION 'المورد مطلوب' USING ERRCODE = '22023'; END IF;
  IF NOT (public.access_can('supplier_costs.view') AND public.access_can('suppliers.view')) THEN
    RAISE EXCEPTION 'لا توجد صلاحية لعرض تسوية المورد' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(s ORDER BY s->>'currency', s->>'start' DESC NULLS LAST), '[]')
      FROM (SELECT ops_private.group_settle_core(k.root, _supplier, k.cur) s
              FROM (SELECT DISTINCT coalesce(r.group_id, r.id) root, t.currency::text cur
                      FROM public.reservation_line_totals t
                      JOIN public.reservations r ON r.id = t.reservation_id
                     WHERE t.supplier_party_id = _supplier AND r.status <> 'draft') k) x
     WHERE s->>'status' <> 'no_supplier_services');
END $function$;

-- Every open booking group we owe a supplier (one row per group × supplier × currency).
-- _supplier NULL = every supplier. Internal.
CREATE OR REPLACE FUNCTION ops_private.supplier_group_payables_core(_supplier uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_agg(ops_private.group_settle_compat(x.s)
                  || jsonb_build_object('supplier_name', sp.name, 'terms_days', sp.payment_due_days,
                       'supplier_phone', (SELECT ct.phone FROM public.party_contacts ct
                                           WHERE ct.party_id = sp.id AND ct.is_active AND ct.phone <> ''
                                           ORDER BY ct.is_primary DESC, ct.created_at LIMIT 1),
                       'is_demo', coalesce(sp.is_demo, false),
                       'due_fixed', EXISTS (SELECT 1 FROM public.hotel_bookings hb
                                             WHERE hb.reservation_id = (x.s->>'request_reservation_id')::uuid
                                               AND hb.supplier_due_date IS NOT NULL),
                       'stage', (SELECT hb.stage FROM public.hotel_bookings hb
                                  WHERE hb.reservation_id = (x.s->>'request_reservation_id')::uuid),
                       'kind', (SELECT hb.kind FROM public.hotel_bookings hb
                                 WHERE hb.reservation_id = (x.s->>'request_reservation_id')::uuid))
                  ORDER BY x.s->>'due_date' NULLS LAST, x.s->>'request_ref'), '[]')
    FROM (SELECT ops_private.group_settle_core(k.root, k.sup, k.cur) s, k.sup
            FROM (SELECT DISTINCT coalesce(r.group_id, r.id) root, t.supplier_party_id sup, t.currency::text cur
                    FROM public.reservation_line_totals t
                    JOIN public.reservations r ON r.id = t.reservation_id
                    JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
                   WHERE (_supplier IS NULL OR t.supplier_party_id = _supplier) AND t.supplier_party_id IS NOT NULL
                     AND r.status <> 'draft'
                     AND (hb.stage IN ('hotel_confirmation', 'confirmed', 'checked_in')
                          OR (hb.stage = 'cancelled' AND ops_private.cancel_state(r.id) = 'approved'))) k) x
    JOIN public.parties sp ON sp.id = x.sup
   WHERE x.s->>'status' IN ('incomplete_cost', 'mixed_customers')
      OR coalesce((x.s->>'supplier_remaining_expected')::numeric, 0) > 0.005
$function$;
REVOKE ALL ON FUNCTION ops_private.supplier_group_payables_core(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.supplier_group_payables()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- same people as supplier_payables()
  IF NOT (public.access_can('finance.view') OR public.access_can('transfer_requests.execute')
          OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على مستحقات الموردين' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.supplier_group_payables_core(NULL);
END $function$;
REVOKE ALL ON FUNCTION public.supplier_group_payables() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_group_payables() TO authenticated;

-- What a supplier request on this booking may ask for, for the request form. Anyone who may create a
-- request sees the amount it allows; the cost split only with supplier_costs.view.
CREATE OR REPLACE FUNCTION public.supplier_request_quote(_reservation uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE l record; root uuid; s jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
  IF l.supplier IS NULL THEN RETURN NULL; END IF;
  SELECT coalesce(group_id, id) INTO root FROM public.reservations WHERE id = _reservation;
  s := ops_private.group_settle_core(root, l.supplier, l.currency);
  IF public.access_can('supplier_costs.view') THEN RETURN s; END IF;
  RETURN jsonb_build_object('group_id', s->'group_id', 'currency', s->'currency', 'status', s->'status',
    'periods', s->'periods', 'refs', s->'refs', 'request_reservation_id', s->'request_reservation_id',
    'request_ref', s->'request_ref', 'requests_open', s->'requests_open', 'request_room', s->'request_room');
END $function$;
REVOKE ALL ON FUNCTION public.supplier_request_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_request_quote(uuid) TO authenticated;

-- ------------------------------------------------------------------ 3. requests: room per booking group
CREATE OR REPLACE FUNCTION ops_private.tr_deposit_room(_reservation uuid, _except uuid)
RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
-- What a supplier_deposit on this reservation may still ask: the whole booking group's expected payable
-- to that supplier (cost − confirmed payments / collections / offsets − planned collection at the hotel)
-- minus the group's open requests (except _except, when re-checking that request at execution).
DECLARE l record; root uuid; s jsonb; mine numeric;
BEGIN
  SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
  IF l.supplier IS NULL THEN RETURN NULL; END IF;
  SELECT coalesce(group_id, id) INTO root FROM public.reservations WHERE id = _reservation;
  s := ops_private.group_settle_core(root, l.supplier, l.currency);
  IF s->>'status' = 'mixed_customers' THEN
    RAISE EXCEPTION 'الحجز % جوه حجز مجمّع فيه أكتر من عميل؛ راجع الحسابات قبل طلب تحويل للمورد', l.ref
      USING ERRCODE = '23514';
  END IF;
  IF s->>'status' = 'incomplete_cost' THEN RETURN NULL; END IF;
  IF s->>'status' <> 'ok' THEN RETURN 0; END IF;
  SELECT coalesce(sum(q.amount), 0) INTO mine FROM public.transfer_requests q
   WHERE q.id = _except AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved')
     AND q.reservation_id IN (SELECT jsonb_array_elements_text(s->'reservation_ids')::uuid);
  RETURN (s->>'supplier_remaining_expected')::numeric - (s->>'requests_open')::numeric + mine;
END $function$;

-- Spread a supplier payment over the periods of its booking group (the request's period first, then by
-- date), each up to its remaining cost; anything left stays on the request's period (= our credit).
CREATE OR REPLACE FUNCTION ops_private.sup_group_spread(_doc uuid, _first uuid, _supplier uuid, _currency text,
                                                       _amount numeric, _note text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE left_ numeric := round(_amount, 2); o record; take numeric; used jsonb := '[]';
BEGIN
  FOR o IN
    SELECT r.id rid, r.ref,
           fin_private.sup_due(r.id, _supplier, _currency) - fin_private.sup_paid(r.id, _supplier, _currency) room
      FROM public.reservations r
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
     WHERE coalesce(r.group_id, r.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = _first)
       AND r.status <> 'draft' AND coalesce(hb.stage, '') <> 'awaiting'
       AND coalesce(ops_private.cancel_state(r.id), 'approved') = 'approved'
       AND fin_private.sup_due(r.id, _supplier, _currency) IS NOT NULL
     ORDER BY (r.id = _first) DESC, coalesce(s.check_in, e.service_date) NULLS LAST, r.ref
  LOOP
    EXIT WHEN left_ <= 0.005;
    take := least(left_, greatest(o.room, 0));
    CONTINUE WHEN take <= 0.005;
    INSERT INTO public.fin_allocations(document_id, reservation_id, side, supplier_party_id, currency, amount, note)
    VALUES (_doc, o.rid, 'supplier', _supplier, _currency, take, _note);
    used := used || jsonb_build_object('ref', o.ref, 'amount', take);
    left_ := round(left_ - take, 2);
  END LOOP;
  IF left_ > 0.005 THEN
    INSERT INTO public.fin_allocations(document_id, reservation_id, side, supplier_party_id, currency, amount, note)
    VALUES (_doc, _first, 'supplier', _supplier, _currency, left_, _note);
    used := used || jsonb_build_object('ref', (SELECT ref FROM public.reservations WHERE id = _first), 'amount', left_, 'credit', true);
  END IF;
  RETURN used;
END $function$;
REVOKE ALL ON FUNCTION ops_private.sup_group_spread(uuid, uuid, uuid, text, numeric, text) FROM PUBLIC, anon, authenticated;

-- tr_create / tr_execute_fx / pay_hotel_part: targeted edits of the live definitions. Each edit checks
-- that the exact text it replaces is there, so a changed function fails the migration instead of being
-- patched blindly.
DO $mig$
DECLARE def text; old_ text; new_ text;
BEGIN
  -- tr_create: lock every period of the booking, one open supplier request per booking × supplier × currency
  def := pg_get_functiondef('ops_private.tr_create(text,text,text,uuid,uuid,text,numeric,text,text,uuid,text,text,text)'::regprocedure);
  old_ := $o$    PERFORM 1 FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
    SELECT * INTO q FROM public.transfer_requests
     WHERE reservation_id = _reservation AND purpose = 'supplier_deposit' AND status IN ('pending', 'approved') LIMIT 1;$o$;
  new_ := $n$    -- the whole booking group: its periods are settled with the supplier together
    PERFORM 1 FROM public.hotel_bookings hb JOIN public.reservations rr ON rr.id = hb.reservation_id
     WHERE coalesce(rr.group_id, rr.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = _reservation)
     ORDER BY hb.reservation_id FOR UPDATE OF hb;
    SELECT q2.* INTO q FROM public.transfer_requests q2 JOIN public.reservations rr ON rr.id = q2.reservation_id
     WHERE coalesce(rr.group_id, rr.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = _reservation)
       AND q2.purpose = 'supplier_deposit' AND q2.status IN ('pending', 'approved')
       AND q2.party_id = l.supplier AND q2.currency::text = l.currency LIMIT 1;$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'tr_create changed: lock / open-request block not found'; END IF;
  def := replace(def, old_, new_);
  old_ := $o$'المبلغ أكبر من المتبقي للمورد على الحجز % (% %)'$o$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'tr_create changed: amount message not found'; END IF;
  def := replace(def, old_, $n$'المبلغ أكبر من المتبقي للمورد على الحجز % وفتراته — بعد اللي اتدفع واللي هيتحصّل في الفندق والطلبات المفتوحة (% %)'$n$);
  EXECUTE def;

  -- tr_execute_fx: lock the booking's periods, re-check the group room, spread the payment over the periods
  def := pg_get_functiondef('ops_private.tr_execute_fx(uuid,uuid,uuid,uuid,text,text,date,text,text,numeric,numeric)'::regprocedure);
  old_ := $o$    PERFORM 1 FROM public.reservations WHERE id = q.reservation_id FOR UPDATE;$o$;
  new_ := $n$    PERFORM 1 FROM public.reservations rr
     WHERE coalesce(rr.group_id, rr.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = q.reservation_id)
     ORDER BY rr.id FOR UPDATE;$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'tr_execute_fx changed: reservation lock not found'; END IF;
  def := replace(def, old_, new_);
  old_ := $o$    INSERT INTO public.fin_allocations(document_id, reservation_id, side, supplier_party_id, currency, amount, note)
    VALUES (d.id, q.reservation_id, 'supplier', q.party_id, q.currency, q.amount, 'جدية حجز — ' || q.ref);$o$;
  new_ := $n$    PERFORM ops_private.sup_group_spread(d.id, q.reservation_id, q.party_id, q.currency::text, q.amount, 'جدية حجز — ' || q.ref);$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'tr_execute_fx changed: allocation insert not found'; END IF;
  def := replace(def, old_, new_);
  old_ := $o$'المبلغ أكبر من المتبقي للمورد على الحجز % (% %)'$o$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'tr_execute_fx changed: amount message not found'; END IF;
  def := replace(def, old_, $n$'المبلغ أكبر من المتبقي للمورد على الحجز % وفتراته — بعد اللي اتدفع واللي هيتحصّل في الفندق والطلبات المفتوحة (% %)'$n$);
  EXECUTE def;

  -- pay_hotel_part: what the hotel collected above a period's cost goes to the same booking's other
  -- periods first, then (as before) to his oldest open bookings
  def := pg_get_functiondef('ops_private.pay_hotel_part(uuid)'::regprocedure);
  old_ := $o$    FOR o IN SELECT * FROM ops_private.supplier_open_dues(sup, pl.currency) LOOP$o$;
  new_ := $n$    FOR o IN SELECT od.* FROM ops_private.supplier_open_dues(sup, pl.currency) od
               JOIN public.reservations rr ON rr.id = od.reservation_id
              ORDER BY (coalesce(rr.group_id, rr.id) = coalesce(r.group_id, r.id)) DESC, rr.created_at LOOP$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'pay_hotel_part changed: open-dues loop not found'; END IF;
  EXECUTE replace(def, old_, new_);

  -- the request form's preview also says what the whole booking allows (and why)
  def := pg_get_functiondef('ops_private.tr_deposit_preview(uuid,numeric)'::regprocedure);
  old_ := $o$    'supplier_id', l.supplier,$o$;
  new_ := $n$    'supplier_id', l.supplier, 'group', public.supplier_request_quote(_reservation),$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'tr_deposit_preview changed: supplier_id key not found'; END IF;
  EXECUTE replace(def, old_, new_);
END $mig$;

-- ------------------------------------------------------------------ 4. supplier profile
-- Wrap (pattern of supplier_profile_p1): every period row carries its booking group; stats count
-- commercial bookings; «مستحق ندفعه» becomes one entry per booking group × currency.
ALTER FUNCTION ops_private.supplier_profile(uuid) RENAME TO supplier_profile_p2;

CREATE OR REPLACE FUNCTION ops_private.supplier_profile(_party uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE x jsonb := ops_private.supplier_profile_p2(_party); book jsonb; com jsonb;
BEGIN
  IF x->'bookings' IS NULL OR jsonb_typeof(x->'bookings') <> 'array' THEN RETURN x; END IF;
  SELECT coalesce(jsonb_agg(e.b || jsonb_build_object('group_id', coalesce(r.group_id, r.id), 'group_periods', coalesce(gp.n, 1))
                            ORDER BY e.ord), '[]')
    INTO book
    FROM jsonb_array_elements(x->'bookings') WITH ORDINALITY AS e(b, ord)
    JOIN public.reservations r ON r.id = (e.b->>'reservation_id')::uuid
    LEFT JOIN LATERAL (SELECT count(DISTINCT t.reservation_id) n
                         FROM public.reservation_line_totals t JOIN public.reservations r2 ON r2.id = t.reservation_id
                        WHERE r.group_id IS NOT NULL AND r2.group_id = r.group_id
                          AND t.supplier_party_id = _party AND r2.status <> 'draft') gp ON true;
  SELECT jsonb_build_object('total', count(*), 'cancelled', count(*) FILTER (WHERE g.all_c),
                            'periods', coalesce(sum(g.n), 0), 'multi', count(*) FILTER (WHERE g.n > 1))
    INTO com
    FROM (SELECT coalesce(r.group_id, r.id) root, count(DISTINCT r.id) n,
                 bool_and(r.status = 'cancelled' OR coalesce(hb.stage, '') = 'cancelled') all_c
            FROM public.reservation_line_totals t
            JOIN public.reservations r ON r.id = t.reservation_id
            LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
           WHERE t.supplier_party_id = _party AND r.status <> 'draft'
           GROUP BY 1) g;
  x := x || jsonb_build_object('bookings', book, 'stats', coalesce(x->'stats', '{}') || jsonb_build_object('commercial', com));
  -- payables are present only for cost viewers (supplier_profile_base decides); keep that gate
  IF x ? 'payables' AND jsonb_typeof(x->'payables') = 'array' THEN
    x := x || jsonb_build_object('payables', ops_private.supplier_group_payables_core(_party));
  END IF;
  RETURN x;
END $function$;
