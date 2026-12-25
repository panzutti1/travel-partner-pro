-- Hotel amendments always release surplus payments to the parties' accounts.
-- Keep the existing RPC signatures and result fields for older clients.
DO $migration$
DECLARE
  target regprocedure;
  original text;
  updated text;
  payload text;
  guard text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure,
    'ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure
  ] LOOP
    original := pg_get_functiondef(target);
    payload := CASE WHEN target = 'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure
                    THEN '_p' ELSE '_ln' END;
    guard := format($block$  IF coalesce((rel->>'back_to_customer')::numeric, 0) > 0.005
     AND coalesce(current_setting('vx.skip_refund', true), '') <> 'on'
     AND NOT (
       b.stage = 'checked_in'
       AND co - ci < (before->>'check_out')::date - (before->>'check_in')::date
       AND %s->'refund' IS NULL
     ) THEN
    rf := ops_private.hb_amend_refund(_reservation, (rel->>'back_to_customer')::numeric, rel->>'currency', %s->'refund', why);
  END IF;$block$, payload, payload);
    updated := replace(original, guard, '');
    IF updated = original OR position('hb_amend_refund(' IN updated) > 0
       OR position('hb_release_over(_reservation, why)' IN updated) = 0 THEN
      RAISE EXCEPTION 'Unexpected hotel amendment settlement in %', target;
    END IF;
    EXECUTE updated;
  END LOOP;

  -- The early-exit request records the estimated credit, with no payout details.
  target := 'ops_private.hb_early_exit_request(uuid,uuid,integer,date,numeric,numeric,text,jsonb)'::regprocedure;
  original := pg_get_functiondef(target);
  updated := replace(original, $block$  IF back > 0 THEN
    IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN RAISE EXCEPTION 'اختار حساب رد العميل' USING ERRCODE = '23514'; END IF;
    IF coalesce(_refund->>'pledge', '') <> 'true' THEN RAISE EXCEPTION 'لازم تتعهد بصحة بيانات حساب العميل' USING ERRCODE = '23514'; END IF;
  END IF;$block$, '');
  updated := replace(updated, 'CASE WHEN back > 0 THEN _refund END', 'NULL');
  IF updated = original OR position('اختار حساب رد العميل' IN updated) > 0
     OR position('THEN _refund' IN updated) > 0 THEN
    RAISE EXCEPTION 'Unexpected early exit request in %', target;
  END IF;
  EXECUTE updated;

  -- Apply the same two-sided allocation and withholding logic after approval.
  FOREACH target IN ARRAY ARRAY[
    'ops_private.hb_early_exit_decide(uuid,boolean,numeric,numeric,text)'::regprocedure,
    'ops_private.hb_early_exit_decide_stay(uuid,boolean,numeric,numeric,text)'::regprocedure
  ] LOOP
    original := pg_get_functiondef(target);
    updated := replace(original, 'm record; back numeric; ref jsonb;', 'rel jsonb;');
    updated := replace(updated, $block$ PERFORM ops_private.wht_cancel_booking(q.reservation_id, 'خروج مبكر — الخصم اتعدّل على السعر الجديد');$block$, '');
    updated := replace(updated, $block$  SELECT * INTO m FROM ops_private.hb_money(q.reservation_id);
  back := greatest(round(coalesce(m.paid, 0) - coalesce(m.due, 0), 2), 0);
  IF back > 0.005 THEN
    IF q.refund IS NULL THEN
      RAISE EXCEPTION 'المبلغ الراجع للعميل (%) زاد بعد تعديلك؛ ارفض الطلب عشان الموظف يبعته بحساب الرد', back USING ERRCODE = '23514';
    END IF;
    ref := ops_private.hb_amend_refund(q.reservation_id, back, q.currency, q.refund, why);
  END IF;
  PERFORM ops_private.wht_rehold(q.reservation_id, 'خروج مبكر — الخصم اتعدّل على السعر الجديد'); $block$,
      E'  rel := ops_private.hb_release_over(q.reservation_id, why);\n  ');
    updated := replace(updated, $block$refund_amount = coalesce((ref->>'amount')::numeric, 0), refund_ref = ref->>'ref'$block$,
      $block$refund_amount = (rel->>'back_to_customer')::numeric, refund_ref = NULL$block$);
    updated := replace(updated, $block$'refund', ref)$block$,
      $block$'refund', NULL, 'back_to_customer', rel->'back_to_customer', 'due_from_supplier', rel->'due_from_supplier')$block$);
    IF updated = original OR position('hb_amend_refund(' IN updated) > 0
       OR position('wht_cancel_booking(' IN updated) > 0 OR position('wht_rehold(' IN updated) > 0
       OR position('hb_release_over(q.reservation_id, why)' IN updated) = 0
       OR position('refund_ref = NULL' IN updated) = 0 OR position('''refund'', ref)' IN updated) > 0 THEN
      RAISE EXCEPTION 'Unexpected early exit decision in %', target;
    END IF;
    EXECUTE updated;
  END LOOP;
END $migration$;
