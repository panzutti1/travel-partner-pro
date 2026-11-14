-- Demo data for evaluating the dashboards. Run once (as the database owner) from the SQL editor / MCP.
-- Everything is flagged: profiles.is_demo, parties.is_demo, accommodations.is_demo, cash_accounts.is_demo.
-- Demo employees have no password (they cannot sign in). Money only moves through the two demo accounts.
-- Bookings are made through the normal functions as the demo employees, then their creation dates are spread
-- over the last six months so the trends have history.
BEGIN;
SELECT setseed(0.42);

-- ---------------------------------------------------------------- employees
-- token columns must be '' (not NULL) or Supabase Auth can't load the user (password reset fails)
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change)
SELECT '00000000-0000-0000-0000-000000000000', id::uuid, 'authenticated', 'authenticated', email, jsonb_build_object('full_name', name), now(), now(),
  '', '', '', ''
FROM (VALUES
  ('de000000-0000-4000-8000-000000000001','sara.demo@demo.valleyx.invalid','سارة محمود'),
  ('de000000-0000-4000-8000-000000000002','karim.demo@demo.valleyx.invalid','كريم عادل'),
  ('de000000-0000-4000-8000-000000000003','yasmin.demo@demo.valleyx.invalid','ياسمين فتحي'),
  ('de000000-0000-4000-8000-000000000004','omar.demo@demo.valleyx.invalid','عمر حسن'),
  ('de000000-0000-4000-8000-000000000005','mahmoud.demo@demo.valleyx.invalid','محمود السيد'),
  ('de000000-0000-4000-8000-000000000006','noura.demo@demo.valleyx.invalid','نورا إبراهيم'),
  ('de000000-0000-4000-8000-000000000007','heba.demo@demo.valleyx.invalid','هبة عبد الله'),
  ('de000000-0000-4000-8000-000000000008','ahmed.demo@demo.valleyx.invalid','أحمد سمير'),
  ('de000000-0000-4000-8000-000000000009','menna.demo@demo.valleyx.invalid','منة طارق'),
  ('de000000-0000-4000-8000-000000000010','youssef.demo@demo.valleyx.invalid','يوسف كمال')) v(id, email, name);

UPDATE public.profiles p SET is_demo = true, full_name = v.name, job_title = v.title, avatar_path = 'static:demo/' || v.n || '.svg', is_active = true
FROM (VALUES
  ('de000000-0000-4000-8000-000000000001','سارة محمود','مسؤولة مبيعات أولى','01'),
  ('de000000-0000-4000-8000-000000000002','كريم عادل','مسؤول مبيعات','02'),
  ('de000000-0000-4000-8000-000000000003','ياسمين فتحي','مسؤولة مبيعات الشركات','03'),
  ('de000000-0000-4000-8000-000000000004','عمر حسن','مسؤول مبيعات','04'),
  ('de000000-0000-4000-8000-000000000005','محمود السيد','مشرف الحجوزات','05'),
  ('de000000-0000-4000-8000-000000000006','نورا إبراهيم','موظفة حجوزات','06'),
  ('de000000-0000-4000-8000-000000000007','هبة عبد الله','محاسبة أولى','07'),
  ('de000000-0000-4000-8000-000000000008','أحمد سمير','محاسب','08'),
  ('de000000-0000-4000-8000-000000000009','منة طارق','مسؤولة تعاقدات','09'),
  ('de000000-0000-4000-8000-000000000010','يوسف كمال','مسؤول مشتريات','10')) v(id, name, title, n)
WHERE p.id = v.id::uuid;

INSERT INTO public.access_assignments(user_id, role_code) VALUES
  ('de000000-0000-4000-8000-000000000001','sales'), ('de000000-0000-4000-8000-000000000002','sales'),
  ('de000000-0000-4000-8000-000000000003','sales'), ('de000000-0000-4000-8000-000000000004','sales'),
  ('de000000-0000-4000-8000-000000000005','operations'), ('de000000-0000-4000-8000-000000000006','operations'),
  ('de000000-0000-4000-8000-000000000007','finance'), ('de000000-0000-4000-8000-000000000008','finance'),
  ('de000000-0000-4000-8000-000000000009','purchasing'), ('de000000-0000-4000-8000-000000000010','purchasing');

