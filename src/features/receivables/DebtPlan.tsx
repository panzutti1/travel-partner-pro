// «متابعة التحصيل»: instalments of a customer's whole debt + «تسجيل الدفع» (owner 2026-11-29: «ممكن أقسطها له … على
// كم مرحلة وكل مرحلة إمتى … وتحتها كل قسط وميعاده جه ولا لا … وخانة تسجيل الدفع … تروح للحسابات تأكد التحويل»).
// The plan is only dates and amounts; paying is the one customer payment (`customer_payment_record`, «سداد
// مديونية»), so once finance confirms it the bookings, the opening balance, the customer page and these instalments
// all move together.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { FormError } from "@/features/master-data/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { DepositDialog } from "@/features/customers/AccountDialogs";
import {
  debtPlansQuery,
  endDebtPlan,
  rcvKeys,
  receivablesQuery,
  setDebtPlan,
  type DebtPlan,
  type PlanItem,
} from "./api";
import { groupCustomers } from "./model";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** «YYYY-MM-DD» + n months (the day kept, or the month's last day). */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}
export function addDaysIso(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Split a total into n parts every `step` from `first` (the last part takes the rounding). */
export function splitPlan(
  total: number,
  n: number,
  first: string,
  step: "month" | "2weeks" | "week",
): { date: string; amount: string }[] {
  const k = Math.max(1, Math.floor(n));
  const each = Math.floor((total / k) * 100) / 100;
  return Array.from({ length: k }, (_, i) => ({
    date:
      step === "month" ? addMonths(first, i) : addDaysIso(first, i * (step === "week" ? 7 : 14)),
    amount: String(i === k - 1 ? r2(total - each * (k - 1)) : each),
  }));
}

export const STATE_LABEL: Record<PlanItem["state"], string> = {
  paid: "اتدفع",
  partial: "اتدفع جزء",
  due: "ميعاده النهارده",
  late: "فات ميعاده",
  upcoming: "لسه ماجاش",
};
const STATE_TONE: Record<PlanItem["state"], string> = {
  paid: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  partial: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  due: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  late: "bg-bad/12 text-bad",
  upcoming: "bg-muted text-muted-foreground",
};

/** The instalments under the customer's row. */
export function PlanRows({ plan, colSpan }: { plan: DebtPlan; colSpan: number }) {
  return (
    <tr className="bg-muted/10">
      <td />
      <td colSpan={colSpan - 1} className="px-3 pb-3 pt-0">
        <div className="rounded-xl border bg-background/60 p-2">
          <p className="mb-1.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              مقسّطة على {plan.items.length} أقساط
            </span>
            <span>
              من {formatMoney(plan.total, plan.currency)} · اتدفع منها{" "}
              {formatMoney(plan.paid, plan.currency)}
            </span>
            {plan.note && <span>— {plan.note}</span>}
          </p>
          <ol className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {plan.items.map((i) => (
              <li
                key={i.seq}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm",
                  i.state === "late" && "border-bad/40",
                  i.state === "paid" && "opacity-70",
                )}
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold tabular-nums">
                  {i.seq}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium tabular-nums">
                    {formatMoney(i.amount, plan.currency)}
                  </span>
                  <span
                    className={cn(
                      "block text-xs",
                      i.state === "late" ? "font-semibold text-bad" : "text-muted-foreground",
                    )}
                  >
                    {dateAr(i.date)}
                    {i.state === "partial" && ` · فاضل ${formatMoney(i.left, plan.currency)}`}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    STATE_TONE[i.state],
                  )}
                >
                  {STATE_LABEL[i.state]}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </td>
    </tr>
  );
}

/** «قسّط»: how many, from when, how often — then each date / amount can be changed. */
export function PlanDialog({
  party,
  name,
  currency,
  total,
  plan,
  onClose,
}: {
  party: string;
  name: string;
  currency: string;
  total: number;
  plan: DebtPlan | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const today = todayCairo();
  const [count, setCount] = useState("3");
  const [first, setFirst] = useState(addDaysIso(today, 7));
  const [step, setStep] = useState<"month" | "2weeks" | "week">("month");
  const [rows, setRows] = useState(() => splitPlan(total, 3, addDaysIso(today, 7), "month"));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const sum = useMemo(() => r2(rows.reduce((s, x) => s + (Number(x.amount) || 0), 0)), [rows]);
  const diff = r2(total - sum);
  const regen = (n = count, f = first, s = step) => setRows(splitPlan(total, Number(n) || 1, f, s));
  const done = () => {
    void qc.invalidateQueries({ queryKey: rcvKeys.all });
    onClose();
  };
  const save = useMutation({
    mutationFn: async () => {
      if (rows.length < 1) throw new Error("ضيف قسط واحد على الأقل");
      for (const [i, x] of rows.entries()) {
        if (!x.date) throw new Error(`اكتب تاريخ القسط ${i + 1}`);
        if (x.date < today) throw new Error(`تاريخ القسط ${i + 1} فات`);
        if (!(Number(x.amount) > 0)) throw new Error(`اكتب مبلغ القسط ${i + 1}`);
        if (i > 0 && x.date < rows[i - 1]!.date) throw new Error("رتّب الأقساط بالتاريخ");
      }
      if (Math.abs(diff) > 0.009)
        throw new Error(`مجموع الأقساط لازم يساوي ${formatMoney(total, currency)}`);
      await setDebtPlan(
        party,
        currency,
        rows.map((x) => ({ date: x.date, amount: Number(x.amount) })),
        note.trim(),
      );
    },
    onSuccess: () => {
      toast.success(`اتقسّطت مديونية ${name} على ${rows.length} أقساط`);
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const end = useMutation({
    mutationFn: () => endDebtPlan(party, currency),
    onSuccess: () => {
      toast.success("اتلغى التقسيط");
      done();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الإلغاء"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>قسّط مديونية {name}</DialogTitle>
        <DialogDescription>
          كل اللي عليه دلوقتي {formatMoney(total, currency)} (حجوزاته ورصيده الافتتاحي). الأقساط
          بتتسدد بـ«تسجيل الدفع»، وبتتحسب مدفوعة بعد ما الحسابات تأكد وصول الفلوس.
          {plan && " التقسيط الجديد هيحل محل القديم."}
        </DialogDescription>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium">عدد الأقساط</span>
            <Input
              type="number"
              min={1}
              max={36}
              dir="ltr"
              value={count}
              onChange={(e) => {
                setCount(e.target.value);
                regen(e.target.value);
              }}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">أول قسط</span>
            <Input
              type="date"
              dir="ltr"
              min={today}
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                regen(count, e.target.value);
              }}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">كل</span>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={step}
              onChange={(e) => {
                const v = e.target.value as typeof step;
                setStep(v);
                regen(count, first, v);
              }}
            >
              <option value="month">شهر</option>
              <option value="2weeks">أسبوعين</option>
              <option value="week">أسبوع</option>
            </select>
          </label>
        </div>
        <ol className="max-h-72 space-y-1.5 overflow-y-auto">
          {rows.map((x, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold tabular-nums">
                {i + 1}
              </span>
              <Input
                type="date"
                dir="ltr"
                aria-label={`تاريخ القسط ${i + 1}`}
                className="w-44"
                min={today}
                value={x.date}
                onChange={(e) =>
                  setRows(rows.map((r, j) => (j === i ? { ...r, date: e.target.value } : r)))
                }
              />
              <Input
                inputMode="decimal"
                dir="ltr"
                aria-label={`مبلغ القسط ${i + 1}`}
                className="flex-1 tabular-nums"
                value={x.amount}
                onChange={(e) =>
                  setRows(rows.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label={`شيل القسط ${i + 1}`}
                disabled={rows.length <= 1}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setRows([
                ...rows,
                {
                  date: rows.length ? addMonths(rows[rows.length - 1]!.date, 1) : first,
                  amount: diff > 0 ? String(diff) : "",
                },
              ])
            }
          >
            <Plus className="size-4" /> قسط
          </Button>
          <span className="ms-auto tabular-nums">
            المجموع {formatMoney(sum, currency)}
            {Math.abs(diff) > 0.009 && (
              <b className="ms-2 text-bad">
                {diff > 0
                  ? `ناقص ${formatMoney(diff, currency)}`
                  : `زيادة ${formatMoney(-diff, currency)}`}
              </b>
            )}
          </span>
        </div>
        <Input
          aria-label="ملاحظة"
          placeholder="ملاحظة (اختياري) — مثلًا: اتفقنا معاه بالتليفون"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {plan && (
            <Button
              type="button"
              variant="ghost"
              className="me-auto text-bad"
              disabled={end.isPending}
              onClick={() => end.mutate()}
            >
              إلغاء التقسيط
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            رجوع
          </Button>
          <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>
            احفظ الأقساط
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** «تسجيل الدفع» from «متابعة التحصيل»: the customer payment dialog, as «سداد مديونية». */
export function PayDebtDialog({
  party,
  name,
  currency,
  onClose,
}: {
  party: string;
  name: string;
  currency: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  return (
    <DepositDialog
      a={{ id: party, name, currency }}
      defaultPurpose="debt"
      onClose={() => {
        void qc.invalidateQueries({ queryKey: rcvKeys.all });
        onClose();
      }}
    />
  );
}

/** «تقسيط المديونية» on the customer page (owner 2026-11-30: «في صفحة العملاء … مع الزراير … نقدر نعمل تقسيط
 *  للمديونية منه»). The same plan as «متابعة التحصيل»: same people (finance / GM — `rcv_can` on the server), same
 *  debt per currency (the receivables rows of this customer), same dialog. Hidden for anyone else. */
export function DebtPlanButton({ party, name }: { party: string; name: string }) {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const today = todayCairo();
  const rows = useQuery({ ...receivablesQuery, enabled: can });
  const plans = useQuery({ ...debtPlansQuery, enabled: can });
  const [cur, setCur] = useState<string | null>(null);
  const debts = useMemo(
    () =>
      groupCustomers(
        (rows.data ?? []).filter((r) => r.customer_id === party),
        [],
        today,
      ).filter((c) => c.total > 0.009),
    [rows.data, party, today],
  );
  if (!can) return null;
  const planOf = (c: string) => plans.data?.find((p) => p.party_id === party && p.currency === c);
  const hasPlan = debts.some((d) => planOf(d.currency));
  const label = hasPlan ? "تعديل تقسيط المديونية" : "تقسيط المديونية";
  const open = debts.find((d) => d.currency === cur);
  const none = debts.length === 0;
  return (
    <>
      {debts.length > 1 ? (
        <DropdownMenu dir="rtl">
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              <CalendarRange className="size-4" /> {label}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {debts.map((d) => (
              <DropdownMenuItem key={d.currency} onSelect={() => setCur(d.currency)}>
                <span className="num">{formatMoney(d.total, d.currency)}</span>
                {planOf(d.currency) && (
                  <span className="text-xs text-muted-foreground"> — متقسّطة</span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button
          variant="outline"
          disabled={none}
          title={
            none
              ? rows.isLoading
                ? "بنحسب المديونية…"
                : "مفيش مديونية على العميل دلوقتي"
              : undefined
          }
          onClick={() => setCur(debts[0]!.currency)}
        >
          <CalendarRange className="size-4" /> {label}
        </Button>
      )}
      {open && (
        <PlanDialog
          party={party}
          name={name}
          currency={open.currency}
          total={open.total}
          plan={planOf(open.currency)}
          onClose={() => setCur(null)}
        />
      )}
    </>
  );
}
