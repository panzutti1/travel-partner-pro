-- The supplier page's «آخر الحجوزات»: where the customer paid instead of the status (owner 2026-12-07: «شيل الحالة وخليها
-- طريقة الدفع عندنا أو عند المورد، وجنبها لو عند المورد كام مبلغ محصّل عنده»). `supplier_profile_p2` adds per booking
-- `collected_at_supplier` (everything the customer actually paid him: `sup_collect_recorded` + what he paid above what
-- was left, owner: «هو دفع هناك 21000 … عشان وأنا بارجع مع المورد أعرف ليا كام وعليا كام») and `paid_us` (customer receipts allocated to
-- it, not the internal NET netting). Read-only. Guarded text replace. Owner's authorization («tab2»).
DO $patch$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_profile_p2(uuid)'::regprocedure);
  out := replace(src, $a$      'checked_in', coalesce(b->>'stage', '') = 'checked_in'$a$,
    $b$      'collected_at_supplier', CASE WHEN ops_private.pay_supplier(rid) = _party
                                    THEN coalesce(ops_private.sup_collect_recorded(rid), 0)
                                         + coalesce((SELECT sum((e.details->>'amount')::numeric)
                                                       FROM public.reservation_events e
                                                      WHERE e.reservation_id = rid AND e.event = 'overpaid_to_balance'
                                                        AND e.details->>'where' = 'supplier'), 0)
                                    ELSE 0 END,
      'paid_us', coalesce((SELECT sum(a.amount) FROM public.fin_allocations a
                             JOIN public.fin_documents d ON d.id = a.document_id
                             LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
                            WHERE a.reservation_id = rid AND a.side = 'customer' AND a.status = 'active'
                              AND d.kind = 'receipt' AND coalesce(ca.code, '') NOT LIKE 'NET-%'), 0),
      'checked_in', coalesce(b->>'stage', '') = 'checked_in'$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_profile_p2 changed (pay place)'; END IF;
  EXECUTE out;
END $patch$;
