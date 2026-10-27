-- Payout accounts of a supplier (a hotel's own supplier account, an agency, a transport company):
-- where we transfer money to. As many as needed per supplier; one can be the default.
-- No deletes (deactivate); every change is audited because changed bank details are a fraud risk.
CREATE TABLE public.party_payout_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  kind text NOT NULL CHECK (kind IN ('bank','instapay','wallet','other')),
  label text NOT NULL DEFAULT '' CHECK (length(label) <= 80),
  holder_name text NOT NULL CHECK (length(btrim(holder_name)) BETWEEN 1 AND 200),
  bank_name text NOT NULL DEFAULT '' CHECK (length(bank_name) <= 120),
  branch text NOT NULL DEFAULT '' CHECK (length(branch) <= 120),
  account_number text NOT NULL DEFAULT '' CHECK (length(account_number) <= 60),
  iban text NOT NULL DEFAULT '' CHECK (length(iban) <= 40),
  swift text NOT NULL DEFAULT '' CHECK (length(swift) <= 20),
  wallet_number text NOT NULL DEFAULT '' CHECK (length(wallet_number) <= 40),
  instapay_address text NOT NULL DEFAULT '' CHECK (length(instapay_address) <= 120),
  currency char(3) NOT NULL DEFAULT 'EGP' REFERENCES public.currencies(code),
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT payout_bank_details CHECK (kind <> 'bank' OR (btrim(bank_name) <> '' AND (btrim(account_number) <> '' OR btrim(iban) <> ''))),
  CONSTRAINT payout_wallet_details CHECK (kind <> 'wallet' OR btrim(wallet_number) <> ''),
  CONSTRAINT payout_instapay_details CHECK (kind <> 'instapay' OR btrim(instapay_address) <> '' OR btrim(wallet_number) <> ''),
  CONSTRAINT payout_default_is_active CHECK (NOT is_default OR is_active)
);
CREATE INDEX party_payout_accounts_party_idx ON public.party_payout_accounts(party_id);
CREATE UNIQUE INDEX party_payout_accounts_one_default ON public.party_payout_accounts(party_id, currency) WHERE is_default;

ALTER TABLE public.party_payout_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_payout_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.party_payout_accounts TO authenticated;
GRANT ALL ON public.party_payout_accounts TO service_role;
CREATE POLICY md_read ON public.party_payout_accounts FOR SELECT TO authenticated
  USING (public.access_can('finance.view') OR public.access_can('suppliers.edit') OR public.access_can('hotels.manage') OR public.access_can('supplier_costs.view'));
CREATE POLICY md_insert ON public.party_payout_accounts FOR INSERT TO authenticated
  WITH CHECK ((public.access_can('suppliers.edit') OR public.access_can('hotels.manage'))
              AND EXISTS (SELECT 1 FROM public.parties p WHERE p.id = party_id AND p.is_supplier));
CREATE POLICY md_update ON public.party_payout_accounts FOR UPDATE TO authenticated
  USING (public.access_can('suppliers.edit') OR public.access_can('hotels.manage'))
  WITH CHECK ((public.access_can('suppliers.edit') OR public.access_can('hotels.manage'))
              AND EXISTS (SELECT 1 FROM public.parties p WHERE p.id = party_id AND p.is_supplier));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.party_payout_accounts FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.party_payout_accounts FOR EACH ROW EXECUTE FUNCTION md_private.audit();

-- Making an account the default clears the previous default of the same supplier and currency.
CREATE FUNCTION md_private.payout_single_default() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE public.party_payout_accounts SET is_default = false
     WHERE party_id = NEW.party_id AND currency = NEW.currency AND is_default AND id <> NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payout_single_default BEFORE INSERT OR UPDATE OF is_default, currency ON public.party_payout_accounts
  FOR EACH ROW WHEN (NEW.is_default) EXECUTE FUNCTION md_private.payout_single_default();