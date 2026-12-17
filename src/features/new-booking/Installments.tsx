// «على كذا دفعة» — the customer's instalments: a date, an amount and a way each (owner 2026-11-18).
// Used in «إنشاء حجز» «الدفع» and on the booking page («جدول دفعات العميل»).
import { EmptyArt } from "@/features/customers/ProfileArt";
import { Plus, Split, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { REST_WAYS, installmentSums, splitEvenly, type Installment, type PayWay } from "./payment";
import { CollectionPick } from "./CollectionPick";
import { collectionAmount, type CollectionOption } from "./collection-targets";

export function OneOrMany({ split, onSplit }: { split: boolean; onSplit: (v: boolean) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="هيدفع مرة واحدة ولا على دفعات"
      className="inline-flex rounded-lg border p-0.5"
    >
      {[
        [false, "دفعة واحدة"],
        [true, "على كذا دفعة"],
      ].map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={split === v}
          onClick={() => onSplit(v as boolean)}
          className={cn(
            "rounded-md px-3 py-1 text-sm",
            split === v ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
          )}
        >
          {label as string}
        </button>
      ))}
    </div>
  );
}

export function InstallmentsEditor({
  rows,
  onRows,
  total,
  currency,
  ways = REST_WAYS.map((w) => w.key),
  today,
  start = "",
  allowExtra = false,
  allowLess = false,
  collectionOptions,
}: {
  rows: Installment[];
  onRows: (r: Installment[]) => void;
  /** what the instalments must add up to */
  total: number;
  currency: string;
  ways?: readonly PayWay[];
  today: string;
  /** the trip's first day (spreading, and the default date of «عند الوصول») */
  start?: string | undefined;
  /** more than `total` is fine: the extra is planned as the customer's balance (owner 2026-12-15) */
  allowExtra?: boolean;
  /** less than `total` is fine: the rest stays owed as the customer's debt, no date (owner 2026-12-16) */
  allowLess?: boolean;
  collectionOptions?: readonly CollectionOption[] | undefined;
}) {
  const money = (n: number) => formatMoney(n, currency);
  const sum = installmentSums(rows).total;
  const diff = Math.round((total - sum) * 100) / 100;
  const nextKey = rows.reduce((m, r) => Math.max(m, r.key), 0) + 1;
  const set = (key: number, p: Partial<Installment>) =>
    onRows(
      rows.map((r) => {
        if (r.key !== key) return r;
        const n = { ...r, ...p };
        // on arrival / at the hotel: the trip's first day unless a date was picked
        if (p.way && (p.way === "arrival" || p.way === "hotel") && start && !r.date) n.date = start;
        return n;
      }),
    );
  const add = () =>
    onRows([
      ...rows,
      {
        key: nextKey,
        date: "",
        amount: diff > 0 ? String(diff) : "",
        way: rows[rows.length - 1]?.way ?? ways[0] ?? "transfer",
      },
    ]);
  const even = (n: number) =>
    onRows(splitEvenly(total, n, today, start, rows, ways[0] ?? "transfer"));
  const options = REST_WAYS.filter((w) => ways.includes(w.key));

  return (
    <div className="space-y-2" aria-label="جدول الدفعات">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Split className="size-3.5 text-primary" />
        <span className="text-muted-foreground">قسّم {money(total)} بالتساوي على</span>
        {[2, 3, 4, 6].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => even(n)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 hover:bg-muted",
              rows.length === n && "border-primary text-primary",
            )}
          >
            {n} دفعات
          </button>
        ))}
      </div>
      {rows.length === 0 && <EmptyArt name="booking-empty-installments" className="h-20 w-20" />}
      {rows.length > 0 && (
        <ol className="space-y-1.5">
          {rows.map((r, i) => (
            <li
              key={r.key}
              className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 rounded-xl border border-primary/15 bg-background p-2.5 sm:grid-cols-[auto_10rem_9rem_1fr_auto]"
            >
              <span className="grid size-7 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {i + 1}
              </span>
              <Input
                aria-label={`تاريخ الدفعة ${i + 1}`}
                type="date"
                dir="ltr"
                min={today}
                className="h-9"
                value={r.date}
                onChange={(e) => set(r.key, { date: e.target.value })}
              />
              <Input
                aria-label={`مبلغ الدفعة ${i + 1}`}
                inputMode="decimal"
                dir="ltr"
                placeholder="المبلغ"
                className="h-9 tabular-nums"
                value={r.amount}
                onChange={(e) => set(r.key, { amount: e.target.value })}
              />
              <NativeSelect
                aria-label={`الدفعة ${i + 1} هتتدفع إزاي`}
                className="col-span-2 h-9 sm:col-span-1"
                value={r.way}
                onChange={(e) => set(r.key, { way: e.target.value as PayWay })}
              >
                {options.map((w) => (
                  <option key={w.key} value={w.key}>
                    {w.label}
                  </option>
                ))}
              </NativeSelect>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-9"
                aria-label={`شيل الدفعة ${i + 1}`}
                onClick={() => onRows(rows.filter((x) => x.key !== r.key))}
              >
                <Trash2 className="size-4" />
              </Button>
              {r.way === "hotel" && collectionOptions && (
                <CollectionPick
                  options={collectionOptions}
                  targets={r.targets}
                  amount={collectionAmount(r.amount)}
                  onChange={(targets) => set(r.key, { targets })}
                />
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="h-8" onClick={add}>
          <Plus className="size-4" /> ضيف دفعة
        </Button>
        <span
          className={cn(
            "ms-auto text-xs tabular-nums",
            Math.abs(diff) <= 0.01 || (allowExtra && diff < 0) || (allowLess && diff > 0)
              ? "text-good"
              : "text-warn",
          )}
        >
          المجموع {money(sum)} من {money(total)}
          {diff > 0.01 &&
            (allowLess
              ? ` — ${money(diff)} هتتسجل مديونية على العميل من غير ميعاد`
              : ` — فاضل ${money(diff)}`)}
          {diff < -0.01 &&
            (allowExtra
              ? ` — ${money(-diff)} زيادة هتتحط رصيد للعميل لما يدفعها`
              : ` — زيادة ${money(-diff)}`)}
        </span>
      </div>
    </div>
  );
}