CREATE TEMP TABLE demo_ids(k text PRIMARY KEY, id uuid) ON COMMIT DROP;
CREATE FUNCTION pg_temp.as_(_n int) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', 'de000000-0000-4000-8000-0000000000' || lpad(_n::text, 2, '0'), true) $$;
CREATE FUNCTION pg_temp.id(_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM demo_ids WHERE k = _k $$;

-- ---------------------------------------------------------------- accounts, hotels, customers
SELECT pg_temp.as_(7);
WITH a AS (
  INSERT INTO public.cash_accounts(code, name, kind, currency, bank_name, account_number, is_demo) VALUES
    ('DEMO-CB', 'خزينة العرض التجريبي', 'cashbox', 'EGP', '', '', true),
    ('DEMO-BK', 'بنك العرض التجريبي', 'bank', 'EGP', 'بنك تجريبي', '000111222333', true)
  RETURNING code, id)
INSERT INTO demo_ids SELECT code, id FROM a;

DO $$
DECLARE h record; s uuid; sup uuid; acc uuid; i int := 0; t date := ops_private.hb_today();
BEGIN
  FOR h IN SELECT * FROM (VALUES
      ('Steigenberger Aldau Demo','الغردقة',5, 2600, 3600, 9),
      ('Rixos Seagate Demo','شرم الشيخ',5, 3400, 4700, 9),
      ('Jaz Little Venice Demo','العين السخنة',5, 2100, 2950, 10),
      ('Marriott Mena House Demo','الجيزة',5, 4200, 5600, 10),
      ('Siva Port Ghalib Demo','مرسى علم',4, 1700, 2400, 9),
      ('Tolip El Galala Demo','الجلالة',4, 1500, 2150, 10)) v(name, dest, stars, cost, sell, by_user)
  LOOP
    i := i + 1;
    PERFORM pg_temp.as_(h.by_user);
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_demo)
      SELECT '', h.name || ' (مورد)', id, true, '{hotel}', true FROM public.party_categories WHERE code_prefix = 'HTL' RETURNING id INTO sup;
    INSERT INTO public.accommodations(code, name, contract_mode, supplier_party_id, destination_id, stars, tax_id, commercial_registration, is_demo, phone)
      SELECT '', h.name, 'contracted', sup, d.id, h.stars, 'DEMO-T-' || i, 'DEMO-CR-' || i, true, '0100000000' || i
      FROM public.destinations d WHERE d.name = h.dest RETURNING id INTO acc;
    INSERT INTO demo_ids VALUES ('hotel' || i, acc), ('hsup' || i, sup);
    INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', acc || '/' || k || '/demo.pdf' FROM unnest(ARRAY['commercial_register','tax_card','contract']) k;
    INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
      SELECT acc, k, acc || '/' || k || '/demo.pdf', 'demo.pdf' FROM unnest(ARRAY['commercial_register','tax_card','contract']) k;
    INSERT INTO public.stay_rates(kind, accommodation_id, supplier_party_id, currency, valid_from, valid_to, meal_plan)
      VALUES ('cost', acc, sup, 'EGP', t - 200, t + 120, 'BB') RETURNING id INTO s;
    INSERT INTO public.stay_rate_rooms(rate_id, room_type_id, weekday_price)
      SELECT s, id, CASE code WHEN 'SGL' THEN round(h.cost * 0.8) WHEN 'TBL' THEN round(h.cost * 1.3) ELSE h.cost END
      FROM public.room_types WHERE code IN ('DBL','SGL','TBL');
    PERFORM pg_temp.as_(7);
    INSERT INTO public.stay_rates(kind, accommodation_id, currency, valid_from, valid_to, meal_plan, cost_rate_id)
      VALUES ('sell', acc, 'EGP', t - 200, t + 120, 'BB', s) RETURNING id INTO s;
    INSERT INTO public.stay_rate_rooms(rate_id, room_type_id, weekday_price)
      SELECT s, id, CASE code WHEN 'SGL' THEN round(h.sell * 0.8) WHEN 'TBL' THEN round(h.sell * 1.3) ELSE h.sell END
      FROM public.room_types WHERE code IN ('DBL','SGL','TBL');
  END LOOP;

  -- service suppliers (contracting)
  PERFORM pg_temp.as_(9);
  INSERT INTO demo_ids VALUES ('svc_trn', public.service_supplier_save(NULL, 'Go Bus Demo', '01011112222', 'ops@gobus.demo', false,
    '[{"kind":"transport","route_from":"القاهرة","route_to":"الغردقة"},{"kind":"transport","route_from":"القاهرة","route_to":"شرم الشيخ"}]', ''));
  PERFORM pg_temp.as_(10);
  INSERT INTO demo_ids VALUES ('svc_visa', public.service_supplier_save(NULL, 'Visa Hub Demo', '01022223333', '', true,
    '[{"kind":"visa","countries":["السعودية","الإمارات","تركيا"]}]', ''));
  INSERT INTO demo_ids VALUES ('svc_air', public.service_supplier_save(NULL, 'Sky Tickets Demo', '01033334444', '', false,
    '[{"kind":"flight","title":"داخلي ودولي"},{"kind":"umrah","title":"برامج عمرة"}]', ''));
  UPDATE public.parties SET is_demo = true WHERE id IN (pg_temp.id('svc_trn'), pg_temp.id('svc_visa'), pg_temp.id('svc_air'));

  -- customers
  PERFORM pg_temp.as_(1);
  i := 0;
  FOR h IN SELECT * FROM (VALUES
      ('أحمد مصطفى','IND'),('منى خالد','IND'),('شركة النيل للسياحة','TA'),('محمد عبد الرحمن','IND'),('رحلات الشروق','TA'),
      ('هالة سامي','IND'),('مجموعة بيراميدز','CRP'),('خالد فاروق','IND'),('Desert Rose Travel','TA'),('دينا جمال','IND'),
      ('شركة الأمل للمقاولات','CRP'),('طارق نبيل','IND')) v(name, cat)
  LOOP
    i := i + 1;
    INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, is_demo)
      SELECT '', h.name, id, true, 'EGP', true FROM public.party_categories WHERE code_prefix = h.cat RETURNING id INTO acc;
    INSERT INTO public.party_contacts(party_id, department, name, phone, is_primary) VALUES (acc, 'reservations', h.name, '0120000' || lpad(i::text, 4, '0'), true);
    INSERT INTO demo_ids VALUES ('cust' || i, acc);
  END LOOP;
  -- two credit customers (finance)
  PERFORM pg_temp.as_(7);
  PERFORM public.customer_set_credit(pg_temp.id('cust3'), 'credit', 60000);
  PERFORM public.customer_set_credit(pg_temp.id('cust7'), 'credit', 90000);
