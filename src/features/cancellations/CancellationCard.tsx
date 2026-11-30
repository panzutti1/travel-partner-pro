// One cancelled booking waiting for its money decision: finance / the GM may change both fees, then keep the
// customer's money as his balance or open a refund transfer request, and press «تمام».
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle2, ExternalLink, Landmark, Wallet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { NativeSelect, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { BookingDialog } from "@/features/hotel-bookings/Pipeline";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { sourcesQuery, trKeys } from "@/features/transfer-requests/api";
import { gmKeys } from "@/features/gm/api";
import { cancelKeys, decideCancellation, payeeQuery } from "./api";
import {
  parseFee,
  settleMath,
  settlePayload,
  settleProblem,
  startForm,
  type Cancellation,
  type SettleForm,
} from "./model";

export function CancellationCard({ c }: { c: Cancellation }) {
  const [open, setOpen] = useState(false);
  const cur = c.currency;
  return (
    <article className="vx-card space-y-3 rounded-2xl border p-4">
      <header className="flex flex-wrap items-start gap-2">
        <Ban className="mt-0.5 size-5 shrink-0 text-bad" />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">
            {c.title} <span className="text-sm font-normal text-muted-foreground">· {c.ref}</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            <CustomerLink id={c.customer_id} name={c.customer} />
            {c.supplier && (
              <>
                {" "}
                · <SupplierLink id={c.supplier_id} name={c.supplier} />
              </>
            )}
            {c.start && <> · كان ميعاده {dateAr(c.start)}</>}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          <ExternalLink className="size-4" />
          الحجز
        </Button>
      </header>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <Fact label="سعر الحجز" value={formatMoney(c.sell, cur)} />
        <Fact label="العميل كان دافع" value={formatMoney(c.paid, cur)} tone="good" />
        <Fact label="التكلفة" value={c.cost === null ? "—" : formatMoney(c.cost, cur)} />
        <Fact
          label="دفعنا للمورد"
          value={c.supplier_paid === null ? "—" : formatMoney(c.supplier_paid, cur)}
        />
      </dl>
      <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
        <b>سبب الإلغاء:</b> {c.reason || "—"}
        <span className="block text-xs text-muted-foreground">
          ألغاه {c.by ?? "—"} · {dateTimeAr(c.at)} · اقترح غرامة على العميل{" "}
          {formatMoney(c.proposed_customer_fee, cur)} والمورد ياخد{" "}
          {formatMoney(c.proposed_supplier_fee, cur)}
        </span>
      </p>
      {c.status === "done" ? <DoneFacts c={c} /> : <SettleForm_ c={c} />}
      {open && <BookingDialog id={c.reservation_id} onClose={() => setOpen(false)} />}
    </article>
  );
}

function Fact({ label, value, tone }: { label: string; value: ReactNode; tone?: "good" }) {
  return (
    <div className={cn("rounded-md px-2 py-1.5 text-center", tone ? "bg-good/10" : "bg-muted/60")}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function DoneFacts({ c }: { c: Cancellation }) {
  const cur = c.currency;
  return (
    <div className="space-y-1 rounded-lg border border-good/40 bg-good/5 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-medium text-good">
        <CheckCircle2 className="size-4" /> اتقفلت — {c.decided_by ?? "—"} ·{" "}
        {c.decided_at ? dateTimeAr(c.decided_at) : ""}
      </p>
      <p>
        غرامة العميل <b className="tabular-nums">{formatMoney(c.customer_fee, cur)}</b> · المورد
        ياخد <b className="tabular-nums">{formatMoney(c.supplier_fee, cur)}</b>
      </p>
      <p>
        {c.way === "refund"
          ? `فلوس العميل: طلب تحويل ${c.request_ref ?? ""} بـ ${formatMoney(c.refund_amount ?? 0, cur)}`
          : "فلوس العميل: فضلت رصيد ليه عندنا"}
      </p>
      {c.note && <p className="text-muted-foreground">ملاحظة: {c.note}</p>}
    </div>
  );
}

/** the money decision on a cancelled booking (also used inside the GM desk's dialog; `onDone` after saving) */
export function SettleForm_({ c, onDone }: { c: Cancellation; onDone?: () => void }) {
  const qc = useQueryClient();
  const cur = c.currency;
  const [f, setF] = useState<SettleForm>(() => startForm(c));
  const [error, setError] = useState("");
  const set = (p: Partial<SettleForm>) => setF((x) => ({ ...x, ...p }));
  const payee = useQuery({ ...payeeQuery(c.reservation_id), enabled: f.way === "refund" });
  const sources = useQuery({
    ...sourcesQuery,
    enabled: f.way === "refund" && f.source === "cashbox",
  });
  const cf = parseFee(f.cfee) ?? 0;
  const sf = parseFee(f.sfee) ?? 0;
  const m = settleMath(c, cf);
  const save = useMutation({
    mutationFn: () => {
      const p = settleProblem(c, f, !!payee.data);
      if (p) throw new Error(p);
      return decideCancellation({ id: c.reservation_id, ...settlePayload(f) });
    },
    onSuccess: (r) => {
      toast.success(
        r.way === "refund"
          ? `تمام — اتعمل طلب تحويل ${r.request_ref ?? ""} لرد فلوس العميل`
          : "تمام — اتقفلت تسوية الإلغاء",
      );
      void qc.invalidateQueries({ queryKey: cancelKeys.all });
      void qc.invalidateQueries({ queryKey: ["hb"] });
      void qc.invalidateQueries({ queryKey: gmKeys.inbox });
      void qc.invalidateQueries({ queryKey: trKeys.all });
      void qc.invalidateQueries({ queryKey: ["fd"] });
      onDone?.();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  const cashboxes = (sources.data ?? []).filter((a) => a.kind === "cashbox" && a.currency === cur);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={`غرامة على العميل (${cur})`}
          hint="صفر = مش هيدفع حاجة"
          inputMode="decimal"
          dir="ltr"
          value={f.cfee}
          onChange={(e) => set({ cfee: e.target.value })}
        />
        <TextField
          label={`الفندق / المورد هياخد (${cur})`}
          hint="صفر = مش هياخد حاجة"
          inputMode="decimal"
          dir="ltr"
          value={f.sfee}
          onChange={(e) => set({ sfee: e.target.value })}
        />
      </div>
      <ul className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
        {m.back > 0 && (
          <li>
            يرجع للعميل <b className="tabular-nums">{formatMoney(m.back, cur)}</b>
          </li>
        )}
        {m.owes > 0 && (
          <li>
            العميل عليه <b className="tabular-nums">{formatMoney(m.owes, cur)}</b> غرامة — بتتخصم من
            رصيده لو عنده، والباقي يظهر عليه في كشف الحساب.
          </li>
        )}
        {m.back === 0 && m.owes === 0 && <li>حساب العميل مقفول على الحجز ده.</li>}
        <li>
          المورد هياخد <b className="tabular-nums">{formatMoney(sf, cur)}</b> — بعد «تمام» يظهر في
          «مستحقات الدفع» في حساب المورد.
        </li>
        {sf > cf && (
          <li className="text-bad">تنبيه: المورد هياخد أكتر من غرامة العميل — الفرق خسارة.</li>
        )}
      </ul>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">فلوس العميل هتعمل إيه؟</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <WayButton
            on={f.way === "balance"}
            icon={Wallet}
            title="تفضل رصيد ليه عندنا"
            text="يتخصم منها في حجز جاي أو يسحبها بعدين"
            onClick={() => set({ way: "balance" })}
          />
          <WayButton
            on={f.way === "refund"}
            icon={Landmark}
            title="نرجّعهاله — طلب تحويل"
            text="بيروح للمدير العام يوافق، والحسابات تحوّل"
            disabled={m.maxRefund <= 0}
            onClick={() => set({ way: "refund", refund: f.refund || String(m.maxRefund) })}
          />
        </div>
      </fieldset>
      {f.way === "refund" && (
        <div className="space-y-3 rounded-lg border p-3">
          {c.open_withdrawal && (
            <p className="text-sm text-bad">
              فيه طلب سحب مفتوح للعميل ده ({c.open_withdrawal}) — استنى لما يتحوّل أو يتلغي.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={`المبلغ اللي يرجع (${cur})`}
              hint={`أقصى حاجة ${formatMoney(m.maxRefund, cur)}`}
              inputMode="decimal"
              dir="ltr"
              value={f.refund}
              onChange={(e) => set({ refund: e.target.value })}
            />
            <div className="space-y-1.5">
              <span className="text-sm font-medium">يتحوّل منين</span>
              <NativeSelect
                value={f.source}
                onChange={(e) => set({ source: e.target.value as SettleForm["source"] })}
              >
                <option value="bank">البنك</option>
                <option value="cashbox">خزينة</option>
              </NativeSelect>
            </div>
          </div>
          {f.source === "cashbox" ? (
            <NativeSelect value={f.cashbox} onChange={(e) => set({ cashbox: e.target.value })}>
              <option value="">اختار الخزينة</option>
              {cashboxes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          ) : payee.data && !f.payeeAccount ? (
            <p className="text-sm">
              على حساب العميل المتسجل: <b>{payee.data.holder}</b> · {payee.data.bank} ·{" "}
              <span dir="ltr">{payee.data.number}</span>{" "}
              <button
                type="button"
                className="text-primary underline"
                onClick={() =>
                  set({
                    payeeName: payee.data?.holder ?? "",
                    payeeBank: payee.data?.bank ?? "",
                    payeeAccount: payee.data?.number ?? "",
                  })
                }
              >
                غيّره
              </button>
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField
                label="اسم صاحب الحساب"
                value={f.payeeName}
                onChange={(e) => set({ payeeName: e.target.value })}
              />
              <TextField
                label="البنك / المحفظة"
                value={f.payeeBank}
                onChange={(e) => set({ payeeBank: e.target.value })}
              />
              <TextField
                label="رقم الحساب / المحفظة"
                dir="ltr"
                value={f.payeeAccount}
                onChange={(e) => set({ payeeAccount: e.target.value })}
              />
            </div>
          )}
        </div>
      )}
      <TextField
        label="ملاحظة (اختياري)"
        value={f.note}
        onChange={(e) => set({ note: e.target.value })}
      />
      <FormError message={error} />
      <div className="flex justify-end">
        <Button type="submit" disabled={save.isPending}>
          <CheckCircle2 className="size-4" />
          تمام
        </Button>
      </div>
    </form>
  );
}

export function WayButton({
  on,
  icon: Icon,
  title,
  text,
  disabled,
  onClick,
}: {
  on: boolean;
  icon: typeof Wallet;
  title: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex items-start gap-2 rounded-lg border p-3 text-start text-sm transition-colors disabled:opacity-50",
        on ? "border-primary bg-primary/10" : "hover:bg-muted/50",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span>
        <b className="block">{title}</b>
        <span className="text-xs text-muted-foreground">{text}</span>
      </span>
    </button>
  );
}
