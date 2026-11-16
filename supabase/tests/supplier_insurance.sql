-- «تأمين للمورد» (owner 2026-11-16). ROLLBACK-ONLY, on the demo data (Tolip El Galala Demo has
-- bookings waiting for payment). Insurance goes through a transfer request (GM approves, finance /
-- GM executes), is deducted from a booking with a reason, and the rest comes back to a cashbox.
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.paid(_r text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT fin_private.sup_paid(_r::uuid, current_setting('t.sup')::uuid, 'EGP') $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.sup', (SELECT id::text FROM parties WHERE name = 'Tolip El Galala Demo (مورد)'), true),
       set_config('t.gm', (SELECT user_id::text FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1), true),
       set_config('t.sales', (SELECT user_id::text FROM access_assignments WHERE role_code = 'sales' LIMIT 1), true),
       set_config('t.box', (SELECT id::text FROM cash_accounts WHERE kind = 'cashbox' AND currency = 'EGP' AND is_active ORDER BY is_demo DESC LIMIT 1), true),
       set_config('t.cash', (SELECT id::text FROM payment_methods WHERE kind = 'cash' AND is_active LIMIT 1), true),
       set_config('t.res', (SELECT t.reservation_id::text FROM reservation_line_totals t
                             JOIN hotel_bookings b ON b.reservation_id = t.reservation_id AND b.stage IN ('hotel_confirmation', 'confirmed')
                             WHERE t.supplier_party_id = (SELECT id FROM parties WHERE name = 'Tolip El Galala Demo (مورد)')
                               AND t.currency = 'EGP' AND t.status <> 'cancelled' AND t.cost_total >= 1000
                               AND fin_private.sup_paid(t.reservation_id, t.supplier_party_id, 'EGP') = 0 LIMIT 1), true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
DO $$ DECLARE q jsonb; e text;
BEGIN
  q := public.transfer_request_create('supplier_insurance', 5000, 'تأمين الموسم', 'cashbox', current_setting('t.box')::uuid,
         '', '', current_setting('t.sup')::uuid, NULL, 'EGP', '', '', '');
  PERFORM set_config('t.q', q->>'id', true);
  PERFORM pg_temp.ok('01 any employee requests insurance for a supplier', q->>'ref' LIKE 'TQ%');
  e := pg_temp.err(format($f$SELECT public.transfer_request_create('supplier_insurance', 100, '', 'cashbox', %L, '', '', %L, NULL, 'EGP', '', '', '')$f$,
         current_setting('t.box'), current_setting('t.sup')));
  PERFORM pg_temp.ok('02 one open insurance request per supplier', e LIKE '%طلب تأمين مفتوح%', e);
  e := pg_temp.err(format($f$SELECT public.supplier_insurance_apply(gen_random_uuid(), %L, 'EGP', '[{"reservation":"%s","amount":100}]', 'سبب')$f$,
         current_setting('t.sup'), current_setting('t.res')));
  PERFORM pg_temp.ok('03 sales cannot deduct insurance', e LIKE '%للحسابات والمدير العام%', e);
END $$;
SELECT set_config('request.jwt.claim.sub', current_setting('t.gm'), true);
DO $$ DECLARE x jsonb; e text; k uuid := gen_random_uuid(); p jsonb; before numeric;
BEGIN
  PERFORM public.transfer_request_decide(current_setting('t.q')::uuid, true, NULL, 'تمام');
  x := public.transfer_request_execute(gen_random_uuid(), current_setting('t.q')::uuid, current_setting('t.cash')::uuid, NULL, '',
         'مندوب المورد', NULL, '', '');
  p := public.supplier_profile(current_setting('t.sup')::uuid);
  PERFORM pg_temp.ok('04 executed: 5000 insurance with the supplier, not on any booking',
    (SELECT (i->>'balance')::numeric >= 5000 FROM jsonb_array_elements(p->'insurance') i WHERE i->>'currency' = 'EGP')
    AND (SELECT count(*) FROM jsonb_array_elements(p->'insurance_log') l WHERE l->>'kind' = 'paid') >= 1, (p->'insurance')::text);
  before := pg_temp.paid(current_setting('t.res'));
  e := pg_temp.err(format($f$SELECT public.supplier_insurance_apply(gen_random_uuid(), %L, 'EGP', '[{"reservation":"%s","amount":1000}]', '')$f$,
         current_setting('t.sup'), current_setting('t.res')));
  PERFORM pg_temp.ok('05 a reason is required', e LIKE '%اكتب سبب%', e);
  x := public.supplier_insurance_apply(k, current_setting('t.sup')::uuid, 'EGP',
         jsonb_build_array(jsonb_build_object('reservation', current_setting('t.res'), 'amount', 1000)), 'خصم من تأمين الموسم');
  PERFORM pg_temp.ok('06 deducted from the booking: paid to the supplier +1000',
    pg_temp.paid(current_setting('t.res')) = before + 1000, x::text);
  x := public.supplier_insurance_apply(k, current_setting('t.sup')::uuid, 'EGP',
         jsonb_build_array(jsonb_build_object('reservation', current_setting('t.res'), 'amount', 1000)), 'خصم من تأمين الموسم');
  PERFORM pg_temp.ok('07 same key does nothing twice', (x->>'replayed')::boolean
    AND pg_temp.paid(current_setting('t.res')) = before + 1000);
  e := pg_temp.err(format($f$SELECT public.supplier_insurance_apply(gen_random_uuid(), %L, 'EGP', '[{"reservation":"%s","amount":99999999}]', 'كتير')$f$,
         current_setting('t.sup'), current_setting('t.res')));
  PERFORM pg_temp.ok('08 not more than we owe on the booking', e LIKE '%أكبر من اللي علينا%', e);
  x := public.fin_record_refund(gen_random_uuid(), 'supplier', current_setting('t.sup')::uuid, current_setting('t.box')::uuid,
         current_setting('t.cash')::uuid, 4000, ops_private.hb_today(), '', 'المورد', 'رجّع باقي التأمين');
  p := public.supplier_profile(current_setting('t.sup')::uuid);
  PERFORM pg_temp.ok('09 the rest came back to our cashbox (GM may record it)',
    (SELECT count(*) FROM jsonb_array_elements(p->'insurance_log') l WHERE l->>'kind' IN ('used', 'back')) >= 2
    AND (p->'can'->>'pay')::boolean, (p->'insurance_log')::text);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
