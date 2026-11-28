-- «في إنشاء حجز يزود سكشن يقوله مين من المبيعات اللي باع ده … وسؤال مين اللي جاب الحجز … عشان تتسجل في KPIs
-- الموظفين وأداءهم» (owner 2026-11-28). His answers: two different people (who closed the sale / who brought the
-- customer — may be the same), both REQUIRED, any active employee; the seller takes the booking KPIs AND the
-- commission (instead of whoever typed it), the one who brought it gets two KPIs of his own; old bookings = whoever
-- typed them; only the GM / reservations manager (`reservations.assign`) changes them afterwards.
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS sold_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS sourced_by uuid REFERENCES public.profiles(id);

UPDATE public.reservations SET sold_by = created_by WHERE sold_by IS NULL AND created_by IS NOT NULL;
UPDATE public.reservations SET sourced_by = created_by WHERE sourced_by IS NULL AND created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS reservations_sold_by_idx ON public.reservations(sold_by);
CREATE INDEX IF NOT EXISTS reservations_sourced_by_idx ON public.reservations(sourced_by);

-- any other way a reservation is made still gets someone: whoever typed it
CREATE OR REPLACE FUNCTION ops_private.res_people_default()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.sold_by := coalesce(NEW.sold_by, NEW.created_by, auth.uid());
  NEW.sourced_by := coalesce(NEW.sourced_by, NEW.created_by, auth.uid());
  RETURN NEW;
END $function$;

DROP TRIGGER IF EXISTS res_people_default ON public.reservations;
CREATE TRIGGER res_people_default BEFORE INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION ops_private.res_people_default();

-- «إنشاء حجز»: both required; services added to a booking take its people
CREATE OR REPLACE FUNCTION ops_private.ub_people(_rids uuid[], _p jsonb, _into public.reservations)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE s uuid := nullif(_p->>'sold_by', '')::uuid; b uuid := nullif(_p->>'sourced_by', '')::uuid;
BEGIN
  IF _into.id IS NOT NULL THEN
    s := coalesce(s, _into.sold_by, _into.created_by);
    b := coalesce(b, _into.sourced_by, _into.created_by);
  ELSE
    IF s IS NULL THEN RAISE EXCEPTION 'اختار مين من المبيعات باع الحجز' USING ERRCODE = '23514'; END IF;
    IF b IS NULL THEN RAISE EXCEPTION 'اختار مين جاب الحجز' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = s AND is_active) THEN
    RAISE EXCEPTION 'الموظف اللي باع الحجز مش موظف شغال' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = b AND is_active) THEN
    RAISE EXCEPTION 'الموظف اللي جاب الحجز مش موظف شغال' USING ERRCODE = '23514';
  END IF;
  UPDATE public.reservations SET sold_by = s, sourced_by = b WHERE id = ANY (_rids);
END $function$;

REVOKE ALL ON FUNCTION ops_private.ub_people(uuid[], jsonb, public.reservations) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.ub_people(uuid[], jsonb, public.reservations) TO authenticated;

