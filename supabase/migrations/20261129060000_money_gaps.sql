-- Four gaps found in the money review (owner 2026-11-29).

-- 1) Cash recorded into a cashbox counts only once the custodian confirms it (like bank transfers):
--    out of the balance, listed in «مستني تأكيد», held on 1140 in the books.
CREATE OR REPLACE FUNCTION fin_private.mv_pending(_doc uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT EXISTS (SELECT 1 FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                  WHERE t.document_id = _doc AND t.kind IN ('transfer', 'cashbox') AND t.status = 'pending' AND d.status = 'posted')
$f$;

DO $$
DECLARE src text := pg_get_functiondef('ops_private.ledger_transfer_holds()'::regprocedure);
BEGIN
  IF position($a$WHERE t.kind = 'transfer' AND (t.status = 'pending'$a$ IN src) = 0 THEN RAISE EXCEPTION 'ledger_transfer_holds anchor'; END IF;
  src := replace(src, $a$WHERE t.kind = 'transfer' AND (t.status = 'pending'$a$, $a$WHERE t.kind IN ('transfer', 'cashbox') AND (t.status = 'pending'$a$);
  EXECUTE src;
END $$;

-- 2) The same transfer number can't be recorded twice on the same account (one transfer split over
--    several services in the same save is still fine). A rejected / reversed one may be recorded again.
CREATE OR REPLACE FUNCTION fin_private.dup_transfer_ref()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE k text; o record;
BEGIN
  IF NEW.kind NOT IN ('receipt', 'other_income') OR NEW.cash_account_id IS NULL THEN RETURN NEW; END IF;
  k := lower(regexp_replace(coalesce(NEW.transfer_ref, ''), '\s', '', 'g'));
  IF length(k) < 3 THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.cash_accounts a WHERE a.id = NEW.cash_account_id AND a.code LIKE 'NET-%') THEN RETURN NEW; END IF;
  SELECT d.ref, d.doc_date, pr.full_name INTO o
    FROM public.fin_documents d LEFT JOIN public.profiles pr ON pr.id = d.created_by
   WHERE d.cash_account_id = NEW.cash_account_id AND d.kind IN ('receipt', 'other_income') AND d.status = 'posted'
     AND lower(regexp_replace(coalesce(d.transfer_ref, ''), '\s', '', 'g')) = k
     AND d.created_at <> now()
     AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.status = 'posted')
     AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t WHERE t.document_id = d.id AND t.status = 'rejected')
   ORDER BY d.created_at LIMIT 1;
  IF o.ref IS NOT NULL THEN
    RAISE EXCEPTION 'رقم التحويل % اتسجّل قبل كده على نفس الحساب (سند % يوم % — سجّله %). لو ده تحويل تاني اكتب رقمه الصح',
      btrim(NEW.transfer_ref), o.ref, to_char(o.doc_date, 'DD/MM/YYYY'), coalesce(o.full_name, '—') USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION fin_private.dup_transfer_ref() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER fin_documents_dup_transfer_ref BEFORE INSERT ON public.fin_documents
  FOR EACH ROW EXECUTE FUNCTION fin_private.dup_transfer_ref();

