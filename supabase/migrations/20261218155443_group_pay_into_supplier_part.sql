-- «الدفع» on the booking page and «إنشاء حجز» (booking_group_pay_base) vs «المدفوعات» (hb_record_payment)
-- (owner 2026-12-18: «اه صح صلحوها»). When part of a booking is planned to be paid AT the hotel / supplier and the
-- customer pays that part to US instead, the group payment only filled our share (passes 2 and 3 leave the planned
-- supplier part out) and booked EVERYTHING above it as the customer's balance — R26-00032 (56,700 marked extra on a
-- 55,800 booking all planned at the hotel; 900 was the real extra), R26-00038 (4,100 + 3,325) — staff allocated it by
-- hand afterwards. Since the customer auto-offset (2026-12-14) such a wrong «extra» would be spent by itself on the
-- customer's OLDEST open booking, not on the one he paid.
--
-- Now, like «المدفوعات»: a 4th pass puts what is above our share on the part planned at the supplier (earliest
-- service first); only what is above EVERYTHING left stays his balance (unchanged rule). The plan's supplier part goes
-- down by what was paid to us (`ops_private.group_pay_hotel_trim`: hotel_amount = recorded + what the customer still
-- owes, never more than it was), so the manifest, the supplier's rooming sheet and what we owe the supplier all agree.
-- `vx.keep_planned` (the create-booking path that keeps the supplier part) still skips the 4th pass.
-- Additions + guarded text replaces; nothing else in the function changes.

CREATE OR REPLACE FUNCTION ops_private.group_pay_hotel_trim(_res uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE pl public.reservation_payment_plans; mon record; rec numeric; left_ numeric; target numeric;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res FOR UPDATE;
  IF pl.reservation_id IS NULL OR pl.hotel_document_id IS NOT NULL OR coalesce(pl.hotel_amount, 0) <= 0 THEN RETURN 0; END IF;
  SELECT * INTO mon FROM ops_private.hb_money(_res);
  rec := ops_private.sup_collect_recorded(_res);
  left_ := greatest(fin_private.cust_due(_res, mon.currency) - fin_private.cust_paid(_res, mon.currency), 0);
  target := round(rec + left_, 2);
  IF target >= pl.hotel_amount - 0.005 THEN RETURN 0; END IF;
  UPDATE public.reservation_payment_plans SET hotel_amount = target WHERE reservation_id = _res;
  PERFORM ops_private.res_event(_res, 'supplier_collect_set', NULL, NULL,
    'العميل دفع لينا ' || round(pl.hotel_amount - target, 2) || ' ' || mon.currency || ' كانت متخططة تتدفع عند المورد',
    jsonb_build_object('amount', target, 'planned', pl.hotel_amount, 'currency', mon.currency,
                       'paid_to_us', round(pl.hotel_amount - target, 2)));
  RETURN round(pl.hotel_amount - target, 2);
END $function$;

REVOKE ALL ON FUNCTION ops_private.group_pay_hotel_trim(uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE def text := pg_get_functiondef('ops_private.booking_group_pay_base(uuid,uuid,jsonb)'::regprocedure);
        n integer;
        r1a text := $a$  docs jsonb := '[]'::jsonb;
begin$a$;
        r1b text := $a$  docs jsonb := '[]'::jsonb;
  hotel_rids uuid[] := '{}';
  hotel_amt numeric := 0;
begin$a$;
        r2a text := $a$    left_cur := doc_amt;
    planned := '[]'::jsonb;$a$;
        r2b text := $a$    left_cur := doc_amt;
    planned := '[]'::jsonb;
    hotel_rids := '{}';
    hotel_amt := 0;$a$;
        r3a text := $a$    for pass in 2 .. 3 loop$a$;
        r3b text := $a$    -- pass 4 (owner 2026-12-18): above our share goes on the part planned at the supplier, like «المدفوعات»
    for pass in 2 .. (CASE WHEN coalesce(current_setting('vx.keep_planned', true), '') = 'on' THEN 3 ELSE 4 END) loop$a$;
        r4a text := $a$          else mon.due - (CASE WHEN pl.hotel_document_id IS NULL$a$;
        r4b text := $a$          when 3 then mon.due - (CASE WHEN pl.hotel_document_id IS NULL$a$;
        r5a text := $a$        end;
        amt := least(left_cur, greatest(round(cap, 2), 0));$a$;
        r5b text := $a$          else mon.due - mon.paid - planned_for_rid
        end;
        amt := least(left_cur, greatest(round(cap, 2), 0));$a$;
        r6a text := $a$        left_cur := round(left_cur - amt, 2);$a$;
        r6b text := $a$        left_cur := round(left_cur - amt, 2);
        if pass = 4 then hotel_rids := array_append(hotel_rids, rid); hotel_amt := hotel_amt + amt; end if;$a$;
        r7a text := $a$          entry.amount, 'توزيع سند حجز مجمع');
    end loop;$a$;
        r7b text := $a$          entry.amount, 'توزيع سند حجز مجمع');
    end loop;
    -- the customer paid us what was planned at the supplier: the supplier part goes down by it
    perform ops_private.group_pay_hotel_trim(h) from (select distinct unnest(hotel_rids) h) t;$a$;
        r8a text := $a$'extra', left_cur,$a$;
        r8b text := $a$'extra', left_cur, 'supplier_part', hotel_amt,$a$;
        pairs text[][] := ARRAY[[r1a, r1b], [r2a, r2b], [r3a, r3b], [r4a, r4b], [r5a, r5b], [r6a, r6b], [r7a, r7b], [r8a, r8b]];
        i integer;
BEGIN
  IF position('group_pay_hotel_trim' IN def) > 0 THEN
    RAISE EXCEPTION 'booking_group_pay_base already patched';
  END IF;
  FOR i IN 1 .. array_length(pairs, 1) LOOP
    n := (length(def) - length(replace(def, pairs[i][1], ''))) / length(pairs[i][1]);
    IF n <> 1 THEN
      RAISE EXCEPTION 'booking_group_pay_base changed — anchor % found % times, not patched', i, n;
    END IF;
    def := replace(def, pairs[i][1], pairs[i][2]);
  END LOOP;
  EXECUTE def;
END $do$;
