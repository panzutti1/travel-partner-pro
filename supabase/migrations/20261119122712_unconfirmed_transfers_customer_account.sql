-- A transfer counts in the customer's account only once finance / the GM confirm it arrived (owner 2026-11-19):
-- pending transfers show as a note (no amount in the running balance, not paid on the booking in the statement,
-- not in «received»), and a transfer marked «موصلتش» disappears from the customer's statement with its reversal
-- (as if it never existed). The books, allocations and the booking pipeline are unchanged.
CREATE OR REPLACE FUNCTION fin_private.transfer_state(_doc uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN t.status = 'rejected' THEN 'rejected'
              WHEN t.status = 'pending' AND t.kind = 'transfer' THEN 'pending' END
  FROM public.fin_transfer_checks t WHERE t.document_id = _doc ORDER BY t.created_at DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION fin_private.transfer_state(uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE s text; n text;
BEGIN
  -- the running statement
  s := pg_get_functiondef('fin_private.statement_entries'::regproc);
  n := replace(s, $x$WHEN 'customer_refund' THEN 'رد مبلغ للعميل' ELSE 'عكس ' || o.ref END,
                   nullif(d.transfer_ref,''), nullif(d.notes,'')),$x$,
$x$WHEN 'customer_refund' THEN 'رد مبلغ للعميل' ELSE 'عكس ' || o.ref END,
                   nullif(d.transfer_ref,''), nullif(d.notes,''),
                   CASE WHEN fin_private.transfer_state(d.id) = 'pending'
                        THEN 'تحويل ' || to_char(d.amount, 'FM999,999,999,990.##') || ' ' || d.currency || ' مستني تأكيد الحسابات إنه وصل (مش محسوب لسه)' END),$x$);
  IF n = s THEN RAISE EXCEPTION 'statement_entries descr'; END IF;
  s := n;
  n := replace(s, $x$         CASE WHEN d.kind IN ('receipt','direct_payment') OR (d.kind = 'reversal' AND o.kind = 'customer_refund') THEN d.amount ELSE 0 END,$x$,
                  $x$         CASE WHEN fin_private.transfer_state(d.id) = 'pending' THEN 0
                              WHEN d.kind IN ('receipt','direct_payment') OR (d.kind = 'reversal' AND o.kind = 'customer_refund') THEN d.amount ELSE 0 END,$x$);
  IF n = s THEN RAISE EXCEPTION 'statement_entries payment'; END IF;
  s := n;
  n := replace(s, $x$  WHERE _side = 'customer' AND d.party_id = _party AND d.currency = _currency AND d.status IN ('posted','reversed')$x$,
                  $x$  WHERE _side = 'customer' AND d.party_id = _party AND d.currency = _currency AND d.status IN ('posted','reversed')
    AND fin_private.transfer_state(coalesce(o.id, d.id)) IS DISTINCT FROM 'rejected'$x$);
  IF n = s THEN RAISE EXCEPTION 'statement_entries where'; END IF;
  EXECUTE n;

  -- balances
  s := pg_get_functiondef('fin_private.party_balances'::regproc);
  n := replace(s, $x$WHERE r.customer_party_id = _party AND a.status = 'active' AND a.side IN ('customer','direct') AND a.currency = c), 0) allocated,$x$,
                  $x$WHERE r.customer_party_id = _party AND a.status = 'active' AND a.side IN ('customer','direct') AND a.currency = c
                  AND fin_private.transfer_state(a.document_id) IS DISTINCT FROM 'pending'), 0) allocated,$x$);
  IF n = s THEN RAISE EXCEPTION 'party_balances allocated'; END IF;
  s := n;
  n := replace(s, $x$                AND kind IN ('receipt','direct_payment')), 0) received,$x$,
                  $x$                AND kind IN ('receipt','direct_payment') AND fin_private.transfer_state(id) IS DISTINCT FROM 'pending'), 0) received,
      coalesce((SELECT sum(amount) FROM public.fin_documents WHERE party_id = _party AND currency = c AND status = 'posted'
                AND kind = 'receipt' AND fin_private.transfer_state(id) = 'pending'), 0) pending,$x$);
  IF n = s THEN RAISE EXCEPTION 'party_balances received'; END IF;
  s := n;
  n := replace(s, $x$'net_balance', charged - received + refunded)$x$,
                  $x$'net_balance', charged - received + refunded, 'pending_transfers', pending)$x$);
  IF n = s THEN RAISE EXCEPTION 'party_balances out'; END IF;
  EXECUTE n;

  -- statement detail (bookings paid + money moves)
  s := pg_get_functiondef('ops_private.party_statement_detail'::regproc);
  n := replace(s, $x$                           AND CASE WHEN _side = 'customer' THEN al.side IN ('customer', 'direct')$x$,
                  $x$                           AND CASE WHEN _side = 'customer' THEN al.side IN ('customer', 'direct')
                                                         AND fin_private.transfer_state(al.document_id) IS DISTINCT FROM 'pending'$x$);
  IF n = s THEN RAISE EXCEPTION 'detail paid'; END IF;
  s := n;
  n := replace(s, $x$    WHERE d.currency = cur AND d.status IN ('posted', 'reversed')$x$,
                  $x$    WHERE d.currency = cur AND d.status IN ('posted', 'reversed')
      AND (_side <> 'customer' OR fin_private.transfer_state(coalesce(o.id, d.id)) IS DISTINCT FROM 'rejected')$x$);
  IF n = s THEN RAISE EXCEPTION 'detail moves'; END IF;
  EXECUTE n;
END $do$;
