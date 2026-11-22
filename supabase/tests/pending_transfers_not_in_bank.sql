-- Pending transfers are not in the bank (migration 20261122151314). Rollback-only, ends with 'R:'.
-- scenario: a transfer is recorded on a real booking, then confirmed; another is recorded and rejected
DO $$
DECLARE rid uuid; bank uuid; trf uuid; b0 numeric; b1 numeric; b2 numeric; ball0 numeric; ball1 numeric; doc uuid; doc2 uuid;
  l0 numeric; l1 numeric; l2 numeric; l3 numeric; c0 numeric; c1 numeric; c2 numeric; c3 numeric; out text := ''; pend numeric; e text;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  SELECT hb.reservation_id INTO rid FROM public.hotel_bookings hb WHERE hb.stage IN ('hotel_confirmation','confirmed')
     AND (SELECT m.due - m.paid FROM ops_private.hb_money(hb.reservation_id) m) > 2000
     AND (SELECT m.currency FROM ops_private.hb_money(hb.reservation_id) m) = 'EGP' ORDER BY hb.reservation_id LIMIT 1;
  SELECT id INTO bank FROM public.cash_accounts WHERE kind = 'bank' AND currency = 'EGP' AND is_active ORDER BY name LIMIT 1;
  SELECT id INTO trf FROM public.payment_methods WHERE code = 'bank_transfer';
  PERFORM ops_private.ledger_sync();
  b0 := fin_private.account_balance(bank); ball0 := fin_private.account_balance_all(bank);
  SELECT coalesce(sum(l.debit - l.credit),0) INTO l0 FROM ledger_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE a.cash_account_id = bank;
  SELECT coalesce(sum(l.debit - l.credit),0) INTO c0 FROM ledger_lines l WHERE l.account_id = ops_private.ledger_key('transfers_pending');
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), rid, 1000, bank, trf, 'PT-TEST-1', '');
  SELECT t.document_id INTO doc FROM fin_transfer_checks t JOIN fin_documents d ON d.id=t.document_id WHERE d.transfer_ref='PT-TEST-1';
  b1 := fin_private.account_balance(bank); ball1 := fin_private.account_balance_all(bank);
  SELECT coalesce((SELECT x.amount FROM fin_private.cash_pending() x WHERE x.account_id = bank),0) INTO pend;
  PERFORM ops_private.ledger_sync();
  SELECT coalesce(sum(l.debit - l.credit),0) INTO l1 FROM ledger_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE a.cash_account_id = bank;
  SELECT coalesce(sum(l.debit - l.credit),0) INTO c1 FROM ledger_lines l WHERE l.account_id = ops_private.ledger_key('transfers_pending');
  out := out || format(E'\npending: bank confirmed %s→%s (all %s→%s), listed pending %s | books bank %s→%s, 1140 %s→%s',
    b0, b1, ball0, ball1, pend, l0, l1, c0, c1);
  -- can't pay out money that hasn't arrived
  BEGIN
    PERFORM fin_private.move((SELECT d.id FROM fin_documents d WHERE d.status = 'posted' AND NOT EXISTS (
      SELECT 1 FROM fin_cash_movements m WHERE m.document_id = d.id AND m.cash_account_id = bank) LIMIT 1),
      (SELECT a FROM cash_accounts a WHERE a.id = bank), (-1)::smallint, b1 + 1, current_date);
    e := 'accepted';
  EXCEPTION WHEN OTHERS THEN e := 'refused';
  END;
  out := out || E'\npaying out more than the confirmed balance: ' || e;
  PERFORM public.transfer_verify(doc, true, '');
  PERFORM ops_private.ledger_sync();
  b2 := fin_private.account_balance(bank);
  SELECT coalesce(sum(l.debit - l.credit),0) INTO l2 FROM ledger_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE a.cash_account_id = bank;
  SELECT coalesce(sum(l.debit - l.credit),0) INTO c2 FROM ledger_lines l WHERE l.account_id = ops_private.ledger_key('transfers_pending');
  out := out || format(E'\nconfirmed: bank confirmed %s | books bank %s, 1140 %s', b2, l2, c2);
  -- reject case
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), rid, 700, bank, trf, 'PT-TEST-2', '');
  SELECT t.document_id INTO doc2 FROM fin_transfer_checks t JOIN fin_documents d ON d.id=t.document_id WHERE d.transfer_ref='PT-TEST-2';
  PERFORM ops_private.ledger_sync();
  PERFORM public.transfer_verify(doc2, false, 'اختبار');
  PERFORM ops_private.ledger_sync();
  SELECT coalesce(sum(l.debit - l.credit),0) INTO l3 FROM ledger_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE a.cash_account_id = bank;
  SELECT coalesce(sum(l.debit - l.credit),0) INTO c3 FROM ledger_lines l WHERE l.account_id = ops_private.ledger_key('transfers_pending');
  out := out || format(E'\nrejected: bank confirmed %s, all %s | books bank %s, 1140 %s', fin_private.account_balance(bank), fin_private.account_balance_all(bank), l3, c3);
  out := out || E'\nunbalanced entries: ' || (SELECT count(*) FROM (SELECT entry_id FROM ledger_lines GROUP BY entry_id, currency HAVING sum(debit-credit)<>0) z);
  out := out || E'\nbooks bank = confirmed balance for every account: ' || (SELECT count(*) FROM cash_accounts ca WHERE
     abs(fin_private.account_balance(ca.id) - coalesce((SELECT sum(l.debit-l.credit) FROM ledger_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE a.cash_account_id=ca.id),0)) > 0.005)::text || ' mismatches';
  out := out || E'\nreconcile errors: ' || (SELECT coalesce(sum(problem_count),0) FROM fin_private.reconcile() WHERE severity='error');
  RAISE EXCEPTION 'R:%', out;
END $$;
