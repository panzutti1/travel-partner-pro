import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { accountsQuery, hbKeys, installmentsQuery } from "@/features/hotel-bookings/api";
import { newKey, todayCairo } from "@/features/finance/model";
import { formatMoney } from "@/features/operations/model";
import { collectionOptionsQuery, saveCollectionSchedule } from "./collection-api";
import {
  collectionAmount,
  fitTargets,
  targetProblem,
  type CollectionOption,
} from "./collection-targets";
import { installmentsProblem, planOf, type Installment } from "./payment";
import { InstallmentsEditor } from "./Installments";
import { withPlannedExtra, type PlannedExtra } from "./planned-rows";

export function CollectionDueEditor({
  anchor,
  owed,
  currency,
  due,
  debt = 0,
  extras = [],
  start,
  onDone,
}: {
  anchor: string;
  owed: number;
  currency: string;
  due?: { date: string | null; way: string } | null | undefined;
  debt?: number;
  /** amounts planned above what is left, kept apart on the plans: shown back on their rows (owner 2026-12-18) */
  extras?: readonly PlannedExtra[];
  start?: string | undefined;
  onDone?: (() => void) | undefined;
}) {
  const q = useQuery(installmentsQuery(anchor));
  const options = useQuery(collectionOptionsQuery(anchor));
  if (q.isLoading || options.isLoading)
    return <p className="text-sm text-muted-foreground">جارٍ تحميل الدفعات والموردين…</p>;
  if (q.isError || options.isError)
    return (
      <div className="text-sm text-bad">
        تعذر تحميل توزيع الدفع{" "}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void q.refetch();
            void options.refetch();
          }}
        >
          حاول تاني
        </Button>
      </div>
    );
  const saved: Installment[] =
    q.data?.items
      .filter((r) => r.left > 0.005)
      .map((r, i) => ({
        key: i + 1,
        date: r.date,
        amount: String(r.left),
        way: r.way,
        ...(r.targets?.length
          ? {
              targets: r.targets
                .filter((t) => t.left > 0)
                .map((t) => ({
                  key: t.reservation_id,
                  amount: String(t.left),
                  supplierId: t.supplier_id,
                })),
            }
          : {}),
      })) ?? [];
  if (!saved.length)
    saved.push({
      key: 1,
      date: due?.date ?? "",
      amount: String(Math.max(owed - debt, 0)),
      way: (due?.way || "transfer") as Installment["way"],
    });
  const initial = withPlannedExtra(saved, extras, options.data ?? [], due?.date ?? "");
  return (
    <CollectionDueForm
      key={JSON.stringify([initial, options.data?.[0]?.version, owed])}
      anchor={anchor}
      owed={owed}
      currency={currency}
      initial={initial}
      options={options.data ?? []}
      start={start}
      onDone={onDone}
    />
  );
}

function CollectionDueForm({
  anchor,
  owed,
  currency,
  initial,
  options,
  start,
  onDone,
}: {
  anchor: string;
  owed: number;
  currency: string;
  initial: Installment[];
  options: CollectionOption[];
  start?: string | undefined;
  onDone?: (() => void) | undefined;
}) {
  const qc = useQueryClient();
  const [rows, setRows] = useState(initial);
  const [note, setNote] = useState("");
  const [box, setBox] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef({ signature: "", value: newKey() });
  const accounts = useQuery(accountsQuery);
  const plan = planOf(rows, owed);
  const today = todayCairo();
  const total = rows.reduce((n, r) => n + (collectionAmount(r.amount) || 0), 0);
  let problem: string | null =
    rows.length > 1
      ? installmentsProblem(rows, owed, today, undefined, true, true)
      : !rows[0]?.date || rows[0].date < today
        ? "حدد تاريخ الدفع اليوم أو بعده"
        : null;
  for (const r of rows) {
    if (!Number.isFinite(collectionAmount(r.amount)) || collectionAmount(r.amount) < 0)
      problem = "اكتب مبلغ صحيح";
    if (r.way === "hotel")
      problem ??= targetProblem(r.targets, collectionAmount(r.amount), options);
  }
  if (rows.some((r) => r.way === "arrival" && collectionAmount(r.amount) > 0) && !box)
    problem ??= "اختار خزنة الدفع عند الوصول";
  const save = async () => {
    if (problem) {
      setError(problem);
      return;
    }
    const version = options[0]?.version;
    if (!version) {
      setError("حدّث بيانات الحجز قبل الحفظ");
      return;
    }
    const signature = JSON.stringify([rows, note, box]);
    if (signature !== key.current.signature) key.current = { signature, value: newKey() };
    setBusy(true);
    setError("");
    try {
      await saveCollectionSchedule(anchor, rows, note, box, key.current.value, version);
      toast.success("اتحفظت الدفعات على الموردين والخدمات المختارة");
      await qc.invalidateQueries({ queryKey: hbKeys.all });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      void qc.invalidateQueries({ queryKey: ["customers"] });
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="اللي لسه" className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <CalendarClock className="size-4 text-primary" />
        اللي لسه — العميل هيدفع {formatMoney(owed, currency)}
      </h3>
      <InstallmentsEditor
        rows={rows}
        onRows={setRows}
        total={owed}
        currency={currency}
        today={today}
        start={start}
        allowExtra
        allowLess
        collectionOptions={options.filter((o) => o.currency === currency)}
      />
      {rows.some((r) => r.way === "arrival") && (
        <NativeSelect
          aria-label="خزنة الدفع عند الوصول"
          value={box}
          onChange={(e) => setBox(e.target.value)}
        >
          <option value="">اختار الخزنة</option>
          {accounts.data
            ?.filter((a) => a.kind === "cashbox")
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </NativeSelect>
      )}
      {plan.debt > 0 && (
        <p className="text-xs text-warn">
          {formatMoney(plan.debt, currency)} مديونية على العميل من غير ميعاد
        </p>
      )}
      {total > owed && (
        <p className="text-xs text-good">
          {formatMoney(total - owed, currency)} زيادة رصيد متوقعة، لا تُحسب قبل الدفع
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="سبب التعديل"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="سبب التعديل (اختياري)"
          className="h-9 max-w-xs"
        />
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          <Save className="size-4" />
          {busy ? "جارٍ الحفظ…" : "احفظ مواعيد الدفع"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setRows(initial);
            setError("");
          }}
        >
          رجّعها زي ما كانت
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </section>
  );
}
