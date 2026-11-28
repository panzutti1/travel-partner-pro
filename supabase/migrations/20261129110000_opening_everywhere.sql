-- «لما بحط مديونية في الموردين أو العملاء (الافتتاحي) لسه مش بتسمّع في كل حاجة في السيستم … اتصرف وظبطها واتأكد إنها
-- بتسمّع في كل حاجة» (owner 2026-11-29). An opening balance / manual addition is a debt like a booking's, everywhere:
--   customer owes us  → fin_private.adj_open(party, 'customer', cur): what his unallocated money doesn't cover
--   we owe a supplier → fin_private.adj_open(party, 'supplier', cur): what our money with him doesn't cover
-- and money held for a debt is not free money: our balance with a supplier («رصيدنا عنده») is what is left after his
-- opening debt (as the customer's balance already is, fin_private.confirmed_credit).

-- a tiny patcher: replace one anchor (whitespace-insensitive) in a function's definition, or fail
CREATE OR REPLACE FUNCTION ops_private._mig_patch(_d text, _a text, _b text)
RETURNS text LANGUAGE plpgsql AS $function$
DECLARE pat text := regexp_replace(regexp_replace(_a, '([\\.\[\]\(\)\*\+\?\{\}\|\^\$])', '\\\1', 'g'), '\s+', '\\s+', 'g');
        n text;
BEGIN
  IF (SELECT count(*) FROM regexp_matches(_d, pat, 'g')) <> 1 THEN RAISE EXCEPTION 'anchor not found once: %', left(_a, 80); END IF;
  n := regexp_replace(_d, pat, replace(_b, '\', '\\'));
  RETURN n;
END $function$;

-- 1) our money with a supplier: first his opening debt, then «رصيدنا عنده»
DO $mig$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('ops_private.sup_pools(uuid,text)'::regprocedure);
  d := replace(d, 'FUNCTION ops_private.sup_pools(', 'FUNCTION ops_private.sup_pools_raw(');
  EXECUTE d;
END $mig$;
REVOKE ALL ON FUNCTION ops_private.sup_pools_raw(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.sup_pools_raw(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION ops_private.sup_pools(_party uuid, _currency text)
RETURNS TABLE(insurance numeric, balance numeric)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT r.insurance, round(greatest(r.balance - fin_private.adj_total(_party, 'supplier', _currency), 0), 2)
    FROM ops_private.sup_pools_raw(_party, _currency) r
$function$;

CREATE OR REPLACE FUNCTION fin_private.adj_open(_party uuid, _side text, _currency text)
RETURNS numeric
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT a - least(a, greatest(CASE _side WHEN 'customer' THEN fin_private.confirmed_credit_raw(_party, _currency)
                                          ELSE (SELECT b.balance FROM ops_private.sup_pools_raw(_party, _currency) b) END, 0))
    FROM (SELECT fin_private.adj_total(_party, _side, _currency) a) x
$function$;

CREATE OR REPLACE FUNCTION ops_private.customer_adj_owed(_party uuid, _currency text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT round(fin_private.adj_open(_party, 'customer', _currency), 2) $function$;

DO $mig$
DECLARE d text;
BEGIN
  -- 2) customer / supplier net: «رصيدنا عنده» already leaves the supplier's opening debt out
  d := pg_get_functiondef('ops_private.party_net(uuid)'::regprocedure);
  d := ops_private._mig_patch(d, 'dn := co - so - sc;', 'sc := 0; dn := co - so;');
  EXECUTE d;

  -- 3) «العملاء»: «عليه لينا» counts his opening debt
  d := pg_get_functiondef('ops_private.customer_directory()'::regprocedure);
  d := ops_private._mig_patch(d,
    $a$'owes', (SELECT coalesce(jsonb_object_agg(cur, s), '{}') FROM (SELECT r.currency cur, sum(greatest(0, r.due - r.paid)) s FROM r WHERE r.party = c.id GROUP BY 1 HAVING sum(greatest(0, r.due - r.paid)) > 0) z)$a$,
    $a$'owes', (SELECT coalesce(jsonb_object_agg(cur, s), '{}') FROM (SELECT u.cur, sum(u.s) s FROM (
                  SELECT r.currency cur, greatest(0, r.due - r.paid) s FROM r WHERE r.party = c.id
                  UNION ALL
                  SELECT a.currency::text, fin_private.adj_open(c.id, 'customer', a.currency::text)
                    FROM (SELECT DISTINCT currency FROM public.party_adjustments WHERE party_id = c.id AND side = 'customer' AND cancelled_at IS NULL) a
                ) u GROUP BY 1 HAVING sum(u.s) > 0.005) z),
      'opening_owes', (SELECT coalesce(jsonb_object_agg(a.currency, fin_private.adj_open(c.id, 'customer', a.currency::text)), '{}')
                         FROM (SELECT DISTINCT currency FROM public.party_adjustments WHERE party_id = c.id AND side = 'customer' AND cancelled_at IS NULL) a
                        WHERE fin_private.adj_open(c.id, 'customer', a.currency::text) > 0.005)$a$);
  EXECUTE d;

  -- 4) the customer's page: his opening debt still owed
  d := pg_get_functiondef('ops_private.customer_profile_base(uuid)'::regprocedure);
  d := ops_private._mig_patch(d, $a$'credit', ops_private.credit_status(_party),$a$,
    $a$'credit', ops_private.credit_status(_party),
       'opening', (SELECT coalesce(jsonb_agg(jsonb_build_object('currency', a.currency, 'total', fin_private.adj_total(_party, 'customer', a.currency::text),
                                                                'owed', round(fin_private.adj_open(_party, 'customer', a.currency::text), 2)) ORDER BY a.currency), '[]')
                     FROM (SELECT DISTINCT currency FROM public.party_adjustments WHERE party_id = _party AND side = 'customer' AND cancelled_at IS NULL) a
                    WHERE fin_private.adj_open(_party, 'customer', a.currency::text) > 0.005),$a$);
  EXECUTE d;

  -- 5) «الموردين»: «لهم علينا» counts our opening debt to them
  d := pg_get_functiondef('ops_private.supplier_directory()'::regprocedure);
  d := ops_private._mig_patch(d,
    $a$(SELECT supplier_id, currency, sum(remaining) rem FROM ops_private.supplier_payables() WHERE money AND ops_private.can_payables() GROUP BY 1, 2 HAVING sum(remaining) > 0)$a$,
    $a$(SELECT u.supplier_id, u.currency, sum(u.rem) rem FROM (
          SELECT supplier_id, currency, remaining rem FROM ops_private.supplier_payables()
          UNION ALL
          SELECT a.party_id, a.currency::text, fin_private.adj_open(a.party_id, 'supplier', a.currency::text)
            FROM (SELECT DISTINCT party_id, currency FROM public.party_adjustments WHERE side = 'supplier' AND cancelled_at IS NULL) a
        ) u WHERE money AND ops_private.can_payables() GROUP BY 1, 2 HAVING sum(u.rem) > 0.005)$a$);
  EXECUTE d;

  -- 6) the supplier's page: our opening debt to him still owed
  d := pg_get_functiondef('ops_private.supplier_profile_base(uuid)'::regprocedure);
  d := ops_private._mig_patch(d, $a$'requests', CASE WHEN money THEN ($a$,
    $a$'opening', CASE WHEN money THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('currency', a.currency,
                       'total', fin_private.adj_total(_party, 'supplier', a.currency::text),
                       'owed', round(fin_private.adj_open(_party, 'supplier', a.currency::text), 2)) ORDER BY a.currency), '[]')
                     FROM (SELECT DISTINCT currency FROM public.party_adjustments WHERE party_id = _party AND side = 'supplier' AND cancelled_at IS NULL) a
                    WHERE fin_private.adj_open(_party, 'supplier', a.currency::text) > 0.005) END,
       'requests', CASE WHEN money THEN ($a$);
  EXECUTE d;

  -- 7) the company dashboard: what customers owe / what we owe suppliers includes the opening balances
  d := pg_get_functiondef('ops_private.company_dashboard(date,boolean)'::regprocedure);
  d := ops_private._mig_patch(d,
    $a$'receivable', coalesce((SELECT sum(greatest(fin_private.cust_due(id, 'EGP') - fin_private.cust_paid(id, 'EGP'), 0)) FROM live), 0),$a$,
    $a$'receivable', coalesce((SELECT sum(greatest(fin_private.cust_due(id, 'EGP') - fin_private.cust_paid(id, 'EGP'), 0)) FROM live), 0)
       + CASE WHEN _demo THEN 0 ELSE coalesce((SELECT sum(fin_private.adj_open(a.party_id, 'customer', 'EGP'))
            FROM (SELECT DISTINCT party_id FROM public.party_adjustments WHERE side = 'customer' AND currency = 'EGP' AND cancelled_at IS NULL) a), 0) END,$a$);
  d := ops_private._mig_patch(d,
    $a$'payable', coalesce((SELECT sum(greatest(coalesce(fin_private.sup_due(id, supplier_party_id, 'EGP'), 0) - fin_private.sup_paid(id, supplier_party_id, 'EGP'), 0)) FROM live), 0)$a$,
    $a$'payable', coalesce((SELECT sum(greatest(coalesce(fin_private.sup_due(id, supplier_party_id, 'EGP'), 0) - fin_private.sup_paid(id, supplier_party_id, 'EGP'), 0)) FROM live), 0)
       + CASE WHEN _demo THEN 0 ELSE coalesce((SELECT sum(fin_private.adj_open(a.party_id, 'supplier', 'EGP'))
            FROM (SELECT DISTINCT party_id FROM public.party_adjustments WHERE side = 'supplier' AND currency = 'EGP' AND cancelled_at IS NULL) a), 0) END$a$);
  EXECUTE d;
