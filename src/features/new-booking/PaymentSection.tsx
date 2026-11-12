// «الدفع» in «حجز جديد»: per service, what the hotel/supplier terms allow (minimum before sending,
// the rest on arrival in our cashbox, part at the hotel); then what the customer pays now —
// from his balance, by bank transfer and/or cash in a cashbox.
import { useQuery } from "@tanstack/react-query";
import { Banknote, Building2, Landmark, PiggyBank, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { accountsQuery, methodsQuery } from "@/features/hotel-bookings/api";
import { quoteQuery } from "@/features/fx/api";
import { toBooking } from "@/features/fx/model";
import { balanceQuery, termsQuery } from "@/features/payments/api";
import { scheduleText, termsText } from "@/features/payments/model";
import { lineTitle, type Line, type Pax } from "./model";
import {
  linePays,
  lineSupplier,
  paySummary,
  type LinePay,
  type PayFx,
  type PayState,
} from "./payment";
import { Label } from "./trip-parts";

/** Everything the page needs to check and send the payment. */
export function usePayment(
  lines: readonly Line[],
  pax: readonly Pax[],
  pay: PayState,
  customerId: string | null,
  currency: string,
) {
  const hotels = [
    ...new Set(
      lines.flatMap((l) =>
        (l.type === "hotel" || (l.type === "external_hotel" && l.channel === "direct")) && l.hotelId
          ? [l.hotelId]
          : [],
      ),
    ),
  ];
  const parties = [...new Set(lines.map(lineSupplier).filter(Boolean))];
  const terms = useQuery(termsQuery(hotels, parties));
  const balance = useQuery({ ...balanceQuery(customerId ?? ""), enabled: Boolean(customerId) });
  const methods = useQuery(methodsQuery);
  const accounts = useQuery(accountsQuery);
  const curOf = (id: string) =>
    (accounts.data ?? []).find((a) => a.id === id)?.currency ?? currency;
  const tCur = curOf(pay.transfer.account);
  const cCur = curOf(pay.cash.account);
  // a payment into an account in another currency counts at today's rate
  const tq = useQuery({ ...quoteQuery(currency, tCur), enabled: tCur !== currency });
  const cq = useQuery({ ...quoteQuery(currency, cCur), enabled: cCur !== currency });
  const fx: PayFx = {
    transfer: tCur === currency ? 1 : (tq.data ?? 0),
    cash: cCur === currency ? 1 : (cq.data ?? 0),
  };
  const available = customerId ? (balance.data?.[currency] ?? 0) : 0;
  const rows = linePays(lines, pax, pay, terms.data);
  return {
    rows,
    available,
    fx,
    curs: { transfer: tCur, cash: cCur },
    summary: paySummary(rows, pay, currency, available, fx),
    cashMethod: (methods.data ?? []).find((m) => m.kind === "cash")?.id ?? "",
  };
}

const small = "h-9 tabular-nums";

function Amount({
  label,
  value,
  onChange,
  hint,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string | undefined;
  max?: number;
}) {
  return (
    <label className="block min-w-0">
      <Label>{label}</Label>
      <Input
        aria-label={label}
        type="number"
        dir="ltr"
        min={0}
        max={max}
        className={small}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <span className="mt-0.5 block text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

function LineParts({
  line,
  row,
  pay,
  onPay,
}: {
  line: Line;
  row: LinePay;
  pay: PayState;
  onPay: (p: PayState) => void;
}) {
  const t = row.terms;
  const part = pay.parts[line.key] ?? { arrival: "", hotel: "" };
  const setPart = (p: Partial<typeof part>) =>
    onPay({ ...pay, parts: { ...pay.parts, [line.key]: { ...part, ...p } } });
  const total = row.total;
  const arrivalOk = Boolean(t?.arrival_account_id);
  const hotelOk = Boolean(t && t.hotel_pay !== "none");
  const word = line.type === "hotel" || line.type === "external_hotel" ? "الفندق" : "المورد";
  const later = t && total !== null ? Math.round(total * (100 - t.min_prepay_pct)) / 100 : 0;
  return (
    <li className="space-y-2 px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{lineTitle(line)}</span>
        <span className="tabular-nums">
          {total !== null ? formatMoney(total, row.currency) : "—"}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {t ? termsText(t) || "مفيش شروط خاصة" : "مفيش شروط دفع — أي دفعة تكفي عشان يتبعت"}
      </p>
      {t && t.supplier_schedule.length > 0 && (
        <p className="text-xs text-muted-foreground">
          إحنا بندفع لـ{word}: {scheduleText(t.supplier_schedule)}
        </p>
      )}
      {(arrivalOk || hotelOk) && total !== null && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {arrivalOk && (
            <Amount
              label={`عند الوصول (${t!.arrival_account_name ?? "الخزنة"})`}
              value={part.arrival}
              max={later}
              onChange={(v) => setPart({ arrival: v })}
              hint={`لحد ${formatMoney(Math.max(0, later - row.hotel), row.currency)}`}
            />
          )}
          {hotelOk && (
            <Amount
              label={`يدفعه في ${word}`}
              value={part.hotel}
              onChange={(v) => setPart({ hotel: v })}
              hint={`لحد ${formatMoney(Math.min(Math.round(total * t!.hotel_max_pct) / 100, later - row.arrival), row.currency)} — من حق ${word}`}
            />
          )}
          {arrivalOk && (
            <button
              type="button"
              className="self-center justify-self-start rounded-full border px-3 py-1 text-xs hover:bg-muted"
              onClick={() =>
                setPart({
                  arrival: String(Math.max(0, Math.round((later - row.hotel) * 100) / 100)),
                })
              }
            >
              الباقي كله عند الوصول
            </button>
          )}
        </div>
      )}
      {row.problem ? (
        <p className="text-xs text-bad">{row.problem}</p>
      ) : (
        row.beforeSend > 0 && (
          <p className="text-xs">
            قبل الإرسال لازم يوصلنا{" "}
            <b className="tabular-nums">{formatMoney(row.beforeSend, row.currency)}</b>
            {t && t.min_prepay_pct > 0 ? ` (${t.min_prepay_pct}% مقدم)` : ""}
          </p>
        )
      )}
    </li>
  );
}

/** «الدفع بعدين» (default) or «العميل هيدفع دلوقتي». */
function ModeSwitch({ now, onNow }: { now: boolean; onNow: (v: boolean) => void }) {
  const opt = (v: boolean, title: string, hint: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={now === v}
      onClick={() => onNow(v)}
      className={cn(
        "rounded-lg border px-3 py-2 text-start transition-colors",
        now === v ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
      )}
    >
      <span className="block text-sm font-medium">{title}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </button>
  );
  return (
    <div role="radiogroup" aria-label="الدفع" className="grid gap-2 sm:grid-cols-2">
      {opt(false, "حجز مبدئي — الدفع بعدين", "تحدد الدفع من ملف الحجز قبل ما يتبعت")}
      {opt(true, "العميل هيدفع دلوقتي", "رصيد، تحويل، كاش، أو جزء عند الوصول / في الفندق")}
    </div>
  );
}

export function PaymentSection({
  lines,
  pay,
  onPay,
  now: payNow,
  onNow,
  state,
  currency,
  customerName,
}: {
  lines: readonly Line[];
  pay: PayState;
  onPay: (p: PayState) => void;
  now: boolean;
  onNow: (v: boolean) => void;
  state: ReturnType<typeof usePayment>;
  currency: string;
  customerName: string;
}) {
  const accounts = useQuery(accountsQuery);
  const methods = useQuery(methodsQuery);
  // the booking's currency first; accounts in other currencies take the money at today's rate
  const all = [...(accounts.data ?? [])].sort(
    (a, b) => Number(b.currency === currency) - Number(a.currency === currency),
  );
  const banks = all.filter((a) => a.kind !== "cashbox");
  const boxes = all.filter((a) => a.kind === "cashbox");
  const otherCur = (c: string) => (c !== currency ? ` (${c})` : "");
  const transferMethods = (methods.data ?? []).filter(
    (m) => m.kind !== "cash" && m.kind !== "hotel_direct" && m.kind !== "other",
  );
  const s = state.summary;
  const setT = (p: Partial<PayState["transfer"]>) =>
    onPay({ ...pay, transfer: { ...pay.transfer, ...p } });
  const setC = (p: Partial<PayState["cash"]>) => onPay({ ...pay, cash: { ...pay.cash, ...p } });

  return (
    <section className="rounded-xl border bg-card shadow-sm" aria-label="الدفع">
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Banknote className="size-4" />
        </span>
        <h3 className="font-semibold">الدفع</h3>
        <span className="ms-auto text-xs text-muted-foreground">
          الإجمالي {formatMoney(s.total, currency)}
        </span>
      </header>

      <div className="space-y-4 p-4">
        <ModeSwitch now={payNow} onNow={onNow} />
        {!payNow ? (
          <div className="space-y-2">
            <ul className="divide-y rounded-lg border text-sm">
              {lines.map((l, i) => {
                const r = state.rows[i]!;
                return (
                  <li
                    key={l.key}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2"
                  >
                    <span className="font-medium">{lineTitle(l)}</span>
                    <span className="text-xs text-muted-foreground">
                      {r.terms ? termsText(r.terms) || "مفيش شروط خاصة" : "أي دفعة تكفي عشان يتبعت"}
                      {r.terms && r.terms.supplier_schedule.length > 0 && (
                        <span className="block">
                          إحنا بندفع: {scheduleText(r.terms.supplier_schedule)}
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">
              الحجز هيتسجل في «حجز مبدئي». تقدر تبعت للعميل فاوتشر مبدئي وعرض السعر، وبعدين من ملف
              الحجز تسجل الدفع وتخصم من رصيده وتحدد اللي يتدفع عند الوصول أو في الفندق — ولما الدفع
              يكمل الحجز يتبعت للمورد.
            </p>
          </div>
        ) : (
          <>
            <ul className="divide-y rounded-lg border">
              {lines.map((l, i) => (
                <LineParts key={l.key} line={l} row={state.rows[i]!} pay={pay} onPay={onPay} />
              ))}
            </ul>

            <div className="space-y-3">
              <p className="text-sm font-semibold">العميل هيدفع دلوقتي</p>

              {state.available > 0 && (
                <div className="grid items-end gap-2 rounded-lg border border-good/40 bg-good/5 p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
                  <p className="flex items-center gap-2 text-sm">
                    <PiggyBank className="size-4 text-good" />
                    رصيد {customerName || "العميل"}:{" "}
                    <b className="tabular-nums">{formatMoney(state.available, currency)}</b>
                  </p>
                  <Amount
                    label="خصم من الرصيد"
                    value={pay.balance}
                    max={state.available}
                    onChange={(v) => onPay({ ...pay, balance: v })}
                  />
                  <button
                    type="button"
                    className="h-9 rounded-md border px-3 text-sm hover:bg-muted"
                    onClick={() =>
                      onPay({
                        ...pay,
                        balance: String(
                          Math.min(state.available, Math.max(0, s.toUs - s.transfer - s.cash)),
                        ),
                      })
                    }
                  >
                    استخدم الرصيد
                  </button>
                </div>
              )}

              <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-4">
                <p className="flex items-center gap-2 text-sm font-medium sm:col-span-4">
                  <Landmark className="size-4 text-primary" /> تحويل بنكي / محفظة
                </p>
                <Amount
                  label={`مبلغ التحويل${otherCur(state.curs.transfer)}`}
                  value={pay.transfer.amount}
                  onChange={(v) => setT({ amount: v })}
                  hint={fxHint(
                    pay.transfer.amount,
                    state.curs.transfer,
                    state.fx.transfer,
                    currency,
                  )}
                />
                <label className="block min-w-0">
                  <Label>اتحول على</Label>
                  <NativeSelect
                    aria-label="حساب التحويل"
                    className="h-9"
                    value={pay.transfer.account}
                    onChange={(e) => setT({ account: e.target.value })}
                  >
                    <option value="">اختار الحساب</option>
                    {banks.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.account_number ? ` ${a.account_number}` : ""}
                        {otherCur(a.currency)}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className="block min-w-0">
                  <Label>الطريقة</Label>
                  <NativeSelect
                    aria-label="طريقة التحويل"
                    className="h-9"
                    value={pay.transfer.method}
                    onChange={(e) => setT({ method: e.target.value })}
                  >
                    <option value="">اختار</option>
                    {transferMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name_ar}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className="block min-w-0">
                  <Label>رقم التحويل</Label>
                  <Input
                    aria-label="رقم التحويل"
                    dir="ltr"
                    maxLength={80}
                    className="h-9"
                    value={pay.transfer.ref}
                    onChange={(e) => setT({ ref: e.target.value })}
                  />
                </label>
              </div>

              <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-4">
                <p className="flex items-center gap-2 text-sm font-medium sm:col-span-4">
                  <Wallet className="size-4 text-primary" /> كاش في خزنتنا
                </p>
                <Amount
                  label={`مبلغ الكاش${otherCur(state.curs.cash)}`}
                  value={pay.cash.amount}
                  onChange={(v) => setC({ amount: v })}
                  hint={fxHint(pay.cash.amount, state.curs.cash, state.fx.cash, currency)}
                />
                <label className="block min-w-0">
                  <Label>الخزنة</Label>
                  <NativeSelect
                    aria-label="خزنة الكاش"
                    className="h-9"
                    value={pay.cash.account}
                    onChange={(e) => setC({ account: e.target.value })}
                  >
                    <option value="">اختار الخزنة</option>
                    {boxes.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {otherCur(a.currency)}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <label className="block min-w-0 sm:col-span-2">
                  <Label>اسم اللي استلم</Label>
                  <Input
                    aria-label="مستلم الكاش"
                    maxLength={120}
                    className="h-9"
                    value={pay.cash.receiver}
                    onChange={(e) => setC({ receiver: e.target.value })}
                  />
                </label>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              {[
                ["دلوقتي", s.now, "text-primary"],
                // paying more now lowers what is left for arrival
                ["عند الوصول", Math.max(0, s.arrival - Math.max(0, s.now - s.toUs)), ""],
                ["في الفندق / المورد", s.hotel, ""],
                ["باقي لينا بعدين", Math.max(0, Math.round((s.toUs - s.now) * 100) / 100), ""],
              ].map(([k, v, c]) => (
                <div key={k as string} className="rounded-lg bg-muted/60 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className={cn("font-semibold tabular-nums", c as string)}>
                    {formatMoney(v as number, currency)}
                  </dd>
                </div>
              ))}
            </dl>
            {s.short > 0 || (s.needsAny && s.now <= 0) ? (
              <p className="flex items-start gap-1.5 rounded-md bg-warn/10 px-3 py-2 text-xs">
                <Building2 className="mt-0.5 size-3.5 shrink-0" />
                {s.short > 0
                  ? `ناقص ${formatMoney(s.short, currency)} عشان الحجز يتبعت.`
                  : "لسه مفيش دفعة عشان الحجز يتبعت."}{" "}
                تقدر تحجز دلوقتي والحجز هيستنى في «حجز مبدئي» لحد ما الدفع يكمل ويتأكد.
              </p>
            ) : (
              s.now > 0 && (
                <p className="text-xs text-good">
                  {s.transfer > 0
                    ? "المقدم كامل — بعد ما الحسابات تأكد التحويل الحجز يقدر يتبعت."
                    : "المقدم كامل — الحجز يقدر يتبعت."}
                </p>
              )
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** «= 30.00 USD بسعر 50» under an amount typed in another currency. */
function fxHint(typed: string, accCur: string, rate: number, currency: string): string | undefined {
  if (accCur === currency) return undefined;
  if (!(rate > 0)) return "مفيش سعر صرف النهارده — اسأل الحسابات";
  const v = Number(typed.replace(/,/g, ""));
  const per = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(rate);
  return v > 0
    ? `= ${formatMoney(toBooking(v, rate), currency)} (1 ${currency} = ${per} ${accCur})`
    : `1 ${currency} = ${per} ${accCur}`;
}