END $$;

-- ---------------------------------------------------------------- bookings
CREATE TEMP TABLE demo_bk(id uuid, agent int, months_ago int, day_in_month int, paid_kind text, ord int) ON COMMIT DROP;
DO $$
DECLARE ag int; n int; k int; res jsonb; hotel uuid; cust uuid; nights int; qty int; rt text; ci date; mo int; rnd float;
        t date := ops_private.hb_today(); payk text; amt numeric; due numeric; ord int := 0; dd date; acct uuid; meth uuid;
        cash_m uuid := (SELECT id FROM public.payment_methods WHERE code = 'cash');
        bank_m uuid := (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer');
BEGIN
  FOR ag IN 1..6 LOOP
    n := CASE ag WHEN 1 THEN 22 WHEN 2 THEN 15 WHEN 3 THEN 18 WHEN 4 THEN 10 WHEN 5 THEN 14 ELSE 9 END;
    FOR k IN 1..n LOOP
      ord := ord + 1;
      PERFORM pg_temp.as_(ag);
      rnd := random();
      mo := CASE WHEN rnd < 0.3 THEN 0 WHEN rnd < 0.5 THEN 1 WHEN rnd < 0.65 THEN 2 WHEN rnd < 0.8 THEN 3 WHEN rnd < 0.9 THEN 4 ELSE 5 END;
      hotel := pg_temp.id('hotel' || (1 + floor(random() * 6))::int);
      cust := pg_temp.id('cust' || (1 + floor(random() * 12))::int);
      nights := 2 + floor(random() * 4)::int;
      qty := 1 + floor(random() * 3)::int;
      rt := (ARRAY['DBL','DBL','DBL','SGL','TBL'])[1 + floor(random() * 5)::int];
      ci := t + 4 + floor(random() * 70)::int;
      res := public.hotel_booking_book(hotel, ci, ci + nights, 'BB', 'EGP',
        jsonb_build_array(jsonb_build_object('room_type_id', (SELECT id FROM public.room_types WHERE code = rt), 'qty', qty,
          'guest_names', (SELECT jsonb_agg('ضيف ' || g) FROM generate_series(1, qty) g))), cust, NULL, '', NULL);
      rnd := random();
      payk := CASE WHEN (res->>'auto_sent')::boolean THEN 'credit' WHEN rnd < 0.62 THEN 'full' WHEN rnd < 0.84 THEN 'half'
                   WHEN rnd < 0.93 THEN 'none' ELSE 'cancel' END;
      INSERT INTO demo_bk VALUES ((res->>'id')::uuid, ag, mo, 1 + floor(random() * 27)::int, payk, ord);
    END LOOP;
  END LOOP;

  -- payments, sending, confirmation
  FOR res IN SELECT to_jsonb(b) FROM demo_bk b ORDER BY b.ord LOOP
    PERFORM pg_temp.as_((res->>'agent')::int);
    dd := least(t, (date_trunc('month', t) - make_interval(months => (res->>'months_ago')::int))::date + (res->>'day_in_month')::int);
    due := (ops_private.hb_money((res->>'id')::uuid)).due;
    IF res->>'paid_kind' IN ('full','half') THEN
      amt := CASE WHEN res->>'paid_kind' = 'full' THEN due ELSE round(due / 2) END;
      IF random() < 0.6 THEN acct := pg_temp.id('DEMO-CB'); meth := cash_m; ELSE acct := pg_temp.id('DEMO-BK'); meth := bank_m; END IF;
      PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, amt, acct, meth,
        CASE WHEN meth = bank_m THEN 'DEMO-TRX-' || (res->>'ord') ELSE '' END,
        CASE WHEN meth = cash_m THEN 'خزينة الفرع' ELSE '' END, dd, '');
      IF ops_private.hb_payment_block((res->>'id')::uuid) IS NULL THEN
        PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
      END IF;
    ELSIF res->>'paid_kind' = 'cancel' THEN
      PERFORM public.hotel_booking_cancel((res->>'id')::uuid, 'العميل غيّر خطته');
    END IF;
    IF res->>'paid_kind' IN ('full','half','credit') AND random() < 0.8
       AND (SELECT stage FROM public.hotel_bookings WHERE reservation_id = (res->>'id')::uuid) = 'hotel_confirmation' THEN
      PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'HC-' || (res->>'ord'));
    END IF;
  END LOOP;
