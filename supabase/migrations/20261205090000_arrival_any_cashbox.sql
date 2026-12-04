-- «الدفع عند الوصول» on ANY booking (owner 2026-12-05: «في أي حجز … يكون فيه دفع عند الوصول حتى لو ما حطيتش ده وأنا
-- باحط الفندق أو أي خدمة … لما أختار دفع عند الوصول يفتح ليا كل الخزن … ولما ييجي وقت التسكين ويعمل تم التسكين يكون
-- معناه إن العميل دفع في الخزنة بتاعتنا»). Before, only a hotel / supplier whose payment terms named an arrival
-- cashbox allowed it — and none did. Owner's choices: any active cashbox (any currency; converted at today's rate),
-- check-in records the FULL planned amount, the receiver is the employee who checked in, and the cashbox custodian
-- (or the GM / finance where there is none) confirms it like any cash into a cashbox.
-- (1) `pay_plan_set` takes the cashbox chosen for the booking (`vx.arrival_box`, set by `ub_pay` per line from
--     `payment.box` and by `public.booking_payment_plan_set_box`), else the terms' one, else the plan's — guarded replaces;
-- (2) «تم التسكين / التنفيذ» (any path that moves `hotel_bookings.stage` to checked_in) records what is still planned on
--     arrival through the existing `arrival_collect` (cash, `fin_transfer_checks` kind cashbox), idempotent per booking.

