-- GM desk «الحسابات» card (owner 2026-12-02, after «مسؤول الخزنة / الحساب»): each pending money check carries the name
-- of its account's responsible employee (`custodian`), so the card says «إنت أو <name>» instead of «إنت أو الحسابات» —
-- on such an account finance can't confirm. Guarded text replace of one expression in ops_private.gm_inbox; read-only.
DO $do$
DECLARE src text := pg_get_functiondef('ops_private.gm_inbox()'::regprocedure);
  a text := $x$'by', pr.full_name, 'at', d.created_at) x$x$;
  b text := $x$'by', pr.full_name, 'at', d.created_at,
          'custodian', (SELECT cp.full_name FROM public.profiles cp WHERE cp.id = ca.custodian_id)) x$x$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'gm_inbox checks text not found'; END IF;
  IF position(a IN substr(src, position(a IN src) + length(a))) > 0 THEN RAISE EXCEPTION 'gm_inbox checks text not unique'; END IF;
  EXECUTE replace(src, a, b);
END $do$;
