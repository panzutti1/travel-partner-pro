-- Demo umrah programs (from two sample flyers) under a demo partner (is_demo). Re-runnable.
DO $$
DECLARE cat uuid := (SELECT id FROM public.party_categories WHERE code_prefix = 'TA' AND is_active ORDER BY sort_order LIMIT 1);
        sup uuid; oid uuid; prog jsonb; pc jsonb; r record;
BEGIN
  SELECT id INTO sup FROM public.parties WHERE name = 'Haramain Partner Demo';
  IF sup IS NULL THEN
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_demo, notes)
    VALUES ('', 'Haramain Partner Demo', cat, true, '{umrah,hajj}', true, 'شريك عمرة وحج تجريبي') RETURNING id INTO sup;
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (sup, 'reservations', 'Haramain Partner Demo', '01008081851', 'umrah@haramain.demo', true);
    INSERT INTO public.supplier_services(party_id, kind, title) VALUES (sup, 'umrah', 'برامج عمرة اقتصادي ومشي'), (sup, 'hajj', 'حج سياحي');
  END IF;

  FOR r IN SELECT * FROM (VALUES
    ('عرض العمرة المثالي 10 أيام', DATE '2026-12-20',
     '{"days":10,"nights":9,"route":"القاهرة ← جدة ← المدينة ← القاهرة","airline":"","includes":["تذكرة طيران","إقامة فندقية","نقل","مزارات","إشراف","تأشيرة + باركود"],
       "papers":["جواز سفر صالح لمدة لا تقل عن 6 أشهر","صورة خلفية بيضاء"],"notes":"رحلة إيمانية آمنة ومريحة — مقاعد محدودة",
       "options":[{"name":"بدر الماسة + مجموعة الزهراء","stays":[{"city":"مكة المكرمة","nights":7,"hotel":"فندق بدر الماسة"},{"city":"المدينة المنورة","nights":2,"hotel":"فندق مجموعة الزهراء"}],
                   "prices":{"double":46000,"triple":43000,"quad":40000}}]}',
     '{"options":[{"double":42000,"triple":39500,"quad":36800}]}'),
    ('عمرة 3 يناير (15 يوم)', DATE '2027-01-03',
     '{"days":15,"nights":14,"route":"القاهرة ← جدة ← المدينة ← القاهرة","airline":"مصر للطيران","child_age":"2 – 11.9","child_price":31500,"infant_price":19500,
       "includes":["تذكرة طيران","إقامة فندقية","نقل","مزارات","إشراف","تأشيرة + باركود","هدايا"],
       "papers":["جواز سفر صالح لمدة لا تقل عن 6 أشهر من تاريخ السفر","صورة خلفية بيضاء","تصريح السفر لمن هو في سن التجنيد والطلب"],
       "notes":"في حالة تعديل الفندق لظروف طارئة يتم التعديل إلى فندق بنفس المستوى أو أعلى.\nالإقامة للطفل بدون سرير.\nخصم 9000 ج لأصحاب التأشيرات التجارية والعائلية والأوروبية والأمريكية، و6000 ج لأصحاب التأشيرات السياحية وشنغن.",
       "options":[
         {"name":"اقتصادي بالباص","stays":[{"city":"مكة المكرمة","nights":11,"hotel":"منازل العين - أجياد","note":"بالباص"},{"city":"المدينة المنورة","nights":3,"hotel":"وادي السفراء أو ما يماثله","note":"خارج المركزية"}],"prices":{"double":56500,"triple":49200,"quad":45600}},
         {"name":"اقتصادي — المدينة مركزية","stays":[{"city":"مكة المكرمة","nights":11,"hotel":"منازل العين - أجياد","note":"بالباص"},{"city":"المدينة المنورة","nights":3,"hotel":"المختارة الغربي أو ما يماثله"}],"prices":{"double":60800,"triple":52000,"quad":47800}},
         {"name":"مشي بدون باص","stays":[{"city":"مكة المكرمة","nights":11,"hotel":"أنوار الضيافة - منطقة الغزة","note":"مشي بدون باص"},{"city":"المدينة المنورة","nights":3,"hotel":"المختارة الغربي أو ما يماثله"}],"prices":{"double":62000,"triple":53000,"quad":48800}}]}',
     '{"options":[{"double":51000,"triple":44500,"quad":41200},{"double":55000,"triple":47000,"quad":43200},{"double":56000,"triple":48000,"quad":44100}],"child":28000,"infant":17000}')
  ) AS t(title, trip, prog, cost)
  LOOP
    prog := ops_private.program_clean(r.prog::jsonb);
    pc := ops_private.program_cost_clean(r.cost::jsonb, prog);
    SELECT id INTO oid FROM public.service_offers WHERE title = r.title AND supplier_party_id = sup;
    IF oid IS NULL THEN
      INSERT INTO public.service_offers(kind, title, supplier_party_id, currency, pricing, sell_price, valid_from, program, notes)
      VALUES ('umrah', r.title, sup, 'EGP', 'person',
              (SELECT min(v::numeric) FROM jsonb_array_elements(prog->'options') o, jsonb_each_text(o->'prices') p(k, v)),
              r.trip, prog, 'برنامج تجريبي')
      RETURNING id INTO oid;
      INSERT INTO public.service_offer_costs(offer_id, cost, program_cost)
      VALUES (oid, (SELECT min(v::numeric) FROM jsonb_array_elements(pc->'options') o, jsonb_each_text(o) p(k, v)), pc);
    END IF;
  END LOOP;
END $$;