DO $do$
DECLARE def text := pg_get_functiondef('ops_private.pay_plan_set(uuid,numeric,numeric)'::regprocedure);
  r text[][] := ARRAY[
    ARRAY['        ref text;' || chr(10) || 'BEGIN' || chr(10) || '  t := ops_private.pay_terms_for(_reservation);',
          '        ref text; box uuid;' || chr(10) || 'BEGIN' || chr(10) || '  t := ops_private.pay_terms_for(_reservation);' || chr(10)
          || '  box := coalesce(nullif(current_setting(''vx.arrival_box'', true), '''')::uuid, t.arrival_account_id,' || chr(10)
          || '                  (SELECT x.arrival_account_id FROM public.reservation_payment_plans x WHERE x.reservation_id = _reservation));  -- arrival_box'],
    ARRAY['IF arr > 0 AND (t.id IS NULL OR t.arrival_account_id IS NULL) THEN' || chr(10) || '    RAISE EXCEPTION ''الدفع عند الوصول مش متاح في الحجز %'', ref',
          'IF arr > 0 AND box IS NULL THEN' || chr(10) || '    RAISE EXCEPTION ''اختار الخزنة اللي العميل هيدفع فيها عند الوصول (الحجز %)'', ref'],
    ARRAY['IF arr > 0 AND NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = t.arrival_account_id AND currency = mon.currency AND is_active) THEN' || chr(10)
          || '    RAISE EXCEPTION ''خزنة الوصول مش بنفس عملة الحجز %'', ref',
          'IF arr > 0 AND NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = box AND kind = ''cashbox'' AND is_active AND code NOT LIKE ''NET-%'') THEN' || chr(10)
          || '    RAISE EXCEPTION ''خزنة الدفع عند الوصول مش موجودة أو مقفولة (الحجز %)'', ref'],
    ARRAY['CASE WHEN arr > 0 OR t.arrival_account_id IS NOT NULL THEN t.arrival_account_id END',
          'CASE WHEN arr > 0 OR box IS NOT NULL THEN box END']];
  i int;
BEGIN
  IF position('arrival_box' IN def) > 0 THEN RAISE EXCEPTION 'pay_plan_set already patched'; END IF;
  FOR i IN 1 .. array_length(r, 1) LOOP
    IF position(r[i][1] IN def) = 0 THEN RAISE EXCEPTION 'pay_plan_set changed (part %) — not patched', i; END IF;
    def := replace(def, r[i][1], r[i][2]);
  END LOOP;
  EXECUTE def;

  def := pg_get_functiondef('ops_private.ub_pay(uuid[],jsonb,jsonb)'::regprocedure);
  IF position('    PERFORM ops_private.pay_plan_set(_rids[i], nullif(_lines->(i - 1)->''payment''->>''arrival'', '''')::numeric,' IN def) = 0
     OR position('arrival_box' IN def) > 0 THEN
    RAISE EXCEPTION 'ub_pay changed — not patched';
  END IF;
  def := replace(def, '    PERFORM ops_private.pay_plan_set(_rids[i], nullif(_lines->(i - 1)->''payment''->>''arrival'', '''')::numeric,',
    '    PERFORM set_config(''vx.arrival_box'', coalesce(_lines->(i - 1)->''payment''->>''box'', ''''), true);  -- arrival_box' || chr(10)
    || '    PERFORM ops_private.pay_plan_set(_rids[i], nullif(_lines->(i - 1)->''payment''->>''arrival'', '''')::numeric,');
  EXECUTE def;
END $do$;

-- the plan editor on the booking page, with the cashbox
CREATE OR REPLACE FUNCTION ops_private.pay_plan_change_box(_reservation uuid, _arrival numeric, _hotel numeric, _box uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE out jsonb;
BEGIN
  PERFORM set_config('vx.arrival_box', coalesce(_box::text, ''), true);
  out := ops_private.pay_plan_change(_reservation, _arrival, _hotel);
  PERFORM set_config('vx.arrival_box', '', true);
  RETURN out;
END $$;
CREATE OR REPLACE FUNCTION public.booking_payment_plan_set_box(_reservation uuid, _arrival numeric, _hotel numeric, _box uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.pay_plan_change_box(_reservation, _arrival, _hotel, _box) $$;

-- «تم التسكين / التنفيذ» = the customer paid what was planned on arrival into our cashbox
CREATE OR REPLACE FUNCTION ops_private.arrival_on_checkin(_reservation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pl public.reservation_payment_plans; mon record; a public.cash_accounts; coll numeric; amt numeric; fx numeric;
        who text; ref text;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  IF pl.reservation_id IS NULL OR pl.arrival_account_id IS NULL OR coalesce(pl.arrival_amount, 0) <= 0 THEN RETURN; END IF;
  SELECT coalesce(sum(d.amount), 0) INTO coll
    FROM public.fin_transfer_checks c JOIN public.fin_documents d ON d.id = c.document_id
   WHERE c.reservation_id = _reservation AND c.kind = 'cashbox' AND c.status::text <> 'rejected'
     AND d.status = 'posted' AND d.cash_account_id = pl.arrival_account_id AND d.notes LIKE 'تحصيل عند الوصول%';
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  amt := round(least(pl.arrival_amount - coll, mon.due - mon.paid), 2);
  IF amt <= 0.005 THEN RETURN; END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = pl.arrival_account_id;
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  fx := CASE WHEN a.currency = mon.currency THEN 1 ELSE ops_private.fx_cross(mon.currency, a.currency, ops_private.hb_today()) END;
  IF fx IS NULL OR fx <= 0 THEN
    RAISE EXCEPTION 'الحجز % فيه دفع عند الوصول في «%» بـ % — مفيش سعر صرف النهارده بين % و %', ref, a.name, a.currency, mon.currency, a.currency
      USING ERRCODE = '23514';
  END IF;
  SELECT full_name INTO who FROM public.profiles WHERE id = auth.uid();
  PERFORM ops_private.arrival_collect(md5('vx-arrival-checkin:' || _reservation::text)::uuid, _reservation,
                                      round(amt * fx, 2), coalesce(nullif(who, ''), 'مع التسكين'), '— مع التسكين');
END $$;

CREATE OR REPLACE FUNCTION ops_private.arrival_on_checkin_trg() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.arrival_on_checkin(NEW.reservation_id);
  RETURN NEW;
END $$;
CREATE TRIGGER arrival_on_checkin AFTER UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW WHEN (NEW.stage = 'checked_in' AND OLD.stage IS DISTINCT FROM 'checked_in')
  EXECUTE FUNCTION ops_private.arrival_on_checkin_trg();

REVOKE EXECUTE ON FUNCTION ops_private.pay_plan_change_box(uuid, numeric, numeric, uuid), ops_private.arrival_on_checkin(uuid),
  ops_private.arrival_on_checkin_trg() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.pay_plan_change_box(uuid, numeric, numeric, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.booking_payment_plan_set_box(uuid, numeric, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_payment_plan_set_box(uuid, numeric, numeric, uuid) TO authenticated;
