-- Auto-approval when the requester IS the approver (owner 2026-12-19: «المدير العام بيطلب وبعدين يروح يوافق
-- لنفسه … مش عايز الخطوة دي … من غير حد أعلى»).
-- A request made by someone who already holds the approving permission is approved in the same transaction,
-- through the EXISTING decide function (so every check of that function still runs), with a note that says so.
-- Employees without the permission are untouched: their requests keep waiting for the general manager.
-- Covers: transfer requests (transfer_requests.approve), price approvals = below-minimum sales, discounts and held
-- amendments (discounts.approve), check-in exceptions (transfer_requests.approve).
-- NOT covered on purpose: cancellation settlements (the GM chooses the fees, the way and the refund account).
-- Additions only. Runs at COMMIT (deferred) on the final row. Any failure is a WARNING and the request simply
-- stays pending for the general manager as before.

CREATE OR REPLACE FUNCTION ops_private.self_approve_trg()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE uid uuid := auth.uid(); j jsonb := to_jsonb(NEW); cur text;
        note text := 'اعتماد تلقائي — الطالب نفسه صاحب صلاحية الموافقة';
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  IF (j->>'requested_by')::uuid IS DISTINCT FROM uid THEN RETURN NULL; END IF;
  BEGIN
    IF TG_TABLE_NAME = 'transfer_requests' THEN
      IF NOT public.access_can('transfer_requests.approve') THEN RETURN NULL; END IF;
      SELECT status INTO cur FROM public.transfer_requests WHERE id = NEW.id;
      IF cur = 'pending' THEN PERFORM ops_private.tr_decide(NEW.id, true, NULL, note); END IF;
    ELSIF TG_TABLE_NAME = 'price_approvals' THEN
      IF NOT public.access_can('discounts.approve') THEN RETURN NULL; END IF;
      SELECT status INTO cur FROM public.price_approvals WHERE id = NEW.id;
      IF cur = 'pending' THEN PERFORM ops_private.price_approval_decide(NEW.id, true, note); END IF;
    ELSIF TG_TABLE_NAME = 'checkin_exception_requests' THEN
      IF NOT public.access_can('transfer_requests.approve') THEN RETURN NULL; END IF;
      SELECT status INTO cur FROM public.checkin_exception_requests WHERE id = NEW.id;
      IF cur = 'pending' THEN PERFORM ops_private.checkin_exception_decide(NEW.id, true, note); END IF;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'self approval skipped (% %): %', TG_TABLE_NAME, NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION ops_private.self_approve_trg() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER self_approve_transfer AFTER INSERT ON public.transfer_requests
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION ops_private.self_approve_trg();

CREATE CONSTRAINT TRIGGER self_approve_price AFTER INSERT ON public.price_approvals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION ops_private.self_approve_trg();

CREATE CONSTRAINT TRIGGER self_approve_checkin AFTER INSERT ON public.checkin_exception_requests
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION ops_private.self_approve_trg();
