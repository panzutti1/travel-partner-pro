// «الدفع» in «إنشاء حجز»: «الدفع مش دلوقتي» (the date the customer pays) or «العميل هيدفع دلوقتي»
// (any amount from his balance, by bank transfer and/or cash; the rest's way and date). How and when
// we pay the hotel / supplier isn't shown here — that's finance's schedule.
import { useQuery } from "@tanstack/react-query";
import { Banknote, Building2, CalendarClock, Landmark, PiggyBank, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { accountsQuery, methodsQuery } from "@/features/hotel-bookings/api";
import { quoteQuery } from "@/features/fx/api";
import { toBooking } from "@/features/fx/model";
import { balanceQuery, termsQuery } from "@/features/payments/api";
import { addDays, todayIso } from "@/features/operations/model";
import { type Line, type Pax } from "./model";
import {
  linePays,
  lineSupplier,
  paySummary,
  restWays,
  splitEvenly,
  type LinePay,
  type PayFx,
  type PayState,
  type RestWay,
} from "./payment";
import { Label } from "./trip-parts";
import { InstallmentsEditor, OneOrMany } from "./Installments";
import { collectionOptionsQuery } from "./collection-api";
import { CollectionPick } from "./CollectionPick";

/** Everything the page needs to check and send the payment. */
export function usePayment(
  lines: readonly Line[],
  pax: readonly Pax[],
  pay: PayState,
  customerId: string | null,
  currency: string,
  /** adding services to a booking (owner 2026-11-25): what the customer already owes on it joins the total, so
   *  there is ONE payment for everything */
  before = 0,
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
  const collectors = useQuery(collectionOptionsQuery(null, lines, pax));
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
  const rows: LinePay[] = [
    ...linePays(lines, pax, terms.data).map((r) => {
      const collector = collectors.data?.find((o) => o.key === String(r.key));
      return collector ? { ...r, collector } : r;
    }),
    ...(before > 0
      ? [{ key: -1, total: before, currency, terms: null, arrivalOk: false, hotelCap: 0 }]
      : []),
  ];
  return {
    rows,
    collectionOptions: collectors.data ?? [],
    collectionError: collectors.isError,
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

/** «الدفع مش دلوقتي» (default) or «العميل هيدفع دلوقتي». */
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
      {opt(false, "الدفع مش دلوقتي", "تحدد العميل هيدفع إمتى")}
      {opt(true, "العميل هيدفع دلوقتي", "أي مبلغ — من رصيده، تحويل أو كاش")}
    </div>
  );
}

/** A date with quick picks (tomorrow, a week, the day before / on the trip). */
function DueDate({
  label,
  value,
  onChange,
  start,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  start: string;
}) {
  const today = todayIso();
  const picks = [
    ["بكره", addDays(today, 1)],
    ["بعد أسبوع", addDays(today, 7)],
    ...(start > today
      ? [
          ["قبل السفر بيوم", addDays(start, -1)],
          ["يوم السفر", start],
        ]
      : []),
  ].filter(([, d], i, all) => d! >= today && all.findIndex((x) => x[1] === d) === i);
  return (
    <div className="space-y-1.5">
      <label className="block max-w-56">
        <Label>{label}</Label>
        <Input
          aria-label={label}
          type="date"
          dir="ltr"
          min={today}
          className="h-9"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {picks.map(([k, d]) => (
          <button
            key={k}
            type="button"
            onClick={() => onChange(d!)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted",
              value === d && "border-primary bg-primary/5 text-primary",
            )}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PaymentSection({
  pay,
  onPay,
  state,
  currency,
  customerName,
  start,
  before = 0,
  balanceAllowed = true,
}: {
  pay: PayState;
  onPay: (p: PayState) => void;
  state: ReturnType<typeof usePayment>;
  currency: string;
  customerName: string;
  /** first day of the trip (date picks) */
  start: string;
  /** adding to a booking: what he already owes on it (in the total; one payment, one date, the way required) */
  before?: number;
  balanceAllowed?: boolean;
}) {
  const s = state.summary;
  const money = (n: number) => formatMoney(n, currency);
  const set = (p: Partial<PayState>) => onPay({ ...pay, ...p, collectionScoped: true });
  const ways = restWays(state.rows, currency);
  const pickWay = (w: RestWay) =>
    // on arrival / at the hotel: the date is the trip's first day unless one was picked
    set({
      restWay: w,
      dueDate: (w === "arrival" || w === "hotel") && !pay.dueDate ? start : pay.dueDate,
    });
  const today = todayIso();
  // instalments are in one currency (a booking with lines in two currencies keeps one date)
  const canSplit = !s.other && s.rest > 0 && before <= 0;
  const onSplit = (split: boolean) =>
    set({
      split,
      installments:
        split && pay.installments.length < 2
          ? splitEvenly(s.rest, 2, today, start, [], ways[0]?.key ?? "transfer")
          : pay.installments,
    });

  return (
    <section className="rounded-xl border bg-card shadow-sm" aria-label="الدفع">
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Banknote className="size-4" />
        </span>
        <h3 className="font-semibold">الدفع</h3>
        <span className="ms-auto text-xs text-muted-foreground">الإجمالي {money(s.total)}</span>
      </header>
      {before > 0 && (
        <p className="border-b bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
          عليه قبل الإضافة <b className="tabular-nums text-foreground">{money(before)}</b> + الإضافة{" "}
          <b className="tabular-nums text-foreground">{money(Math.max(0, s.total - before))}</b> ={" "}
          <b className="tabular-nums text-foreground">{money(s.total)}</b> — دفع واحد على الحجز كله
        </p>
      )}

      <div className="space-y-4 p-4">
        {state.collectionError && (
          <p className="text-sm text-bad">
            تعذر تحميل الموردين المرتبطين بالحجز — حدّث الصفحة قبل تحديد دفع عند المورد
          </p>
        )}
        <ModeSwitch now={pay.now} onNow={(now) => set({ now })} />
        {!pay.now ? (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <CalendarClock className="size-4 text-primary" />
              {customerName || "العميل"} هيدفع {money(s.total)} إمتى وإزاي؟
            </p>
            {canSplit && <OneOrMany split={pay.split} onSplit={onSplit} />}
            {s.split ? (
              <InstallmentsEditor
                rows={pay.installments}
                onRows={(installments) => set({ installments })}
                total={s.rest}
                currency={currency}
                ways={ways.map((w) => w.key)}
                today={today}
                start={start}
                allowExtra
                allowLess
                collectionOptions={state.collectionOptions.filter((o) => o.currency === currency)}
              />
            ) : (
              <>
                <WayPick ways={ways} value={pay.restWay} onPick={pickWay} optional={before <= 0} />
                {pay.restWay === "hotel" && (
                  <CollectionPick
                    options={state.collectionOptions.filter((o) => o.currency === currency)}
                    targets={pay.laterTargets}
                    amount={s.planRest + s.planExtra}
                    onChange={(laterTargets) => set({ laterTargets })}
                  />
                )}
                <LaterAmount
                  value={pay.laterAmount ?? ""}
                  onChange={(laterAmount) => set({ laterAmount })}
                  rest={s.rest}
                  money={money}
                />
                <DueDate
                  label="تاريخ الدفع"
                  value={pay.dueDate}
                  onChange={(v) => set({ dueDate: v })}
                  start={start}
                />
              </>
            )}
            {(s.arrival > 0 || (s.planExtra > 0 && s.planWay === "arrival")) && (
              <ArrivalBoxPick
                value={pay.arrivalBox}
                onPick={(arrivalBox) => set({ arrivalBox })}
                amount={money(s.arrival + (s.planWay === "arrival" ? s.planExtra : 0))}
              />
            )}
            <PlanExtraNote extra={s.planExtra} money={money} customerName={customerName} />
            <PlanDebtNote debt={s.planDebt} money={money} customerName={customerName} />
            <p className="text-xs text-muted-foreground">
              الحجز هيتبعت للفندق / المورد على طول، والمواعيد دي بتظهر في ملف الحجز والتحصيل.
            </p>
          </div>
        ) : (
          <>
            <PayNowFields
              pay={pay}
              onPay={onPay}
              state={state}
              currency={currency}
              customerName={customerName}
              total={s.total}
              balanceAllowed={balanceAllowed}
              atSupplier
            />
            {s.supplier > 0 && (
              <CollectionPick
                options={state.collectionOptions.filter((o) => o.currency === currency)}
                targets={pay.supplier.targets}
                amount={s.supplier}
                onChange={(targets) => set({ supplier: { ...pay.supplier, targets } })}
              />
            )}

            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-muted/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">مدفوع دلوقتي</dt>
                <dd className="font-semibold tabular-nums text-primary">{money(s.now)}</dd>
              </div>
              <div className="rounded-lg bg-muted/60 px-3 py-2">
                <dt className="text-xs text-muted-foreground">الباقي</dt>
                <dd className={cn("font-semibold tabular-nums", s.rest > 0 && "text-warn")}>
                  {money(s.rest)}
                </dd>
              </div>
            </dl>
            {s.extra > 0 && (
              <p
                role="status"
                className="flex items-start gap-2 rounded-lg border border-good/40 bg-good/5 p-3 text-sm"
              >
                <PiggyBank className="mt-0.5 size-4 shrink-0 text-good" />
                <span>
                  فيه <b className="tabular-nums">{money(s.extra)}</b> زيادة عن سعر الحجز — هتتحط
                  رصيد لـ{customerName || "العميل"} عندنا.
                </span>
              </p>
            )}
            {s.supplier > 0 && (
              <p className="text-xs text-muted-foreground">
                اللي اتدفع عند المورد ({money(s.supplier)}) بيتسجل إنه اتدفع، والحجز بيتبعت للمورد
                على طول.
              </p>
            )}

            {s.rest > 0 && (
              <div className="space-y-3 rounded-lg border p-3">
                <p className="text-sm font-medium">الباقي ({money(s.rest)}) هيتدفع إزاي؟</p>
                {canSplit && <OneOrMany split={pay.split} onSplit={onSplit} />}
                {s.split ? (
                  <InstallmentsEditor
                    rows={pay.installments}
                    onRows={(installments) => set({ installments })}
                    total={s.rest}
                    currency={currency}
                    ways={ways.map((w) => w.key)}
                    today={today}
                    start={start}
                    allowExtra
                    allowLess
                    collectionOptions={state.collectionOptions.filter(
                      (o) => o.currency === currency,
                    )}
                  />
                ) : (
                  <>
                    <WayPick ways={ways} value={pay.restWay} onPick={pickWay} />
                    {pay.restWay === "hotel" && (
                      <CollectionPick
                        options={state.collectionOptions.filter((o) => o.currency === currency)}
                        targets={pay.laterTargets}
                        amount={s.planRest + s.planExtra}
                        onChange={(laterTargets) => set({ laterTargets })}
                      />
                    )}
                    <LaterAmount
                      value={pay.laterAmount ?? ""}
                      onChange={(laterAmount) => set({ laterAmount })}
                      rest={s.rest}
                      money={money}
                    />
                    {(pay.restWay === "arrival" || pay.restWay === "hotel") && s.later > 0 && (
                      <p className="text-xs text-muted-foreground">
                        {pay.restWay === "arrival" ? "عند الوصول" : "في الفندق"}{" "}
                        <b className="tabular-nums">{money(s.arrival + s.hotel)}</b> — والباقي{" "}
                        <b className="tabular-nums">{money(s.later)}</b> لينا (الخدمة مش بتسمح بأكتر
                        من كده).
                      </p>
                    )}
                    <DueDate
                      label="تاريخ دفع الباقي"
                      value={pay.dueDate}
                      onChange={(v) => set({ dueDate: v })}
                      start={start}
                    />
                  </>
                )}
                {(s.arrival > 0 || (s.planExtra > 0 && s.planWay === "arrival")) && (
                  <ArrivalBoxPick
                    value={pay.arrivalBox}
                    onPick={(arrivalBox) => set({ arrivalBox })}
                    amount={money(s.arrival + (s.planWay === "arrival" ? s.planExtra : 0))}
                  />
                )}
                <PlanExtraNote extra={s.planExtra} money={money} customerName={customerName} />
                <PlanDebtNote debt={s.planDebt} money={money} customerName={customerName} />
              </div>
            )}
          </>
        )}
        {pay.laterTargets?.length ||
        pay.supplier.targets?.length ||
        pay.installments.some((r) => r.targets?.length) ? (
          <dl aria-label="توزيع الدفع" className="space-y-2 border-t pt-3 text-sm">
            {[
              ...(pay.now ? (pay.supplier.targets ?? []) : []),
              ...(s.split
                ? pay.installments.filter((r) => r.way === "hotel").flatMap((r) => r.targets ?? [])
                : pay.restWay === "hotel"
                  ? (pay.laterTargets ?? [])
                  : []),
            ].map((t, i) => {
              const o = state.collectionOptions.find((x) => x.key === t.key);
              return (
                <div key={`${t.key}-${i}`} className="flex flex-wrap justify-between gap-2">
                  <dt>
                    عند {o?.supplier_name ?? "المورد"} · {o?.title}
                  </dt>
                  <dd className="tabular-nums font-medium">{money(Number(t.amount) || 0)}</dd>
                </div>
              );
            })}
            {s.later + s.arrival > 0 && (
              <div className="flex justify-between gap-2">
                <dt>عندنا</dt>
                <dd className="tabular-nums font-medium">{money(s.later + s.arrival)}</dd>
              </div>
            )}
            {s.planDebt > 0 && (
              <div className="flex justify-between gap-2 text-warn">
                <dt>مديونية بلا موعد</dt>
                <dd className="tabular-nums">{money(s.planDebt)}</dd>
              </div>
            )}
          </dl>
        ) : null}
      </div>
    </section>
  );
}

/** «هيدفع كام؟» for one later way: empty = the rest; more = the planned extra (owner 2026-12-15). */
export function LaterAmount({
  value,
  onChange,
  rest,
  money,
}: {
  value: string;
  onChange: (v: string) => void;
  rest: number;
  money: (n: number) => string;
}) {
  return (
    <div className="space-y-1">
      <Label>هيدفع كام؟</Label>
      <Input
        aria-label="هيدفع كام بعدين"
        inputMode="decimal"
        dir="ltr"
        className="h-9 max-w-[12rem] tabular-nums"
        placeholder={String(rest)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="text-xs text-muted-foreground">
        فاضي = الباقي ({money(rest)}). لو كتبت أكتر، الزيادة هتتحط رصيد للعميل لما يدفعها. لو كتبت
        أقل، الفرق بيفضل مديونية على العميل من غير ميعاد.
      </p>
    </div>
  );
}

/** Planned below what is left (owner 2026-12-16): the rest stays owed as the customer's debt, with no date. */
export function PlanDebtNote({
  debt,
  money,
  customerName,
}: {
  debt: number;
  money: (n: number) => string;
  customerName: string;
}) {
  if (!(debt > 0)) return null;
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm"
    >
      <CalendarClock className="mt-0.5 size-4 shrink-0 text-warn" />
      <span>
        <b className="tabular-nums">{money(debt)}</b> هتتسجل مديونية على {customerName || "العميل"}{" "}
        من غير ميعاد (الحجز بسعره، والمورد بتكلفته).
      </span>
    </p>
  );
}

/** The extra planned above the booking: said, like money actually paid above it. */
export function PlanExtraNote({
  extra,
  money,
  customerName,
}: {
  extra: number;
  money: (n: number) => string;
  customerName: string;
}) {
  if (!(extra > 0)) return null;
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-lg border border-good/40 bg-good/5 p-3 text-sm"
    >
      <PiggyBank className="mt-0.5 size-4 shrink-0 text-good" />
      <span>
        فيه <b className="tabular-nums">{money(extra)}</b> زيادة عن سعر الحجز — لما{" "}
        {customerName || "العميل"} يدفعها هتتحط رصيد ليه عندنا (الحجز نفسه بيفضل بسعره).
      </span>
    </p>
  );
}

/**
 * «الدفع عند الوصول»: which of our cashboxes the customer pays into (owner 2026-12-05: «يفتح ليا كل الخزن … أختار خزنة
 * القاهرة مثلاً»). Any active cashbox; «تم التسكين / التنفيذ» records the amount there, waiting for its custodian.
 */
function ArrivalBoxPick({
  value,
  onPick,
  amount,
}: {
  value: string;
  onPick: (id: string) => void;
  amount: string;
}) {
  const accounts = useQuery(accountsQuery);
  const boxes = (accounts.data ?? []).filter((a) => a.kind === "cashbox");
  return (
    <div className="space-y-1 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <Label>العميل هيدفع {amount} عند الوصول — في أنهي خزنة؟</Label>
      <NativeSelect
        aria-label="خزنة الدفع عند الوصول"
        value={value}
        onChange={(e) => onPick(e.target.value)}
      >
        <option value="">اختار الخزنة</option>
        {boxes.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {a.currency ? ` (${a.currency})` : ""}
          </option>
        ))}
      </NativeSelect>
      <p className="text-xs text-muted-foreground">
        أول ما يتعمل «تم التسكين / التنفيذ» المبلغ بيتسجل إنه اتدفع في الخزنة دي، ومسؤولها يأكد إنه
        وصل.
      </p>
    </div>
  );
}

/** How the customer pays (later / the rest): transfer, cash, on arrival, at the hotel. */
function WayPick({
  ways,
  value,
  onPick,
  optional = false,
}: {
  ways: ReturnType<typeof restWays>;
  value: RestWay;
  onPick: (w: RestWay) => void;
  /** nothing now: the way may stay unsaid (tap again to clear) */
  optional?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="هيدفع إزاي" className="grid gap-2 sm:grid-cols-4">
      {ways.map((w) => (
        <button
          key={w.key}
          type="button"
          role="radio"
          aria-checked={value === w.key}
          onClick={() => onPick(optional && value === w.key ? "" : w.key)}
          className={cn(
            "rounded-lg border px-3 py-2 text-start transition-colors",
            value === w.key ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
          )}
        >
          <span className="block text-sm font-medium">{w.label}</span>
          <span className="block text-[11px] text-muted-foreground">{w.hint}</span>
        </button>
      ))}
    </div>
  );
}

/** Balance / bank transfer / cash typed now — «إنشاء حجز» and «سجّل دفعة» on the booking page. */
export function PayNowFields({
  pay,
  onPay,
  state,
  currency,
  customerName,
  total,
  balanceAllowed = true,
  atSupplier = false,
}: {
  pay: PayState;
  onPay: (p: PayState) => void;
  state: Pick<ReturnType<typeof usePayment>, "available" | "curs" | "fx">;
  currency: string;
  customerName: string;
  /** what may be paid at most (the «استخدم الرصيد» fill) */
  total: number;
  /** false on a booking that already exists without `customer_credit.apply` (owner 2026-11-22) */
  balanceAllowed?: boolean;
  /** «عند المورد» paid now — «إنشاء حجز» only (owner 2026-12-08) */
  atSupplier?: boolean;
}) {
  const accounts = useQuery(accountsQuery);
  const methods = useQuery(methodsQuery);
  const all = [...(accounts.data ?? [])].sort(
    (a, b) => Number(b.currency === currency) - Number(a.currency === currency),
  );
  const banks = all.filter((a) => a.kind !== "cashbox");
  const boxes = all.filter((a) => a.kind === "cashbox");
  const otherCur = (c: string) => (c !== currency ? ` (${c})` : "");
  const transferMethods = (methods.data ?? []).filter(
    (m) => m.kind !== "cash" && m.kind !== "hotel_direct" && m.kind !== "other",
  );
  const money = (n: number) => formatMoney(n, currency);
  const set = (p: Partial<PayState>) => onPay({ ...pay, ...p });
  const setT = (p: Partial<PayState["transfer"]>) => set({ transfer: { ...pay.transfer, ...p } });
  const setC = (p: Partial<PayState["cash"]>) => set({ cash: { ...pay.cash, ...p } });
  const s = paySummary([], pay, currency, state.available, state.fx);
  return (
    <div className="space-y-3">
      {state.available > 0 && !balanceAllowed && (
        <p className="flex items-center gap-2 rounded-lg border border-good/40 bg-good/5 p-3 text-sm">
          <PiggyBank className="size-4 text-good" />
          رصيد {customerName || "العميل"} {money(state.available)} — الخصم منه على حجز موجود
          للحسابات أو المدير العام.
        </p>
      )}
      {state.available > 0 && balanceAllowed && (
        <div className="grid items-end gap-2 rounded-lg border border-good/40 bg-good/5 p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
          <p className="flex items-center gap-2 text-sm">
            <PiggyBank className="size-4 text-good" />
            رصيد {customerName || "العميل"}:{" "}
            <b className="tabular-nums">{money(state.available)}</b>
          </p>
          <Amount
            label="خصم من الرصيد"
            value={pay.balance}
            max={state.available}
            onChange={(v) => set({ balance: v })}
          />
          <button
            type="button"
            className="h-9 rounded-md border px-3 text-sm hover:bg-muted"
            onClick={() =>
              set({
                balance: String(
                  Math.min(state.available, Math.max(0, total - s.transfer - s.cash - s.supplier)),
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
          hint={fxHint(pay.transfer.amount, state.curs.transfer, state.fx.transfer, currency)}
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
          <Wallet className="size-4 text-primary" /> كاش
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

      {atSupplier && (
        <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-4">
          <p className="flex items-center gap-2 text-sm font-medium sm:col-span-4">
            <Building2 className="size-4 text-primary" /> عند المورد
          </p>
          <Amount
            label="دفع كام عند الفندق / المورد"
            value={pay.supplier.amount}
            onChange={(v) => set({ supplier: { amount: v } })}
          />
          <p className="self-end text-xs text-muted-foreground sm:col-span-3">
            دفعها للفندق / المورد مباشرة — بتتسجل إنها اتدفعت والحجز بيتبعت للمورد على طول.
          </p>
        </div>
      )}
    </div>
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