END $$;

-- bookings arriving today → checked in this month
DO $$
DECLARE res jsonb; i int; ag int; t date := ops_private.hb_today(); due numeric;
BEGIN
  FOR i IN 1..6 LOOP
    ag := 1 + (i % 6);
    PERFORM pg_temp.as_(ag);
    res := public.hotel_booking_book(pg_temp.id('hotel' || (1 + (i % 6))), t, t + 2 + (i % 3), 'BB', 'EGP',
      jsonb_build_array(jsonb_build_object('room_type_id', (SELECT id FROM public.room_types WHERE code = 'DBL'), 'qty', 1,
        'guest_names', jsonb_build_array('ضيف وصل اليوم'))), pg_temp.id('cust' || (ARRAY[1,2,4,5,6,8])[i]), NULL, '', NULL);
    due := (ops_private.hb_money((res->>'id')::uuid)).due;
    IF NOT (res->>'auto_sent')::boolean THEN
      PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, due, pg_temp.id('DEMO-CB'),
        (SELECT id FROM public.payment_methods WHERE code = 'cash'), '', 'خزينة الفرع', t, '');
      PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
    END IF;
    PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'HC-T' || i);
    IF i <= 4 THEN PERFORM public.hotel_booking_check_in((res->>'id')::uuid, ''); END IF;
    INSERT INTO demo_bk VALUES ((res->>'id')::uuid, ag, 0, extract(day FROM t)::int, 'today', 1000 + i);
  END LOOP;
