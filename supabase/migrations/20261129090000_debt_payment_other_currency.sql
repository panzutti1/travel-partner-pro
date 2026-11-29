-- «سداد مديونية» in another currency (owner 2026-11-29: «يسدّ بسعر النهارده»): once finance confirms it, what
-- is left after the same-currency dues pays the customer's dues in other currencies, oldest first, converted at
-- today's rate (ops_private.fx_cover: receipt in the booking currency + internal exchange + the source taken
-- from his balance). With no rate today it stays his balance, as before.
CREATE OR REPLACE FUNCTION ops_private.deposit_pay_debts(_doc uuid)
 RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE d public.fin_documents; pp public.customer_payment_purpose; o record; left_ numeric; got numeric; used numeric := 0;
        c text; cross_ numeric; rf numeric; rt numeric; res jsonb; need numeric;
BEGIN
  SELECT * INTO pp FROM public.customer_payment_purpose WHERE document_id = _doc FOR UPDATE;
  IF pp.document_id IS NULL OR pp.purpose <> 'debt' OR pp.applied_at IS NOT NULL THEN RETURN 0; END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.status <> 'posted' THEN RETURN 0; END IF;
  left_ := least(d.amount, fin_private.confirmed_credit(d.party_id, d.currency));
  PERFORM set_config('vx.sys_alloc', 'on', true);
  FOR o IN SELECT * FROM ops_private.customer_open_dues(d.party_id, d.currency) LOOP
    EXIT WHEN left_ <= 0.005;
    got := ops_private.pay_use_balance(o.reservation_id, least(left_, o.owed));
    IF got > 0 THEN
      used := used + got;
      left_ := left_ - got;
      INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'balance_used', 'سداد مديونية — ' || d.ref,
              jsonb_build_object('amount', got, 'currency', d.currency, 'document', d.ref), auth.uid());
    END IF;
  END LOOP;
  -- the rest pays dues in his other currencies at today's rate
  IF left_ > 0.005 THEN
    rf := ops_private.fx_today_rate(d.currency);
    FOR c IN SELECT DISTINCT t.currency::text FROM public.reservation_line_totals t
               JOIN public.reservations r ON r.id = t.reservation_id
              WHERE r.customer_party_id = d.party_id AND t.currency::text <> d.currency::text LOOP
      EXIT WHEN left_ <= 0.005;
      rt := ops_private.fx_today_rate(c);
      CONTINUE WHEN rf IS NULL OR rt IS NULL;
      cross_ := rf / rt;
      FOR o IN SELECT * FROM ops_private.customer_open_dues(d.party_id, c) LOOP
        EXIT WHEN left_ <= 0.005;
        CONTINUE WHEN o.reservation_id IS NULL;
        need := round(least(o.owed, left_ * cross_), 2);
        CONTINUE WHEN need <= 0.005;
        BEGIN
          res := ops_private.fx_cover(o.reservation_id, d.currency, need, true, 'سداد مديونية — ' || d.ref);
        EXCEPTION WHEN others THEN res := NULL;
        END;
        IF coalesce((res->>'converted')::numeric, 0) > 0 THEN
          used := used + (res->>'from_amount')::numeric;
          left_ := left_ - (res->>'from_amount')::numeric;
        END IF;
      END LOOP;
    END LOOP;
  END IF;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.customer_payment_purpose SET applied_at = now(), applied_amount = round(used, 2) WHERE document_id = _doc;
  RETURN used;
END $function$;
