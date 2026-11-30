// «استلام شيكات»: the employee types the cheques the customer gave (one or many: «وزّعهم» fills a monthly set),
// on a booking or — finance / GM only — on his whole debt; with a photo each. Finance then confirms it has them, and
// every cheque becomes an instalment (owner 2026-11-30).
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { rcvKeys } from "@/features/receivables/api";
import { chqKeys, registerCheques, uploadChequeImage, type Cheque } from "./api";
import { addDays, addMonths, rowsProblem, rowsTotal, splitCheques, type Row } from "./model";

export type ChequeTarget = {
  /** null = the whole debt in that currency */
  reservation: string | null;
  label: string;
  currency: string;
  owed: number;
};

const sel = "h-9 w-full rounded-md border bg-background px-2 text-sm";
const blank = (): Row => ({
  key: Math.random().toString(36).slice(2),
  no: "",
  bank: "",
  drawer: "",
  amount: "",
  date: "",
  crossed: false,
  file: null,
});

export function ReceiveChequesDialog({
  party,
  name,
  targets,
  replaces,
  onClose,
}: {
  party: string;
  name: string;
  targets: ChequeTarget[];
  /** a bounced cheque the GM asked to replace */
  replaces?: Cheque | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const today = todayCairo();
  const first0 = replaces
    ? targets.findIndex(
        (t) => t.reservation === replaces.reservation_id && t.currency === replaces.currency,
      )
    : 0;
  const [ti, setTi] = useState(Math.max(0, first0));
  const t = targets[ti];
  const [count, setCount] = useState(replaces ? "1" : "3");
  const [first, setFirst] = useState(addDays(today, 30));
  const [bank, setBank] = useState(replaces?.bank ?? "");
  const [startNo, setStartNo] = useState("");
  const [drawer, setDrawer] = useState(replaces?.drawer ?? "");
  const [crossed, setCrossed] = useState(false);
  const [rows, setRows] = useState<Row[]>(() =>
    replaces
      ? [
          {
            ...blank(),
            bank: replaces.bank,
            drawer: replaces.drawer,
            amount: String(replaces.amount),
            date: addDays(today, 7),
          },
        ]
      : [blank()],
  );
  const [restDate, setRestDate] = useState("");
  const [restWay, setRestWay] = useState<"transfer" | "cash">("transfer");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const total = useMemo(() => rowsTotal(rows), [rows]);
  const owed = t?.owed ?? 0;
  const rest = Math.round((owed - total) * 100) / 100;
  const set = (key: string, p: Partial<Row>) =>
    setRows((x) => x.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const fill = () => {
    if (!t) return;
    setRows(
      splitCheques(replaces ? replaces.amount : owed, Number(count) || 1, first, {
        bank,
        drawer,
        no: startNo,
        crossed,
      }),
    );
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!t) throw new Error("اختار الشيكات على إيه");
      const p = rowsProblem(rows, today);
      if (p) throw new Error(p);
      if (total > owed + 0.009)
        throw new Error(
          `الشيكات (${formatMoney(total, t.currency)}) أكتر من اللي عليه (${formatMoney(owed, t.currency)})`,
        );
      const items = [];
      for (const r of rows) {
        const image = r.file ? await uploadChequeImage(party, r.file) : null;
        items.push({
          no: r.no.trim(),
          bank: r.bank.trim(),
          drawer: r.drawer.trim(),
          amount: Number(r.amount),
          date: r.date,
          crossed: r.crossed,
          image,
        });
      }
      return registerCheques({
        party,
        reservation: t.reservation,
        currency: t.currency,
        items,
        restDate: rest > 0.009 && restDate ? restDate : null,
        restWay: rest > 0.009 && restDate ? restWay : null,
        note: note.trim(),
        replaces: replaces?.id ?? null,
      });
    },
    onSuccess: (r) => {
      toast.success(`اتسجل ${r.count} شيك — مستنيين الحسابات تأكد إنها استلمتهم`);
      void qc.invalidateQueries({ queryKey: chqKeys.all });
      void qc.invalidateQueries({ queryKey: rcvKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التسجيل"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto" dir="rtl">
        <DialogTitle>
          {replaces ? `شيك بديل لـ ${replaces.ref}` : `استلام شيكات من ${name}`}
        </DialogTitle>
        <DialogDescription>
          المديونية مش بتقل غير لما الشيك يتصرف. لحد كده بتظهر «مغطاة بشيكات»، وكل شيك بيبقى قسط بعد
          ما الحسابات تأكد استلامه.
        </DialogDescription>

        {targets.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            مفيش على العميل فلوس دلوقتي تتغطي بشيكات.
          </p>
        ) : (
          <div className="space-y-4">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">الشيكات على إيه؟</span>
              <select
                className={sel}
                value={ti}
                onChange={(e) => setTi(Number(e.target.value))}
                disabled={!!replaces}
              >
                {targets.map((x, i) => (
                  <option key={`${x.reservation ?? "all"}-${x.currency}`} value={i}>
                    {x.label} — عليه {formatMoney(x.owed, x.currency)}
                  </option>
                ))}
              </select>
            </label>

            {!replaces && (
              <div className="rounded-xl border bg-muted/30 p-3">
                <p className="mb-2 text-sm font-medium">وزّعهم بسرعة (اختياري)</p>
                <div className="grid gap-2 sm:grid-cols-6">
                  <Field label="عدد الشيكات">
                    <Input
                      inputMode="numeric"
                      value={count}
                      onChange={(e) => setCount(e.target.value)}
                    />
                  </Field>
                  <Field label="تاريخ أول شيك">
                    <Input type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
                  </Field>
                  <Field label="البنك">
                    <Input
                      value={bank}
                      onChange={(e) => setBank(e.target.value)}
                      placeholder="بنك مصر"
                    />
                  </Field>
                  <Field label="رقم أول شيك">
                    <Input
                      inputMode="numeric"
                      value={startNo}
                      onChange={(e) => setStartNo(e.target.value)}
                    />
                  </Field>
                  <Field label="الساحب (لو مش العميل)">
                    <Input value={drawer} onChange={(e) => setDrawer(e.target.value)} />
                  </Field>
                  <div className="flex items-end gap-2">
                    <label className="flex items-center gap-1 text-xs">
                      <input
                        type="checkbox"
                        checked={crossed}
                        onChange={(e) => setCrossed(e.target.checked)}
                      />{" "}
                      مسطّرة
                    </label>
                    <Button type="button" variant="outline" size="sm" onClick={fill}>
                      وزّع {t ? formatMoney(owed, t.currency) : ""}
                    </Button>
                  </div>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  بيقسم اللي عليه على العدد ده كل شهر، والأرقام بتتعدّل تحت.
                </p>
              </div>
            )}

            <div className="space-y-2">
              {rows.map((r, i) => (
                <div
                  key={r.key}
                  className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[2rem_1fr_1fr_1fr_1fr_1fr_auto]"
                >
                  <span className="text-sm font-semibold text-muted-foreground">{i + 1}</span>
                  <Field label="رقم الشيك">
                    <Input value={r.no} onChange={(e) => set(r.key, { no: e.target.value })} />
                  </Field>
                  <Field label="البنك">
                    <Input value={r.bank} onChange={(e) => set(r.key, { bank: e.target.value })} />
                  </Field>
                  <Field label="المبلغ">
                    <Input
                      inputMode="decimal"
                      value={r.amount}
                      onChange={(e) => set(r.key, { amount: e.target.value })}
                    />
                  </Field>
                  <Field label="تاريخ الشيك">
                    <Input
                      type="date"
                      value={r.date}
                      onChange={(e) => set(r.key, { date: e.target.value })}
                    />
                  </Field>
                  <Field label="الساحب">
                    <Input
                      value={r.drawer}
                      onChange={(e) => set(r.key, { drawer: e.target.value })}
                      placeholder="العميل"
                    />
                  </Field>
                  <div className="flex items-center gap-2 pb-1">
                    <label
                      className="flex items-center gap-1 text-xs"
                      title="المسطّر ما يتصرفش قبل تاريخه"
                    >
                      <input
                        type="checkbox"
                        checked={r.crossed}
                        onChange={(e) => set(r.key, { crossed: e.target.checked })}
                      />
                      مسطّر
                    </label>
                    <label
                      className="flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs"
                      title="صورة الشيك"
                    >
                      <Camera className="size-3.5" />
                      {r.file ? "✓" : "صورة"}
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => set(r.key, { file: e.target.files?.[0] ?? null })}
                      />
                    </label>
                    {rows.length > 1 && !replaces && (
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-bad"
                        aria-label="شيل الشيك"
                        onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {!replaces && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const last = rows.at(-1);
                    setRows((x) => [
                      ...x,
                      {
                        ...blank(),
                        bank: last?.bank ?? "",
                        drawer: last?.drawer ?? "",
                        crossed: last?.crossed ?? false,
                        date: last?.date ? addMonths(last.date, 1) : "",
                      },
                    ]);
                  }}
                >
                  <Plus className="size-4" /> ضيف شيك
                </Button>
              )}
            </div>

            {t && (
              <div className="rounded-xl border p-3 text-sm">
                <p>
                  الشيكات: <b className="num">{formatMoney(total, t.currency)}</b> من{" "}
                  <b className="num">{formatMoney(owed, t.currency)}</b>
                </p>
                {rest > 0.009 && !replaces && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <p className="text-amber-700 dark:text-amber-300 sm:col-span-3">
                      باقي {formatMoney(rest, t.currency)} من غير شيكات — هيتدفع إمتى؟ (عشان الأقساط
                      تتعمل)
                    </p>
                    <Field label="ميعاد الباقي">
                      <Input
                        type="date"
                        value={restDate}
                        onChange={(e) => setRestDate(e.target.value)}
                      />
                    </Field>
                    <Field label="هيتدفع إزاي">
                      <select
                        className={sel}
                        value={restWay}
                        onChange={(e) => setRestWay(e.target.value as "transfer" | "cash")}
                      >
                        <option value="transfer">تحويل</option>
                        <option value="cash">كاش</option>
                      </select>
                    </Field>
                  </div>
                )}
                {rest < -0.009 && <p className="mt-1 text-bad">الشيكات أكتر من اللي عليه.</p>}
              </div>
            )}

            <Field label="ملاحظة (اختياري)">
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
                إلغاء
              </Button>
              <Button onClick={() => save.mutate()} disabled={save.isPending}>
                {save.isPending ? "بنسجّل…" : `سجّل ${rows.length} شيك`}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
