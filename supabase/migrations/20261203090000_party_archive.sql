-- «إلغاء عميل / مورد» (owner 2026-12-03: «المدير العام يقدر يلغي أي مورد أو عميل لو حسابه مفيش حركات فيه»).
-- Owner's choices: cancelled = archived (hidden from the lists, search and booking, reason kept, the GM can bring it
-- back; nothing deleted); «no movements» = nothing ever — no booking, money, opening balance, rate, request…; only
-- the general manager stops, cancels or restores (the status field leaves the edit forms for everyone else); a party
-- tied to a hotel (its account or intermediary) is never cancelled — change or archive the hotel first.
-- Additions + one trigger; existing functions unchanged except a guarded filter in supplier_directory.

ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS archive_reason text NOT NULL DEFAULT '' CHECK (length(archive_reason) <= 500);

-- what stops cancelling: every row of another table pointing at the party, except its own details
CREATE OR REPLACE FUNCTION ops_private.party_archive_blockers(_party uuid) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; out text[] := '{}'; fk record; n bigint; lbl text;
  own constant text[] := ARRAY['party_contacts', 'supplier_services', 'party_payout_accounts', 'party_documents',
                               'party_wht', 'email_party_prefs', 'payment_terms', 'crm_leads', 'collection_notes',
                               'email_outbox'];
BEGIN
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RETURN ARRAY['مش موجود']; END IF;
  IF p.status = 'archived' THEN RETURN ARRAY['ملغي خلاص']; END IF;
  IF EXISTS (SELECT 1 FROM public.accommodations a WHERE a.supplier_party_id = _party OR a.intermediary_party_id = _party) THEN
    out := out || 'مربوط بفندق (حساب الفندق أو وسيط له) — غيّر الفندق أو أرشفه الأول'::text;
  END IF;
  FOR fk IN
    SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = 'public.parties'::regclass AND c.conrelid <> 'public.accommodations'::regclass
       AND NOT (c.conrelid::regclass::text = ANY (own))
  LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', fk.tbl, fk.col) INTO n USING _party;
    IF n > 0 THEN
      lbl := CASE
        WHEN fk.tbl IN ('reservations', 'booking_groups', 'reservation_guests') THEN 'عليه حجوزات'
        WHEN fk.tbl IN ('reservation_stays', 'reservation_extras', 'reservation_transfers', 'service_offers') THEN 'عليه حجوزات كمورد'
        WHEN fk.tbl IN ('fin_documents', 'fin_allocations', 'ledger_lines', 'fin_transfer_checks', 'transfer_requests',
                        'customer_cheques', 'customer_cheque_batches', 'customer_cheque_plans', 'supplier_cheques',
                        'supplier_bills', 'supplier_offset_log', 'supplier_insurance_uses', 'supplier_pool_backs',
                        'booking_overpaid', 'wht_entries', 'wht_notices', 'cust_wht_entries') THEN 'ليه حركات فلوس'
        WHEN fk.tbl IN ('party_openings', 'party_adjustments', 'party_discounts', 'customer_debt_plans') THEN 'ليه رصيد افتتاحي أو إضافات / خصومات'
        WHEN fk.tbl IN ('stay_rates', 'transfer_rates', 'pricing_requests') THEN 'ليه أسعار أو طلبات تسعير'
        ELSE 'مستخدم في السيستم (' || fk.tbl || ')' END;
      IF NOT lbl = ANY (out) THEN out := out || lbl; END IF;
    END IF;
  END LOOP;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_archive_check(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b text[];
BEGIN
  IF NOT public.access_can('customers.classify') THEN RAISE EXCEPTION 'إلغاء العملاء والموردين للمدير العام بس' USING ERRCODE = '42501'; END IF;
  b := ops_private.party_archive_blockers(_party);
  RETURN jsonb_build_object('ok', cardinality(b) = 0, 'blockers', to_jsonb(b));
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_archive(_party uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; b text[]; why text := btrim(coalesce(_reason, ''));
BEGIN
  IF NOT public.access_can('customers.classify') THEN RAISE EXCEPTION 'إلغاء العملاء والموردين للمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  b := ops_private.party_archive_blockers(_party);
  IF cardinality(b) > 0 THEN
    RAISE EXCEPTION 'مينفعش يتلغي: %', array_to_string(b, ' · ') USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('vx.party_status', '1', true);
  UPDATE public.parties SET status = 'archived', archived_at = now(), archived_by = auth.uid(), archive_reason = left(why, 500)
   WHERE id = _party;
  PERFORM set_config('vx.party_status', '', true);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_archive', 'parties', _party, jsonb_build_object('name', p.name, 'reason', why));
  RETURN jsonb_build_object('id', _party, 'status', 'archived');
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_restore(_party uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties;
BEGIN
  IF NOT public.access_can('customers.classify') THEN RAISE EXCEPTION 'رجوع العملاء والموردين للمدير العام بس' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'مش موجود' USING ERRCODE = '23503'; END IF;
  IF p.status <> 'archived' THEN RAISE EXCEPTION 'مش ملغي' USING ERRCODE = '23514'; END IF;
  PERFORM set_config('vx.party_status', '1', true);
  UPDATE public.parties SET status = 'active' WHERE id = _party;
  PERFORM set_config('vx.party_status', '', true);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_restore', 'parties', _party, jsonb_build_object('name', p.name, 'reason', p.archive_reason));
  RETURN jsonb_build_object('id', _party, 'status', 'active');
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_archived_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('customers.classify') THEN RAISE EXCEPTION 'للمدير العام بس' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', p.id, 'code', p.code, 'name', p.name, 'is_customer', p.is_customer, 'is_supplier', p.is_supplier,
      'archived_at', p.archived_at, 'reason', p.archive_reason,
      'by', (SELECT full_name FROM public.profiles WHERE id = p.archived_by)) ORDER BY p.archived_at DESC NULLS LAST, p.name)
    FROM public.parties p WHERE p.status = 'archived' AND NOT coalesce(p.is_demo, false)), '[]');
