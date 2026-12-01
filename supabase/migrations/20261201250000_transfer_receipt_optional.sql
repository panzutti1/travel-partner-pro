-- «ارفع إيصال التحويل … اختياري مش إجباري» (owner 2026-12-01): paying an approved transfer request from a bank
-- account no longer needs the receipt picture; the transfer number stays required. Only the one refusal goes —
-- a picture that is uploaded is still checked to belong to the request. Guarded: the line must be there once.
DO $mig$
DECLARE
  def text := pg_get_functiondef(
    'ops_private.tr_execute_fx(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric)'::regprocedure);
  pat constant text := 'IF path = '''' THEN RAISE EXCEPTION ''ارفع صورة إيصال التحويل'' USING ERRCODE = ''23514''; END IF;';
  n int := (length(def) - length(replace(def, pat, ''))) / length(pat);
BEGIN
  IF n <> 1 THEN RAISE EXCEPTION 'tr_execute_fx changed — expected the receipt check once, found %', n; END IF;
  EXECUTE replace(def, pat, 'NULL; -- the receipt picture is optional (owner 2026-12-01)');
END $mig$;
