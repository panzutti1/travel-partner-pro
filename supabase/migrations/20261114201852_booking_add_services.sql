-- «ضيف خدمة على الحجز» (owner's decision 2026-11-14): from the booking's own page the team adds another
-- hotel or service to an existing booking. unified_booking_create takes `into` = any reservation of the
-- booking: the new lines join its group (an old booking with no group gets one), for the same customer
-- (the payload's customer is ignored), with the same pipeline, payments and payment date as «إنشاء حجز».
-- Each add is idempotent by its own key in booking_group_adds.
CREATE TABLE IF NOT EXISTS public.booking_group_adds (
  idem_key uuid PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES public.booking_groups(id),
  result jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.booking_group_adds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_group_adds FROM anon, authenticated;

DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create'::regproc);
  out := src;
  -- declare
  out := replace(out, $o$rids uuid[] := '{}'; paid jsonb;$o$,
                      $n$rids uuid[] := '{}'; paid jsonb; into_r public.reservations; ad jsonb;$n$);
  -- replay of an add
  out := replace(out,
    $o$  IF g.id IS NOT NULL THEN RETURN g.result || jsonb_build_object('replayed', true); END IF;$o$,
    $n$  IF g.id IS NOT NULL THEN RETURN g.result || jsonb_build_object('replayed', true); END IF;
  SELECT a.result INTO ad FROM public.booking_group_adds a WHERE a.idem_key = k;
  IF ad IS NOT NULL THEN RETURN ad || jsonb_build_object('replayed', true); END IF;
  IF nullif(_p->>'into', '') IS NOT NULL THEN
    SELECT * INTO into_r FROM public.reservations WHERE id = (_p->>'into')::uuid FOR UPDATE;
    IF into_r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
    IF into_r.customer_party_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مالوش عميل' USING ERRCODE = '23514'; END IF;
  END IF;$n$);
  -- the customer: the booking's own
  out := replace(out,
    $o$  cust := ops_private.ub_customer(nullif(_p->>'customer_id', '')::uuid, _p->'new_customer', cur);$o$,
    $n$  IF into_r.id IS NOT NULL THEN
    cust := into_r.customer_party_id;
  ELSE
    cust := ops_private.ub_customer(nullif(_p->>'customer_id', '')::uuid, _p->'new_customer', cur);
  END IF;$n$);
  -- the group: the booking's own (made for an old booking without one)
  out := replace(out,
    $o$  INSERT INTO public.booking_groups(idem_key, customer_party_id, passengers) VALUES (k, cust, np) RETURNING id INTO gid;$o$,
    $n$  IF into_r.id IS NOT NULL THEN
    gid := into_r.group_id;
    IF gid IS NULL THEN
      INSERT INTO public.booking_groups(idem_key, customer_party_id, passengers, result)
      VALUES (gen_random_uuid(), cust, np, jsonb_build_object('bookings', jsonb_build_array(jsonb_build_object('id', into_r.id, 'ref', into_r.ref))))
      RETURNING id INTO gid;
      UPDATE public.reservations SET group_id = gid WHERE id = into_r.id;
    END IF;
  ELSE
    INSERT INTO public.booking_groups(idem_key, customer_party_id, passengers) VALUES (k, cust, np) RETURNING id INTO gid;
  END IF;$n$);
  -- remember the add (the group's own result stays the first booking's)
  out := replace(out,
    $o$  UPDATE public.booking_groups SET result = res WHERE id = gid;$o$,
    $n$  IF into_r.id IS NOT NULL THEN
    INSERT INTO public.booking_group_adds(idem_key, group_id, result) VALUES (k, gid, res || jsonb_build_object('into', into_r.id));
    PERFORM ops_private.res_event(into_r.id, 'service_added', NULL, NULL, '',
      jsonb_build_object('refs', (SELECT jsonb_agg(x->>'ref') FROM jsonb_array_elements(outj) x)));
  ELSE
    UPDATE public.booking_groups SET result = res WHERE id = gid;
  END IF;$n$);
  IF (length(out) - length(src)) < 1200 OR position('into_r.id IS NOT NULL THEN
    cust' in out) = 0 OR position('booking_group_adds(idem_key, group_id, result) VALUES' in out) = 0
     OR position('gid := into_r.group_id' in out) = 0 OR position('SELECT a.result INTO ad' in out) = 0
     OR position('paid jsonb; into_r' in out) = 0 THEN
    RAISE EXCEPTION 'ub_create: pattern not found';
  END IF;
  EXECUTE out;
END $mig$;
