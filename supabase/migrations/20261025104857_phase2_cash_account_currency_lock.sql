-- A cash account's currency is fixed once created: Phase 4 movements are recorded in it.
CREATE FUNCTION md_private.cash_account_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'عملة الخزينة أو الحساب لا تتغير بعد الإنشاء؛ أنشئ حسابًا جديدًا بالعملة المطلوبة' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.cash_account_rules() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER md_cash_account_rules BEFORE UPDATE ON public.cash_accounts FOR EACH ROW EXECUTE FUNCTION md_private.cash_account_rules();
