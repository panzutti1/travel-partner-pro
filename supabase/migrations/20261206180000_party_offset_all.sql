-- «اعمل مقاصة» for everything owed both ways (owner 2026-12-06, الفا ستار CRP-0046: his customer opening credit
-- 10,000 «ليه عندنا» and a 10,000 Vodafone-cash payment to him recorded as a supplier payment «لينا عنده» — the old
-- netting allowed 0 because it only nets what he owes on BOOKINGS against what we owe him on BOOKINGS). On screen:
-- «أيوه، وسّعها» — any amount he owes us against any amount we owe him, finance / the GM only, reason required.
--
-- He owes us:  a  = his open customer bookings (customer_open_dues)      a2 = his opening / additions still owed
--              b  = our free balance with him as a supplier (sup_pools.balance; insurance never)
-- We owe him:  c  = our open supplier bookings (supplier_open_dues)      c2 = our opening / additions still owed to him
--              d  = his confirmed free credit with us as a customer (confirmed_credit)
-- An offset of A ≤ least(a + a2 + b, c + c2 + d) runs through the internal NET-<CUR> account (balance back to 0):
--   in : receipt (method netting) for the part on a / a2 — allocated to his bookings, the rest pays his opening
--        automatically (unallocated receipts net the adjustments); supplier_refund for the part on b (pool back
--        «balance», so «سجل الرصيد» shows it)
--   out: supplier_payment for the part on c / c2 — allocated to our bookings, the rest pays our opening
--        automatically; customer_refund for the part on d.
-- a2 and d can't both be > 0 (one is what the other leaves), nor c2 and b. Money in goes first so NET never dips.
-- Additions only: party_netting, the documents' rules and every existing function are unchanged.

