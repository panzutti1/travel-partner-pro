// «خطة الدفع» in the booking file: the minimum before sending (confirmed or not), the part to
// collect on arrival in our cashbox (with «تحصيل عند الوصول»), and the part paid at the hotel.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Building2, CheckCircle2, Clock, Landmark, Pencil, PiggyBank, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { accountsQuery } from "@/features/hotel-bookings/api";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import {
  balanceQuery,
  collectOnArrival,
  payKeys,
  setPlan,
  spendBalance,
  type PaymentPlan,
} from "./api";
import { planProblem, termsLimits, termsText } from "./model";

/** How the planned extra is paid, in the booking page's words. */
export const EXTRA_WAY = {
  transfer: "تحويل",
  cash: "كاش",
  arrival: "عند الوصول",
  hotel: "عند المورد",
} as const;

/** A plan above what is left: cut from the supplier's part first, then arrival (= `ops_private.pay_plan_change`). */
export function planFit(arrival: number, hotel: number, outstanding: number) {
  const r = (x: number) => Math.round(x * 100) / 100;
  const a = Number.isFinite(arrival) ? Math.max(0, arrival) : 0;
  const h = Number.isFinite(hotel) ? Math.max(0, hotel) : 0;
  const extra = Math.max(0, r(a + h - Math.max(0, outstanding)));
  const cutH = Math.min(h, extra);
  return { arrival: Math.max(0, r(a - (extra - cutH))), hotel: r(h - cutH), extra };
}

function Tile({
  icon,
  title,
  amount,
  currency,
  state,
  ok,
}: {
  icon: React.ReactNode;
  title: string;
  amount: number;
  currency: string;
  state: React.ReactNode;
  ok?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border p-3", ok && "border-good/40 bg-good/5")}>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon} {title}
      </p>
      <p className="text-lg font-bold tabular-nums">{formatMoney(amount, currency)}</p>
      <p className="text-xs">{state}</p>
    </div>
  );
}