END $$;

-- service bookings
DO $$
DECLARE i int; t date := ops_private.hb_today(); res jsonb; k text; sup uuid; ttl text; det jsonb; cost numeric; sell numeric;
BEGIN
  FOR i IN 1..10 LOOP
    PERFORM pg_temp.as_(1 + (i % 4));
    k := (ARRAY['transport','visa','flight','transport','umrah'])[1 + (i % 5)];
    sup := CASE k WHEN 'transport' THEN pg_temp.id('svc_trn') WHEN 'visa' THEN pg_temp.id('svc_visa') ELSE pg_temp.id('svc_air') END;
    ttl := CASE k WHEN 'transport' THEN 'نقل القاهرة ← الغردقة' WHEN 'visa' THEN 'تأشيرة السعودية' WHEN 'flight' THEN 'طيران القاهرة ← جدة' ELSE 'عمرة 10 أيام' END;
    det := CASE k WHEN 'transport' THEN '{"from":"القاهرة","to":"الغردقة","time":"07:00"}' WHEN 'visa' THEN '{"country":"السعودية","visa_type":"سياحية"}'
                  WHEN 'flight' THEN '{"from":"القاهرة","to":"جدة","airline":"مصر للطيران"}' ELSE '{"program":"عمرة اقتصادية"}' END;
    cost := CASE k WHEN 'transport' THEN 450 WHEN 'visa' THEN 3800 WHEN 'flight' THEN 9200 ELSE 24000 END * (1 + (i % 3));
    sell := round(cost * (1.12 + random() * 0.18));
    res := public.service_booking_create(sup, k, ttl, t + 6 + i * 3, det, 1 + (i % 3), '["مسافر 1"]', 'EGP', cost, sell,
                                         pg_temp.id('cust' || (1 + (i % 12))), NULL, '');
    IF NOT (res->>'auto_sent')::boolean AND i % 4 <> 0 THEN
      PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, sell, pg_temp.id('DEMO-CB'),
        (SELECT id FROM public.payment_methods WHERE code = 'cash'), '', 'خزينة الفرع', t - (i % 20), '');
      IF ops_private.hb_payment_block((res->>'id')::uuid) IS NULL THEN
        PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
      END IF;
    END IF;
    INSERT INTO demo_bk VALUES ((res->>'id')::uuid, 1 + (i % 4), i % 3, 1 + (i * 2) % 26, 'service', 2000 + i);
  END LOOP;
END $$;

-- finance: deposits for the credit customers, then verifies the bank transfers (a couple did not arrive)
DO $$
DECLARE c record; n int := 0; t date := ops_private.hb_today();
BEGIN
  PERFORM pg_temp.as_(8);
  PERFORM public.customer_deposit(gen_random_uuid(), pg_temp.id('cust3'), 25000, pg_temp.id('DEMO-CB'),
    (SELECT id FROM public.payment_methods WHERE code = 'cash'), '', 'مندوب الشركة', t - 3, 'شحن رصيد');
  PERFORM pg_temp.as_(7);
  PERFORM public.customer_deposit(gen_random_uuid(), pg_temp.id('cust7'), 40000, pg_temp.id('DEMO-CB'),
    (SELECT id FROM public.payment_methods WHERE code = 'cash'), '', 'مندوب الشركة', t - 10, 'شحن رصيد');
  FOR c IN SELECT tc.document_id, d.doc_date FROM public.fin_transfer_checks tc JOIN public.fin_documents d ON d.id = tc.document_id
           WHERE tc.status = 'pending' AND d.transfer_ref LIKE 'DEMO-TRX-%' ORDER BY d.transfer_ref LOOP
    n := n + 1;
    IF n % 7 = 0 THEN CONTINUE; END IF;                         -- a few stay pending for finance
    PERFORM pg_temp.as_(CASE WHEN n % 3 = 0 THEN 8 ELSE 7 END);
    PERFORM public.transfer_verify(c.document_id, n % 11 <> 0, CASE WHEN n % 11 = 0 THEN 'غير موجود في كشف الحساب' ELSE '' END);
    UPDATE public.fin_transfer_checks SET reviewed_at = (c.doc_date::timestamp + make_interval(hours => 2 + (n * 7) % 30)) AT TIME ZONE 'Africa/Cairo'
     WHERE document_id = c.document_id;
  END LOOP;
