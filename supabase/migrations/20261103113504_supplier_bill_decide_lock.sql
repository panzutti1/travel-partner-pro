-- si_decide: lock the booking directly (res_lock needs reservations.view, which finance doesn't hold).
DO $$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.si_decide(uuid, text, text)'::regprocedure);
  fixed := replace(def, 'PERFORM ops_private.res_lock(il.reservation_id);',
                        'PERFORM 1 FROM public.reservations WHERE id = il.reservation_id FOR UPDATE;');
  IF fixed = def THEN RAISE EXCEPTION 'si_decide: res_lock not found'; END IF;
  EXECUTE fixed;
END $$;
