-- CRM (owner 2026-12-11: «doll alt7oll 3omla khalas leeh?» → «23ml migration le point 2»): a lead whose phone
-- (or second phone) is already the phone of a customer in the system shows «عميل بالفعل <code>» — four of the
-- imported leads were added as customers from «كل العملاء» and the CRM didn't know. Display only: nothing is
-- linked or converted (that stays «تحويل إلى عميل» = crm_convert). Additive: one new function, crm_row adds a key.

-- the oldest active customer with a contact phone equal to the lead's phone / phone2 (last 10 digits compared,
-- so 01005678900 = +201005678900); null for a lead already converted
CREATE OR REPLACE FUNCTION ops_private.crm_existing_customer(l public.crm_leads) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH keys AS (
    SELECT right(k, 10) AS k FROM unnest(ARRAY[l.phone_key, regexp_replace(coalesce(l.phone2, ''), '\D', '', 'g')]) k
     WHERE length(k) >= 7)
  SELECT jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name)
    FROM public.parties p
   WHERE l.party_id IS NULL
     AND p.is_customer AND p.status <> 'archived'
     AND EXISTS (SELECT 1 FROM public.party_contacts c
                  WHERE c.party_id = p.id AND coalesce(c.is_active, true)
                    AND right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) IN (SELECT k FROM keys))
   ORDER BY p.created_at
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION ops_private.crm_existing_customer(public.crm_leads) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.crm_row(l public.crm_leads) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT to_jsonb(l) - 'name_key' - 'phone_key' - 'import_batch' || jsonb_build_object(
    'owner_name', (SELECT full_name FROM public.profiles WHERE id = l.owner_id),
    'party_code', (SELECT code FROM public.parties WHERE id = l.party_id),
    'last_note', coalesce((SELECT a.note FROM public.crm_activities a
                            WHERE a.lead_id = l.id AND a.kind IN ('call', 'note') AND a.note <> ''
                            ORDER BY a.created_at DESC LIMIT 1), ''),
    'customer', ops_private.crm_existing_customer(l))
$$;
