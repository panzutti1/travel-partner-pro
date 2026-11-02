-- Demo visa companies (is_demo = true) for trying visas in «حجز جديد». Re-runnable.
DO $$
DECLARE cat uuid := (SELECT id FROM public.party_categories WHERE code_prefix = 'TA' AND is_active ORDER BY sort_order LIMIT 1);
        c record; pid uuid;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('Schengen Desk Demo', '01144332211', 'visa@schengen.demo', ARRAY['شنغن','فرنسا','إيطاليا','ألمانيا','إسبانيا','اليونان']),
    ('Gulf Visa Center Demo', '01022446688', 'gulf@visacenter.demo', ARRAY['السعودية','الإمارات','الكويت','قطر','البحرين','عُمان']),
    ('Asia Visa Demo', '01266778899', '', ARRAY['ماليزيا','تايلاند','إندونيسيا','الصين','اليابان']),
    ('UK & US Visa Demo', '01011223344', 'apply@ukus.demo', ARRAY['بريطانيا','أمريكا','كندا'])) AS t(name, phone, email, countries)
  LOOP
    SELECT id INTO pid FROM public.parties WHERE name = c.name;
    IF pid IS NULL THEN
      INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_demo, notes)
      VALUES ('', c.name, cat, true, '{visa}', true, 'شركة تأشيرات تجريبية')
      RETURNING id INTO pid;
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'reservations', c.name, c.phone, c.email, true);
      INSERT INTO public.supplier_services(party_id, kind, title, countries) VALUES (pid, 'visa', '', c.countries);
    END IF;
  END LOOP;
END $$;
