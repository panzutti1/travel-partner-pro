-- Demo ticketing companies (is_demo = true) for trying flights in «حجز جديد». Re-runnable.
DO $$
DECLARE cat uuid := (SELECT id FROM public.party_categories WHERE code_prefix = 'TA' AND is_active ORDER BY sort_order LIMIT 1);
        c record; pid uuid;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('Air Tickets Hub Demo', '01066554433', 'tickets@airhub.demo', 'داخلي — مصر للطيران وإير كايرو ونسما'),
    ('Gulf Wings Demo', '01277889900', 'gulf@wings.demo', 'السعودية والخليج — جدة، الرياض، دبي'),
    ('Euro Travel Desk Demo', '01155443322', '', 'أوروبا وتركيا — إسطنبول، لندن، باريس')) AS t(name, phone, email, what)
  LOOP
    SELECT id INTO pid FROM public.parties WHERE name = c.name;
    IF pid IS NULL THEN
      INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_demo, notes)
      VALUES ('', c.name, cat, true, '{flight}', true, 'شركة طيران تجريبية')
      RETURNING id INTO pid;
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'reservations', c.name, c.phone, c.email, true);
      INSERT INTO public.supplier_services(party_id, kind, title) VALUES (pid, 'flight', c.what);
    END IF;
  END LOOP;
END $$;
