-- «المركز المالي»: what the company owes the partner (عاطف, «حساب تمويل الشريك») joins the liabilities
-- (owner 2026-12-24: PY26-00057, 5,000,000 paid to «روايه ان» from his account, showed in the assets only).
-- The page was built (2026-12-11) before that account existed (2026-12-19), so cp_at never read it.
-- READ-ONLY: one more line in cp_at = the ledger balance of the accounts of `cash_accounts.partner_loan`, on that
-- day. company_position sums every liability line, so today's cards and the past days both follow.
DO $mig$
DECLARE
  src text; n int; i int;
  pats text[][] := ARRAY[
    ARRAY['v_missing int; cu jsonb; su jsonb;', 'v_missing int; cu jsonb; su jsonb; v_partner numeric;'],
    ARRAY['  RETURN jsonb_build_object(''day'', _d,', '  SELECT greatest(coalesce(sum(l.credit - l.debit), 0), 0) INTO v_partner
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
    JOIN public.cash_accounts c ON c.id = a.cash_account_id
   WHERE c.partner_loan AND l.currency = ''EGP'' AND e.entry_date <= _d;

  RETURN jsonb_build_object(''day'', _d,'],
    ARRAY['''custody'', round(greatest(-b1250, 0), 2))', '''custody'', round(greatest(-b1250, 0), 2), ''partner_loan'', round(v_partner, 2))']
  ];
BEGIN
  src := pg_get_functiondef('ops_private.cp_at(date)'::regprocedure);
  FOR i IN 1 .. array_length(pats, 1) LOOP
    n := (length(src) - length(replace(src, pats[i][1], ''))) / length(pats[i][1]);
    IF n <> 1 THEN RAISE EXCEPTION 'company_position_partner_loan: pattern % found % times', i, n; END IF;
    src := replace(src, pats[i][1], pats[i][2]);
  END LOOP;
  EXECUTE src;
END $mig$;
