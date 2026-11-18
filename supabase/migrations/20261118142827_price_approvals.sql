-- Selling under the minimum / under cost with the general manager's approval (owner 2026-11-18):
-- «إنشاء حجز» books it like any booking, but with the employee's reason the line is held — not sent to the
-- hotel / supplier — until the GM approves; then it carries on in the normal process. Refused → back to the
-- employee to change the price (or ask again with a new reason); once the price is fine it can be sent.
-- Additions only: table price_approvals, gate below_gate (replaces the hard refusals inside the booking
-- path only when a reason was given; GM / admin (discounts.approve) pass as before), send guards.

CREATE TABLE IF NOT EXISTS public.price_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  group_id uuid,
  reason text NOT NULL,
  issues text NOT NULL DEFAULT '',
  snapshot jsonb NOT NULL DEFAULT '{}',
  line jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cleared')),
  requested_by uuid DEFAULT auth.uid(),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS price_approvals_res_idx ON public.price_approvals (reservation_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS price_approvals_pending_idx ON public.price_approvals (requested_at) WHERE status = 'pending';
ALTER TABLE public.price_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.price_approvals FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.price_approvals_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'طلبات موافقة السعر مابتتمسحش' USING ERRCODE = '42501'; END IF;
  IF (to_jsonb(NEW) - 'status' - 'decided_by' - 'decided_at' - 'note') <> (to_jsonb(OLD) - 'status' - 'decided_by' - 'decided_at' - 'note')
     OR OLD.status <> 'pending' AND NOT (OLD.status = 'rejected' AND NEW.status = 'cleared') THEN
    RAISE EXCEPTION 'طلب موافقة السعر اتقفل' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER price_approvals_guard BEFORE UPDATE OR DELETE ON public.price_approvals
  FOR EACH ROW EXECUTE FUNCTION ops_private.price_approvals_guard();

/** A price check inside the booking path: refuses as before, unless the GM may sell like this
    (discounts.approve) or the employee gave a reason — then the line is held for the GM. */
CREATE OR REPLACE FUNCTION ops_private.below_gate(_msg text) RETURNS void
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF public.access_can('discounts.approve') THEN RETURN; END IF;
  IF coalesce(current_setting('vx.below_reason', true), '') <> '' THEN
    PERFORM set_config('vx.below_hit', coalesce(current_setting('vx.below_hit', true), '') || _msg || E'\n', true);
    RETURN;
  END IF;
  RAISE EXCEPTION '% — محتاج موافقة المدير العام: اكتب السبب وابعته يوافق', _msg USING ERRCODE = '23514';
END $$;

/** Price facts of a booking line: sell, cost, minimum (contracted hotels). */
CREATE OR REPLACE FUNCTION ops_private.price_snapshot(_reservation uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'currency', (SELECT min(currency) FROM public.reservation_line_totals WHERE reservation_id = _reservation),
    'sell', (SELECT sum(sell_total) FROM public.reservation_line_totals WHERE reservation_id = _reservation AND status <> 'cancelled'),
    'cost', (SELECT sum(cost_total) FROM public.reservation_line_totals WHERE reservation_id = _reservation AND status <> 'cancelled'),
    'min', (SELECT sum((SELECT sum(coalesce(rm.min_total, rm.sell_total)) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id)
                       + coalesce(s.child_min_total, coalesce(s.child_sell_total, 0)) + coalesce(s.addons_sell, 0))
              FROM public.reservation_stays s WHERE s.reservation_id = _reservation))
$$;

CREATE OR REPLACE FUNCTION ops_private.price_ok(_reservation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((s->>'sell')::numeric >= coalesce((s->>'cost')::numeric, 0)
              AND (s->>'sell')::numeric >= coalesce((s->>'min')::numeric, 0), true)
  FROM ops_private.price_snapshot(_reservation) s
$$;

/** '' = may be sent; 'pending' = waits for the GM; 'rejected' = the GM refused and the price was not
    changed to a fine one since (a fine price after an amendment clears it). */
CREATE OR REPLACE FUNCTION ops_private.price_hold(_reservation uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals;
BEGIN
  SELECT * INTO a FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1;
  IF a.id IS NULL OR a.status IN ('approved', 'cleared') THEN RETURN ''; END IF;
  IF a.status = 'pending' THEN RETURN 'pending'; END IF;
  IF ops_private.price_ok(_reservation) AND EXISTS (
       SELECT 1 FROM public.reservation_events e WHERE e.reservation_id = _reservation AND e.created_at > a.decided_at
          AND e.event IN ('hotel_amended', 'sell_amended', 'sell_agreed', 'rooms_changed')) THEN
    UPDATE public.price_approvals SET status = 'cleared' WHERE id = a.id;
    RETURN '';
  END IF;
  RETURN 'rejected';
END $$;

-- ── the booking path: soft checks where a reason may hold the line ─────────────────────────────────
DO $do$
DECLARE s text; n text;
BEGIN
  s := pg_get_functiondef('ops_private.hb_apply_total'::regproc);
  n := replace(s, $x$RAISE EXCEPTION 'سعر البيع أقل من الحد الأدنى للبيع (% %)', minv, st.currency USING ERRCODE = '23514';$x$,
                  $x$PERFORM ops_private.below_gate(format('سعر البيع أقل من الحد الأدنى للبيع (%s %s)', minv, st.currency));$x$);
  n := replace(n, $x$RAISE EXCEPTION 'سعر البيع أقل من التكلفة' USING ERRCODE = '23514';$x$,
                  $x$PERFORM ops_private.below_gate('سعر البيع أقل من التكلفة');$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_apply_total not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.svc_validate'::regproc);
  n := replace(s, $x$IF _sell < _cost THEN RAISE EXCEPTION 'سعر البيع لا يمكن أن يكون أقل من التكلفة' USING ERRCODE = '23514'; END IF;$x$,
                  $x$IF _sell < _cost THEN PERFORM ops_private.below_gate('سعر البيع أقل من التكلفة'); END IF;$x$);
  n := replace(n, E' IMMUTABLE\n', E' VOLATILE\n');
  IF n = s THEN RAISE EXCEPTION 'svc_validate not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.hb_set_addons'::regproc);
  n := replace(s, $x$IF t.cost_total IS NOT NULL AND t.sell_total < t.cost_total AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'بعد الإضافات والخصومات سعر البيع (% %) أقل من التكلفة (%)؛ محتاج موافقة على الخصم',
      t.sell_total, t.currency, t.cost_total USING ERRCODE = '23514';
  END IF;$x$, $x$IF t.cost_total IS NOT NULL AND t.sell_total < t.cost_total THEN
    PERFORM ops_private.below_gate(format('بعد الإضافات والخصومات سعر البيع (%s %s) أقل من التكلفة (%s)', t.sell_total, t.currency, t.cost_total));
  END IF;$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_set_addons not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.ub_create'::regproc);
  n := replace(s, $x$ELSIF off.min_sell_price IS NOT NULL AND sell < off.min_sell_price * mult
                AND NOT public.access_can('discounts.approve') THEN
            RAISE EXCEPTION 'السعر أقل من الحد الأدنى للعرض «%»', off.title USING ERRCODE = '23514';$x$,
                  $x$ELSIF off.min_sell_price IS NOT NULL AND sell < off.min_sell_price * mult THEN
            PERFORM ops_private.below_gate(format('السعر أقل من الحد الأدنى للعرض «%s»', off.title));$x$);
  n := replace(n, $x$IF sell < cost THEN RAISE EXCEPTION 'سعر البيع أقل من تكلفة الرحلة' USING ERRCODE = '23514'; END IF;$x$,
                  $x$IF sell < cost THEN PERFORM ops_private.below_gate('سعر البيع أقل من تكلفة الرحلة'); END IF;$x$);
  -- held lines + reason
  n := regexp_replace(n, E'\nDECLARE ', E'\nDECLARE held uuid[] := ''{}''; held_why text[] := ''{}''; ');
  n := regexp_replace(n, E'\nBEGIN\n', E'\nBEGIN\n  PERFORM set_config(''vx.below_reason'', left(btrim(coalesce(_p->>''below_reason'', '''')), 500), true);\n  PERFORM set_config(''vx.below_hit'', '''', true);\n');
  n := replace(n, $x$    rids := array_append(rids, rid);
  END LOOP;$x$, $x$    rids := array_append(rids, rid);
    IF coalesce(current_setting('vx.below_hit', true), '') <> '' THEN
      held := array_append(held, rid);
      held_why := array_append(held_why, btrim(current_setting('vx.below_hit', true), E'\n'));
      PERFORM set_config('vx.below_hit', '', true);
    END IF;
  END LOOP;$x$);
  n := replace(n, $x$  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;$x$,
                  $x$  FOR i IN 1 .. coalesce(cardinality(held), 0) LOOP
    INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line)
    VALUES (held[i], gid, current_setting('vx.below_reason', true), held_why[i], ops_private.price_snapshot(held[i]),
            jsonb_build_object('supplier_confirmed', coalesce((_p->'lines'->(array_position(rids, held[i]) - 1)->>'supplier_confirmed')::boolean, false),
                               'confirmation_no', coalesce(_p->'lines'->(array_position(rids, held[i]) - 1)->>'confirmation_no', '')));
    PERFORM ops_private.res_event(held[i], 'price_approval_requested', NULL, NULL, current_setting('vx.below_reason', true),
      jsonb_build_object('issues', held_why[i]));
  END LOOP;
  PERFORM set_config('vx.below_reason', '', true);
  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;$x$);
  n := replace(n, $x$res := jsonb_build_object('group_id', gid, 'customer_id', cust, 'bookings', outj, 'payment', paid);$x$,
                  $x$res := jsonb_build_object('group_id', gid, 'customer_id', cust, 'bookings', outj, 'payment', paid, 'held', to_jsonb(held));$x$);
  IF position('held_why[i]' in n) = 0 OR position('below_reason' in n) = 0 OR position('السعر أقل من الحد الأدنى للعرض «%s»' in n) = 0
     OR position('''held'', to_jsonb(held)' in n) = 0 THEN
    RAISE EXCEPTION 'ub_create not patched';
  END IF;
  EXECUTE n;

  -- sending waits for the GM
  s := pg_get_functiondef('ops_private.hb_direct_send'::regproc);
  n := regexp_replace(s, E'\nBEGIN\n', E'\nBEGIN\n  IF ops_private.price_hold(_reservation) <> '''' THEN RETURN false; END IF;\n');
  IF n = s THEN RAISE EXCEPTION 'hb_direct_send not patched'; END IF;
  EXECUTE n;
  s := pg_get_functiondef('ops_private.hb_try_auto_send'::regproc);
  n := regexp_replace(s, E'\nBEGIN\n', E'\nBEGIN\n  IF ops_private.price_hold(_reservation) <> '''' THEN RETURN false; END IF;\n');
  IF n = s THEN RAISE EXCEPTION 'hb_try_auto_send not patched'; END IF;
  EXECUTE n;
  s := pg_get_functiondef('ops_private.hb_send_to_hotel'::regproc);
  n := regexp_replace(s, E'\nBEGIN\n', E'\nBEGIN\n  CASE ops_private.price_hold(_reservation)\n    WHEN ''pending'' THEN RAISE EXCEPTION ''الحجز مستني موافقة المدير العام على السعر'' USING ERRCODE = ''23514'';\n    WHEN ''rejected'' THEN RAISE EXCEPTION ''المدير العام رفض السعر — عدّل السعر الأول أو اطلب الموافقة تاني بسبب جديد'' USING ERRCODE = ''23514'';\n    ELSE NULL;\n  END CASE;\n');
  IF n = s THEN RAISE EXCEPTION 'hb_send_to_hotel not patched'; END IF;
  EXECUTE n;
END $do$;

-- ── reads and decisions ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.price_approval_json(a public.price_approvals) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('id', a.id, 'reservation_id', a.reservation_id, 'status', a.status, 'reason', a.reason,
    'issues', a.issues, 'note', a.note, 'at', a.requested_at, 'decided_at', a.decided_at,
    'by', (SELECT full_name FROM public.profiles WHERE id = a.requested_by),
    'decided_by', (SELECT full_name FROM public.profiles WHERE id = a.decided_by),
    'ref', r.ref, 'customer', (SELECT name FROM public.parties WHERE id = r.customer_party_id),
    'title', (SELECT string_agg(DISTINCT CASE WHEN t.line_kind = 'stay' THEN coalesce(ac.name, 'فندق') ELSE coalesce(e.description, 'خدمة') END, ' + ')
                FROM public.reservation_line_totals t
                LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
                LEFT JOIN public.accommodations ac ON ac.id = s.accommodation_id
                LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
               WHERE t.reservation_id = a.reservation_id),
    'start', (SELECT min(ops_private.line_start(t.line_kind, t.line_id)) FROM public.reservation_line_totals t WHERE t.reservation_id = a.reservation_id),
    'now', ops_private.price_snapshot(a.reservation_id) - CASE WHEN public.access_can('supplier_costs.view') THEN '' ELSE 'cost' END,
    'snapshot', a.snapshot - CASE WHEN public.access_can('supplier_costs.view') THEN '' ELSE 'cost' END)
  FROM public.reservations r WHERE r.id = a.reservation_id
$$;

/** Latest approval per booking (booking pages, the sheet's «مستني موافقة المدير»). */
CREATE OR REPLACE FUNCTION ops_private.price_holds() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('reservation_id', x.reservation_id, 'status', h))
      FROM (SELECT DISTINCT ON (reservation_id) reservation_id FROM public.price_approvals
             WHERE status IN ('pending', 'rejected') ORDER BY reservation_id, requested_at DESC) x
      CROSS JOIN LATERAL ops_private.price_hold(x.reservation_id) h
     WHERE h <> ''), '[]');
END $$;

CREATE OR REPLACE FUNCTION ops_private.price_approval_get(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1;
  IF a.id IS NULL THEN RETURN NULL; END IF;
  RETURN ops_private.price_approval_json(a) || jsonb_build_object('hold', ops_private.price_hold(_reservation),
    'can_decide', public.access_can('discounts.approve'));
END $$;

/** The GM's queue. */
CREATE OR REPLACE FUNCTION ops_private.price_approvals_pending() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN public.access_can('discounts.approve') THEN coalesce((
    SELECT jsonb_agg(ops_private.price_approval_json(a) ORDER BY a.requested_at) FROM public.price_approvals a WHERE a.status = 'pending'), '[]')
  ELSE '[]'::jsonb END
$$;

CREATE OR REPLACE FUNCTION ops_private.price_approval_decide(_id uuid, _approve boolean, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals; note text := left(btrim(coalesce(_note, '')), 500); sent boolean := false;
BEGIN
  IF NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'الموافقة على البيع بأقل من الحد الأدنى للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.price_approvals WHERE id = _id FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = '23503'; END IF;
  IF a.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  IF NOT _approve AND note = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض للموظف' USING ERRCODE = '23514'; END IF;
  UPDATE public.price_approvals SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = now(), note = note WHERE id = _id;
  PERFORM ops_private.res_event(a.reservation_id, CASE WHEN _approve THEN 'price_approved' ELSE 'price_rejected' END,
    NULL, NULL, note, jsonb_build_object('approval', _id));
  IF _approve THEN
    sent := ops_private.hb_direct_send(a.reservation_id, 'المدير العام وافق على السعر — اتبعت للمورد');
    IF sent AND (coalesce((a.line->>'supplier_confirmed')::boolean, false) OR btrim(coalesce(a.line->>'confirmation_no', '')) <> '') THEN
      PERFORM ops_private.hb_hotel_confirm(a.reservation_id, coalesce(a.line->>'confirmation_no', ''));
    END IF;
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, 'sent', sent);
END $$;

/** Ask again (after a refusal, with a new reason). */
CREATE OR REPLACE FUNCTION ops_private.price_approval_request(_reservation uuid, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE why text := left(btrim(coalesce(_reason, '')), 500); id uuid; h text;
BEGIN
  PERFORM ops_private.hb_require();
  IF why = '' THEN RAISE EXCEPTION 'اكتب السبب للمدير العام' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation AND stage = 'awaiting') THEN
    RAISE EXCEPTION 'الحجز ده اتبعت للمورد خلاص' USING ERRCODE = '23514';
  END IF;
  h := ops_private.price_hold(_reservation);
  IF h = 'pending' THEN RAISE EXCEPTION 'فيه طلب مستني المدير العام خلاص' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line)
  SELECT _reservation, r.group_id, why,
         coalesce((SELECT issues FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1), ''),
         ops_private.price_snapshot(_reservation),
         coalesce((SELECT line FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1), '{}')
    FROM public.reservations r WHERE r.id = _reservation
  RETURNING price_approvals.id INTO id;
  PERFORM ops_private.res_event(_reservation, 'price_approval_requested', NULL, NULL, why, '{}');
  RETURN id;
END $$;

CREATE OR REPLACE FUNCTION public.price_holds() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.price_holds() $$;
CREATE OR REPLACE FUNCTION public.price_approval_get(_reservation uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.price_approval_get(_reservation) $$;
CREATE OR REPLACE FUNCTION public.price_approval_decide(_id uuid, _approve boolean, _note text DEFAULT '') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.price_approval_decide(_id, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.price_approval_request(_reservation uuid, _reason text) RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.price_approval_request(_reservation, _reason) $$;

REVOKE ALL ON FUNCTION ops_private.below_gate(text), ops_private.price_snapshot(uuid), ops_private.price_ok(uuid),
  ops_private.price_hold(uuid), ops_private.price_approval_json(public.price_approvals), ops_private.price_holds(),
  ops_private.price_approval_get(uuid), ops_private.price_approvals_pending(), ops_private.price_approval_decide(uuid, boolean, text),
  ops_private.price_approval_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.price_holds(), ops_private.price_approval_get(uuid), ops_private.price_approval_decide(uuid, boolean, text),
  ops_private.price_approval_request(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.price_holds(), public.price_approval_get(uuid), public.price_approval_decide(uuid, boolean, text),
  public.price_approval_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.price_holds(), public.price_approval_get(uuid), public.price_approval_decide(uuid, boolean, text),
  public.price_approval_request(uuid, text) TO authenticated;

-- GM desk: «بيع بأقل من الحد الأدنى»
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.gm_inbox'::regproc);
BEGIN
  IF position('price_approvals_pending' in s) = 0 THEN
    s := replace(s, E'  RETURN out;\nEND', E'  out := out || jsonb_build_object(''prices'', ops_private.price_approvals_pending());\n\n  RETURN out;\nEND');
    EXECUTE s;
  END IF;
END $do$;
