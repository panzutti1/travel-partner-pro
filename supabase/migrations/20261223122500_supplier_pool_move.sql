-- «حوّل بين الرصيد والتأمين» on the supplier page (owner 2026-12-23): finance / GM move any amount of our money
-- with a supplier from the «رصيد» pool to the «تأمين» pool or back, with a reason. The money stays with the
-- supplier: no payment document, allocation, cash movement or ledger entry (both pools sit on 2100, like
-- «مديونية على الحساب» / the rest of «اخصم من التأمين»). One log row per move, read by every place that splits
-- the pools. Additive: one new table, two new functions, five functions extended by guarded text replace.
CREATE TABLE public.supplier_pool_moves (
  idempotency_key uuid PRIMARY KEY,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  from_pool text NOT NULL CHECK (from_pool IN ('balance', 'insurance')),
  amount numeric NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 2 AND 500),
  created_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_pool_moves_party ON public.supplier_pool_moves (party_id, currency);
ALTER TABLE public.supplier_pool_moves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_pool_moves FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE
  x record; src text; n int;
BEGIN
  FOR x IN SELECT * FROM (VALUES
    -- the split itself
    ('ops_private.sup_pools_raw(uuid,text)',
     $a$  ins := least(greatest(ins, 0), adv);$a$,
     $b$  ins := ins + coalesce((SELECT sum(CASE m.from_pool WHEN 'balance' THEN m.amount ELSE -m.amount END)
                            FROM public.supplier_pool_moves m WHERE m.party_id = _party AND m.currency = _currency), 0);
  ins := least(greatest(ins, 0), adv);$b$),
    -- «المركز المالي»: the same split at a past date
    ('ops_private.cp_sup_offset_at(date)',
     $a$WHERE b.currency = 'EGP' AND b.pool = 'insurance') x GROUP BY x.party_id)$a$,
     $b$WHERE b.currency = 'EGP' AND b.pool = 'insurance'
            UNION ALL
            SELECT m.party_id, CASE m.from_pool WHEN 'balance' THEN m.amount ELSE -m.amount END
              FROM public.supplier_pool_moves m, te
             WHERE m.currency = 'EGP' AND m.created_at < te.te) x GROUP BY x.party_id)$b$),
    -- a statement line without amounts, like «خصم من التأمين»
    ('fin_private.statement_entries_base(uuid,text,text)',
     $a$    WHERE _side = 'supplier' AND u.party_id = _party AND u.currency = _currency$a$,
     $b$    WHERE _side = 'supplier' AND u.party_id = _party AND u.currency = _currency
  UNION ALL
  SELECT (m.created_at AT TIME ZONE 'Africa/Cairo')::date, 3, m.created_at, 'pool_move', ''::text,
         concat_ws(' — ', to_char(m.amount, 'FM999,999,999,990.00') || ' ' || m.currency
                          || CASE m.from_pool WHEN 'balance' THEN ' من الرصيد للتأمين' ELSE ' من التأمين للرصيد' END,
                   nullif(m.reason, '')),
         0::numeric, 0::numeric, NULL::uuid, NULL::uuid
  FROM public.supplier_pool_moves m
    WHERE _side = 'supplier' AND m.party_id = _party AND m.currency = _currency$b$),
    -- «سجل الرصيد والتأمين»
    ('ops_private.supplier_profile_base(uuid)',
     $a$           FROM public.supplier_insurance_uses u WHERE u.party_id = _party$a$,
     $b$           FROM public.supplier_insurance_uses u WHERE u.party_id = _party
         UNION ALL
         SELECT jsonb_build_object('kind', 'moved', 'pool', m.from_pool, 'at', m.created_at, 'date', (m.created_at AT TIME ZONE 'Africa/Cairo')::date,
                  'ref', '', 'amount', m.amount, 'currency', m.currency, 'note', m.reason,
                  'by', (SELECT full_name FROM public.profiles WHERE id = m.created_by))
           FROM public.supplier_pool_moves m WHERE m.party_id = _party$b$),
    ('ops_private.party_archive_blockers(uuid)',
     $a$'supplier_pool_backs',$a$,
     $b$'supplier_pool_backs', 'supplier_pool_moves',$b$)
  ) v(fn, old_, new_) LOOP
    src := pg_get_functiondef(x.fn::regprocedure);
    n := (length(src) - length(replace(src, x.old_, ''))) / length(x.old_);
    IF n <> 1 THEN RAISE EXCEPTION 'supplier_pool_move: % pattern found % times', x.fn, n; END IF;
    EXECUTE replace(src, x.old_, x.new_);
  END LOOP;
