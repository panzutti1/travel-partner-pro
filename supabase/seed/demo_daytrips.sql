-- Demo day trips («رحلات اليوم», 2026-11-15) — run once as the database owner; safe to run again.
-- Three trip companies (service suppliers with daytrip services = the trip types they run) and four
-- of our own trips in the offers catalog (cleaned by ops_private.trip_clean / trip_cost_clean).
-- Everything is flagged is_demo; names end in «Demo».
DO $$
DECLARE co record; pid uuid; t record; prog jsonb; pc jsonb; oid uuid; sell numeric; cost numeric;
BEGIN
  FOR co IN SELECT * FROM (VALUES
      ('Red Sea Trips Demo', '01055550101', '["رحلات يخت", "غطس وسنوركل", "رحلات بحرية"]'::jsonb),
      ('Safari Kings Demo', '01055550202', '["سفاري ومغامرة", "رحلات خاصة"]'::jsonb),
      ('Sinai Days Demo', '01055550303', '["جولات في المدينة", "داي يوز شاطئ / فندق"]'::jsonb)) v(name, phone, kinds)
  LOOP
    SELECT id INTO pid FROM public.parties WHERE name = co.name;
    IF pid IS NULL THEN
      INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_demo)
      SELECT '', co.name, id, true, ARRAY['daytrip'], true FROM public.party_categories WHERE code_prefix = 'TA'
      RETURNING id INTO pid;
      INSERT INTO public.party_contacts(party_id, department, name, phone, is_primary)
      VALUES (pid, 'reservations', co.name, co.phone, true);
      INSERT INTO public.supplier_services(party_id, kind, title)
      SELECT pid, 'daytrip', k FROM jsonb_array_elements_text(co.kinds) k;
    END IF;
  END LOOP;

  SELECT id INTO pid FROM public.parties WHERE name = 'Red Sea Trips Demo';
  FOR t IN SELECT * FROM (VALUES
    ('جزيرة الجفتون باليخت — Demo', '{
       "category": "رحلات يخت", "destination": "الغردقة — جزيرة الجفتون", "start_time": "08:30", "end_time": "16:00",
       "meeting_point": "مارينا الغردقة", "days": [], "capacity": 40, "child_age": "6 – 11",
       "includes": ["غدا", "مشروبات", "سنوركل", "جاكيت نجاة"], "excludes": ["رسوم المارينا 50 جنيه", "التصوير"],
       "notes": "الحضور قبل المعاد بـ 30 دقيقة. الرحلة ممكن تتأجل لو البحر عالي.",
       "pickups": [{"name": "فندق الشيراتون", "time": "07:45"}, {"name": "ميدان الدهار", "time": "08:00"}],
       "options": [
         {"name": "بدون نقل", "per": "person", "prices": {"adult": 1200, "child": 600, "infant": 0}},
         {"name": "شامل النقل من الفندق", "per": "person", "transport": true, "prices": {"adult": 1450, "child": 750, "infant": 0}},
         {"name": "يخت خاص (لحد 12 فرد)", "per": "booking", "prices": {"group": 18000}}]}'::jsonb,
     '{"options": [{"adult": 850, "child": 400, "infant": 0}, {"adult": 1050, "child": 520, "infant": 0}, {"group": 13500}]}'::jsonb),
    ('سفاري صحراء الغردقة بالبيتش باجي — Demo', '{
       "category": "سفاري ومغامرة", "destination": "صحراء الغردقة", "start_time": "14:00", "end_time": "20:00",
       "meeting_point": "", "days": [6, 7, 1, 2, 3, 4], "capacity": 25, "child_age": "8 – 12",
       "includes": ["نقل من الفندق", "عشا بدوي", "مشروبات", "عرض فلكلور"], "excludes": ["تصوير بالدرون"],
       "notes": "الأطفال تحت 8 سنين مش مسموح لهم يسوقوا. مفيش رحلة يوم الجمعة.",
       "pickups": [{"name": "فنادق السهل حشيش", "time": "13:15"}, {"name": "فنادق الممشى السياحي", "time": "13:40"}],
       "options": [
         {"name": "باجي لفردين", "per": "person", "transport": true, "prices": {"adult": 950, "child": 500}},
         {"name": "باجي لفرد واحد", "per": "person", "transport": true, "prices": {"adult": 1300}}]}'::jsonb,
     '{"options": [{"adult": 650, "child": 320}, {"adult": 900}]}'::jsonb),
    ('غطس رأس محمد — Demo', '{
       "category": "غطس وسنوركل", "destination": "شرم الشيخ — رأس محمد", "start_time": "08:00", "end_time": "15:30",
       "meeting_point": "ميناء شرم القديم", "days": [6, 1, 3, 5], "capacity": 30, "child_age": "6 – 11",
       "includes": ["غدا", "سنوركل", "مرشد", "تذاكر الدخول"], "excludes": ["معدات الغطس بالأكسجين"],
       "notes": "", "pickups": [],
       "options": [{"name": "سنوركل", "per": "person", "prices": {"adult": 1100, "child": 550, "infant": 0}}]}'::jsonb,
     '{"options": [{"adult": 780, "child": 380, "infant": 0}]}'::jsonb),
    ('داي يوز شاطئ مكادي — Demo', '{
       "category": "داي يوز شاطئ / فندق", "destination": "خليج مكادي", "start_time": "10:00", "end_time": "18:00",
       "meeting_point": "استقبال الفندق", "days": [], "capacity": null, "child_age": "4 – 11",
       "includes": ["غدا", "مشروبات", "حمام سباحة", "شاطئ"], "excludes": [],
       "notes": "لبس السباحة المناسب إجباري.", "pickups": [],
       "options": [{"name": "داي يوز", "per": "person", "prices": {"adult": 900, "child": 450, "infant": 0}}]}'::jsonb,
     '{"options": [{"adult": 650, "child": 300, "infant": 0}]}'::jsonb)) v(title, program, cost)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.service_offers WHERE title = t.title);
    prog := ops_private.trip_clean(t.program);
    pc := ops_private.trip_cost_clean(t.cost, prog);
    SELECT min(coalesce(o->'prices'->>'adult', o->'prices'->>'group')::numeric) INTO sell FROM jsonb_array_elements(prog->'options') o;
    SELECT min(coalesce(o->>'adult', o->>'group')::numeric) INTO cost FROM jsonb_array_elements(pc->'options') o;
    INSERT INTO public.service_offers(kind, title, supplier_party_id, currency, pricing, sell_price, details, notes, is_active, program)
    VALUES ('daytrip', t.title, pid, 'EGP', 'person', sell, '{}', 'بيانات تجربة', true, prog)
    RETURNING id INTO oid;
    INSERT INTO public.service_offer_costs(offer_id, cost, program_cost) VALUES (oid, least(cost, sell), pc);
  END LOOP;
END $$;
