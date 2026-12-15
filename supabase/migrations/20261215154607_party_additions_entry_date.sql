-- «إضافة» on a customer / supplier was saved without entry_date (only openings set it). Statements fall back to the
-- creation day, but the financial position report filters `entry_date <= today`, so it never saw additions
-- (first one: MOHAMMAD YASIN 0.01 on 2026-12-15 kept showing as 0.01 credit). Owner 2026-12-15: fix it and make
-- sure it can't happen again → additions take their ledger entry's date, old rows get it too, and the column is
-- NOT NULL so a missing date fails loudly instead of hiding money from reports.

-- the guard trigger forbids any edit of an adjustment; filling a missing date is the only change here
ALTER TABLE public.party_adjustments DISABLE TRIGGER party_adjustments_guard;

UPDATE public.party_adjustments a
   SET entry_date = e.entry_date
  FROM public.ledger_entries e
 WHERE a.entry_date IS NULL AND e.id = a.entry_id;

UPDATE public.party_adjustments
   SET entry_date = (created_at AT TIME ZONE 'Africa/Cairo')::date
 WHERE entry_date IS NULL;

ALTER TABLE public.party_adjustments ENABLE TRIGGER party_adjustments_guard;

ALTER TABLE public.party_adjustments ALTER COLUMN entry_date SET NOT NULL;

CREATE OR REPLACE FUNCTION ops_private.party_addition_add(_key uuid, _party uuid, _side text, _currency text, _amount numeric, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE p public.parties; ex public.party_adjustments; cur text := upper(btrim(coalesce(_currency, '')));
        why text := btrim(coalesce(_reason, '')); amt numeric := round(coalesce(_amount, 0), 2); eid uuid; lines jsonb;
        d date := ops_private.ledger_today();
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الإضافة على حساب العميل أو المورد للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.party_adjustments WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN RETURN to_jsonb(ex) || jsonb_build_object('duplicate', true); END IF;
  IF _side NOT IN ('customer', 'supplier') THEN RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023'; END IF;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الإضافة' USING ERRCODE = '23514'; END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب مبلغ الإضافة' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN RAISE EXCEPTION 'العملة غير صالحة' USING ERRCODE = '22023'; END IF;
  p := fin_private.lock_party(_party, NULL);
  IF _side = 'customer' THEN
    lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('customers'), amt, cur, p.id, NULL, NULL, 'إضافة: ' || why),
                               ops_private.ledger_line(ops_private.ledger_key('adj_income'), -amt, cur, p.id, NULL, NULL, 'إضافة على ' || p.name));
  ELSE
    lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('adj_expense'), amt, cur, p.id, NULL, NULL, 'إضافة لـ ' || p.name),
                               ops_private.ledger_line(ops_private.ledger_key('suppliers'), -amt, cur, p.id, NULL, NULL, 'إضافة: ' || why));
  END IF;
  eid := ops_private.ledger_insert(d, 'manual', NULL, NULL, NULL,
           CASE _side WHEN 'customer' THEN 'إضافة على حساب العميل ' ELSE 'إضافة على حساب المورد ' END || p.name || ' — ' || why,
           lines, md5('vx-adj:' || _key)::uuid);
  INSERT INTO public.party_adjustments(idempotency_key, party_id, side, currency, amount, reason, entry_id, entry_date)
  VALUES (_key, p.id, _side, cur, amt, why, eid, d) RETURNING * INTO ex;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_addition', 'parties', p.id, jsonb_build_object('side', _side, 'amount', amt, 'currency', cur, 'reason', why, 'entry', eid));
  RETURN to_jsonb(ex) || jsonb_build_object('duplicate', false);
END $function$;

-- the report keeps a 60 s cache: drop it so the fix shows at once
DELETE FROM ops_private.cp_cache;
