-- «مركز التدقيق والنشاط» — complete the audit trail (owner 2026-12-11: «كامل الناقص»).
-- Additive only: no DROP, no DELETE, no change to any business rule, balance or existing audit row.
-- Everything here records FUTURE events; history before this migration stays exactly as it was.
--
-- 1. md_private.audit (the generic trigger) now
--    - also records DELETE (action md_delete, the removed row in details.changes),
--    - keeps the row's parent links in details.parent (reservation / stay / extra / transfer / voucher /
--      party / hotel / season / user), so a row without its own id (cost lines, hotel_bookings…) can be tied
--      to its booking,
--    - takes column names to ignore as trigger arguments (a column already logged by a named action, or noise),
--    - skips the per-row delete lines of a party that `party_delete` (or a side removal) already logged in the
--      same step — no duplicate events,
--    - never blocks the business step: if writing the audit line fails it raises a WARNING and the step goes on.
-- 2. New audited tables: hotel_bookings (stages, check-in / out, no-show, credit approval), price_approvals
--    (GM approve / reject), cancellation_settlements, transfer_requests, fin_transfer_checks, supplier_cheques,
--    customer_cheques, payroll_runs. Not added on purpose: access_assignments (`access_roles_changed` already logs
--    it) and party_adjustments (`party_opening` / `party_addition` and their cancels already log it).
-- 3. DELETE is now audited on every md_audit table (stay_rate_rooms / stay_rate_dates keep their own
--    ops_audit_delete trigger).
-- 4. Cost data stays with who may see costs: public.audit_feed (the Audit Center reads it) serves audit.view
--    holders and strips cost / margin / supplier-fee keys for readers without supplier_costs.view; the raw
--    table is now readable only with BOTH audit.view and supplier_costs.view (today: the two general managers,
--    unchanged in practice).

CREATE OR REPLACE FUNCTION md_private.audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  old_row jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END;
  row_now jsonb;
  skip text[] := coalesce(TG_ARGV::text[], '{}'::text[]);
  changed jsonb := '{}'::jsonb;
  parent jsonb;
  k text;
  rid uuid;
  pid uuid;
BEGIN
  row_now := coalesce(new_row, old_row);
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(new_row) LOOP
      IF k NOT IN ('updated_at', 'updated_by') AND NOT (k = ANY (skip))
         AND new_row -> k IS DISTINCT FROM old_row -> k THEN
        changed := changed || jsonb_build_object(k, jsonb_build_object('before', old_row -> k, 'after', new_row -> k));
      END IF;
    END LOOP;
    IF changed = '{}'::jsonb THEN RETURN NEW; END IF;
  ELSE
    changed := row_now - 'created_at' - 'updated_at' - 'created_by' - 'updated_by' - skip;
  END IF;

  IF (row_now ->> 'id') ~ '^[0-9a-f-]{36}$' THEN rid := (row_now ->> 'id')::uuid; END IF;
  IF (row_now ->> 'party_id') ~ '^[0-9a-f-]{36}$' THEN pid := (row_now ->> 'party_id')::uuid; END IF;

  -- a party removed by party_delete / a side removal: that function already wrote the business line
  IF TG_OP = 'DELETE' AND EXISTS (
       SELECT 1 FROM public.audit_log a
        WHERE a.created_at = now()
          AND a.action IN ('party_delete', 'party_side_remove', 'party_movements_deleted')
          AND a.entity_id IN (rid, pid)) THEN
    RETURN OLD;
  END IF;

  SELECT jsonb_object_agg(e.key, e.value) INTO parent
    FROM jsonb_each(row_now) e
   WHERE e.key IN ('reservation_id', 'stay_id', 'extra_id', 'transfer_id', 'document_id', 'party_id',
                   'customer_party_id', 'accommodation_id', 'rate_id', 'user_id')
     AND jsonb_typeof(e.value) = 'string';

  BEGIN
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'md_' || lower(TG_OP), TG_TABLE_NAME, rid,
            jsonb_build_object('key', coalesce(row_now ->> 'code', row_now ->> 'ref', row_now ->> 'id'),
                               'changes', changed)
            || CASE WHEN parent IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('parent', parent) END);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'audit line not written for % (%): %', TG_TABLE_NAME, TG_OP, SQLERRM;
  END;
  RETURN coalesce(NEW, OLD);
