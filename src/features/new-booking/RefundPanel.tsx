// An amendment that leaves the customer with more money than the booking now costs opens a refund
// request for the general manager (owner, 2026-11-22). The booking employee says where it goes — one of
// the customer's saved accounts or a new one — and pledges the account is right: a wrong account is
// on him. The general manager can instead keep the amount as the customer's balance.
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { refundAccountsQuery } from "./api";

export type RefundInput = {
  /** a saved account id, or "" for a new one */
  accountId: string;
  kind: "bank" | "wallet" | "instapay";
  holder: string;
  bank: string;
  number: string;
  save: boolean;
  pledge: boolean;
};
export const emptyRefund: RefundInput = {
  accountId: "",
  kind: "bank",
  holder: "",
  bank: "",
  number: "",
  save: true,
  pledge: false,
};

/** what the server expects in `_p.refund` */
export function refundPayload(r: RefundInput) {
  return r.accountId
    ? { account_id: r.accountId, pledge: r.pledge }
    : {
        kind: r.kind,
        holder: r.holder.trim(),
        bank: r.bank.trim(),
        number: r.number.trim(),
        save: r.save,
        pledge: r.pledge,
      };
}

/** why the refund details are not ready, or null */
export function refundProblem(r: RefundInput): string | null {
  if (!r.accountId) {
    if (!r.holder.trim()) return "اكتب اسم صاحب حساب الرد";
    if (!r.number.trim()) return "اكتب رقم حساب الرد";
    if (r.kind === "bank" && !r.bank.trim()) return "اكتب اسم البنك";
  }
  if (!r.pledge) return "لازم تتعهد بصحة بيانات الحساب";
  return null;
}

const KINDS = { bank: "حساب بنكي", wallet: "محفظة", instapay: "إنستاباي" } as const;

export function RefundPanel({
  customerId,
  amount,
  currency,
  value,
  onChange,
}: {
  customerId: string;
  amount: number | null;
  currency: string;
  value: RefundInput;
  onChange: (v: RefundInput) => void;
}) {
  const accounts = useQuery(refundAccountsQuery(customerId));
  const saved = (accounts.data ?? []).filter((a) => a.currency === currency);
  const set = (p: Partial<RefundInput>) => onChange({ ...value, ...p });
  // preselect the customer's default account once, when he has one
  useEffect(() => {
    const def = saved.find((a) => a.is_default) ?? saved[0];
    if (def && !value.accountId && !value.holder && !value.number) set({ accountId: def.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.data]);

  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
      <p className="flex items-start gap-2 font-medium text-amber-900 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        التعديل ده بيرجّع {amount === null ? "مبلغ" : formatMoney(amount, currency)} للعميل — هيتفتح
        طلب رد للمدير العام (وهو اللي يقرر يحوّله أو يسيبه رصيد للعميل).
      </p>
      <label className="block">
        يتحوّل على
        <NativeSelect value={value.accountId} onChange={(e) => set({ accountId: e.target.value })}>
          {saved.map((a) => (
            <option key={a.id} value={a.id}>
              {a.holder} — {a.bank} {a.number}
            </option>
          ))}
          <option value="">حساب جديد (أكتب تفاصيله)</option>
        </NativeSelect>
      </label>
      {!value.accountId && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label>
            النوع
            <NativeSelect
              value={value.kind}
              onChange={(e) => set({ kind: e.target.value as RefundInput["kind"] })}
            >
              {Object.entries(KINDS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label>
            اسم صاحب الحساب
            <Input value={value.holder} onChange={(e) => set({ holder: e.target.value })} />
          </label>
          {value.kind !== "instapay" && (
            <label>
              {value.kind === "bank" ? "البنك" : "الشركة (اختياري)"}
              <Input value={value.bank} onChange={(e) => set({ bank: e.target.value })} />
            </label>
          )}
          <label>
            {value.kind === "bank"
              ? "رقم الحساب / IBAN"
              : value.kind === "wallet"
                ? "رقم المحفظة"
                : "عنوان إنستاباي"}
            <Input
              dir="ltr"
              value={value.number}
              onChange={(e) => set({ number: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-2 sm:col-span-2">
            <input
              type="checkbox"
              checked={value.save}
              onChange={(e) => set({ save: e.target.checked })}
            />
            احفظ الحساب في ملف العميل
          </label>
        </div>
      )}
      <label className="flex items-start gap-2 font-medium">
        <input
          type="checkbox"
          className="mt-1"
          checked={value.pledge}
          onChange={(e) => set({ pledge: e.target.checked })}
        />
        أتعهد بصحة بيانات الحساب، ولو طلع الحساب غلط أتحمل مسؤوليته.
      </label>
    </div>
  );
}
