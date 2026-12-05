-- Cancelling with a customer fee failed on a booking paid in more than one payment (R26-00008, owner 2026-12-05:
-- «المبلغ أكبر من المتبقي على الحجز … (0 EGP)»). `hb_cancel_settle` (and `hb_release_over`, after a lower price)
-- walk the booking's allocations, keep the first ones up to the fee / new price, release the rest, and give the
-- part kept of the allocation that crosses the line back to the booking. That part was allocated INSIDE the loop,
-- while the later payments were still on the booking, so `fin_private.alloc` saw nothing left on it and refused.
-- Now the kept part is allocated right after the loop, once every later payment is released. Nothing else changes
-- (same amounts kept and given back, same order, same reasons). Guarded text replace.
DO $mig$
DECLARE
  f text;
  src text;
  pat constant text :=
    'IF keep > 0 THEN\s+SELECT \* INTO d FROM public\.fin_documents WHERE id = al\.document_id;\s+'
    'PERFORM fin_private\.alloc\(d, _reservation, keep, (''[^'']*'')\);\s+keep := 0;\s+END IF;\s+END LOOP;';
  rep constant text :=
    'IF keep > 0 THEN pdoc := al.document_id; pamt := keep; keep := 0; END IF;
    END LOOP;
    -- after every later payment is released (fix 2026-12-05, R26-00008)
    IF pdoc IS NOT NULL THEN
      SELECT * INTO d FROM public.fin_documents WHERE id = pdoc;
      PERFORM fin_private.alloc(d, _reservation, pamt, \1);
      pdoc := NULL;
    END IF;';
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.hb_cancel_settle(uuid,text,numeric,numeric)',
                           'ops_private.hb_release_over(uuid,text)'] LOOP
    src := pg_get_functiondef(f::regprocedure);
    IF position('pdoc' IN src) > 0 THEN
      RAISE EXCEPTION '% already has the fix', f;
    END IF;
    IF (SELECT count(*) FROM regexp_matches(src, pat, 'g')) <> 2 THEN
      RAISE EXCEPTION '% does not look as expected', f;
    END IF;
    src := regexp_replace(src, pat, rep, 'g');
    src := regexp_replace(src, 'd public\.fin_documents;', 'd public.fin_documents; pdoc uuid; pamt numeric;');
    IF (SELECT count(*) FROM regexp_matches(src, 'pdoc IS NOT NULL', 'g')) <> 2
       OR position('pdoc uuid; pamt numeric;' IN src) = 0 THEN
      RAISE EXCEPTION '% replace failed', f;
    END IF;
    EXECUTE src;
  END LOOP;
END $mig$;