END $$;

-- transfer requests waiting for the general manager
DO $$
BEGIN
  PERFORM pg_temp.as_(9);
  PERFORM public.transfer_request_create('other', 3500, 'زيارة فنادق الغردقة لتجديد العقود', 'cashbox', pg_temp.id('DEMO-CB'), 'mission', 'التعاقدات والمشتريات', _payee_name => 'منة طارق');
  PERFORM pg_temp.as_(10);
  PERFORM public.transfer_request_create('other', 12800, 'شراء طابعة وأحبار للمكتب', 'bank', NULL, 'purchase', 'التعاقدات والمشتريات',
    _payee_name => 'مكتبة دار المعارف', _payee_bank => 'CIB', _payee_account => '100020003000');
  PERFORM pg_temp.as_(1);
  PERFORM public.transfer_request_create('supplier_deposit', 5000, 'الفندق طالب جدية لتأكيد الحجز', 'bank',
    _reservation => (SELECT b.id FROM demo_bk b JOIN public.hotel_bookings h ON h.reservation_id = b.id WHERE h.stage = 'hotel_confirmation' AND h.kind = 'hotel' ORDER BY b.ord LIMIT 1),
    _payee_bank => 'QNB', _payee_account => 'EG380002000156789012345678901');
END $$;

-- ---------------------------------------------------------------- spread the history over six months
ALTER TABLE public.reservations DISABLE TRIGGER md_stamp;
UPDATE public.reservations r SET created_at =
  ((date_trunc('month', ops_private.hb_today()) - make_interval(months => b.months_ago))::date
    + (CASE WHEN b.months_ago = 0 THEN least(b.day_in_month, extract(day FROM ops_private.hb_today())::int) ELSE b.day_in_month END) - 1
    + make_interval(hours => 9 + (b.ord % 9)))::timestamp AT TIME ZONE 'Africa/Cairo'
FROM demo_bk b WHERE r.id = b.id AND b.paid_kind NOT IN ('today');
ALTER TABLE public.reservations ENABLE TRIGGER md_stamp;

ALTER TABLE public.parties DISABLE TRIGGER md_stamp;
UPDATE public.parties SET created_at = now() - make_interval(days => (abs(hashtext(id::text)) % 170)) WHERE is_demo AND is_supplier;
ALTER TABLE public.parties ENABLE TRIGGER md_stamp;
-- bundled cover pictures for the demo hotels (public/demo/hotels)
UPDATE public.accommodations a SET cover_path = 'static:demo/hotels/' || v.f
FROM (VALUES ('Steigenberger Aldau Demo','hurghada.svg'),('Rixos Seagate Demo','sharm.svg'),('Siva Port Ghalib Demo','marsa-alam.svg'),
 ('Jaz Little Venice Demo','ain-sokhna.svg'),('Tolip El Galala Demo','galala.svg'),('Marriott Mena House Demo','giza.svg')) v(n,f)
WHERE a.name = v.n AND a.is_demo AND a.cover_path = '';
ALTER TABLE public.accommodations DISABLE TRIGGER md_stamp;
UPDATE public.accommodations SET created_at = now() - make_interval(days => (abs(hashtext(id::text)) % 170)) WHERE is_demo;
ALTER TABLE public.accommodations ENABLE TRIGGER md_stamp;

