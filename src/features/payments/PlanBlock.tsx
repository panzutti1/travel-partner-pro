// «خطة الدفع» in the booking file: the minimum before sending (confirmed or not), the part to
// collect on arrival in our cashbox (with «تحصيل عند الوصول»), and the part paid at the hotel.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Building2, CheckCircle2, Clock, Landmark, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError } from "@/features/master-data/components";
import { formatMoney } from "@/features/operations/model";
import { newKey } from "@/features/finance/model";
import { collectOnArrival, type PaymentPlan } from "./api";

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
  const [amount, setAmount] = useState("");
  const [receiver, setReceiver] = useState("");
  const [key, setKey] = useState(newKey);
  const [error, setError] = useState("");
  const collect = useMutation({
    mutationFn: async () => {
      const v = Number(amount);
      if (!(v > 0)) throw new Error("اكتب المبلغ");
      if (v > outstanding)
        throw new Error(`المبلغ أكبر من المتبقي (${formatMoney(outstanding, p.currency)})`);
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
        {p.arrival_amount > 0 && (
          <Link to="/arrivals" className="text-xs text-primary hover:underline">
            تحصيل الوصول ←
          </Link>
        )}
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
              title={`يدفعه في ${hotelWord}`}
              amount={p.hotel_amount}
              currency={p.currency}
              ok={Boolean(p.hotel_recorded)}
              state={
                p.hotel_recorded ? (
                  <span className="flex items-center gap-1 text-good">
                    <CheckCircle2 className="size-3" /> اتسجل يوم التسكين ({p.hotel_recorded.ref})
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    بيتخصم من حق {hotelWord} ويتسجل يوم التسكين
                  </span>
                )
              }
            />
          )}
        </div>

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
