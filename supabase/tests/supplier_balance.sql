-- «رصيد عند المورد» (owner 2026-11-17). ROLLBACK-ONLY, on the demo data (Tolip El Galala Demo has
-- bookings we owe). A balance top-up goes through a transfer request; finance / GM deduct all, part or
-- nothing of it from what we owe on a booking; insurance stays apart; every use shows in the statement.
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.paid(_r text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT fin_private.sup_paid(_r::uuid, current_setting('t.sup')::uuid, 'EGP') $$;
CREATE FUNCTION pg_temp.bal() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT balance FROM ops_private.sup_pools(current_setting('t.sup')::uuid, 'EGP') $$;
CREATE FUNCTION pg_temp.ins() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT insurance FROM ops_private.sup_pools(current_setting('t.sup')::uuid, 'EGP') $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.sup', (SELECT id::text FROM parties WHERE name = 'Tolip El Galala Demo (مورد)'), true),
       set_config('t.gm', (SELECT user_id::text FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1), true),
       set_config('t.sales', (SELECT user_id::text FROM access_assignments WHERE role_code = 'sales' LIMIT 1), true),
       set_config('t.box', (SELECT id::text FROM cash_accounts WHERE kind = 'cashbox' AND currency = 'EGP' AND is_active ORDER BY is_demo DESC LIMIT 1), true),
       set_config('t.cash', (SELECT id::text FROM payment_methods WHERE kind = 'cash' AND is_active LIMIT 1), true),
       set_config('t.res', (SELECT t.reservation_id::text FROM reservation_line_totals t
                             JOIN hotel_bookings b ON b.reservation_id = t.reservation_id AND b.stage IN ('hotel_confirmation', 'confirmed')
                             WHERE t.supplier_party_id = (SELECT id FROM parties WHERE name = 'Tolip El Galala Demo (مورد)')
                               AND t.currency = 'EGP' AND t.status <> 'cancelled' AND t.cost_total >= 3000
                               AND fin_private.sup_paid(t.reservation_id, t.supplier_party_id, 'EGP') = 0 LIMIT 1), true);
SELECT set_config('t.b0', pg_temp.bal()::text, true), set_config('t.i0', pg_temp.ins()::text, true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
DO $$ DECLARE q jsonb; e text;
BEGIN
  q := public.transfer_request_create('supplier_balance', 5000, 'رصيد الشهر', 'cashbox', current_setting('t.box')::uuid,
         '', '', current_setting('t.sup')::uuid, NULL, 'EGP', '', '', '');
  PERFORM set_config('t.q', q->>'id', true);
  PERFORM pg_temp.ok('01 a balance request for a supplier', q->>'ref' LIKE 'TQ%');
  e := pg_temp.err(format($f$SELECT public.transfer_request_create('supplier_balance', 100, '', 'cashbox', %L, '', '', %L, NULL, 'EGP', '', '', '')$f$,
         current_setting('t.box'), current_setting('t.sup')));
  PERFORM pg_temp.ok('02 one open balance request per supplier', e LIKE '%طلب رصيد مفتوح%', e);
  q := public.transfer_request_create('supplier_insurance', 2000, 'تأمين', 'cashbox', current_setting('t.box')::uuid,
         '', '', current_setting('t.sup')::uuid, NULL, 'EGP', '', '', '');
  PERFORM set_config('t.qi', q->>'id', true);
  PERFORM pg_temp.ok('03 an insurance request can sit beside it', q->>'ref' LIKE 'TQ%');
  e := pg_temp.err(format($f$SELECT public.supplier_pool_apply(gen_random_uuid(), %L, 'EGP', 'balance', '[{"reservation":"%s","amount":100}]', 'سبب')$f$,
         current_setting('t.sup'), current_setting('t.res')));
  PERFORM pg_temp.ok('04 sales cannot deduct', e LIKE '%للحسابات والمدير العام%', e);
END $$;
SELECT set_config('request.jwt.claim.sub', current_setting('t.gm'), true);
DO $$ DECLARE x jsonb; e text; before numeric; p jsonb; st text;
BEGIN
  PERFORM public.transfer_request_decide(current_setting('t.q')::uuid, true, NULL, 'تمام');
  PERFORM public.transfer_request_execute(gen_random_uuid(), current_setting('t.q')::uuid, current_setting('t.cash')::uuid, NULL, '',
         'مندوب المورد', NULL, '', '');
  PERFORM public.transfer_request_decide(current_setting('t.qi')::uuid, true, NULL, 'تمام');
  PERFORM public.transfer_request_execute(gen_random_uuid(), current_setting('t.qi')::uuid, current_setting('t.cash')::uuid, NULL, '',
         'مندوب المورد', NULL, '', '');
  PERFORM pg_temp.ok('05 paid: balance +5000, insurance +2000, apart',
    pg_temp.bal() = current_setting('t.b0')::numeric + 5000 AND pg_temp.ins() = current_setting('t.i0')::numeric + 2000,
    pg_temp.bal()::text || ' / ' || pg_temp.ins()::text);
  before := pg_temp.paid(current_setting('t.res'));
  x := public.supplier_pool_apply(gen_random_uuid(), current_setting('t.sup')::uuid, 'EGP', 'balance',
         jsonb_build_array(jsonb_build_object('reservation', current_setting('t.res'), 'amount', 1500)), 'خصم جزء من الرصيد');
  PERFORM pg_temp.ok('06 part of the balance pays the booking; insurance untouched',
    pg_temp.paid(current_setting('t.res')) = before + 1500
    AND pg_temp.bal() = current_setting('t.b0')::numeric + 3500 AND pg_temp.ins() = current_setting('t.i0')::numeric + 2000);
  e := pg_temp.err(format($f$SELECT public.supplier_pool_apply(gen_random_uuid(), %L, 'EGP', 'insurance', '[{"reservation":"%s","amount":%s}]', 'كتير')$f$,
         current_setting('t.sup'), current_setting('t.res'), current_setting('t.i0')::numeric + 2000.5));
  PERFORM pg_temp.ok('07 not more than the pool holds', e LIKE '%مش مكفي%', e);
  PERFORM public.supplier_pool_back(gen_random_uuid(), current_setting('t.sup')::uuid, 'balance', current_setting('t.box')::uuid,
         current_setting('t.cash')::uuid, 500, ops_private.hb_today(), '', 'رجّع جزء');
  PERFORM pg_temp.ok('08 part of the balance came back to our cashbox',
    pg_temp.bal() = current_setting('t.b0')::numeric + 3000 AND pg_temp.ins() = current_setting('t.i0')::numeric + 2000);
  p := public.supplier_profile(current_setting('t.sup')::uuid);
  PERFORM pg_temp.ok('09 profile: pools + log with the pool on each line',
    EXISTS (SELECT 1 FROM jsonb_array_elements(p->'pools') pl WHERE pl->>'currency' = 'EGP' AND (pl->>'balance')::numeric > 0)
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p->'insurance_log') l WHERE l->>'kind' = 'used' AND l->>'pool' = 'balance')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p->'insurance_log') l WHERE l->>'kind' = 'back' AND l->>'pool' = 'balance'));
  SELECT string_agg(z::text, ' ') INTO st FROM public.fin_party_statement(current_setting('t.sup')::uuid, 'supplier', 'EGP', NULL, NULL) z;
  PERFORM pg_temp.ok('10 the deduction shows in his statement', st LIKE '%خصم من رصيدنا عند المورد%');
  PERFORM pg_temp.ok('11 directory and the pools call show our balance',
    (public.supplier_pools(ARRAY[current_setting('t.sup')::uuid])->current_setting('t.sup')->'EGP'->>'balance')::numeric > 0
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(public.supplier_directory()) s
                 WHERE s->>'id' = current_setting('t.sup') AND (s->'ours'->'EGP'->>'insurance')::numeric > 0));
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
