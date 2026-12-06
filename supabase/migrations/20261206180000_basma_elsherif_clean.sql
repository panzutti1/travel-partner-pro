-- Owner 2026-12-06: «شيل كل حركاتها تمامًا من السيستم كله إلا آخر حركة عملناها دلوقتي» — «بسمة الشريف» (IND-0031)
-- as a CUSTOMER keeps only the opening in her favour entered today (RC26-00029 + its pair EX26-00039). Deleted for good
-- (accepted by the owner against the «posted money is never deleted» rule, like «إلغاء العميل»), with everything they
-- posted (cash movements on NET-EGP, ledger entries and lines):
--   * the wrong opening debt of 2026-12-01 (party_adjustments + its entry and its cancel entry, its party_openings row);
--   * the offsetting opening of 2026-12-04: RC26-00023, EX26-00034, their reversals RV26-00011 / RV26-00012, its
--     party_openings row.
-- Her salary (EX26-00016, she is also an employee) is not a customer movement and stays. One audit line records it.
-- The guard triggers are switched off for these rows only, inside this migration, and on again at the end.
DO $clean$
DECLARE p uuid := (SELECT id FROM public.parties WHERE code = 'IND-0031');
        docs uuid[]; adj public.party_adjustments; ents uuid[];
BEGIN
  IF p IS NULL THEN RETURN; END IF;
  SELECT array_agg(id) INTO docs FROM public.fin_documents WHERE ref IN ('RC26-00023', 'EX26-00034', 'RV26-00011', 'RV26-00012');
  SELECT * INTO adj FROM public.party_adjustments WHERE party_id = p AND kind = 'opening' AND cancelled_at IS NOT NULL;
  SELECT array_agg(e) INTO ents FROM (
    SELECT id e FROM public.ledger_entries WHERE document_id = ANY(coalesce(docs, '{}'))
    UNION SELECT adj.entry_id WHERE adj.entry_id IS NOT NULL
    UNION SELECT adj.cancel_entry_id WHERE adj.cancel_entry_id IS NOT NULL) x;

  ALTER TABLE public.fin_documents DISABLE TRIGGER USER;
  ALTER TABLE public.fin_cash_movements DISABLE TRIGGER USER;
  ALTER TABLE public.fin_allocations DISABLE TRIGGER USER;
  ALTER TABLE public.ledger_entries DISABLE TRIGGER USER;
  ALTER TABLE public.ledger_lines DISABLE TRIGGER USER;
  ALTER TABLE public.party_adjustments DISABLE TRIGGER USER;
  ALTER TABLE public.party_openings DISABLE TRIGGER USER;

  DELETE FROM public.party_openings WHERE party_id = p AND cancelled_at IS NOT NULL;
  IF adj.id IS NOT NULL THEN DELETE FROM public.party_adjustments WHERE id = adj.id; END IF;
  UPDATE public.ledger_entries SET reversal_of = NULL WHERE reversal_of = ANY(coalesce(ents, '{}'));
  UPDATE public.ledger_entries SET reversed_by = NULL WHERE reversed_by = ANY(coalesce(ents, '{}'));
  DELETE FROM public.ledger_lines WHERE entry_id = ANY(coalesce(ents, '{}'));
  DELETE FROM public.ledger_entries WHERE id = ANY(coalesce(ents, '{}'));
  DELETE FROM public.fin_allocations WHERE document_id = ANY(coalesce(docs, '{}'));
  DELETE FROM public.fin_cash_movements WHERE document_id = ANY(coalesce(docs, '{}'));
  DELETE FROM public.fin_documents WHERE id = ANY(coalesce(docs, '{}')) AND reversal_of IS NOT NULL;
  DELETE FROM public.fin_documents WHERE id = ANY(coalesce(docs, '{}'));

  ALTER TABLE public.fin_documents ENABLE TRIGGER USER;
  ALTER TABLE public.fin_cash_movements ENABLE TRIGGER USER;
  ALTER TABLE public.fin_allocations ENABLE TRIGGER USER;
  ALTER TABLE public.ledger_entries ENABLE TRIGGER USER;
  ALTER TABLE public.ledger_lines ENABLE TRIGGER USER;
  ALTER TABLE public.party_adjustments ENABLE TRIGGER USER;
  ALTER TABLE public.party_openings ENABLE TRIGGER USER;

  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (NULL, 'party_movements_deleted', 'parties', p,
          jsonb_build_object('by', 'owner 2026-12-06', 'kept', 'RC26-00029 / EX26-00039',
                             'deleted', jsonb_build_array('RC26-00023', 'EX26-00034', 'RV26-00011', 'RV26-00012', 'opening debt 2026-12-01 100,900')));
END $clean$;
