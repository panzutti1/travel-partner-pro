-- An opening balance in a customer's / supplier's favour («ليه رصيد») is TWO vouchers on the internal NET-<CUR>
-- account (customer: a receipt + its expense pair; supplier: an opening_balance + a supplier payment). «إلغاء الرصيد
-- الافتتاحي» (party_opening_cancel) reverses both, but «عكس المستند» on «سندات القبض والصرف» could reverse ONE of them:
-- R26 «بسمة الشريف» (2026-12-04): EX26-00034 reversed alone → RC26-00023 stayed, 100,900 sat in NET-EGP as money that
-- doesn't exist. Owner 2026-12-06: «لما يعمل الغي رصيد افتتاحي يعمل لوحده سند عكسي».
-- Now: reversing either voucher of an opening reverses the other one by itself and marks the opening cancelled.
-- Data fix (owner: «انا عملت مديونية عليها غلط … مافروض مش عليها»): both openings of «بسمة الشريف» (IND-0031) are
-- cancelled — the 100,900 she was wrongly said to owe (2026-12-01) and the 100,900 entered on 2026-12-04 to offset it,
-- whose receipt RC26-00023 is reversed now. She ends at 0 and NET-EGP back at 0.

CREATE OR REPLACE FUNCTION ops_private.opening_pair_on_reverse()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o public.party_openings; other uuid; od public.fin_documents;
BEGIN
  IF coalesce(current_setting('vx.opening_cancel', true), '') = 'on' THEN RETURN NULL; END IF;
  SELECT * INTO o FROM public.party_openings
   WHERE (document_id = NEW.id OR pair_document_id = NEW.id) AND cancelled_at IS NULL LIMIT 1;
  IF o.id IS NULL THEN RETURN NULL; END IF;
  other := CASE WHEN o.document_id = NEW.id THEN o.pair_document_id ELSE o.document_id END;
  SELECT * INTO od FROM public.fin_documents WHERE id = other;
  PERFORM set_config('vx.opening_cancel', 'on', true);
  IF od.id IS NOT NULL AND od.status = 'posted' THEN
    PERFORM fin_private.reverse(md5('vx-opening-pair:' || od.id)::uuid, od.id, 'إلغاء رصيد افتتاحي — اتعكس ' || NEW.ref);
  END IF;
  UPDATE public.party_openings SET cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = 'اتعكس سند ' || NEW.ref WHERE id = o.id;
  PERFORM set_config('vx.opening_cancel', '', true);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_opening_cancel', 'parties', o.party_id,
          jsonb_build_object('id', o.id, 'kind', o.kind, 'amount', o.amount, 'currency', o.currency, 'via', NEW.ref));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ops_private.opening_pair_on_reverse() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS opening_pair_on_reverse ON public.fin_documents;
CREATE TRIGGER opening_pair_on_reverse AFTER UPDATE OF status ON public.fin_documents
  FOR EACH ROW WHEN (OLD.status = 'posted' AND NEW.status = 'reversed')
  EXECUTE FUNCTION ops_private.opening_pair_on_reverse();

-- «إلغاء الرصيد الافتتاحي» reverses both itself: the trigger stays out of its way
CREATE OR REPLACE FUNCTION ops_private.party_opening_cancel(_id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE why text := btrim(coalesce(_reason, '')); o public.party_openings;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'إلغاء الرصيد الافتتاحي للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  SELECT * INTO o FROM public.party_openings WHERE id = _id;
  IF o.id IS NULL THEN RAISE EXCEPTION 'الرصيد الافتتاحي مش موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(o.party_id, NULL);
  SELECT * INTO o FROM public.party_openings WHERE id = _id FOR UPDATE;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'الرصيد الافتتاحي ده اتلغى قبل كده' USING ERRCODE = '23514'; END IF;
  PERFORM set_config('vx.opening_cancel', 'on', true);
  IF o.kind = 'due' THEN
    PERFORM set_config('vx.opening', 'on', true);
    PERFORM ops_private.party_adjustment_cancel('addition', o.adjustment_id, why);
    PERFORM set_config('vx.opening', '', true);
  ELSIF o.side = 'customer' THEN
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':1')::uuid, o.pair_document_id, 'إلغاء رصيد افتتاحي: ' || why);
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':2')::uuid, o.document_id, 'إلغاء رصيد افتتاحي: ' || why);
  ELSE
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':1')::uuid, o.document_id, 'إلغاء رصيد افتتاحي: ' || why);
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':2')::uuid, o.pair_document_id, 'إلغاء رصيد افتتاحي: ' || why);
  END IF;
  PERFORM set_config('vx.opening_cancel', '', true);
  UPDATE public.party_openings SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = why WHERE id = o.id RETURNING * INTO o;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_opening_cancel', 'parties', o.party_id,
          jsonb_build_object('id', o.id, 'kind', o.kind, 'amount', o.amount, 'currency', o.currency, 'reason', why));
  RETURN to_jsonb(o);
END $function$;

-- data fix: «بسمة الشريف» (IND-0031), as the general manager who entered both (عاطف البيه)
DO $fix$
DECLARE gm uuid := 'e4902204-e23b-4e4e-b899-d18a0564ec87'; due_id uuid := '29dc2369-ace6-4400-b992-27bd721a99a5';
        cred public.party_openings; rc uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.party_openings WHERE id = due_id AND cancelled_at IS NULL) THEN RETURN; END IF;
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM ops_private.party_opening_cancel(due_id, 'مديونية افتتاحية اتسجلت عليها بالغلط');
  SELECT * INTO cred FROM public.party_openings WHERE id = '0a65fa6c-4feb-4866-b11e-34baa36b7e71' AND cancelled_at IS NULL;
  IF cred.id IS NOT NULL THEN
    SELECT id INTO rc FROM public.fin_documents WHERE id = cred.document_id AND status = 'posted';
    IF rc IS NOT NULL THEN
      PERFORM fin_private.reverse(md5('vx-opening-fix:' || rc)::uuid, rc, 'رصيد افتتاحي اتسجل بالغلط لتصحيح مديونية غلط');
    END IF;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $fix$;
