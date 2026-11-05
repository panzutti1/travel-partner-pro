// Money that leaves (or enters) an account in another currency than the document: finance types what the bank
// actually moved; the day's rate is shown as a guide and the server refuses more than 15% away from it.
import { useQuery } from "@tanstack/react-query";
import { TextField } from "@/components/app/ui";
import { quoteQuery } from "./api";
import { FX_MAX_GAP, exchangeRate, toAccount } from "./model";

const nf = (v: number, d = 2) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v);

export function CrossAmount({
  amount,
  currency,
  accountCurrency,
  value,
  onChange,
  direction,
}: {
  /** the document's amount, in its own currency (what the supplier / customer gets) */
  amount: number;
  currency: string;
  accountCurrency: string;
  value: string;
  onChange: (v: string) => void;
  direction: "out" | "in";
}) {
  const quote = useQuery(quoteQuery(currency, accountCurrency));
  const day = quote.data ?? null;
  const expected = day ? toAccount(amount, day) : null;
  const typed = Number(value.replace(/,/g, "")) || 0;
  const { rate, gap } = exchangeRate(amount, typed, day);
  const far = gap !== null && Math.abs(gap) > FX_MAX_GAP;
  return (
    <div className="space-y-1 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 sm:col-span-2">
      <TextField
        label={
          direction === "out"
            ? `المبلغ اللي خرج من الحساب فعلًا (${accountCurrency})`
            : `المبلغ اللي دخل الحساب فعلًا (${accountCurrency})`
        }
        type="number"
        dir="ltr"
        min={0}
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        placeholder={expected ? String(expected) : ""}
      />
      <p className="text-xs text-muted-foreground">
        {nf(amount)} {currency}
        {day ? (
          <>
            {" "}
            بسعر النهارده ({nf(day, 4)}) ≈{" "}
            <b dir="ltr">
              {nf(expected ?? 0)} {accountCurrency}
            </b>
            .{" "}
            {!value && (
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={() => onChange(String(expected))}
              >
                استخدم الرقم ده
              </button>
            )}
          </>
        ) : (
          " — مفيش سعر صرف النهارده؛ سجّله من «أسعار الصرف» الأول."
        )}
      </p>
      {rate !== null && gap !== null && (
        <p className={far ? "text-xs font-medium text-bad" : "text-xs text-muted-foreground"}>
          السعر الفعلي {nf(rate, 4)} —{" "}
          {gap === 0 ? "زي سعر النهارده" : `${gap > 0 ? "أعلى" : "أقل"} بـ ${nf(Math.abs(gap))}%`}
          {far ? " — بعيد قوي، راجع الرقم." : ". الفرق بيتسجل في «فروق العملة»."}
        </p>
      )}
    </div>
  );
}
