-- «كشف حساب موحّد» (owner 2026-12-02: «في مشكلة في كشف حساب الموحد لو هو عميل ومورد في نفس الوقت»).
-- `party_net` added opening balances / additions (`party_adjustments`) only to currencies that already had bookings or
-- documents, so a party owing only his opening balance came back with no currency at all: the net bar said
-- «الحساب خالص» and the combined statement was locked (روز ترافيل 427,000, بينو 60,000, بلاي تريب 39,285 …).
-- `party_net_base` now lists the currencies of his live adjustments too and keeps a currency whose adjustments are still
-- open; the outer `party_net` (unchanged) adds them as before. Read-only: no money, documents or postings change.
DO $mig$
DECLARE src text; n int;
  old_cur text := $x$UNION SELECT d.currency::text FROM public.fin_documents d WHERE d.party_id = _party$x$;
  new_cur text := $x$UNION SELECT d.currency::text FROM public.fin_documents d WHERE d.party_id = _party
      UNION SELECT a.currency::text FROM public.party_adjustments a WHERE a.party_id = _party AND a.cancelled_at IS NULL$x$;
  old_keep text := $x$+ cust_fees_unapproved + sup_fees_unapproved > 0.005)$x$;
  new_keep text := $x$+ cust_fees_unapproved + sup_fees_unapproved > 0.005
                                       OR fin_private.adj_open(_party, 'customer', currency) > 0.005
                                       OR fin_private.adj_open(_party, 'supplier', currency) > 0.005)$x$;
BEGIN
  src := pg_get_functiondef('ops_private.party_net_base(uuid)'::regprocedure);
  n := (length(src) - length(replace(src, old_cur, ''))) / length(old_cur);
  IF n <> 1 THEN RAISE EXCEPTION 'party_net_base: expected 1 currency list, found %', n; END IF;
  src := replace(src, old_cur, new_cur);
  n := (length(src) - length(replace(src, old_keep, ''))) / length(old_keep);
  IF n <> 1 THEN RAISE EXCEPTION 'party_net_base: expected 1 keep filter, found %', n; END IF;
  EXECUTE replace(src, old_keep, new_keep);
END $mig$;
