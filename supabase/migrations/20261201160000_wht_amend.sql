-- The 3% withholding follows a price change by amendment (owner 2026-11-30: «لو سعر الحجز اتغير بالتعديل … حل ده»).
-- Every price change of a hotel booking ends in ops_private.hb_release_over (hb_amend, hb_amend_external,
-- reservation_amend_sell, hb_set_rooms, hb_room_move, svc_update, ext_units_drop). It now takes the booking's 3% off,
-- releases on real cash, and books the 3% again on the new price at the same rate, so what goes back to the customer
-- (or is due from the supplier) is real cash.
-- Text-only insertions into hb_release_over, guarded like the earlier ones (owner's authorization).

-- the re-booking can now put the whole tax on the booking (_full), freeing the cash it replaces (returned as 'swapped')
CREATE OR REPLACE FUNCTION ops_private.wht_rehold(_reservation uuid, _why text, _full boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; s record; c record; gross numeric; tax numeric; d public.fin_documents; pair public.fin_documents;
        k uuid; room numeric; acc public.cash_accounts; st record; out jsonb := '[]'; al public.fin_allocations; od public.fin_documents;
        need numeric; sw numeric;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL OR r.status = 'cancelled' THEN RETURN out; END IF;
  -- supplier: one entry per supplier, at the rate it had
  FOR s IN SELECT DISTINCT ON ((wr.entry->>'party_id')) (wr.entry->>'party_id')::uuid AS party, (wr.entry->>'rate')::numeric AS rate,
                  (wr.entry->>'vat_inclusive')::boolean AS vat
             FROM public.wht_removed wr
            WHERE wr.reservation_id = _reservation AND wr.side = 'supplier' AND wr.removed_at = now() AND wr.reason = _why
            ORDER BY (wr.entry->>'party_id'), wr.removed_at LOOP
    gross := fin_private.sup_due(_reservation, s.party, 'EGP')
             - coalesce((SELECT sum(we.gross) FROM public.wht_entries we WHERE we.reservation_id = _reservation AND we.party_id = s.party), 0);
    CONTINUE WHEN coalesce(gross, 0) <= 0;
    tax := ops_private.wht_calc(gross, s.rate, s.vat);
    CONTINUE WHEN tax <= 0;
    k := gen_random_uuid();
    d := ops_private.wht_book(k, s.party, 'EGP', tax, ops_private.hb_today(),
           'حجز ' || r.ref || ' — ' || s.rate || '% من ' || gross || ' (بعد ' || _why || ')');
    room := fin_private.sup_due(_reservation, s.party, 'EGP') - fin_private.sup_paid(_reservation, s.party, 'EGP');
    PERFORM set_config('vx.sys_alloc', 'on', true);
    sw := 0;
    IF _full AND tax > greatest(room, 0) THEN
      -- the new price is already covered by cash: the tax takes its place and that cash is what the supplier owes back
      need := tax - greatest(room, 0);
      FOR al IN SELECT a.* FROM public.fin_allocations a JOIN public.fin_documents x ON x.id = a.document_id
                 WHERE a.reservation_id = _reservation AND a.status = 'active' AND a.side = 'supplier' AND a.currency = 'EGP'
                   AND x.party_id = s.party AND x.id <> d.id
                 ORDER BY a.created_at DESC FOR UPDATE OF a LOOP
        EXIT WHEN need <= 0;
        UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
               release_reason = 'تعديل الحجز: ' || _why WHERE id = al.id;
        IF al.amount > need THEN
          SELECT * INTO od FROM public.fin_documents WHERE id = al.document_id;
          PERFORM fin_private.alloc(od, _reservation, al.amount - need, 'بعد تعديل الحجز');
          sw := sw + need; need := 0;
        ELSE
          sw := sw + al.amount; need := need - al.amount;
        END IF;
      END LOOP;
    END IF;
    IF least(tax, greatest(room, 0) + sw) > 0 THEN
      PERFORM fin_private.alloc(d, _reservation, least(tax, greatest(room, 0) + sw), 'خصم تحت حساب الضريبة');
    END IF;
    INSERT INTO public.wht_entries(party_id, reservation_id, currency, gross, base, rate, vat_inclusive, amount, document_id,
                                   pair_document_id, source, doc_date, service_date, created_by)
    VALUES (s.party, _reservation, 'EGP', gross, ops_private.wht_base(gross, s.vat), s.rate, s.vat, tax, d.id,
            (SELECT id FROM public.fin_documents WHERE idempotency_key = md5(k::text || ':wht-pair')::uuid),
            'booking', d.doc_date, ops_private.wht_start(_reservation), auth.uid());
    out := out || jsonb_build_object('side', 'supplier', 'gross', gross, 'amount', tax, 'swapped', sw);
  END LOOP;
  -- customer: the same, his receipt + our 1270 asset through the internal account
  FOR c IN SELECT (wr.entry->>'rate')::numeric AS rate, (wr.entry->>'vat_inclusive')::boolean AS vat,
                  coalesce((wr.entry->>'notice_received')::boolean, false) AS notice
             FROM public.wht_removed wr
            WHERE wr.reservation_id = _reservation AND wr.side = 'customer' AND wr.removed_at = now() AND wr.reason = _why
            ORDER BY wr.removed_at LIMIT 1 LOOP
    SELECT * INTO st FROM ops_private.cust_wht_state(_reservation);
    gross := st.due - st.withheld;
    CONTINUE WHEN coalesce(gross, 0) <= 0;
    tax := ops_private.wht_calc(gross, c.rate, c.vat);
    CONTINUE WHEN tax <= 0;
    k := gen_random_uuid();
    acc := fin_private.lock_account((SELECT id FROM public.cash_accounts WHERE code = 'NET-WHT-EGP'));
    PERFORM set_config('vx.sys_alloc', 'on', true);
    d := fin_private.insert_doc(k, 'receipt', 'posted', r.customer_party_id, NULL, acc.id, NULL, fin_private.cust_wht_method(), 'EGP', tax,
                                ops_private.hb_today(), '', 'مصلحة الضرائب',
                                'حجز ' || r.ref || ' — العميل خصم ' || c.rate || '% من ' || gross || ' (بعد ' || _why || ')', '', '[]', NULL);
    PERFORM fin_private.move(d.id, acc, 1::smallint, tax, d.doc_date);
    INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                     notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
    VALUES (fin_private.next_ref('EX'), 'expense', 'posted', acc.id, 'EGP', tax, d.doc_date, '', 'مصلحة الضرائب',
            'خصم تحت حساب الضريبة خصمه العميل لصالحنا (' || d.ref || ' — حجز ' || r.ref || ')',
            'ضريبة خصم لينا عند مصلحة الضرائب', '[]', md5(k::text || ':cwht-pair')::uuid, now(), auth.uid(),
            ops_private.ledger_key('wht_receivable'), '')
    RETURNING * INTO pair;
    PERFORM fin_private.move(pair.id, acc, (-1)::smallint, tax, pair.doc_date);
    -- what the booking still owes takes it; the rest is what he really paid above the new price (his balance)
    room := st.due - st.paid;
    sw := 0;
    IF _full AND tax > greatest(room, 0) THEN
      -- the new price is already covered by cash: the tax takes its place and that cash goes back to the customer
      need := tax - greatest(room, 0);
      FOR al IN SELECT a.* FROM public.fin_allocations a
                 WHERE a.reservation_id = _reservation AND a.status = 'active' AND a.side = 'customer' AND a.currency = 'EGP'
                   AND a.document_id <> d.id
                 ORDER BY a.created_at DESC FOR UPDATE LOOP
        EXIT WHEN need <= 0;
        UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
               release_reason = 'تعديل الحجز: ' || _why WHERE id = al.id;
        IF al.amount > need THEN
          SELECT * INTO od FROM public.fin_documents WHERE id = al.document_id;
          PERFORM fin_private.alloc(od, _reservation, al.amount - need, 'بعد تعديل الحجز');
          sw := sw + need; need := 0;
        ELSE
          sw := sw + al.amount; need := need - al.amount;
        END IF;
      END LOOP;
    END IF;
    IF least(tax, greatest(room, 0) + sw) > 0 THEN
      PERFORM fin_private.alloc(d, _reservation, least(tax, greatest(room, 0) + sw), 'العميل خصم تحت حساب الضريبة');
    END IF;
    INSERT INTO public.cust_wht_entries(idempotency_key, party_id, reservation_id, gross, base, rate, vat_inclusive, amount,
                                        document_id, pair_document_id, doc_date, notice_received)
    VALUES (k, r.customer_party_id, _reservation, gross, ops_private.wht_base(gross, c.vat), c.rate, c.vat, tax, d.id, pair.id, d.doc_date, c.notice);
    out := out || jsonb_build_object('side', 'customer', 'gross', gross, 'amount', tax, 'swapped', sw);
  END LOOP;
  IF jsonb_array_length(out) > 0 THEN
    PERFORM ops_private.res_event(_reservation, 'wht_resized', NULL, NULL, _why, jsonb_build_object('items', out));
  END IF;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION ops_private.wht_rehold(_reservation uuid, _why text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT ops_private.wht_rehold(_reservation, _why, false) $$;

-- every price change ends in hb_release_over: the 3% off first, the release frees what the new price no longer covers
-- (real cash), then the 3% goes back on the new price; where cash already covers it, the tax takes that cash's place and
-- the cash it replaces is added to what goes back to the customer / is due from the supplier
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.hb_release_over(uuid,text)'::regprocedure);
        w text := '''تعديل الحجز — الخصم اتعدّل على السعر الجديد''';
        dv text := 'back_c numeric := 0; back_s numeric := 0;';
        a text := 'SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;';
        z text := 'IF back_c > 0.005 AND EXISTS';
        o text;
BEGIN
  FOREACH o IN ARRAY ARRAY[dv, a, z] LOOP
    IF (length(def) - length(replace(def, o, ''))) / length(o) <> 1 THEN
      RAISE EXCEPTION 'hb_release_over changed — check the withholding hooks by hand';
    END IF;
  END LOOP;
  def := replace(def, dv, dv || ' wx jsonb;');
  def := replace(def, a, a || '
  PERFORM ops_private.wht_cancel_booking(_reservation, ' || w || ');');
  def := replace(def, z, 'wx := ops_private.wht_rehold(_reservation, ' || w || ', true);
  back_c := back_c + coalesce((SELECT sum((j->>''swapped'')::numeric) FROM jsonb_array_elements(wx) j WHERE j->>''side'' = ''customer''), 0);
  back_s := back_s + coalesce((SELECT sum((j->>''swapped'')::numeric) FROM jsonb_array_elements(wx) j WHERE j->>''side'' = ''supplier''), 0);
  ' || z);
  EXECUTE def;
END $mig$;

REVOKE ALL ON FUNCTION ops_private.wht_rehold(uuid, text, boolean), ops_private.wht_rehold(uuid, text) FROM PUBLIC, anon, authenticated;
