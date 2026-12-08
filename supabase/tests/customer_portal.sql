-- Customer portal (migration 20261208013033_customer_portal). Rollback-only: run inside BEGIN … ROLLBACK.
-- Uses the first GM and the first active customer with a code; nothing stays.
DO $t$
DECLARE gm uuid := (ops_private.gm_users())[1];
  nobody uuid := (SELECT p.id FROM public.profiles p WHERE p.is_active
                   AND NOT (p.id = ANY (ops_private.perm_users('statements.view')))
                   AND NOT (p.id = ANY (ops_private.perm_users('finance.view'))) LIMIT 1);
  cus uuid := (SELECT id FROM public.parties WHERE is_customer AND code <> '' AND status = 'active' ORDER BY created_at LIMIT 1);
  ccode text := (SELECT code FROM public.parties WHERE id = cus);
  sup uuid := (SELECT id FROM public.parties WHERE code = 'HTL-0057');
  snap jsonb;
  r jsonb; tok text; lid uuid; v jsonb; cid uuid; failed boolean; n int;
BEGIN
  snap := jsonb_build_object('v', 1, 'side', 'customer', 'key', 'k', 'number', 'ST-1',
    'party', jsonb_build_object('name', 'x', 'code', ccode),
    'currency', 'EGP', 'period', jsonb_build_object('from', '2026-01-01', 'to', '2026-12-08'), 'issued', '2026-12-08',
    'standing', jsonb_build_object('net', 1200, 'owes', 1200, 'credit', 0, 'paid', 500),
    'bookings', 1, 'register', jsonb_build_array(jsonb_build_object('n', 1, 'ref', 'R26-1', 'total', 1700, 'paid', 500, 'remaining', 1200)),
    'totals', jsonb_build_object('total', 1700, 'paid', 500, 'remaining', 1200), 'payments', '[]'::jsonb,
    'recon', jsonb_build_object('opening', 0, 'charged', 1700, 'openingDue', 0, 'additions', 0, 'paid', 500, 'discounts', 0, 'wht', 0, 'closing', 1200),
    'company', jsonb_build_object('name', 'c', 'name_en', 'C', 'logo_path', ''));
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);

  -- cost / supplier keys never ride in a customer's snapshot
  failed := false;
  BEGIN PERFORM public.customer_portal_create(cus, 'EGP', NULL, NULL, now() + interval '3 days',
                  jsonb_set(snap, '{register,0,cost}', '900')); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: cost slipped into a customer snapshot'; END IF;
  failed := false;
  BEGIN PERFORM public.customer_portal_create(cus, 'EGP', NULL, NULL, now() + interval '3 days',
                  jsonb_set(snap, '{standing,insurance}', '5')); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: supplier key accepted'; END IF;
  -- a snapshot without side = customer is refused; a supplier's party is refused
  failed := false;
  BEGIN PERFORM public.customer_portal_create(cus, 'EGP', NULL, NULL, now() + interval '3 days', snap - 'side');
  EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: snapshot without side accepted'; END IF;
  IF NOT (SELECT is_customer FROM public.parties WHERE id = sup) THEN
    failed := false;
    BEGIN PERFORM public.customer_portal_create(sup, 'EGP', NULL, NULL, now() + interval '3 days', snap);
    EXCEPTION WHEN others THEN failed := true; END;
    IF NOT failed THEN RAISE EXCEPTION 'FAIL: a supplier-only party got a customer link'; END IF;
  END IF;
  -- wrong currency, more than 90 days
  failed := false;
  BEGIN PERFORM public.customer_portal_create(cus, 'USD', NULL, NULL, now() + interval '3 days', snap); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: wrong currency accepted'; END IF;
  failed := false;
  BEGIN PERFORM public.customer_portal_create(cus, 'EGP', NULL, NULL, now() + interval '120 days', snap); EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: 120 days accepted'; END IF;

  r := public.customer_portal_create(cus, 'EGP', NULL, NULL, now() + interval '3 days', snap, 'test');
  tok := r->>'token'; lid := (r->>'id')::uuid;
  IF (SELECT side FROM public.supplier_portal_links WHERE id = lid) <> 'customer' THEN RAISE EXCEPTION 'FAIL: side'; END IF;
  IF jsonb_array_length(public.customer_portal_links(cus)) < 1 THEN RAISE EXCEPTION 'FAIL: not listed'; END IF;
  -- the supplier list of the same party never shows it
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.supplier_portal_links(cus)) x WHERE (x->>'id')::uuid = lid) THEN
    RAISE EXCEPTION 'FAIL: customer link in the supplier list';
  END IF;
  -- a customer link can't be replaced through the supplier function
  failed := false;
  BEGIN PERFORM public.supplier_portal_replace(lid, now() + interval '3 days', snap, NULL, NULL);
  EXCEPTION WHEN others THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: supplier replace took a customer snapshot'; END IF;

  -- no permission
  IF nobody IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', nobody, 'role', 'authenticated')::text, true);
    failed := false;
    BEGIN PERFORM public.customer_portal_create(cus, 'EGP', NULL, NULL, now() + interval '3 days', snap); EXCEPTION WHEN others THEN failed := true; END;
    IF NOT failed THEN RAISE EXCEPTION 'FAIL: no-permission user created a link'; END IF;
  END IF;

  -- the customer (no session): same view, comment names him as a customer and points to his page
  PERFORM set_config('request.jwt.claims', '', true);
  v := public.supplier_portal_view(tok);
  IF NOT (v->>'ok')::boolean OR (v->'snapshot'->>'side') <> 'customer' THEN RAISE EXCEPTION 'FAIL: view %', v; END IF;
  cid := (public.supplier_portal_comment(tok, 'booking', 'R26-1', 'المبلغ ده مش مظبوط', 'أحمد')->>'id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.inbox_items WHERE user_id = gm AND kind = 'comment' AND created_at = now()
                  AND title LIKE 'ملاحظة من العميل%' AND link LIKE '/customer?id=%&portal=1') THEN
    RAISE EXCEPTION 'FAIL: customer comment notification';
  END IF;

  -- staff reply / status through the customer functions; supplier comments list stays clean
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.customer_portal_reply(cid, 'هنراجعها');
  IF (SELECT status FROM public.supplier_portal_comments WHERE id = cid) <> 'replied' THEN RAISE EXCEPTION 'FAIL: status after reply'; END IF;
  IF jsonb_array_length(public.customer_portal_comments(cus)->0->'replies') <> 1 THEN RAISE EXCEPTION 'FAIL: reply not listed'; END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_portal_comments(cus)) x WHERE (x->>'id')::uuid = cid;
  IF n > 0 THEN RAISE EXCEPTION 'FAIL: customer comment in the supplier list'; END IF;
  PERFORM public.customer_portal_set_status(cid, 'resolved');

  -- revoke / replace
  r := public.customer_portal_replace(lid, now() + interval '7 days', snap, NULL, NULL);
  IF (public.supplier_portal_view(tok)->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: replaced link still opens'; END IF;
  PERFORM public.customer_portal_revoke((r->>'id')::uuid, 'test');
  IF (public.supplier_portal_view(r->>'token')->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: revoked link opens'; END IF;

  -- grants: anon can't call the staff functions
  IF has_function_privilege('anon', 'public.customer_portal_create(uuid, text, date, date, timestamptz, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon may create';
  END IF;
  RAISE NOTICE 'customer portal: all checks passed';
END $t$;