-- who sold / brought a booking (the whole booking group), and who may change it
CREATE OR REPLACE FUNCTION ops_private.booking_people(_reservation uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('sold_by', r.sold_by, 'sold_name', s.full_name, 'sourced_by', r.sourced_by,
           'sourced_name', b.full_name, 'created_name', c.full_name,
           'can_edit', public.access_can('reservations.assign'))
    FROM public.reservations r
    LEFT JOIN public.profiles s ON s.id = r.sold_by
    LEFT JOIN public.profiles b ON b.id = r.sourced_by
    LEFT JOIN public.profiles c ON c.id = r.created_by
   WHERE r.id = _reservation AND ops_private.res_visible(r.id)
$function$;

CREATE OR REPLACE FUNCTION ops_private.booking_people_set(_reservation uuid, _sold_by uuid, _sourced_by uuid, _note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r public.reservations; ids uuid[]; i uuid;
BEGIN
  IF NOT public.access_can('reservations.assign') THEN
    RAISE EXCEPTION 'تغيير اللي باع / اللي جاب للمدير العام ومدير الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز مش موجود' USING ERRCODE = '23503'; END IF;
  IF _sold_by IS NULL OR _sourced_by IS NULL THEN RAISE EXCEPTION 'اختار الاتنين' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _sold_by AND is_active)
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _sourced_by AND is_active) THEN
    RAISE EXCEPTION 'اختار موظف شغال' USING ERRCODE = '23514';
  END IF;
  SELECT array_agg(id) INTO ids FROM public.reservations WHERE coalesce(group_id, id) = coalesce(r.group_id, r.id);
  UPDATE public.reservations SET sold_by = _sold_by, sourced_by = _sourced_by WHERE id = ANY (ids);
  FOREACH i IN ARRAY ids LOOP
    PERFORM ops_private.res_event(i, 'booking_people_set', NULL, NULL, btrim(coalesce(_note, '')),
      jsonb_build_object('sold_before', r.sold_by, 'sold_after', _sold_by, 'sourced_before', r.sourced_by, 'sourced_after', _sourced_by,
        'sold_name', (SELECT full_name FROM public.profiles WHERE id = _sold_by),
        'sourced_name', (SELECT full_name FROM public.profiles WHERE id = _sourced_by)));
  END LOOP;
  RETURN ops_private.booking_people(_reservation);
END $function$;