/** «غيّر طريقة الدفع»: before sending, how much is left for arrival and how much is paid at the hotel. */
function PlanEditor({
  id,
  plan: p,
  outstanding,
  hotelWord,
  onDone,
  onClose,
}: {
  id: string;
  plan: PaymentPlan;
  outstanding: number;
  hotelWord: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const t = p.terms;
  const l = termsLimits(t, p.total);
  const [arrival, setArrival] = useState(p.arrival_amount ? String(p.arrival_amount) : "");
  const [hotel, setHotel] = useState(p.hotel_amount ? String(p.hotel_amount) : "");
  // the cashbox the customer pays into on arrival — any active cashbox (owner 2026-12-05)
  const [box, setBox] = useState(p.arrival_account_id ?? t?.arrival_account_id ?? "");
  const accounts = useQuery(accountsQuery);
  const boxes = (accounts.data ?? []).filter((x) => x.kind === "cashbox");
  const [error, setError] = useState("");
  const a = Number(arrival || 0);
  const h = Number(hotel || 0);
  // more than what is left (owner 2026-12-15): what fits is the plan (cut from the supplier's part first, like the
  // server), the rest is planned as the customer's balance
  const fit = planFit(a, h, outstanding);
  const save = useMutation({
    mutationFn: async () => {
      if (!Number.isFinite(a) || !Number.isFinite(h)) throw new Error("اكتب المبالغ أرقام بس");
      const bad = planProblem(t, p.total, fit.arrival, fit.hotel);
      if (bad) throw new Error(bad);
      if (a > 0 && !box) throw new Error("اختار الخزنة اللي العميل هيدفع فيها عند الوصول");
      await setPlan(id, a, h, a > 0 ? box : "");
    },
    onSuccess: () => {
      toast.success(
        "اتحفظت طريقة الدفع" +
          (fit.extra > 0
            ? ` — ومتوقع ${formatMoney(fit.extra, p.currency)} زيادة رصيد للعميل`
            : ""),
      );
      onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  if (!l) return null;
  const restLater = Math.max(0, Math.min(l.later, outstanding) - (l.hotel ? h : 0));
  return (
    <form
      className="space-y-3 border-t pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <p className="text-xs text-muted-foreground">{termsText(t)}</p>
      <div className="grid items-end gap-2 sm:grid-cols-3">
        {l.arrival && (
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">عند الوصول</span>
            <Input
              aria-label="المبلغ عند الوصول"
              type="number"
              dir="ltr"
              min={0}
              className="h-9 tabular-nums"
              value={arrival}
              onChange={(e) => setArrival(e.target.value)}
            />
            <button
              type="button"
              className="mt-1 text-xs text-primary hover:underline"
              onClick={() => setArrival(String(Math.round(restLater * 100) / 100))}
            >
              الباقي كله عند الوصول ({formatMoney(restLater, p.currency)})
            </button>
            {a > 0 && (
              <NativeSelect
                aria-label="خزنة الدفع عند الوصول"
                className="mt-1 h-9"
                value={box}
                onChange={(e) => setBox(e.target.value)}
              >
                <option value="">في أنهي خزنة؟</option>
                {boxes.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.currency ? ` (${x.currency})` : ""}
                  </option>
                ))}
              </NativeSelect>
            )}
          </label>
        )}
        {l.hotel && (
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">
              يتحصّل عند المورد ({hotelWord})
            </span>
            <Input
              aria-label={`المبلغ في ${hotelWord}`}
              type="number"
              dir="ltr"
              min={0}
              className="h-9 tabular-nums"
              value={hotel}
              onChange={(e) => setHotel(e.target.value)}
            />
            <span className="mt-1 block text-xs text-muted-foreground">
              لحد {formatMoney(l.hotelMax, p.currency)} — بيتخصم من حق {hotelWord}، والزيادة عن حقه
              بتتخصم من اللي علينا له
            </span>
          </label>
        )}
        <div className="flex gap-2 sm:self-start sm:pt-5">
          <Button type="submit" disabled={save.isPending}>
            حفظ
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </div>
      {fit.extra > 0 && (
        <p role="status" className="rounded-md border border-good/40 bg-good/5 p-2 text-xs">
          فيه <b className="tabular-nums">{formatMoney(fit.extra, p.currency)}</b> زيادة عن الباقي
          على العميل ({formatMoney(outstanding, p.currency)}) — لما يدفعها هتتحط رصيد ليه عندنا.
        </p>
      )}
      <FormError message={error} />
    </form>
  );
}

export function PlanBlock({
  id,
  plan: p,
  stage,
  outstanding,
  canCollect,
  hotelWord,
  onDone,
}: {
  id: string;
  plan: PaymentPlan;
  stage: string;
  outstanding: number;
  canCollect: boolean;
  hotelWord: string;
  onDone: () => void;
}) {
  const left = Math.max(0, Math.round((p.arrival_amount - p.arrival_collected) * 100) / 100);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const canEdit = p.editable;
  const [amount, setAmount] = useState("");
  const [receiver, setReceiver] = useState("");
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState("");
  const collect = useMutation({
    mutationFn: async () => {
      const v = Number(amount);
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      // more than what is left (owner 2026-12-07): the extra becomes the customer's balance
      if (receiver.trim().length < 2) throw new Error("اكتب اسم اللي استلم الفلوس في الخزنة");
      await collectOnArrival({ key, id, amount: v, receiver: receiver.trim(), note: "" });
    },
    onSuccess: () => {
      toast.success("اتسجل التحصيل — مستني تأكيد مسؤول الخزنة");
      setKey(newKey());
      setOpen(false);
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التحصيل"),
  });
  const prepayOk = p.confirmed >= p.prepay_min;

  return (
    <section className="rounded-lg border" aria-label="خطة الدفع">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
        <h3 className="flex items-center gap-2 font-semibold">
          <Landmark className="size-4" /> خطة الدفع
        </h3>
        <span className="flex items-center gap-3">
          {canEdit && !editing && (
            <button
              type="button"
              className="flex items-center gap-1 text-xs text-primary hover:underline"
              onClick={() => setEditing(true)}
            >
              <Pencil className="size-3" /> غيّر طريقة الدفع
            </button>
          )}
          {p.arrival_amount > 0 && (
            <Link to="/arrivals" className="text-xs text-primary hover:underline">
              تحصيل الوصول ←
            </Link>
          )}
        </span>
      </header>
      <div className="space-y-3 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <Tile
            icon={<Landmark className="size-3.5" />}
            title={`مقدم قبل الإرسال${p.prepay_pct > 0 ? ` (${p.prepay_pct}%)` : ""}`}
            amount={p.prepay_min}
            currency={p.currency}
            ok={prepayOk && p.prepay_min > 0}
            state={
              p.prepay_min <= 0 ? (
                "مفيش مقدم محدد"
              ) : prepayOk ? (
                <span className="text-good">مدفوع ومتأكد</span>
              ) : (
                <span className="text-warn">
                  المتأكد {formatMoney(p.confirmed, p.currency)} — ناقص{" "}
                  {formatMoney(p.prepay_min - p.confirmed, p.currency)}
                </span>
              )
            }
          />
          {p.arrival_amount > 0 && (
            <Tile
              icon={<Wallet className="size-3.5" />}
              title={`عند الوصول — ${p.arrival_account_name ?? "الخزنة"}`}
              amount={p.arrival_amount}
              currency={p.currency}
              ok={left <= 0 && p.arrival_pending <= 0}
              state={
                <>
                  {p.arrival_collected > 0 && (
                    <span className="block">
                      اتحصّل {formatMoney(p.arrival_collected, p.currency)}
                    </span>
                  )}
                  {p.arrival_pending > 0 && (
                    <span className="flex items-center gap-1 text-warn">
                      <Clock className="size-3" /> {formatMoney(p.arrival_pending, p.currency)}{" "}
                      مستني تأكيد {p.custodian ?? "مسؤول الخزنة"}
                    </span>
                  )}
                  {p.arrival_collected <= 0 && (
                    <span className="text-muted-foreground">
                      مسؤول الخزنة: {p.custodian ?? "الحسابات"}
                    </span>
                  )}
                </>
              }
            />
          )}
          {p.hotel_amount > 0 && (
            <Tile
              icon={<Building2 className="size-3.5" />}
              title={`يتحصّل عند المورد (${hotelWord})`}
              amount={p.hotel_amount}
              currency={p.currency}
              ok={Boolean(p.hotel_recorded)}
              state={
                p.hotel_recorded ? (
                  <span className="flex items-center gap-1 text-good">
                    <CheckCircle2 className="size-3" /> اتسجل مع التسكين / التنفيذ (
                    {p.hotel_recorded.ref})
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    بيتسجل مع «تم التسكين / التنفيذ» بالمبلغ اللي اتحصّل فعلًا
                  </span>
                )
              }
            />
          )}
        </div>

        {p.extra_left > 0 && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-lg border border-good/40 bg-good/5 p-3 text-sm"
          >
            <PiggyBank className="mt-0.5 size-4 shrink-0 text-good" />
            <span>
              متوقع العميل يدفع{" "}
              <b className="tabular-nums">{formatMoney(p.extra_left, p.currency)}</b> زيادة عن الحجز
              {p.extra_way ? ` (${EXTRA_WAY[p.extra_way]})` : ""} — لما يدفعها هتتحط رصيد ليه عندنا.
            </span>
          </p>
        )}

        {editing && (
          <PlanEditor
            id={id}
            plan={p}
            outstanding={outstanding}
            hotelWord={hotelWord}
            onDone={onDone}
            onClose={() => setEditing(false)}
          />
        )}

        {canCollect && p.arrival_amount > 0 && stage !== "cancelled" && outstanding > 0 && (
          <div className="border-t pt-3">
            {!open ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAmount(String(Math.min(left || outstanding, outstanding)));
                  setOpen(true);
                }}
              >
                <Wallet className="size-4" /> تحصيل عند الوصول
              </Button>
            ) : (
              <form
                className="grid items-end gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError("");
                  collect.mutate();
                }}
              >
                <label className="block">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    المبلغ ({p.currency})
                  </span>
                  <Input
                    aria-label="مبلغ التحصيل"
                    type="number"
                    dir="ltr"
                    min={0}
                    className="h-9 tabular-nums"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    اتسلم في {p.arrival_account_name ?? "الخزنة"} — اسم المستلم
                  </span>
                  <Input
                    aria-label="اسم المستلم في الخزنة"
                    maxLength={120}
                    className="h-9"
                    value={receiver}
                    onChange={(e) => setReceiver(e.target.value)}
                  />
                </label>
                <Button type="submit" disabled={collect.isPending}>
                  سجّل التحصيل
                </Button>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  إلغاء
                </Button>
                <div className="sm:col-span-4">
                  <FormError message={error} />
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** «رصيد العميل» in the booking file: money he paid before and didn't spend — use it on this booking. */
export function BalanceUse({
  id,
  party,
  name,
  currency,
  outstanding,
  onDone,
}: {
  id: string;
  party: string;
  name: string;
  currency: string;
  outstanding: number;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const bal = useQuery(balanceQuery(party));
  const available = bal.data?.[currency] ?? 0;
  const max = Math.round(Math.min(available, outstanding) * 100) / 100;
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const use = useMutation({
    mutationFn: async () => {
      const v = Number(amount || max);
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      if (v > max) throw new Error(`أقصى مبلغ ${formatMoney(max, currency)}`);
      return spendBalance(id, v);
    },
    onSuccess: (used) => {
      toast.success(`اتخصم ${formatMoney(used, currency)} من رصيد ${name}`);
      setAmount("");
      void qc.invalidateQueries({ queryKey: payKeys.balance(party) });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الخصم"),
  });
  if (max <= 0) return null;
  return (
    <form
      className="rounded-lg border border-good/40 bg-good/5 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        use.mutate();
      }}
    >
      <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
        <p className="flex items-center gap-2 text-sm">
          <PiggyBank className="size-4 text-good" />
          <span>
            رصيد <bdi>{name}</bdi>:{" "}
            <b className="tabular-nums">{formatMoney(available, currency)}</b>
          </span>
        </p>
        <Input
          aria-label="الخصم من الرصيد"
          type="number"
          dir="ltr"
          min={0}
          max={max}
          placeholder={String(max)}
          className="h-9 tabular-nums"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={use.isPending}>
          خصم من الرصيد
        </Button>
      </div>
      <FormError message={error} />
    </form>
  );
}
