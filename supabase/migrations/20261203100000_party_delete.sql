-- «لما ألغي حاجة تتحذف من السيستم تمامًا» (owner 2026-12-03, supersedes the archive of 20261203090000 for the
-- cancel button; the owner explicitly accepted it against the «no hard deletes» rule): the general manager's
-- «إلغاء العميل / المورد» now DELETES a party that never had any movement, with its own details (contacts,
-- services, payout accounts, documents rows, WHT settings, e-mail prefs and log, payment terms, CRM leads and their
-- activities, collection notes). Only a line stays in `audit_log` (`party_delete`: name, code, sides, reason, who,
-- when). No restore. Parties already cancelled (archived) are deleted the same way (owner: «أيوه، امسحه»).
-- Files a document row pointed to stay in storage (only the row goes).

-- blockers no longer stop at «ملغي خلاص» (an archived party can be deleted too)
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.party_archive_blockers(uuid)'::regprocedure);
        a text := $q$  IF p.status = 'archived' THEN RETURN ARRAY['ملغي خلاص']; END IF;
$q$;
BEGIN
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'party_archive_blockers changed — not patched'; END IF;
  EXECUTE replace(def, a, '');
END $do$;

CREATE OR REPLACE FUNCTION ops_private.party_delete_core(_party uuid, _reason text, _actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; b text[];
BEGIN
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'مش موجود' USING ERRCODE = '23503'; END IF;
  b := ops_private.party_archive_blockers(_party);
  IF cardinality(b) > 0 THEN
    RAISE EXCEPTION 'مينفعش يتمسح: %', array_to_string(b, ' · ') USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (_actor, 'party_delete', 'parties', p.id, jsonb_build_object(
    'name', p.name, 'code', p.code, 'is_customer', p.is_customer, 'is_supplier', p.is_supplier,
    'supplier_types', to_jsonb(p.supplier_types), 'reason', left(btrim(coalesce(_reason, '')), 500),
    'phones', coalesce((SELECT jsonb_agg(c.phone) FROM public.party_contacts c WHERE c.party_id = p.id AND c.phone <> ''), '[]')));
  DELETE FROM public.crm_activities WHERE lead_id IN (SELECT id FROM public.crm_leads WHERE party_id = p.id);
  DELETE FROM public.crm_leads WHERE party_id = p.id;
  DELETE FROM public.collection_notes WHERE party_id = p.id;
  DELETE FROM public.email_outbox WHERE party_id = p.id;
  DELETE FROM public.email_party_prefs WHERE party_id = p.id;
  DELETE FROM public.payment_terms WHERE party_id = p.id;
  DELETE FROM public.party_documents WHERE party_id = p.id;
  DELETE FROM public.party_payout_accounts WHERE party_id = p.id;
  DELETE FROM public.supplier_services WHERE party_id = p.id;
  DELETE FROM public.party_wht WHERE party_id = p.id;
  DELETE FROM public.party_contacts WHERE party_id = p.id;
  DELETE FROM public.parties WHERE id = p.id;
  RETURN jsonb_build_object('id', p.id, 'deleted', true, 'name', p.name);
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_delete(_party uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('customers.classify') THEN RAISE EXCEPTION 'مسح العملاء والموردين للمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 3 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '23514'; END IF;
  RETURN ops_private.party_delete_core(_party, _reason, auth.uid());
END $$;

CREATE OR REPLACE FUNCTION public.party_delete(_party uuid, _reason text) RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.party_delete(_party, _reason) $$;

REVOKE EXECUTE ON FUNCTION ops_private.party_delete_core(uuid, text, uuid), ops_private.party_delete(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ops_private.party_delete(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.party_delete(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_delete(uuid, text) TO authenticated;

-- archive / restore are replaced by the delete (kept, not dropped; nobody calls them)
REVOKE EXECUTE ON FUNCTION public.party_archive(uuid, text), public.party_restore(uuid), public.party_archived_list(),
  ops_private.party_archive(uuid, text), ops_private.party_restore(uuid), ops_private.party_archived_list() FROM authenticated;

-- the parties cancelled so far go the same way
DO $do$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, archive_reason, archived_by FROM public.parties WHERE status = 'archived' AND archived_at IS NOT NULL LOOP
    PERFORM ops_private.party_delete_core(r.id, coalesce(nullif(r.archive_reason, ''), 'ملغي قبل المسح النهائي'), r.archived_by);
  END LOOP;
END $do$;
