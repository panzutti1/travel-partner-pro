-- «ميعاده عدّى ولسه ما اتسجلش إنه اتنفذ» + notices (migration 20261129220000): rollback-only.
-- K1 the daily job (no signed-in user) sends each overdue booking's notice once: a second run sends nothing
-- K2 a decision past its review date rings its employee once
-- K3 the GM's board lists the alert with keys; a decision with an employee rings him at once
DO $t$
DECLARE gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
                     WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1);
  emp uuid; n1 int; n2 int; c0 int; c1 int; b jsonb;
BEGIN
  emp := (SELECT p.id FROM public.profiles p WHERE p.is_active AND NOT coalesce(p.is_demo, false) AND p.id <> gm LIMIT 1);
  PERFORM set_config('request.jwt.claims', '', true);
  SELECT count(*) INTO c0 FROM public.inbox_items;
  n1 := strat_private.notify_due();
  n2 := strat_private.notify_due();
  SELECT count(*) INTO c1 FROM public.inbox_items;
  IF n2 <> 0 OR c1 - c0 > n1 THEN RAISE EXCEPTION 'K1 % % %', n1, n2, c1 - c0; END IF;

  INSERT INTO public.strat_decisions (alert_kind, subject_key, subject_label, decision, assignee, review_on, created_by)
  VALUES ('general', '', 'متابعة', 'قرار قديم', emp, (now() AT TIME ZONE 'Africa/Cairo')::date - 2, gm);
  n1 := strat_private.notify_due(); n2 := strat_private.notify_due();
  IF n1 <> 1 OR n2 <> 0 THEN RAISE EXCEPTION 'K2 % %', n1, n2; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  b := public.strategy_alert_board(NULL);
  IF jsonb_typeof(b->'not_executed') <> 'array'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(b->'not_executed') x WHERE coalesce(x->>'key', '') = '') THEN
    RAISE EXCEPTION 'K3 board';
  END IF;
  SELECT count(*) INTO c0 FROM public.inbox_items WHERE user_id = emp;
  PERFORM public.strategy_decision_save('general', '', 'متابعة', NULL, 'كلّم العميل', emp, (now() AT TIME ZONE 'Africa/Cairo')::date + 3);
  SELECT count(*) INTO c1 FROM public.inbox_items WHERE user_id = emp;
  IF c1 <> c0 + 1 THEN RAISE EXCEPTION 'K3 notice % %', c0, c1; END IF;
  RAISE EXCEPTION 'R:K1-K3 ok | not_executed %', jsonb_array_length(b->'not_executed');
END $t$;
