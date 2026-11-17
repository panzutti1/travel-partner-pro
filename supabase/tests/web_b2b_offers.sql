-- B2B prices of an offer (day trip): never below cost, from price, B2B quote, publishing needs photos. ROLLBACK-ONLY.
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.gm', (SELECT user_id::text FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1), true),
       set_config('t.trip', (SELECT o.id::text FROM service_offers o JOIN service_offer_costs c ON c.offer_id = o.id WHERE o.kind = 'daytrip' AND o.is_active AND c.program_cost->'options'->0 ? 'adult' LIMIT 1), true);
SELECT set_config('t.cadult', (SELECT program_cost->'options'->0->>'adult' FROM service_offer_costs WHERE offer_id = current_setting('t.trip')::uuid), true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.gm'), true);
SELECT pg_temp.ok('trip B2B below cost refused', pg_temp.err(format($q$SELECT public.web_offer_price_save(%L, '{"options":[{"adult":%s}]}')$q$, current_setting('t.trip'), (current_setting('t.cadult')::numeric - 1)::text)) LIKE '%أقل من التكلفة%', current_setting('t.cadult'));
SELECT pg_temp.ok('trip B2B saved, from price', public.web_offer_price_save(current_setting('t.trip')::uuid, jsonb_build_object('options', jsonb_build_array(jsonb_build_object('adult', current_setting('t.cadult')::numeric + 50, 'child', current_setting('t.cadult')::numeric + 10, 'infant', 0)))) = current_setting('t.cadult')::numeric + 50);
SELECT pg_temp.ok('not publishable without photos', pg_temp.err(format($q$SELECT public.web_listing_set('offer', %L, '{"published":true}')$q$, current_setting('t.trip'))) LIKE '%مفيش صور%');
RESET ROLE;
SELECT pg_temp.ok('quote 2 adults + 1 infant', (ops_private.web_offer_quote((SELECT o FROM service_offers o WHERE id = current_setting('t.trip')::uuid), '{"option":0,"adult":2,"infant":1}')->>'total')::numeric = (current_setting('t.cadult')::numeric + 50) * 2);
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
