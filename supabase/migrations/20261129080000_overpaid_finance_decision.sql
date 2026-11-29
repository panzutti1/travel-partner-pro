-- Money a customer gets back because a paid booking went DOWN (rooms removed, price lowered, hotel changed)
-- waits for finance (owner 2026-11-29: «تروح للحسابات والحسابات هي تقرر تروح رصيد ولا تتحول له فلوس»).
-- Until finance decides it is held: in his balance figures but not spendable / withdrawable.
CREATE TABLE IF NOT EXISTS public.booking_overpaid (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'balance', 'refund')),
  refund_amount numeric,
  request_id uuid,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  decided_at timestamptz,
  decided_by uuid
);
CREATE INDEX IF NOT EXISTS booking_overpaid_pending ON public.booking_overpaid (party_id, currency) WHERE status = 'pending';
ALTER TABLE public.booking_overpaid ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_overpaid FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.booking_overpaid_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $f$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'لا يُحذف' USING ERRCODE = '42501'; END IF;
  -- once decided, only the refund request id may be filled in (same transaction as the decision)
  IF OLD.status <> 'pending' AND NOT (OLD.request_id IS NULL AND NEW.request_id IS NOT NULL AND NEW.status = OLD.status
                                      AND NEW.amount = OLD.amount AND NEW.refund_amount IS NOT DISTINCT FROM OLD.refund_amount) THEN
    RAISE EXCEPTION 'القرار ده اتاخد قبل كده' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER booking_overpaid_guard BEFORE UPDATE OR DELETE ON public.booking_overpaid
  FOR EACH ROW EXECUTE FUNCTION ops_private.booking_overpaid_guard();