REVOKE ALL ON FUNCTION ops_private.booking_people(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.booking_people_set(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_people(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.booking_people_set(uuid, uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_people(_reservation uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.booking_people(_reservation) $function$;
CREATE OR REPLACE FUNCTION public.booking_people_set(_reservation uuid, _sold_by uuid, _sourced_by uuid, _note text)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.booking_people_set(_reservation, _sold_by, _sourced_by, _note) $function$;
REVOKE ALL ON FUNCTION public.booking_people(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_people_set(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_people(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.booking_people_set(uuid, uuid, uuid, text) TO authenticated;

-- the KPI catalog: two for whoever brought the booking
CREATE OR REPLACE FUNCTION ops_private.kpi_catalog()
RETURNS TABLE(grp text, key text, label text, unit text, lower_better boolean, ord integer)
LANGUAGE sql
IMMUTABLE
AS $function$
  VALUES
    ('booking','bookings','عدد الحجوزات','count',false,1),
    ('booking','sales','قيمة المبيعات','money',false,2),
    ('booking','profit','الربح','money',false,3),
    ('booking','collected','المحصَّل','money',false,4),
    ('booking','collection_rate','نسبة التحصيل','percent',false,5),
    ('booking','completed','حجوزات منفذة','count',false,6),
    ('booking','brought','حجوزات جابها','count',false,7),
    ('booking','brought_sales','قيمة الحجوزات اللي جابها','money',false,8),
    ('finance','receipts','سندات القبض','money',false,1),
    ('finance','verified','تحويلات تمت مراجعتها','count',false,2),
    ('finance','verify_hours','متوسط زمن المراجعة (ساعة)','hours',true,3),
    ('finance','requests_paid','طلبات تحويل منفذة','count',false,4),
    ('contracting','suppliers','موردون جدد','count',false,1),
    ('contracting','hotels','فنادق جديدة','count',false,2),
    ('contracting','seasons','مواسم أسعار','count',false,3),
    ('management','approvals','قرارات طلبات التحويل','count',false,1),
    ('management','credit_approvals','موافقات تجاوز الائتمان','count',false,2),
    ('management','decision_hours','متوسط زمن القرار (ساعة)','hours',true,3)
$function$;

DO $mig$
DECLARE d text; n text;
BEGIN
  -- booking KPIs follow the seller; two more for whoever brought it
  d := pg_get_functiondef('ops_private.kpi_actuals(uuid,date)'::regprocedure);
  n := replace(d, 'r.created_by = _user', 'r.sold_by = _user');
  n := replace(n, $a$    out := out || jsonb_build_object('collection_rate', CASE WHEN due > 0 THEN round(100 * paid / due, 1) ELSE NULL END);$a$,
$a$    out := out || jsonb_build_object('collection_rate', CASE WHEN due > 0 THEN round(100 * paid / due, 1) ELSE NULL END);
    WITH brought AS (
      SELECT r.id, coalesce(r.group_id, r.id) AS bk FROM public.reservations r JOIN public.hotel_bookings b ON b.reservation_id = r.id
       WHERE r.sourced_by = _user AND r.created_at >= m0 AND r.created_at < m1 AND b.stage <> 'cancelled')
    SELECT out || jsonb_build_object(
      'brought', (SELECT count(DISTINCT bk) FROM brought),
      'brought_sales', coalesce((SELECT sum(t.sell_total) FROM public.reservation_line_totals t JOIN brought ON brought.id = t.reservation_id
                                  WHERE t.currency = 'EGP' AND t.status <> 'cancelled'), 0))
      INTO out;$a$);
  IF position('r.created_by' in n) > 0 OR position('brought_sales' in n) = 0 THEN RAISE EXCEPTION 'kpi_actuals: anchors not found'; END IF;
  EXECUTE n;

  -- commission: the seller
  d := pg_get_functiondef('ops_private.commission_targets(date)'::regprocedure);
  n := replace(d, 'SELECT r.created_by AS uid,', 'SELECT coalesce(r.sold_by, r.created_by) AS uid,');
  n := replace(n, 'JOIN public.staff_pay sp ON sp.user_id = r.created_by', 'JOIN public.staff_pay sp ON sp.user_id = coalesce(r.sold_by, r.created_by)');
  IF position('r.created_by AS uid' in n) > 0 OR position('sp.user_id = r.created_by' in n) > 0 THEN
    RAISE EXCEPTION 'commission_targets: anchors not found';
  END IF;
  EXECUTE n;

  -- the company dashboard's per-employee figures: the seller
  d := pg_get_functiondef('ops_private.company_dashboard(date,boolean)'::regprocedure);
  n := replace(d, 'SELECT r.id, coalesce(r.group_id, r.id) AS bk, r.created_by, r.customer_party_id,',
                  'SELECT r.id, coalesce(r.group_id, r.id) AS bk, coalesce(r.sold_by, r.created_by) AS created_by, r.customer_party_id,');
  IF n = d THEN RAISE EXCEPTION 'company_dashboard: anchor not found'; END IF;
  EXECUTE n;

  -- «إنشاء حجز»
  d := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  n := replace(d, $a$  PERFORM ops_private.price_hold_lines(held, rids, _p->'lines');$a$,
                  $a$  PERFORM ops_private.ub_people(rids, _p, into_r);
  PERFORM ops_private.price_hold_lines(held, rids, _p->'lines');$a$);
  IF n = d THEN RAISE EXCEPTION 'ub_create: anchor not found'; END IF;
  EXECUTE n;
END $mig$;

-- the employees to pick from (any active employee, with his job / role), for the booking team
CREATE OR REPLACE FUNCTION ops_private.booking_staff()
RETURNS TABLE(id uuid, full_name text, job text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- any employee (whoever books may pick a colleague)
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.full_name,
         coalesce(nullif(btrim(p.job_title), ''),
                  (SELECT string_agg(ro.label_ar, ' / ' ORDER BY ro.label_ar) FROM public.access_assignments a
                     JOIN public.access_roles ro ON ro.code = a.role_code WHERE a.user_id = p.id), '')
    FROM public.profiles p
   WHERE p.is_active AND NOT coalesce(p.is_demo, false)
     AND EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id)
   ORDER BY p.full_name;
END $function$;

REVOKE ALL ON FUNCTION ops_private.booking_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_staff() TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_staff()
RETURNS TABLE(id uuid, full_name text, job text)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT * FROM ops_private.booking_staff() $function$;
REVOKE ALL ON FUNCTION public.booking_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_staff() TO authenticated;