-- 3) What the customer will pay the hotel / supplier directly is not owed to us
--    (same rule as the customer's statement and «مستحقات الموردين»).
CREATE OR REPLACE FUNCTION ops_private.sup_collect_planned_cur(_res uuid, _cur text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.reservation_payment_plans pl WHERE pl.reservation_id = _res AND pl.currency = _cur)
              THEN ops_private.sup_collect_planned(_res) ELSE 0 END
$f$;
CREATE OR REPLACE FUNCTION ops_private.cust_at_supplier(_party uuid, _cur text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT coalesce(sum(ops_private.sup_collect_planned(r.id)), 0)
    FROM public.reservations r JOIN public.reservation_payment_plans pl ON pl.reservation_id = r.id
   WHERE r.customer_party_id = _party AND pl.currency = _cur AND pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL
$f$;
CREATE OR REPLACE FUNCTION ops_private.sup_at_supplier(_party uuid, _cur text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT coalesce(sum(least(ops_private.sup_collect_planned(x.rid),
                            greatest(coalesce(fin_private.sup_due(x.rid, _party, _cur), 0) - fin_private.sup_paid(x.rid, _party, _cur), 0))), 0)
    FROM (SELECT DISTINCT t.reservation_id AS rid
            FROM public.reservation_line_totals t JOIN public.reservation_payment_plans pl ON pl.reservation_id = t.reservation_id
           WHERE t.supplier_party_id = _party AND t.currency = _cur AND pl.currency = _cur
             AND pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL) x
$f$;
REVOKE ALL ON FUNCTION ops_private.sup_collect_planned_cur(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.cust_at_supplier(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.sup_at_supplier(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.rcv_open()
 RETURNS TABLE(reservation_id uuid, ref text, customer_id uuid, currency text, due numeric, paid numeric, outstanding numeric, start_date date, end_date date, status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  WITH l AS (
    SELECT t.reservation_id AS rid, t.currency::text AS cur, sum(coalesce(t.sell_total, 0)) AS due,
           min(coalesce(s.check_in, tr.service_date, e.service_date)) AS sd,
           max(coalesce(s.check_out, tr.service_date, e.service_date)) AS ed
    FROM public.reservation_line_totals t
    LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
    LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
    LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
    GROUP BY 1, 2
  )
  SELECT r.id, r.ref, r.customer_party_id, l.cur, l.due, p.paid, l.due - p.paid - p.at, l.sd, l.ed, r.status
  FROM l
  JOIN public.reservations r ON r.id = l.rid
  CROSS JOIN LATERAL (SELECT fin_private.cust_paid(r.id, l.cur) AS paid,
                             ops_private.sup_collect_planned_cur(r.id, l.cur) AS at) p
  WHERE r.status <> 'draft' AND l.due - p.paid - p.at > 0.005
$f$;

DO $$
DECLARE src text := pg_get_functiondef('ops_private.receivables()'::regprocedure);
BEGIN
  IF position('o.currency, o.due, o.paid, o.outstanding,' IN src) = 0
     OR position('x.cur, x.total, x.total - x.owed, x.owed,' IN src) = 0 THEN RAISE EXCEPTION 'receivables anchor'; END IF;
  src := replace(src, 'o.currency, o.due, o.paid, o.outstanding,',
                 'o.currency, o.due, o.paid, o.outstanding, ops_private.sup_collect_planned_cur(o.reservation_id, o.currency) AS at_supplier,');
  src := replace(src, 'x.cur, x.total, x.total - x.owed, x.owed,', 'x.cur, x.total, x.total - x.owed, x.owed, 0::numeric,');
  EXECUTE src;
END $$;

DO $$
DECLARE src text := pg_get_functiondef('ops_private.customer_profile(uuid)'::regprocedure);
        a text := $a$                                 'owes', coalesce((e->>'owes')::numeric, 0) + op,
                                 'expected', coalesce((e->>'expected')::numeric, 0) + op);$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'customer_profile anchor'; END IF;
  src := replace(src, a, $b$                                 'at_supplier', ops_private.cust_at_supplier(_party, c),
                                 'owes', greatest(coalesce((e->>'owes')::numeric, 0) + op - ops_private.cust_at_supplier(_party, c), 0),
                                 'expected', greatest(coalesce((e->>'expected')::numeric, 0) + op - ops_private.cust_at_supplier(_party, c), 0));$b$);
  EXECUTE src;
END $$;

DO $$
DECLARE src text := pg_get_functiondef('fin_private.party_balances(uuid)'::regprocedure);
        a text := $a$e := e || jsonb_build_object('additions', adj, 'additions_open', adj - cov,$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'party_balances anchor'; END IF;
  src := replace(src, a, $b$e := e || jsonb_build_object('additions', adj, 'additions_open', adj - cov,
                                   'at_supplier', CASE sd WHEN 'customer' THEN ops_private.cust_at_supplier(_party, c)
                                                          ELSE ops_private.sup_at_supplier(_party, c) END,$b$);
  EXECUTE src;
END $$;
