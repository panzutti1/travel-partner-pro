// «حساب تمويل الشريك» (owner 2026-12-19): reads and the two GM actions. Paying him back is the existing
// «تحويل بين الحسابات» (`accountTransfer` in features/finance/api.ts) from a company account into his account.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dbErrorMessage } from "@/features/master-data/model";
import { readPartnerLoans, type PartnerLoan } from "./model";

export const partnerLoansQuery = queryOptions({
  queryKey: ["fin", "partner-loans"] as const,
  queryFn: async (): Promise<PartnerLoan[]> => {
    const r = await supabase.rpc("partner_loans");
    if (r.error) throw new Error(dbErrorMessage(r.error, "تعذر تحميل حسابات تمويل الشركاء."));
    return readPartnerLoans(r.data);
  },
});

export async function createPartnerLoanAccount(name: string, code?: string): Promise<string> {
  const r = await supabase.rpc("partner_loan_account_create", {
    _name: name,
    ...(code ? { _code: code } : {}),
  });
  if (r.error) throw new Error(dbErrorMessage(r.error, "تعذر إنشاء حساب تمويل الشريك."));
  return r.data;
}

export async function partnerLoanOpening(v: {
  key: string;
  account: string;
  amount: number;
  date: string;
  notes: string;
}): Promise<void> {
  const r = await supabase.rpc("partner_loan_opening", {
    _key: v.key,
    _account: v.account,
    _amount: v.amount,
    _date: v.date,
    ...(v.notes ? { _notes: v.notes } : {}),
  });
  if (r.error) throw new Error(dbErrorMessage(r.error, "تعذر حفظ الدين الافتتاحي."));
}
