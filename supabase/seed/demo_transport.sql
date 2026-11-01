-- Demo transport companies with routes and pickup points (is_demo = true), for trying «حجز جديد».
-- Safe to re-run: companies are matched by name.
DO $$
DECLARE cat uuid := (SELECT id FROM public.party_categories WHERE code_prefix = 'TRN' AND is_active ORDER BY sort_order LIMIT 1);
        c record; r record; pid uuid;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('Super Jet Demo', '01009990011', 'booking@superjet.demo'),
    ('Blue Bus Demo', '01117776655', 'ops@bluebus.demo'),
    ('East Delta Demo', '01228884433', ''),
    ('El Gouna Transport Demo', '01095553311', 'trips@elgouna.demo')) AS t(name, phone, email)
  LOOP
    SELECT id INTO pid FROM public.parties WHERE name = c.name;
    IF pid IS NULL THEN
      INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_demo, notes)
      VALUES ('', c.name, cat, true, '{transport}', true, 'شركة نقل تجريبية')
      RETURNING id INTO pid;
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'reservations', c.name, c.phone, c.email, true);
    END IF;
  END LOOP;

  FOR r IN SELECT * FROM (VALUES
    -- company, from, to, stops
    ('Super Jet Demo', 'القاهرة', 'الغردقة', '[
       {"side":"go","place":"مدينة نصر — ميدان الحجاز","time":"07:30"},
       {"side":"go","place":"رمسيس — موقف الترجمان","time":"08:15"},
       {"side":"go","place":"الهرم — المريوطية","time":"08:45"},
       {"side":"back","place":"الغردقة — موقف الدهار","time":"15:00"},
       {"side":"back","place":"الغردقة — السقالة","time":"15:30"}]'),
    ('Super Jet Demo', 'الإسكندرية', 'الغردقة', '[
       {"side":"go","place":"سيدي جابر — موقف الشركة","time":"21:00"},
       {"side":"go","place":"محطة مصر","time":"21:30"},
       {"side":"back","place":"الغردقة — موقف الدهار","time":"20:00"}]'),
    ('Blue Bus Demo', 'القاهرة', 'الغردقة', '[
       {"side":"go","place":"التحرير — عبد المنعم رياض","time":"06:00"},
       {"side":"go","place":"التجمع — كايرو فستيفال","time":"06:45"},
       {"side":"back","place":"الغردقة — شيراتون رود","time":"14:00"}]'),
    ('Blue Bus Demo', 'القاهرة', 'مرسى علم', '[
       {"side":"go","place":"التحرير — عبد المنعم رياض","time":"22:00"},
       {"side":"back","place":"مرسى علم — بورت غالب","time":"12:00"}]'),
    ('East Delta Demo', 'القاهرة', 'شرم الشيخ', '[
       {"side":"go","place":"ألماظة — موقف شرق الدلتا","time":"07:00"},
       {"side":"go","place":"عبود — الموقف الجديد","time":"07:30"},
       {"side":"back","place":"شرم الشيخ — موقف الرويسات","time":"13:00"}]'),
    ('East Delta Demo', 'القاهرة', 'دهب', '[
       {"side":"go","place":"ألماظة — موقف شرق الدلتا","time":"23:00"},
       {"side":"back","place":"دهب — موقف المدينة","time":"10:00"}]'),
    ('El Gouna Transport Demo', 'القاهرة', 'الغردقة', '[
       {"side":"go","place":"مدينة نصر — عباس العقاد","time":"08:00"},
       {"side":"go","place":"المهندسين — ميدان لبنان","time":"08:30"},
       {"side":"go","place":"6 أكتوبر — ميدان الحصري","time":"09:00"},
       {"side":"back","place":"الجونة — ماونتن فيو","time":"16:00"},
       {"side":"back","place":"الغردقة — الممشى السياحي","time":"16:45"}]'),
    ('El Gouna Transport Demo', 'القاهرة', 'العين السخنة', '[
       {"side":"go","place":"التجمع — كايرو فستيفال","time":"08:00"},
       {"side":"back","place":"العين السخنة — بورتو السخنة","time":"17:00"}]'),
    ('Go Bus Demo', 'القاهرة', 'الغردقة', '[
       {"side":"go","place":"عبد المنعم رياض — موقف جو باص","time":"07:00"},
       {"side":"go","place":"الدقي — شارع التحرير","time":"07:30"},
       {"side":"go","place":"مدينة نصر — مكرم عبيد","time":"08:00"},
       {"side":"back","place":"الغردقة — الدهار","time":"14:30"}]'),
    ('Go Bus Demo', 'القاهرة', 'شرم الشيخ', '[
       {"side":"go","place":"عبد المنعم رياض — موقف جو باص","time":"09:00"},
       {"side":"back","place":"شرم الشيخ — خليج نعمة","time":"14:00"}]')
  ) AS t(company, rfrom, rto, stops)
  LOOP
    SELECT id INTO pid FROM public.parties WHERE name = r.company;
    IF EXISTS (SELECT 1 FROM public.supplier_services WHERE party_id = pid AND kind = 'transport' AND route_from = r.rfrom AND route_to = r.rto) THEN
      UPDATE public.supplier_services SET stops = ops_private.svc_stops(r.stops::jsonb), is_active = true
       WHERE party_id = pid AND kind = 'transport' AND route_from = r.rfrom AND route_to = r.rto;
    ELSE
      INSERT INTO public.supplier_services(party_id, kind, title, route_from, route_to, stops)
      VALUES (pid, 'transport', '', r.rfrom, r.rto, ops_private.svc_stops(r.stops::jsonb));
    END IF;
  END LOOP;
END $$;
