
CREATE OR REPLACE FUNCTION ops_private.chat_on_leave() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE who text; boss uuid[];
BEGIN
  SELECT full_name INTO who FROM public.profiles WHERE id = NEW.user_id;
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    boss := ARRAY(SELECT e.manager_id FROM public.hr_employees e WHERE e.user_id = NEW.user_id AND e.manager_id IS NOT NULL
                  UNION SELECT a.user_id FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code = a.role_code WHERE g.permission = 'hr.manage');
    PERFORM ops_private.notify(boss, NEW.user_id, 'leave_request', 'طلب إجازة من ' || coalesce(who, ''),
      NEW.from_date || ' ← ' || NEW.to_date || ' (' || NEW.days || ' يوم)', '/hr', NULL);
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') THEN
    -- the employee always gets the decision, even when they decided it themselves
    PERFORM ops_private.notify(ARRAY[NEW.user_id], NULL, 'leave_decision',
      CASE NEW.status WHEN 'approved' THEN 'اتوافق على إجازتك' ELSE 'إجازتك اترفضت' END,
      NEW.from_date || ' ← ' || NEW.to_date || coalesce(' — ' || nullif(NEW.decision_note, ''), ''), '/hr', NULL);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.chat_on_leave() FROM PUBLIC, anon, authenticated;
