-- Supplier portal (migration 20261207225950_supplier_portal). Rollback-only: run inside BEGIN … ROLLBACK.
-- Uses the first GM and the supplier HTL-0057; nothing stays.
DO $t$
DECLARE gm uuid := (ops_private.gm_users())[1];
  nobody uuid := (SELECT p.id FROM public.profiles p WHERE p.is_active
                   AND NOT (p.id = ANY (ops_private.perm_users('supplier_costs.view'))) LIMIT 1);
  sup uuid := (SELECT id FROM public.parties WHERE code = 'HTL-0057');
  snap jsonb := jsonb_build_object('v', 1, 'key', 'k', 'number', 'SS-1', 'party', jsonb_build_object('name', 'x', 'code', 'HTL-0057'),
    'currency', 'EGP', 'period', jsonb_build_object('from', '2026-01-01', 'to', '2026-12-08'), 'issued', '2026-12-08',
    'standing', jsonb_build_object('insurance', 0, 'net', -750, 'owesUs', 0, 'weOwe', 750, 'coming', 0, 'comingRefs', '[]'::jsonb),
    'bookings', 1, 'register', jsonb_build_array(jsonb_build_object('n', 1, 'ref', 'R26-1', 'total', 100, 'paid', 50, 'remaining', 50)),
    'totals', jsonb_build_object('total', 100, 'paid', 50, 'remaining', 50), 'payments', '[]'::jsonb,
    'recon', jsonb_build_object('opening', 0, 'charged', 100, 'openingDue', 0, 'additions', 0, 'paid', 50, 'discounts', 0, 'wht', 0, 'closing', 50),
    'company', jsonb_build_object('name', 'c', 'name_en', 'C', 'logo_path', ''));
  r jsonb; tok text; lid uuid; v jsonb; cid uuid; n0 int; n1 int; failed boolean;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);

  -- a snapshot carrying a key the paper doesn't use is refused
  failed := false;
  BEGIN PERFORM public.supplier_portal_create(sup, 'EGP', NULL, NULL, now() + interval '3 days',
                  jsonb_set(snap, '{register,0,sell}', '120')); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: selling price slipped into the snapshot'; END IF;
  -- another supplier's code / another currency is refused
  failed := false;
  BEGIN PERFORM public.supplier_portal_create(sup, 'USD', NULL, NULL, now() + interval '3 days', snap); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: wrong currency accepted'; END IF;
  -- more than 90 days refused
  failed := false;
  BEGIN PERFORM public.supplier_portal_create(sup, 'EGP', NULL, NULL, now() + interval '120 days', snap); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: 120 days accepted'; END IF;

  r := public.supplier_portal_create(sup, 'EGP', NULL, NULL, now() + interval '3 days', snap, 'test');
  tok := r->>'token'; lid := (r->>'id')::uuid;
  IF length(tok) <> 48 THEN RAISE EXCEPTION 'FAIL: token length'; END IF;
  IF EXISTS (SELECT 1 FROM public.supplier_portal_links WHERE token_hash = tok) THEN RAISE EXCEPTION 'FAIL: token stored in clear'; END IF;

  -- someone who can't see supplier statements can't create
  PERFORM set_config('request.jwt.claims', json_build_object('sub', nobody, 'role', 'authenticated')::text, true);
  failed := false;
  BEGIN PERFORM public.supplier_portal_create(sup, 'EGP', NULL, NULL, now() + interval '3 days', snap); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: no-permission user created a link'; END IF;
  failed := false;
  BEGIN PERFORM public.supplier_portal_links(sup); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: no-permission user listed links'; END IF;

  -- the supplier (no session)
  PERFORM set_config('request.jwt.claims', '', true);
  v := public.supplier_portal_view(tok);
  IF NOT (v->>'ok')::boolean OR (v->'snapshot'->'recon'->>'closing')::numeric <> 50 THEN RAISE EXCEPTION 'FAIL: view %', v; END IF;
  IF (public.supplier_portal_view(repeat('a', 48))->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: bad token opened'; END IF;
  IF (public.supplier_portal_view('')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: empty token opened'; END IF;
  IF v::text ~ '"(sell|profit|customer)"' THEN RAISE EXCEPTION 'FAIL: private key in the view'; END IF;

  SELECT count(*) INTO n0 FROM public.inbox_items;
  cid := (public.supplier_portal_comment(tok, 'booking', 'R26-1', 'المبلغ ده مش مظبوط', 'أحمد')->>'id')::uuid;
  SELECT count(*) INTO n1 FROM public.inbox_items;
  IF n1 <= n0 THEN RAISE EXCEPTION 'FAIL: nobody notified'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inbox_items WHERE user_id = gm AND kind = 'comment' AND created_at = now()) THEN
    RAISE EXCEPTION 'FAIL: GM / creator not notified';
  END IF;
  -- a file outside its own folder is refused
  failed := false;
  BEGIN PERFORM public.supplier_portal_comment(tok, 'statement', '', 'x', '', NULL, '[{"path":"p/other/a.pdf"}]');
  EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: foreign file path accepted'; END IF;

  -- staff reply → replied; the supplier answers again → new
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.supplier_portal_reply(cid, 'هنراجعها');
  IF (SELECT status FROM public.supplier_portal_comments WHERE id = cid) <> 'replied' THEN RAISE EXCEPTION 'FAIL: status after reply'; END IF;
  IF jsonb_array_length(public.supplier_portal_comments(sup)->0->'replies') <> 1 THEN RAISE EXCEPTION 'FAIL: reply not listed'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM public.supplier_portal_comment(tok, 'statement', '', 'تمام', '', cid);
  IF (SELECT status FROM public.supplier_portal_comments WHERE id = cid) <> 'new' THEN RAISE EXCEPTION 'FAIL: reopen'; END IF;

  -- expired
  UPDATE public.supplier_portal_links SET expires_at = now() - interval '1 minute' WHERE id = lid;
  IF (public.supplier_portal_view(tok)->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: expired link opened'; END IF;
  UPDATE public.supplier_portal_links SET expires_at = now() + interval '1 day' WHERE id = lid;

  -- replace: the old token stops, the new one works
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  r := public.supplier_portal_replace(lid, now() + interval '7 days', snap, NULL, NULL);
  IF (public.supplier_portal_view(tok)->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: replaced link still opens'; END IF;
  IF NOT (public.supplier_portal_view(r->>'token')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: new link'; END IF;

  -- revoke
  PERFORM public.supplier_portal_revoke((r->>'id')::uuid, 'test');
  IF (public.supplier_portal_view(r->>'token')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: revoked link opened'; END IF;
  failed := false;
  BEGIN PERFORM public.supplier_portal_comment(r->>'token', 'statement', '', 'x'); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: comment on a revoked link'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(public.supplier_portal_links(sup)) x WHERE x->>'state' = 'revoked') < 2 THEN
    RAISE EXCEPTION 'FAIL: states in the list';
  END IF;
  RAISE NOTICE 'supplier_portal: all checks passed';
END $t$;