CREATE TABLE IF NOT EXISTS public.party_offsets (
  idempotency_key uuid PRIMARY KEY,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  parts jsonb NOT NULL,
  documents jsonb NOT NULL,
  note text NOT NULL,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.party_offsets ENABLE ROW LEVEL SECURITY;

-- what can be offset in one currency, and from where
CREATE OR REPLACE FUNCTION ops_private.party_offset_room(_party uuid, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a numeric; a2 numeric; b numeric; c numeric; c2 numeric; d numeric; he numeric; we numeric;
BEGIN
  SELECT coalesce(sum(o.owed), 0) INTO a FROM ops_private.customer_open_dues(_party, _currency) o;
  a2 := greatest(coalesce(ops_private.customer_adj_owed(_party, _currency), 0), 0);
  b := greatest(coalesce((SELECT x.balance FROM ops_private.sup_pools(_party, _currency) x), 0), 0);
  SELECT coalesce(sum(o.owed), 0) INTO c FROM ops_private.supplier_open_dues(_party, _currency) o;
  c2 := greatest(round(coalesce(fin_private.adj_open(_party, 'supplier', _currency), 0), 2), 0);
  d := greatest(coalesce(fin_private.confirmed_credit(_party, _currency), 0), 0);
  he := round(greatest(a, 0) + a2 + b, 2);
  we := round(greatest(c, 0) + c2 + d, 2);
  RETURN jsonb_build_object('currency', _currency,
    'cust_bookings', round(greatest(a, 0), 2), 'cust_opening', round(a2, 2), 'our_balance', round(b, 2),
    'sup_bookings', round(greatest(c, 0), 2), 'sup_opening', round(c2, 2), 'cust_credit', round(d, 2),
    'he_owes', he, 'we_owe', we, 'room', least(he, we));
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_offset_rooms(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cur text; out jsonb := '[]';
BEGIN
  IF NOT ((public.access_can('finance.view') OR public.access_can('transfer_requests.approve'))
          AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  FOR cur IN SELECT DISTINCT d.currency::text FROM public.fin_documents d WHERE d.party_id = _party
             UNION SELECT DISTINCT a.currency::text FROM public.party_adjustments a WHERE a.party_id = _party
             UNION SELECT DISTINCT t.currency::text FROM public.reservation_line_totals t
                    JOIN public.reservations r ON r.id = t.reservation_id
                   WHERE t.supplier_party_id = _party OR r.customer_party_id = _party LOOP
    CONTINUE WHEN cur IS NULL;
    out := out || jsonb_build_array(ops_private.party_offset_room(_party, cur));
  END LOOP;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_offset(_key uuid, _party uuid, _currency text, _amount numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; o public.party_offsets; room jsonb; acc public.cash_accounts; m uuid; cur text := upper(btrim(coalesce(_currency, '')));
        amt numeric := round(coalesce(_amount, 0), 2); why text := btrim(coalesce(_note, ''));
        y1 numeric; y2 numeric; x1 numeric; x2 numeric; left_ numeric; part numeric; due record;
        rc public.fin_documents; sp public.fin_documents; docs jsonb := '[]'; r jsonb; today date := ops_private.hb_today();
BEGIN
  IF NOT (public.access_can('receipts.create') AND public.access_can('supplier_payments.create') AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'المقاصة للحسابات' USING ERRCODE = '42501';
  END IF;
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح العملية مفقود؛ أعد تحميل الصفحة' USING ERRCODE = '22023'; END IF;
  SELECT * INTO o FROM public.party_offsets WHERE idempotency_key = _key;
  IF o.idempotency_key IS NOT NULL THEN
    RETURN jsonb_build_object('documents', o.documents, 'amount', o.amount, 'replayed', true);
  END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'اكتب بيان المقاصة' USING ERRCODE = '23514'; END IF;
  p := fin_private.lock_party(_party, NULL);
  IF NOT (p.is_customer AND p.is_supplier) THEN RAISE EXCEPTION 'المقاصة لجهة عميل ومورد في نفس الوقت' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.check_amount(amt);
  room := ops_private.party_offset_room(p.id, cur);
  IF amt > (room->>'room')::numeric + 0.004 THEN
    RAISE EXCEPTION 'المبلغ أكبر من اللي ينفع يتقاص (% %): عليه لينا % وعلينا له %', room->>'room', cur, room->>'he_owes', room->>'we_owe'
      USING ERRCODE = '23514';
  END IF;
  y1 := least(amt, (room->>'cust_bookings')::numeric + (room->>'cust_opening')::numeric); y2 := amt - y1;
  x1 := least(amt, (room->>'sup_bookings')::numeric + (room->>'sup_opening')::numeric); x2 := amt - x1;
  acc := ops_private.net_account(cur);
  SELECT id INTO m FROM public.payment_methods WHERE code = 'netting';

  -- money in first: what he owes us
  IF y1 > 0 THEN
    rc := fin_private.insert_doc(md5(_key::text || ':in')::uuid, 'receipt', 'posted', p.id, NULL, acc.id, NULL, m, cur, y1, today,
                                 '', '', 'مقاصة: ' || why, '', '[]', NULL);
    PERFORM fin_private.move(rc.id, acc, 1::smallint, y1, rc.doc_date);
    left_ := y1;
    FOR due IN SELECT * FROM ops_private.customer_open_dues(p.id, cur) LOOP
      EXIT WHEN left_ <= 0.005;
      part := least(left_, due.owed);
      CONTINUE WHEN part <= 0;
      PERFORM fin_private.alloc(rc, due.reservation_id, part, 'مقاصة مع اللي ليه عندنا');
      left_ := left_ - part;
    END LOOP;
    docs := docs || jsonb_build_array(jsonb_build_object('ref', rc.ref, 'kind', 'receipt', 'amount', y1));
  END IF;
  IF y2 > 0 THEN
    r := fin_private.record_refund(md5(_key::text || ':back')::uuid, 'supplier', p.id, acc.id, m, y2, today, '', p.name,
                                   'مقاصة — رجوع من رصيدنا عنده: ' || why);
    INSERT INTO public.supplier_pool_backs(idempotency_key, party_id, pool, document_id, currency, amount, reason)
    VALUES (md5(_key::text || ':back')::uuid, p.id, 'balance', (r->>'id')::uuid, cur, y2, 'مقاصة: ' || why);
    docs := docs || jsonb_build_array(jsonb_build_object('ref', r->>'ref', 'kind', 'supplier_refund', 'amount', y2));
  END IF;
  -- then out: what we owe him
  IF x1 > 0 THEN
    sp := fin_private.insert_doc(md5(_key::text || ':out')::uuid, 'supplier_payment', 'posted', p.id, NULL, acc.id, NULL, m, cur, x1, today,
                                 '', '', 'مقاصة: ' || why, '', '[]', NULL);
    PERFORM fin_private.move(sp.id, acc, (-1)::smallint, x1, sp.doc_date);
    left_ := x1;
    FOR due IN SELECT * FROM ops_private.supplier_open_dues(p.id, cur) LOOP
      EXIT WHEN left_ <= 0.005;
      part := least(left_, due.owed);
      CONTINUE WHEN part <= 0;
      PERFORM fin_private.alloc(sp, due.reservation_id, part, 'مقاصة مع اللي عليه لينا');
      left_ := left_ - part;
    END LOOP;
    docs := docs || jsonb_build_array(jsonb_build_object('ref', sp.ref, 'kind', 'supplier_payment', 'amount', x1));
  END IF;
  IF x2 > 0 THEN
    r := fin_private.record_refund(md5(_key::text || ':refund')::uuid, 'customer', p.id, acc.id, m, x2, today, '', p.name,
                                   'مقاصة — من رصيده عندنا: ' || why);
    docs := docs || jsonb_build_array(jsonb_build_object('ref', r->>'ref', 'kind', 'customer_refund', 'amount', x2));
  END IF;

  INSERT INTO public.party_offsets(idempotency_key, party_id, currency, amount, parts, documents, note)
  VALUES (_key, p.id, cur, amt, jsonb_build_object('in_bookings', y1, 'in_balance', y2, 'out_bookings', x1, 'out_credit', x2), docs, why);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_offset', 'parties', p.id,
          jsonb_build_object('amount', amt, 'currency', cur, 'documents', docs, 'room', room, 'note', why));
  RETURN jsonb_build_object('documents', docs, 'amount', amt, 'replayed', false,
    'ref', (SELECT string_agg(x->>'ref', '، ') FROM jsonb_array_elements(docs) x));
END $$;

REVOKE ALL ON FUNCTION ops_private.party_offset_room(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.party_offset_rooms(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.party_offset(uuid, uuid, text, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.party_offset_rooms(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.party_offset(uuid, uuid, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.party_offset_rooms(_party uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.party_offset_rooms(_party) $$;
CREATE OR REPLACE FUNCTION public.party_offset(_key uuid, _party uuid, _currency text, _amount numeric, _note text)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.party_offset(_key, _party, _currency, _amount, _note) $$;
REVOKE ALL ON FUNCTION public.party_offset_rooms(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.party_offset(uuid, uuid, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_offset_rooms(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.party_offset(uuid, uuid, text, numeric, text) TO authenticated;
