-- «إشعار خصم» letterhead + supplier tax number typed on the notice — rollback-only (ends with RAISE EXCEPTION 'R:…').
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        bare uuid; taxed uuid; taxed_id text; r jsonb; w jsonb; ok boolean; out jsonb := '{}';
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);

  -- letterhead: typed keys saved, others kept, bad input refused
  w := public.wht_letterhead_save('{"name":"شركة اختبار","commercial_registration":"176910","tax_id":"658/349/295","footer":"L1\nL2","qr":"https://x.test"}');
  IF w->>'name' <> 'شركة اختبار' OR w->>'footer' <> E'L1\nL2' THEN RAISE EXCEPTION 'save %', w; END IF;
  w := public.wht_letterhead_save('{"city":"الجيزة"}');
  IF w->>'name' <> 'شركة اختبار' OR w->>'city' <> 'الجيزة' THEN RAISE EXCEPTION 'keep %', w; END IF;
  BEGIN PERFORM public.wht_letterhead_save('{"stamp_path":"../x.png"}'); RAISE EXCEPTION 'bad path passed';
  EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  BEGIN PERFORM public.wht_letterhead_save('{"stamp_path":"notice/not-uploaded.png"}'); RAISE EXCEPTION 'missing file passed';
  EXCEPTION WHEN sqlstate '22023' THEN NULL; END;
  BEGIN PERFORM public.wht_letterhead_save('{"qr":"javascript:alert(1)"}'); RAISE EXCEPTION 'bad qr passed';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  -- the main company save is untouched by the letterhead
  IF (SELECT wht_notice->>'name' FROM public.company_profile WHERE id) <> 'شركة اختبار' THEN RAISE EXCEPTION 'stored'; END IF;

  -- bucket rule
  ok := ops_private.wht_letterhead_ok('notice/stamp-1.png', false);
  IF NOT ok THEN RAISE EXCEPTION 'gm read'; END IF;
  IF ops_private.wht_letterhead_ok('company/logo.png', true) THEN RAISE EXCEPTION 'outside folder'; END IF;
  IF (SELECT public FROM storage.buckets WHERE id = 'wht-letterhead') THEN RAISE EXCEPTION 'bucket public'; END IF;

  -- supplier tax number: filled when empty, on the supplier and his blank notices; never overwrites
  SELECT id INTO bare FROM public.parties WHERE is_supplier AND btrim(coalesce(tax_id, '')) = '' ORDER BY created_at LIMIT 1;
  SELECT id, btrim(tax_id) INTO taxed, taxed_id FROM public.parties WHERE is_supplier AND btrim(coalesce(tax_id, '')) <> '' ORDER BY created_at LIMIT 1;
  IF bare IS NOT NULL THEN
    r := public.wht_supplier_tax_id_fill(bare, ' 999/888/777 ');
    IF NOT (r->>'saved_on_supplier')::boolean OR (SELECT tax_id FROM public.parties WHERE id = bare) <> '999/888/777' THEN
      RAISE EXCEPTION 'fill %', r; END IF;
    IF EXISTS (SELECT 1 FROM public.wht_notices WHERE party_id = bare AND btrim(supplier_tax_id) = '') THEN RAISE EXCEPTION 'notices'; END IF;
    r := public.wht_supplier_tax_id_fill(bare, '999/888/777');
    IF (r->>'saved_on_supplier')::boolean THEN RAISE EXCEPTION 'same again saved'; END IF;
    BEGIN PERFORM public.wht_supplier_tax_id_fill(bare, '111/222/333'); RAISE EXCEPTION 'overwrite passed';
    EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
    out := out || jsonb_build_object('filled', r);
  END IF;
  IF taxed IS NOT NULL THEN
    BEGIN PERFORM public.wht_supplier_tax_id_fill(taxed, taxed_id || '9'); RAISE EXCEPTION 'taxed overwrite passed';
    EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
    IF (SELECT btrim(tax_id) FROM public.parties WHERE id = taxed) <> taxed_id THEN RAISE EXCEPTION 'taxed changed'; END IF;
  END IF;
  BEGIN PERFORM public.wht_supplier_tax_id_fill(coalesce(bare, taxed), 'x'); RAISE EXCEPTION 'short passed';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;

  RAISE EXCEPTION 'R:%', out || jsonb_build_object('ok', true, 'bare', bare IS NOT NULL, 'taxed', taxed IS NOT NULL);
END $t$;