CREATE OR REPLACE FUNCTION ops_private.overpaid_held(_party uuid, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT coalesce(sum(amount), 0) FROM public.booking_overpaid
   WHERE party_id = _party AND currency = _currency AND status = 'pending'
$f$;
REVOKE ALL ON FUNCTION ops_private.overpaid_held(uuid, text) FROM PUBLIC, anon, authenticated;

-- spendable / withdrawable balance leaves held money out
DO $$
DECLARE src text := pg_get_functiondef('fin_private.confirmed_credit(uuid,text)'::regprocedure);
        a text := $a$  SELECT x.raw - least(fin_private.adj_total(_party, 'customer', _currency), greatest(x.raw, 0))
    FROM (SELECT fin_private.confirmed_credit_raw(_party, _currency) raw) x$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'confirmed_credit anchor'; END IF;
  src := replace(src, a, $b$  SELECT y.c - least(ops_private.overpaid_held(_party, _currency), greatest(y.c, 0))
    FROM (SELECT x.raw - least(fin_private.adj_total(_party, 'customer', _currency), greatest(x.raw, 0)) AS c
            FROM (SELECT fin_private.confirmed_credit_raw(_party, _currency) raw) x) y$b$);
  EXECUTE src;
END $$;

-- every release back to the customer from a live (not cancelled) booking waits for finance
DO $$
DECLARE src text := pg_get_functiondef('ops_private.hb_release_over(uuid,text)'::regprocedure);
        a text := $a$  PERFORM set_config('vx.sys_alloc', '', true);
  RETURN jsonb_build_object('back_to_customer', back_c,$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'hb_release_over anchor'; END IF;
  src := replace(src, a, $b$  IF back_c > 0.005 AND EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = _reservation AND r.status <> 'cancelled') THEN
    INSERT INTO public.booking_overpaid(reservation_id, party_id, currency, amount, reason)
    SELECT r.id, r.customer_party_id, cur, round(back_c, 2), left(coalesce(_why, ''), 500)
      FROM public.reservations r WHERE r.id = _reservation;
    PERFORM ops_private.res_event(_reservation, 'overpaid_waiting', NULL, NULL, coalesce(_why, ''),
      jsonb_build_object('amount', round(back_c, 2), 'currency', cur));
  END IF;
  PERFORM set_config('vx.sys_alloc', '', true);
  RETURN jsonb_build_object('back_to_customer', back_c,$b$);
  EXECUTE src;
END $$;

CREATE OR REPLACE FUNCTION ops_private.overpaid_can()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$ SELECT public.access_can('receipts.create') OR public.access_can('transfer_requests.approve') OR public.access_can('finance.view') $f$;
REVOKE ALL ON FUNCTION ops_private.overpaid_can() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.overpaid_list(_status text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
BEGIN
  IF NOT ops_private.overpaid_can() THEN RAISE EXCEPTION 'للحسابات أو المدير العام' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', o.id, 'reservation_id', o.reservation_id, 'ref', r.ref, 'customer_id', o.party_id, 'customer', p.name,
             'currency', o.currency, 'amount', o.amount, 'reason', o.reason, 'status', o.status,
             'refund_amount', o.refund_amount, 'request_ref', (SELECT t.ref FROM public.transfer_requests t WHERE t.id = o.request_id),
             'note', o.note, 'at', o.created_at, 'by', (SELECT full_name FROM public.profiles WHERE id = o.created_by),
             'decided_at', o.decided_at, 'decided_by', (SELECT full_name FROM public.profiles WHERE id = o.decided_by),
             'open_withdrawal', (SELECT t.ref FROM public.transfer_requests t WHERE t.party_id = o.party_id
                                   AND t.purpose = 'customer_withdrawal' AND t.status IN ('pending', 'approved') LIMIT 1))
           ORDER BY o.created_at DESC)
      FROM public.booking_overpaid o
      JOIN public.reservations r ON r.id = o.reservation_id
      JOIN public.parties p ON p.id = o.party_id
     WHERE (coalesce(_status, 'pending') = 'pending' AND o.status = 'pending')
        OR (_status = 'done' AND o.status <> 'pending' AND o.decided_at > now() - interval '90 days')), '[]'::jsonb);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.overpaid_decide(_id uuid, _way text, _refund jsonb, _note text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE o public.booking_overpaid; r public.reservations; f jsonb := coalesce(_refund, '{}'); amt numeric; src text;
        pname text; pbank text; pacc text; pa public.party_payout_accounts; req jsonb; v_note text := left(btrim(coalesce(_note, '')), 500);
BEGIN
  IF NOT (public.access_can('receipts.create') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'قرار فلوس العميل للحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.booking_overpaid WHERE id = _id;
  IF o.id IS NULL THEN RAISE EXCEPTION 'مش موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(o.party_id, NULL);
  SELECT * INTO o FROM public.booking_overpaid WHERE id = _id FOR UPDATE;
  IF o.status <> 'pending' THEN RAISE EXCEPTION 'القرار ده اتاخد قبل كده' USING ERRCODE = '23514'; END IF;
  IF coalesce(_way, '') NOT IN ('balance', 'refund') THEN RAISE EXCEPTION 'اختار الفلوس دي هتعمل إيه' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = o.reservation_id;
  IF _way = 'refund' THEN
    amt := round(coalesce(nullif(f->>'amount', '')::numeric, o.amount), 2);
    IF amt <= 0 OR amt > o.amount THEN
      RAISE EXCEPTION 'المبلغ اللي يرجع لازم يكون بين 1 و %', o.amount USING ERRCODE = '23514';
    END IF;
  END IF;
  UPDATE public.booking_overpaid SET status = _way, refund_amount = amt, note = v_note,
         decided_at = now(), decided_by = auth.uid() WHERE id = _id;
  IF _way = 'refund' THEN
    src := CASE WHEN f->>'source_kind' = 'cashbox' THEN 'cashbox' ELSE 'bank' END;
    pname := btrim(coalesce(f->>'payee_name', '')); pbank := btrim(coalesce(f->>'payee_bank', ''));
    pacc := btrim(coalesce(f->>'payee_account', ''));
    IF src = 'bank' AND pacc = '' THEN
      pa := ops_private.tr_payout_for(o.party_id, o.currency);
      IF pa.id IS NOT NULL THEN
        pname := pa.holder_name; pbank := ops_private.tr_payout_bank(pa); pacc := ops_private.tr_payout_number(pa);
      END IF;
    END IF;
    req := ops_private.tr_create('customer_withdrawal', '', '', o.party_id, NULL, o.currency, amt,
             'رد فرق تعديل الحجز ' || r.ref || CASE WHEN v_note <> '' THEN ' — ' || v_note ELSE '' END,
             src, nullif(f->>'source_account', '')::uuid, pname, pbank, pacc);
    UPDATE public.booking_overpaid SET request_id = nullif(req->>'id', '')::uuid WHERE id = _id;
  END IF;
  PERFORM ops_private.res_event(o.reservation_id, 'overpaid_decided', NULL, NULL, v_note,
    jsonb_build_object('way', _way, 'amount', o.amount, 'refund', amt, 'request', req->>'ref'));
  RETURN jsonb_build_object('id', _id, 'way', _way, 'refund_amount', amt, 'request_ref', req->>'ref');
END $f$;
REVOKE ALL ON FUNCTION ops_private.overpaid_list(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.overpaid_decide(uuid, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.overpaid_list(text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.overpaid_decide(uuid, text, jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_overpaid_list(_status text DEFAULT 'pending')
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.overpaid_list(_status) $f$;
CREATE OR REPLACE FUNCTION public.booking_overpaid_decide(_id uuid, _way text, _refund jsonb DEFAULT '{}'::jsonb, _note text DEFAULT '')
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.overpaid_decide(_id, _way, _refund, _note) $f$;
REVOKE ALL ON FUNCTION public.booking_overpaid_list(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_overpaid_decide(uuid, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_overpaid_list(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.booking_overpaid_decide(uuid, text, jsonb, text) TO authenticated;

-- the customer's page shows what waits for finance
DO $$
DECLARE src text := pg_get_functiondef('ops_private.customer_profile(uuid)'::regprocedure);
        a text := $a$                                 'at_supplier', ops_private.cust_at_supplier(_party, c),$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'customer_profile anchor'; END IF;
  src := replace(src, a, a || $b$
                                 'held_for_finance', ops_private.overpaid_held(_party, c),$b$);
  EXECUTE src;
END $$;
