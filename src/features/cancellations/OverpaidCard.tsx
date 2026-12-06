// A paid booking went down (rooms removed, price lowered, hotel changed) and the customer has money back:
// finance decides whether it stays his balance or is refunded by a transfer request (owner 2026-11-29).
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Landmark, Undo2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect, TextField } from "@/components/app/ui";
import { FormError } from "@/features/master-data/components";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { BookingDialog } from "@/features/hotel-bookings/Pipeline";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { sourcesQuery, trKeys } from "@/features/transfer-requests/api";
import { decideOverpaid, payeeQuery, type Overpaid } from "./api";
import { WayButton } from "./CancellationCard";
import { overpaidProblem, overpaidRefund, type OverpaidForm } from "./model";

export function OverpaidCard({ o }: { o: Overpaid }) {
  const [open, setOpen] = useState(false);
  const cur = o.currency;
  return (
    <article className="vx-card space-y-3 rounded-2xl border p-4">
      <header className="flex flex-wrap items-start gap-2">
        <Undo2 className="mt-0.5 size-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">
            يرجع للعميل {formatMoney(o.amount, cur)}{" "}
            <span className="text-sm font-normal text-muted-foreground">· {o.ref}</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            <CustomerLink id={o.customer_id} name={o.customer} />
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          <ExternalLink className="size-4" />
          الحجز
        </Button>
      </header>
      <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
        الحجز قلّ بعد ما العميل دفع: <b>{o.reason || "تعديل الحجز"}</b>
        <span className="block text-xs text-muted-foreground">
          {o.by ?? "—"} · {dateTimeAr(o.at)} — لحد ما تقرر، الفلوس دي محدش يقدر يخصمها أو يسحبها
        </span>
      </p>
      {o.status === "pending" ? (
        <DecideForm o={o} />
      ) : (
        <div className="space-y-1 rounded-lg border border-good/40 bg-good/5 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-good">
            <CheckCircle2 className="size-4" /> اتقرر — {o.decided_by ?? "—"} ·{" "}
            {o.decided_at ? dateTimeAr(o.decided_at) : ""}
          </p>
          <p>
            {o.status === "refund"
              ? `يترد له ${formatMoney(o.refund_amount ?? 0, cur)} — طلب تحويل ${o.request_ref ?? ""}${
                  (o.refund_amount ?? 0) < o.amount
                    ? ` · والباقي ${formatMoney(o.amount - (o.refund_amount ?? 0), cur)} رصيد`
                    : ""
                }`
              : "فضلت رصيد ليه عندنا"}
          </p>
          {o.note && <p className="text-muted-foreground">ملاحظة: {o.note}</p>}
        </div>
      )}
      {open && <BookingDialog id={o.reservation_id} onClose={() => setOpen(false)} />}
    </article>
  );
}

function DecideForm({ o }: { o: Overpaid }) {
  const qc = useQueryClient();
  const cur = o.currency;
  const [f, setF] = useState<OverpaidForm>({
    way: "",
    refund: String(o.amount),
    source: "bank",
    cashbox: "",
    payeeName: "",
    payeeBank: "",
    payeeAccount: "",
    note: "",
  });
  const [error, setError] = useState("");
  const set = (p: Partial<OverpaidForm>) => setF((x) => ({ ...x, ...p }));
  const payee = useQuery({ ...payeeQuery(o.reservation_id), enabled: f.way === "refund" });
  const sources = useQuery({
    ...sourcesQuery,
    enabled: f.way === "refund" && f.source === "cashbox",
  });
  const cashboxes = (sources.data ?? []).filter((a) => a.kind === "cashbox" && a.currency === cur);
  const save = useMutation({
    mutationFn: () => {
      const p = overpaidProblem(o, f, !!payee.data);
      if (p) throw new Error(p);
      return decideOverpaid({
        id: o.id,
        way: f.way as "balance" | "refund",
        refund: overpaidRefund(f),
        note: f.note.trim(),
      });
    },
    onSuccess: (r) => {
      toast.success(
        r.way === "refund"
          ? `تمام — اتعمل طلب تحويل ${r.request_ref ?? ""} لرد الفلوس للعميل`
          : "تمام — الفلوس فضلت رصيد للعميل",
      );
      void qc.invalidateQueries({ queryKey: ["hb"] });
      void qc.invalidateQueries({ queryKey: trKeys.all });
      void qc.invalidateQueries({ queryKey: ["fd"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">الفلوس دي هتعمل إيه؟</legend>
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
            onClick={() => set({ way: "refund" })}
          />
        </div>
      </fieldset>
      {f.way === "refund" && (
        <div className="space-y-3 rounded-lg border p-3">
          {o.open_withdrawal && (
            <p className="text-sm text-bad">
              فيه طلب سحب مفتوح للعميل ده ({o.open_withdrawal}) — استنى لما يتحوّل أو يتلغي.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={`المبلغ اللي يرجع (${cur})`}
              hint={`أقصى حاجة ${formatMoney(o.amount, cur)} — الباقي يفضل رصيد`}
              inputMode="decimal"
              dir="ltr"
              value={f.refund}
              onChange={(e) => set({ refund: e.target.value })}
            />
            <div className="space-y-1.5">
              <span className="text-sm font-medium">يتحوّل منين</span>
              <NativeSelect
                value={f.source}
                onChange={(e) => set({ source: e.target.value as OverpaidForm["source"] })}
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