END $function$;

-- 2. new tables (INSERT / UPDATE / DELETE); arguments = columns not logged
DO $m$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
      ('hotel_bookings', ''),
      ('price_approvals', '''snapshot'', ''payload'', ''base_sig'', ''amend_fn'''),
      ('cancellation_settlements', ''),
      ('transfer_requests', '''pay_by'''),            -- tr_pay_by_set logs «transfer_request_pay_by»
      ('fin_transfer_checks', ''),
      ('supplier_cheques', '''last_alert'', ''clear_key'''),
      ('customer_cheques', '''last_alert'', ''clear_key'''),
      ('payroll_runs', '')
    ) v(tbl, args)
  LOOP
    IF to_regclass('public.' || t.tbl) IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM pg_trigger WHERE tgrelid = ('public.' || t.tbl)::regclass AND tgname = 'md_audit') THEN
      EXECUTE format(
        'CREATE TRIGGER md_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit(%s)',
        t.tbl, t.args);
    END IF;
  END LOOP;
END $m$;

-- 3. deletes on the tables already audited for insert / update
DO $m$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_trigger g
      JOIN pg_class c ON c.oid = g.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND g.tgname = 'md_audit' AND NOT g.tgisinternal
       AND NOT EXISTS (SELECT 1 FROM pg_trigger x WHERE x.tgrelid = c.oid AND x.tgname IN ('ops_audit_delete', 'md_audit_delete'))
       AND (g.tgtype & 8) = 0   -- not already on DELETE (the new tables above are)
  LOOP
    EXECUTE format(
      'CREATE TRIGGER md_audit_delete AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit()', t);
  END LOOP;
END $m$;

-- 4. cost data only for who may see costs
CREATE OR REPLACE FUNCTION md_private.audit_strip_cost(j jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  re constant text := '(^|_)(cost|costs|margin|profit|floor)(_|$)|^min_|_min_|supplier_(fee|paid)';
  out jsonb;
BEGIN
  IF jsonb_typeof(j) = 'object' THEN
    SELECT coalesce(jsonb_object_agg(e.key, md_private.audit_strip_cost(e.value)), '{}'::jsonb) INTO out
      FROM jsonb_each(j) e
     WHERE e.key !~ re;
    RETURN out;
  ELSIF jsonb_typeof(j) = 'array' THEN
    SELECT coalesce(jsonb_agg(md_private.audit_strip_cost(e.value) ORDER BY e.ord), '[]'::jsonb) INTO out
      FROM jsonb_array_elements(j) WITH ORDINALITY e(value, ord);
    RETURN out;
  END IF;
  RETURN j;
END $function$;

CREATE OR REPLACE FUNCTION md_private.audit_details_for(entity text, d jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
           WHEN entity ~ '_costs$' THEN (d - 'changes' - 'before') || '{"changes": {}, "masked": true}'::jsonb
           ELSE md_private.audit_strip_cost(d) || '{"masked": true}'::jsonb
         END
$function$;

CREATE OR REPLACE VIEW public.audit_feed WITH (security_barrier = true) AS
  SELECT a.id, a.actor_id, a.action, a.entity, a.entity_id, a.created_at,
         CASE WHEN (SELECT access_private.access_can('supplier_costs.view')) THEN a.details
              ELSE md_private.audit_details_for(a.entity, a.details) END AS details
    FROM public.audit_log a
   WHERE (SELECT access_private.access_can('audit.view'));

COMMENT ON VIEW public.audit_feed IS
  'Audit Center feed: audit.view only; cost keys removed for readers without supplier_costs.view. Runs with the owner''s rights on purpose (the raw table needs both permissions).';

REVOKE ALL ON public.audit_feed FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_feed TO authenticated;

ALTER POLICY phase1_audit_read ON public.audit_log
  USING (access_private.access_can('audit.view') AND access_private.access_can('supplier_costs.view'));
