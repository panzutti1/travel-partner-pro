-- تعديل الفندق الخارجي: السعر الأقل من الحد الأدنى/التكلفة مابقاش رفض، بيتحفظ ويستنى موافقة المدير العام (زي المتعاقد).
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure);
  d2 := d;
  d2 := replace(d2, $a$BEGIN
  PERFORM ops_private.hb_require();$a$, $a$BEGIN
  PERFORM set_config('vx.below_reason', left(btrim(coalesce(_ln->>'below_reason', '')), 500), true);
  PERFORM set_config('vx.below_hit', '', true);
  PERFORM ops_private.hb_require();$a$);
  d2 := replace(d2, $a$    IF sell - cost < (mg->>'profit')::numeric AND NOT public.access_can('discounts.approve') THEN
      RAISE EXCEPTION 'المكسب (% %) أقل من الحد الأدنى للمكسب (% % — % ج للغرفة في الليلة × % غرفة × % ليلة)؛ المدير العام بس اللي يعدّل بأقل من كده',
        round(sell - cost, 2), e.currency, mg->>'profit', e.currency, mg->>'egp', mg->>'persons', mg->>'nights'
        USING ERRCODE = '23514';
    END IF;$a$, $a$    IF sell - cost < (mg->>'profit')::numeric THEN
      PERFORM ops_private.below_gate(format('المكسب (%s %s) أقل من الحد الأدنى للمكسب (%s %s)',
        round(sell - cost, 2), e.currency, mg->>'profit', e.currency));
    END IF;$a$);
  d2 := replace(d2, $a$  IF sell < cost AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'سعر البيع (%) أقل من التكلفة (%)؛ محتاج موافقة على الخصم', sell, cost USING ERRCODE = '23514';
  END IF;$a$, $a$  IF sell < cost THEN
    PERFORM ops_private.below_gate(format('سعر البيع (%s) أقل من التكلفة (%s)', round(sell, 2), round(cost, 2)));
  END IF;$a$);
  d2 := replace(d2, $a$  rel := ops_private.hb_release_over(_reservation, why);$a$, $a$  IF coalesce(current_setting('vx.below_hit', true), '') <> '' THEN
    INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line)
    VALUES (_reservation, r.group_id, current_setting('vx.below_reason', true), btrim(current_setting('vx.below_hit', true), E'\n'),
            ops_private.price_snapshot(_reservation), '{}'::jsonb);
    PERFORM ops_private.res_event(_reservation, 'price_approval_requested', NULL, NULL, current_setting('vx.below_reason', true),
      jsonb_build_object('issues', btrim(current_setting('vx.below_hit', true), E'\n'), 'via', 'amend'));
    PERFORM set_config('vx.below_hit', '', true);
  END IF;
  PERFORM set_config('vx.below_reason', '', true);
  rel := ops_private.hb_release_over(_reservation, why);$a$);
  IF d2 = d OR position('vx.below_reason' in d2) = 0 OR position('price_approvals' in d2) = 0
     OR position('access_can(''discounts.approve'')' in d2) > 0
     OR position('below_gate(format(''سعر البيع' in d2) = 0 OR position('below_gate(format(''المكسب' in d2) = 0 THEN
    RAISE EXCEPTION 'hb_amend_external patch did not match';
  END IF;
  EXECUTE d2;
END $m$;