-- ---------------------------------------------------------------- monthly targets (current and five previous months)
INSERT INTO public.kpi_targets(user_id, month, metric, target)
SELECT p.id, m.mo, c.key,
  greatest(CASE c.unit WHEN 'money' THEN 5000 WHEN 'percent' THEN 80 WHEN 'hours' THEN 12 ELSE 2 END,
           round(coalesce((ops_private.kpi_actuals(p.id, m.mo) ->> c.key)::numeric, 0)
                 * CASE WHEN c.lower_better THEN 0.9 ELSE 0.8 + (abs(hashtext(p.id::text || c.key || m.mo)) % 50) / 100.0 END,
                 CASE c.unit WHEN 'money' THEN -2 ELSE 0 END))
FROM public.profiles p
CROSS JOIN (SELECT (date_trunc('month', ops_private.hb_today()) - make_interval(months => g))::date AS mo FROM generate_series(0, 5) g) m
JOIN ops_private.kpi_catalog() c ON c.grp = ops_private.kpi_group(ops_private.kpi_dept(p.id))
WHERE p.is_demo
ON CONFLICT DO NOTHING;

COMMIT;

-- ---------------------------------------------------------------- adjustments applied after the first run
BEGIN;
-- date transfer checks at their payment so review times make sense
ALTER TABLE public.fin_transfer_checks DISABLE TRIGGER md_stamp;
UPDATE public.fin_transfer_checks tc SET created_at = (d.doc_date::timestamp + interval '9 hours') AT TIME ZONE 'Africa/Cairo'
FROM public.fin_documents d WHERE d.id = tc.document_id AND d.transfer_ref LIKE 'DEMO-TRX-%';
ALTER TABLE public.fin_transfer_checks ENABLE TRIGGER md_stamp;
UPDATE public.fin_transfer_checks tc SET reviewed_at = tc.created_at + make_interval(hours => 2 + (abs(hashtext(tc.document_id::text)) % 30))
FROM public.fin_documents d WHERE d.id = tc.document_id AND d.transfer_ref LIKE 'DEMO-TRX-%' AND tc.reviewed_at IS NOT NULL;
-- spread part of this month's bookings into the previous month
ALTER TABLE public.reservations DISABLE TRIGGER md_stamp;
UPDATE public.reservations r SET created_at = r.created_at - interval '1 month'
FROM public.parties c, public.hotel_bookings b
WHERE c.id = r.customer_party_id AND c.is_demo AND b.reservation_id = r.id AND b.checked_in_at IS NULL
  AND r.created_at >= date_trunc('month', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'
  AND abs(hashtext(r.id::text)) % 2 = 0;
ALTER TABLE public.reservations ENABLE TRIGGER md_stamp;
-- targets: 80%–125% of what each employee actually did, percent targets capped at 100
UPDATE public.kpi_targets t SET target = x.tg
FROM (
  SELECT p.id AS uid, m.mo, c.key,
    least(CASE WHEN c.unit = 'percent' THEN 100 ELSE 1e12 END,
      greatest(CASE c.unit WHEN 'money' THEN 5000 WHEN 'percent' THEN 80 WHEN 'hours' THEN 12 ELSE 2 END,
           round(coalesce((ops_private.kpi_actuals(p.id, m.mo) ->> c.key)::numeric, 0)
                 * CASE WHEN c.lower_better THEN 1.3 ELSE 0.8 + (abs(hashtext(p.id::text || c.key || m.mo)) % 45) / 100.0 END,
                 CASE c.unit WHEN 'money' THEN -2 ELSE 0 END))) AS tg
  FROM public.profiles p
  CROSS JOIN (SELECT (date_trunc('month', ops_private.hb_today()) - make_interval(months => g))::date AS mo FROM generate_series(0, 5) g) m
  JOIN ops_private.kpi_catalog() c ON c.grp = ops_private.kpi_group(ops_private.kpi_dept(p.id))
  WHERE p.is_demo) x
WHERE t.user_id = x.uid AND t.month = x.mo AND t.metric = x.key;
COMMIT;
