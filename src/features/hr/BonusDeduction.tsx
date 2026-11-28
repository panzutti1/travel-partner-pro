// «مكافأة / خصم» in the employee's file (owner 2026-11-28: «أقدر أخصم لموظف أو أديله بونص مع كتابة السبب —
// اللي يقدر يعمل كده المدير العام بس»). It goes on that month's payroll as a bonus or a deduction with its
// reason (the same record «المرتبات» shows); the server refuses anyone but the general manager.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorBox, Loading } from "@/components/app/ui";
import { todayCairo } from "@/features/finance/model";
import { monthLabel, shiftMonth } from "@/features/kpis/model";
import { addAdjustment, cancelAdjustment, monthQuery, payrollKeys } from "@/features/payroll/api";
import { ADJ_LABEL } from "@/features/payroll/model";

type Kind = "bonus" | "deduction";

export function BonusDeduction({
  userId,
  name,
  startMonth,
}: {
  userId: string;
  name: string;
  /** YYYY-MM-01 to open on (default: this month) */
  startMonth?: string;
}) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(startMonth ?? `${todayCairo().slice(0, 7)}-01`);
  const [kind, setKind] = useState<Kind>("bonus");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const data = useQuery(monthQuery(month));
  const line = data.data?.lines.find((l) => l.user_id === userId);
  const locked = !!data.data?.run && data.data.run.status !== "cancelled";
  const list = (line?.adjustments ?? []).filter(
    (a) => a.kind === "bonus" || a.kind === "deduction",
  );
  const refresh = () => void qc.invalidateQueries({ queryKey: payrollKeys.all });

  const add = async () => {
    const v = Number(amount.replace(/,/g, ""));
    if (!(v > 0)) {
      toast.error("اكتب المبلغ");
      return;
    }
    if (!reason.trim()) {
      toast.error("اكتب السبب");
      return;
    }
    setBusy(true);
    try {
      await addAdjustment({ user: userId, month, kind, amount: v, reason: reason.trim() });
      toast.success(
        `${kind === "bonus" ? "اتسجلت مكافأة" : "اتسجل خصم"} لـ ${name} على مرتب ${monthLabel(month)}`,
      );
      setAmount("");
      setReason("");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-4 space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">مكافأة / خصم</h3>
        <div className="flex items-center gap-1 text-sm">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="الشهر اللي فات"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="min-w-24 text-center">مرتب {monthLabel(month)}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="الشهر الجاي"
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
      </div>

      {data.isError ? (
        <ErrorBox error={data.error} />
      ) : data.isLoading ? (
        <Loading label="جارٍ التحميل" />
      ) : list.length === 0 ? (
        <p className="text-xs text-muted-foreground">مفيش مكافآت ولا خصومات على الشهر ده.</p>
      ) : (
        <ul className="divide-y text-sm">
          {list.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                <span
                  className={cn(
                    "me-1.5 rounded px-1.5 py-0.5 text-xs",
                    a.kind === "deduction" ? "bg-bad/10 text-bad" : "bg-good/10 text-good",
                  )}
                >
                  {ADJ_LABEL[a.kind]}
                </span>
                {a.reason}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <b className={cn("tabular-nums", a.kind === "deduction" && "text-bad")} dir="ltr">
                  {a.kind === "deduction" ? "−" : "+"}
                  {a.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                </b>
                {!locked && (
                  <button
                    type="button"
                    aria-label="إلغاء"
                    className="rounded p-0.5 text-muted-foreground hover:bg-bad/10 hover:text-bad"
                    onClick={async () => {
                      try {
                        await cancelAdjustment(a.id);
                        toast.success("اتلغى");
                        refresh();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "تعذر الإلغاء");
                      }
                    }}
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {locked ? (
        <p className="text-xs text-muted-foreground">
          مرتبات {monthLabel(month)} اتعتمدت — سجّل على الشهر الجاي.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-[auto_9rem_minmax(0,1fr)_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label>النوع</Label>
            <div className="flex rounded-md border p-0.5">
              {(["bonus", "deduction"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded px-3 py-1 text-sm",
                    kind === k && (k === "bonus" ? "bg-good/15 text-good" : "bg-bad/15 text-bad"),
                  )}
                >
                  {ADJ_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>المبلغ (جنيه)</Label>
            <Input
              type="number"
              dir="ltr"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>السبب</Label>
            <Input
              value={reason}
              maxLength={300}
              placeholder={kind === "bonus" ? "مثلاً: تارجت الشهر" : "مثلاً: غياب بدون إذن"}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <Button type="button" disabled={busy} onClick={() => void add()}>
            {busy ? "جارٍ الحفظ…" : "إضافة"}
          </Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        بتدخل مرتب الشهر المختار وتظهر في «المرتبات». المكافأة والخصم للمدير العام بس.
      </p>
    </section>
  );
}

/** «مكافأة / خصم» from the attendance & payroll tab (owner 2026-11-28: «اعمله زرار في قسم الحضور والمرتبات»). */
export function BonusDeductionDialog({
  userId,
  name,
  startMonth,
  onClose,
}: {
  userId: string;
  name: string;
  startMonth?: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>مكافأة / خصم — {name}</DialogTitle>
        </DialogHeader>
        <BonusDeduction userId={userId} name={name} {...(startMonth ? { startMonth } : {})} />
      </DialogContent>
    </Dialog>
  );
}