END $mig$;

CREATE FUNCTION ops_private.supplier_pool_move(_key uuid, _party uuid, _currency text, _from text, _amount numeric, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE m public.supplier_pool_moves; b record; a record; avail numeric; cur text := upper(btrim(coalesce(_currency, '')));
        why text := btrim(coalesce(_reason, '')); word text;
BEGIN
  IF _from IS NULL OR _from NOT IN ('insurance', 'balance') THEN RAISE EXCEPTION 'اختار الرصيد ولا التأمين' USING ERRCODE = '22023'; END IF;
  word := CASE _from WHEN 'balance' THEN 'الرصيد' ELSE 'التأمين' END;
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'التحويل بين الرصيد والتأمين للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح العملية مفقود' USING ERRCODE = '22023'; END IF;
  IF length(why) < 2 OR length(why) > 500 THEN RAISE EXCEPTION 'اكتب سبب التحويل' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.check_amount(_amount);
  -- same lock as the automatic offset, so the balance can't be spent and moved at once
  PERFORM pg_advisory_xact_lock(hashtext('vx-sup-offset:' || _party::text || ':' || cur));
  PERFORM fin_private.lock_party(_party, 'supplier');
  SELECT * INTO m FROM public.supplier_pool_moves WHERE idempotency_key = _key;
  IF m.idempotency_key IS NULL THEN
    SELECT CASE _from WHEN 'balance' THEN x.balance ELSE x.insurance END INTO avail FROM ops_private.sup_pools(_party, cur) x;
    IF _amount > coalesce(avail, 0) THEN
      RAISE EXCEPTION '% اللي عند المورد مش مكفي (عنده % %)', word, coalesce(avail, 0), cur USING ERRCODE = '23514';
    END IF;
    SELECT * INTO b FROM ops_private.sup_pools_raw(_party, cur);
    INSERT INTO public.supplier_pool_moves(idempotency_key, party_id, currency, from_pool, amount, reason)
    VALUES (_key, _party, cur, _from, _amount, why) RETURNING * INTO m;
    SELECT * INTO a FROM ops_private.sup_pools_raw(_party, cur);
    IF a.insurance - b.insurance <> (CASE _from WHEN 'balance' THEN _amount ELSE -_amount END)
       OR a.insurance + a.balance <> b.insurance + b.balance THEN
      RAISE EXCEPTION 'أرقام الرصيد والتأمين للمورد ده محتاجة مراجعة قبل التحويل' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'supplier_pool_move', 'parties', _party,
            jsonb_build_object('from', _from, 'amount', _amount, 'currency', cur, 'reason', why,
                               'before', to_jsonb(b), 'after', to_jsonb(a)));
    RETURN jsonb_build_object('amount', m.amount, 'from', m.from_pool, 'replayed', false);
  END IF;
  RETURN jsonb_build_object('amount', m.amount, 'from', m.from_pool, 'replayed', true);
END $function$;

CREATE FUNCTION public.supplier_pool_move(_key uuid, _party uuid, _currency text, _from text, _amount numeric, _reason text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$ SELECT ops_private.supplier_pool_move(_key, _party, _currency, _from, _amount, _reason) $function$;

REVOKE ALL ON FUNCTION ops_private.supplier_pool_move(uuid, uuid, text, text, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.supplier_pool_move(uuid, uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_pool_move(uuid, uuid, text, text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_pool_move(uuid, uuid, text, text, numeric, text) TO authenticated;