END $mig$;

-- 8) «مستحقات الدفع»: suppliers we still owe an opening balance / addition
CREATE OR REPLACE FUNCTION ops_private.supplier_opening_dues()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.access_can('transfer_requests.execute') OR public.access_can('transfer_requests.approve') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('supplier_id', p.id, 'supplier', p.name, 'currency', x.cur,
             'total', x.total, 'owed', round(fin_private.adj_open(p.id, 'supplier', x.cur), 2),
             'since', x.since, 'reasons', x.reasons)
           ORDER BY fin_private.adj_open(p.id, 'supplier', x.cur) DESC)
      FROM (SELECT a.party_id, a.currency::text AS cur, sum(a.amount) AS total, min(a.entry_date) AS since,
                   string_agg(DISTINCT a.reason, ' · ') AS reasons
              FROM public.party_adjustments a
             WHERE a.side = 'supplier' AND a.cancelled_at IS NULL
             GROUP BY 1, 2) x
      JOIN public.parties p ON p.id = x.party_id
     WHERE fin_private.adj_open(p.id, 'supplier', x.cur) > 0.005), '[]'::jsonb);
END $function$;
REVOKE ALL ON FUNCTION ops_private.supplier_opening_dues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_opening_dues() TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_opening_dues()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.supplier_opening_dues() $function$;
REVOKE ALL ON FUNCTION public.supplier_opening_dues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_opening_dues() TO authenticated;

DROP FUNCTION ops_private._mig_patch(text, text, text);