END $$;

-- only the general manager changes a party's status; cancelling only through party_archive (its checks).
-- Exception: a cancelled party coming back to active by the system re-using it (hotel_account / hotel_agent_save).
CREATE OR REPLACE FUNCTION md_private.party_status_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('vx.party_status', true), '') <> '1' THEN
    IF NEW.status = 'archived' THEN
      RAISE EXCEPTION 'الإلغاء من زرار «إلغاء» بتاع المدير العام' USING ERRCODE = '42501';
    END IF;
    IF NOT (OLD.status = 'archived' AND NEW.status = 'active') AND NOT public.access_can('customers.classify') THEN
      RAISE EXCEPTION 'تغيير حالة العميل / المورد للمدير العام بس' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NEW.status <> 'archived' AND OLD.status = 'archived' THEN
    NEW.archived_at := NULL; NEW.archived_by := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER party_status_guard BEFORE UPDATE OF status ON public.parties
  FOR EACH ROW EXECUTE FUNCTION md_private.party_status_guard();

-- «كل الموردين» leaves cancelled suppliers out (customers already do) — guarded text replace
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.supplier_directory()'::regprocedure);
        a text := 'WHERE p.is_supplier OR EXISTS (SELECT 1 FROM public.accommodations a WHERE a.supplier_party_id = p.id OR a.intermediary_party_id = p.id)';
BEGIN
  IF position(a IN def) = 0 OR position('party_archive' IN def) > 0 THEN RAISE EXCEPTION 'supplier_directory changed — not patched'; END IF;
  def := replace(def, a, 'WHERE (p.is_supplier OR EXISTS (SELECT 1 FROM public.accommodations a WHERE a.supplier_party_id = p.id OR a.intermediary_party_id = p.id))'
                         || ' AND p.status <> ''archived'' /* party_archive */');
  EXECUTE def;
END $do$;

CREATE OR REPLACE FUNCTION public.party_archive_check(_party uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS
$$ SELECT ops_private.party_archive_check(_party) $$;
CREATE OR REPLACE FUNCTION public.party_archive(_party uuid, _reason text) RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.party_archive(_party, _reason) $$;
CREATE OR REPLACE FUNCTION public.party_restore(_party uuid) RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.party_restore(_party) $$;
CREATE OR REPLACE FUNCTION public.party_archived_list() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS
$$ SELECT ops_private.party_archived_list() $$;

REVOKE EXECUTE ON FUNCTION ops_private.party_archive_blockers(uuid), ops_private.party_archive_check(uuid), ops_private.party_archive(uuid, text),
  ops_private.party_restore(uuid), ops_private.party_archived_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_archive_check(uuid), ops_private.party_archive(uuid, text),
  ops_private.party_restore(uuid), ops_private.party_archived_list() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.party_archive_check(uuid), public.party_archive(uuid, text), public.party_restore(uuid),
  public.party_archived_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_archive_check(uuid), public.party_archive(uuid, text), public.party_restore(uuid),
  public.party_archived_list() TO authenticated;
