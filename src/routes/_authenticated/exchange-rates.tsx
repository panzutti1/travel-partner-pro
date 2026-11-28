import { PartyLink } from "@/features/party-net/PartyLink";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  PenLine,
  RefreshCw,
  Scale,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader, SelectField, TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateAr, dateTimeAr } from "@/features/operations/model";
import { newKey, todayCairo } from "@/features/finance/model";
import { accountSummaryQuery } from "@/features/finance/api";
import { Amount } from "@/features/ledger/components";
import { fmt } from "@/features/ledger/model";
import { ledgerKeys } from "@/features/ledger/api";
import {
  exchange,
  fxKeys,
  overviewQuery,
  quoteQuery,
  refreshRates,
  revalQuery,
  revalue,
  setRate,
} from "@/features/fx/api";
import {
  exchangeRate,
  historyTable,
  lastMonthEnd,
  rateChange,
  rateText,
  revalTotals,
  type FxCurrency,
  type FxOverview,
} from "@/features/fx/model";

// «أسعار الصرف والعملات»: today's rates (automatic, or typed by finance), money in other currencies,
// buying/selling currency between our accounts, and the month-end revaluation of foreign balances.
export const Route = createFileRoute("/_authenticated/exchange-rates")({
  head: () => ({
    meta: [
      { title: "أسعار الصرف والعملات — Valley X" },
      { name: "description", content: "سعر الصرف كل يوم وأرصدة العملات وإعادة التقييم." },
    ],
  }),
  component: RatesPage,
});

const rateFmt = (v: number | null) =>
  v === null ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(v);

function RatesPage() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("fx.manage");
  const canExchange = allows("cash_accounts.manage");
  const canPost = allows("ledger.manage");
  const qc = useQueryClient();
  const data = useQuery({ ...overviewQuery, enabled: can });
  const accounts = useQuery({
    ...accountSummaryQuery,
    enabled: can && allows("cash_accounts.view"),
  });
  const [editing, setEditing] = useState<FxCurrency | null>(null);
  const [exchanging, setExchanging] = useState(false);
  const refresh = useMutation({
    mutationFn: refreshRates,
    onSuccess: () => {
      toast.success("الأسعار اتحدّثت");
      void qc.invalidateQueries({ queryKey: fxKeys.all });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر التحديث"),
  });

  if (!can) return <NoAccess what="أسعار الصرف" />;
  const f = data.data;
  const manage = Boolean(f?.can_manage);
  const rateOf = (c: string) =>
    c === "EGP" ? 1 : (f?.currencies.find((x) => x.code === c)?.rate ?? null);
  const foreign = (accounts.data ?? []).filter(
    (a) => a.currency !== "EGP" && a.is_active && !a.code.startsWith("NET-"),
  );

  return (
    <>
      <PageHeader
        title="أسعار الصرف والعملات"
        description="السيستم بيجيب سعر كل عملة لوحده كل يوم، والحسابات تقدر تكتب سعر البنك بدله. الحجز بالدولار يتدفع بالجنيه بسعر اليوم، والدفاتر كلها بتتقري بالجنيه."
        actions={
          <>
            {canExchange && (
              <Button variant="outline" onClick={() => setExchanging(true)} disabled={!f}>
                <ArrowRightLeft className="size-4" /> تحويل عملة بين الخزن
              </Button>
            )}
            {manage && (
              <Button onClick={() => refresh.mutate()} disabled={refresh.isPending}>
                <RefreshCw className={cn("size-4", refresh.isPending && "animate-spin")} /> حدّث من
                الإنترنت
              </Button>
            )}
          </>
        }
      />
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !f ? (
        <Loading label="جارٍ تحميل الأسعار" />
      ) : (
        <>
          <p
            className={cn(
              "mb-4 text-xs",
              f.fetch.ok === false ? "text-bad" : "text-muted-foreground",
            )}
          >
            {f.fetch.at
              ? f.fetch.ok
                ? `آخر تحديث تلقائي ${dateTimeAr(f.fetch.at)} — المصدر: open.er-api.com (بيتحدّث مرة في اليوم).`
                : `آخر محاولة تحديث ${dateTimeAr(f.fetch.at)} فشلت (${f.fetch.message}). اكتب السعر بإيدك أو جرّب تاني.`
              : "لسه ماتجابش سعر من الإنترنت."}
          </p>

          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {f.currencies.map((c) => (
              <RateCard
                key={c.code}
                c={c}
                today={f.today}
                onEdit={manage ? () => setEditing(c) : undefined}
              />
            ))}
          </div>

          <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <History f={f} />
            <section className="vx-card p-4">
              <h2 className="mb-1 font-semibold">فلوسنا بالعملات</h2>
              <p className="mb-3 text-xs text-muted-foreground">
                رصيد كل خزنة أو حساب بعملة تانية، وقيمته بالجنيه بسعر النهارده.
              </p>
              {accounts.error ? (
                <ErrorBox error={accounts.error} />
              ) : foreign.length === 0 ? (
                <p className="rounded-lg bg-muted/50 px-3 py-4 text-center text-sm text-muted-foreground">
                  مفيش خزنة ولا حساب بعملة غير الجنيه. تضيفهم من{" "}
                  <Link to="/cash-accounts" className="text-primary underline">
                    الخزن والحسابات البنكية
                  </Link>
                  .
                </p>
              ) : (
                <ul className="divide-y text-sm">
                  {foreign.map((a) => {
                    const r = rateOf(a.currency);
                    return (
                      <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{a.name}</span>
                          <span className="text-xs text-muted-foreground" dir="ltr">
                            {fmt(Number(a.balance))} {a.currency}
                          </span>
                        </span>
                        <span className="text-end">
                          <Amount v={r ? Number(a.balance) * r : 0} className="font-semibold" />
                          <span className="ms-1 text-xs text-muted-foreground">ج</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <Revaluation lastReval={f.last_reval} today={f.today} canPost={canPost} />
        </>
      )}
      {editing && f && <RateDialog c={editing} today={f.today} onClose={() => setEditing(null)} />}
      {exchanging && f && (
        <ExchangeDialog
          accounts={(accounts.data ?? []).filter((a) => a.is_active && !a.code.startsWith("NET-"))}
          rateOf={rateOf}
          onClose={() => setExchanging(false)}
        />
      )}
    </>
  );
}

function RateCard({
  c,
  today,
  onEdit,
}: {
  c: FxCurrency;
  today: string;
  onEdit?: (() => void) | undefined;
}) {
  const ch = rateChange(c.rate, c.previous);
  const stale = c.rate_date !== null && c.rate_date < today;
  return (
    <div className="vx-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs text-muted-foreground">
            {c.name} <span dir="ltr">({c.code})</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-semibold tabular-nums" dir="ltr">
              {rateFmt(c.rate)}
            </span>
            <span className="text-sm text-muted-foreground">جنيه</span>
          </div>
        </div>
        {ch !== null && ch !== 0 && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
              ch > 0 ? "bg-bad/10 text-bad" : "bg-good/10 text-good",
            )}
            dir="ltr"
            title="مقارنة بالسعر اللي قبله"
          >
            {ch > 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {Math.abs(ch)}%
          </span>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {c.rate_date ? (
            <>
              {c.source === "manual"
                ? `اتكتب بإيد ${c.updated_by_name ?? "الحسابات"}`
                : "تلقائي من الإنترنت"}{" "}
              ·{" "}
              {stale ? (
                <span className="text-warn">آخر سعر يوم {dateAr(c.rate_date)}</span>
              ) : (
                "النهارده"
              )}
            </>
          ) : (
            <span className="text-bad">مفيش سعر لسه</span>
          )}
        </span>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-primary hover:bg-primary/10"
          >
            <PenLine className="size-3.5" /> سعر البنك
          </button>
        )}
      </div>
    </div>
  );
}

function History({ f }: { f: FxOverview }) {
  const codes = f.currencies.map((c) => c.code);
  const rows = useMemo(() => historyTable(f.history, codes).slice(0, 30), [f.history, codes]);
  return (
    <section className="vx-card overflow-hidden">
      <div className="border-b px-4 py-3">
        <h2 className="font-semibold">الأسعار في آخر 30 يوم</h2>
        <p className="text-xs text-muted-foreground">
          القيود بتتسجل بسعر يومها. السعر المكتوب بإيد عليه علامة ✎.
        </p>
      </div>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted/80 text-xs text-muted-foreground backdrop-blur">
            <tr>
              <th className="px-3 py-2 text-start font-medium">اليوم</th>
              {codes.map((c) => (
                <th key={c} className="px-3 py-2 text-end font-medium" dir="ltr">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={codes.length + 1}
                  className="px-3 py-6 text-center text-muted-foreground"
                >
                  لسه مفيش أسعار.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.date} className="border-t">
                <td className="whitespace-nowrap px-3 py-1.5">{dateAr(r.date)}</td>
                {r.cells.map((cell, i) => (
                  <td key={codes[i]} className="px-3 py-1.5 text-end tabular-nums" dir="ltr">
                    {cell ? (
                      <>
                        {cell.source === "manual" && (
                          <span className="me-1 text-primary" title="مكتوب بإيد">
                            ✎
                          </span>
                        )}
                        {rateFmt(cell.rate)}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RateDialog({ c, today, onClose }: { c: FxCurrency; today: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(today);
  const [rate, setRateText] = useState(c.rate ? String(c.rate) : "");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const v = Number(rate.replace(/,/g, ""));
      if (!(v > 0)) throw new Error("اكتب السعر بالجنيه");
      return setRate(c.code, date, v);
    },
    onSuccess: () => {
      toast.success(`سعر ${c.code} اتسجل`);
      void qc.invalidateQueries({ queryKey: fxKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`سعر ${c.name}`}
      description="اكتب سعر البنك اللي بتتعامل معاه. السعر المكتوب بإيد مش بيتغير بالتحديث التلقائي، والقيود اللي اتسجلت قبل كده مش بتتغير."
      submitLabel="احفظ السعر"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={`1 ${c.code} = كام جنيه؟`}
          type="number"
          dir="ltr"
          step="0.0001"
          min={0}
          value={rate}
          onChange={(e) => setRateText(e.target.value)}
          required
        />
        <TextField
          label="اليوم"
          type="date"
          dir="ltr"
          max={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </div>
      <FormError message={error} />
    </FormDialog>
  );
}

type CashRow = { id: string; name: string; currency: string; balance: number; kind: string };

function ExchangeDialog({
  accounts,
  rateOf,
  onClose,
}: {
  accounts: readonly CashRow[];
  rateOf: (c: string) => number | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [toAmount, setToAmount] = useState("");
  const [touched, setTouched] = useState(false);
  const [date, setDate] = useState(todayCairo());
  const [ref, setRef] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const a = accounts.find((x) => x.id === from);
  const b = accounts.find((x) => x.id === to);
  const quote = useQuery({
    ...quoteQuery(a?.currency ?? "", b?.currency ?? ""),
    enabled: Boolean(a && b && a.currency !== b.currency),
  });
  const amt = Number(amount.replace(/,/g, ""));
  const suggested = quote.data && amt > 0 ? Math.round(amt * quote.data * 100) / 100 : null;
  const shownTo = touched ? toAmount : suggested !== null ? String(suggested) : "";
  const save = useMutation({
    mutationFn: () => {
      if (!a || !b) throw new Error("اختار الحسابين");
      if (a.currency === b.currency)
        throw new Error("الحسابين بنفس العملة — استخدم التحويل العادي");
      const v = Number(shownTo.replace(/,/g, ""));
      if (!(amt > 0) || !(v > 0)) throw new Error("اكتب المبلغين");
      if (amt > Number(a.balance)) throw new Error(`رصيد ${a.name} مش مكفي`);
      return exchange({ key, from: a.id, to: b.id, amount: amt, toAmount: v, date, ref, notes });
    },
    onSuccess: (r) => {
      toast.success(`اتسجل تحويل العملة ${r.ref}`);
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر التسجيل"),
  });
  const option = (x: CashRow) => (
    <option key={x.id} value={x.id}>
      {x.name} — {fmt(Number(x.balance))} {x.currency}
    </option>
  );
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="تحويل عملة بين الخزن"
      description="شراء أو بيع عملة: الفلوس بتخرج من حساب وتدخل حساب بعملة تانية. الفرق عن سعر اليوم بيتسجل في «فروق العملة»."
      submitLabel="سجّل التحويل"
      busy={save.isPending}
      wide
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="من" value={from} onChange={(e) => setFrom(e.target.value)} required>
          <option value="">اختار</option>
          {accounts.map(option)}
        </SelectField>
        <SelectField label="إلى" value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="">اختار</option>
          {accounts.filter((x) => !a || x.currency !== a.currency).map(option)}
        </SelectField>
        <TextField
          label={`المبلغ اللي خرج${a ? ` (${a.currency})` : ""}`}
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
        <TextField
          label={`المبلغ اللي دخل${b ? ` (${b.currency})` : ""}`}
          type="number"
          dir="ltr"
          min={0}
          step="0.01"
          value={shownTo}
          onChange={(e) => {
            setTouched(true);
            setToAmount(e.target.value);
          }}
          required
        />
        <TextField
          label="التاريخ"
          type="date"
          dir="ltr"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <TextField
          label="رقم العملية (اختياري)"
          dir="ltr"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
      </div>
      {a && b && (
        <ExchangeHint
          a={a.currency}
          b={b.currency}
          amount={amt}
          toAmount={Number(shownTo.replace(/,/g, ""))}
          rateOf={rateOf}
        />
      )}
      <TextField
        label="ملاحظة"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        maxLength={300}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

/** The day's rate of the foreign side, and the rate this exchange got (pounds per unit when one side is EGP). */
function ExchangeHint({
  a,
  b,
  amount,
  toAmount,
  rateOf,
}: {
  a: string;
  b: string;
  amount: number;
  toAmount: number;
  rateOf: (c: string) => number | null;
}) {
  const ra = rateOf(a);
  const rb = rateOf(b);
  const foreign = a === "EGP" ? b : b === "EGP" ? a : null;
  const got =
    foreign === null
      ? exchangeRate(amount, toAmount, ra && rb ? ra / rb : null)
      : a === "EGP"
        ? exchangeRate(toAmount, amount, rb)
        : exchangeRate(amount, toAmount, ra);
  return (
    <p className="rounded-md bg-muted/60 px-3 py-2 text-xs">
      سعر النهارده:{" "}
      {foreign ? (
        <b dir="ltr">{rateText(foreign, rateOf(foreign))}</b>
      ) : (
        <>
          <b dir="ltr">{rateText(a, ra)}</b> · <b dir="ltr">{rateText(b, rb)}</b>
        </>
      )}
      {got.rate !== null && (
        <>
          {" — "}في العملية دي{" "}
          <b dir="ltr">
            {foreign
              ? `1 ${foreign} = ${rateFmt(got.rate)} ج`
              : `1 ${a} = ${rateFmt(got.rate)} ${b}`}
          </b>
          {got.gap !== null && Math.abs(got.gap) >= 0.01 && (
            <span className="ms-1 text-muted-foreground" dir="ltr">
              ({got.gap > 0 ? "+" : ""}
              {got.gap}%)
            </span>
          )}
        </>
      )}
    </p>
  );
}

function Revaluation({
  lastReval,
  today,
  canPost,
}: {
  lastReval: string | null;
  today: string;
  canPost: boolean;
}) {
  const qc = useQueryClient();
  const [on, setOn] = useState(() => lastMonthEnd(today));
  const [key, setKey] = useState(newKey);
  const preview = useQuery(revalQuery(on));
  const rows = preview.data?.rows ?? [];
  const t = revalTotals(rows);
  const post = useMutation({
    mutationFn: () => revalue(key, on),
    onSuccess: () => {
      toast.success("قيد إعادة التقييم اتسجل");
      setKey(newKey());
      void qc.invalidateQueries({ queryKey: fxKeys.all });
      void qc.invalidateQueries({ queryKey: ledgerKeys.all });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذر التسجيل"),
  });
  const closed = preview.data?.open_from && on < preview.data.open_from;
  return (
    <section className="vx-card overflow-hidden">
      <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
        <div className="me-auto">
          <h2 className="flex items-center gap-2 font-semibold">
            <Scale className="size-4 text-primary" /> إعادة تقييم أرصدة العملات
          </h2>
          <p className="max-w-2xl text-xs text-muted-foreground">
            آخر كل شهر: الخزن والحسابات والعملاء والموردين اللي رصيدهم بعملة تانية بيتقيّموا بسعر
            اليوم ده، والفرق يتسجل ربح أو خسارة في «فروق العملة» عشان الميزانية تبقى بالقيمة
            الحقيقية.
            {lastReval ? ` آخر تقييم: ${dateAr(lastReval)}.` : " لسه ماتعملش تقييم قبل كده."}
          </p>
        </div>
        <label className="text-xs text-muted-foreground">
          بسعر يوم
          <Input
            type="date"
            dir="ltr"
            value={on}
            max={today}
            onChange={(e) => setOn(e.target.value)}
            className="mt-0.5 h-9 w-40"
          />
        </label>
        {canPost && (
          <Button
            onClick={() => post.mutate()}
            disabled={post.isPending || rows.length === 0 || Boolean(closed)}
          >
            سجّل قيد التقييم
          </Button>
        )}
      </div>
      {preview.error ? (
        <div className="p-4">
          <ErrorBox error={preview.error} />
        </div>
      ) : !preview.data ? (
        <Loading label="جارٍ الحساب" />
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">
          مفيش فروق عملة في اليوم ده — كل الأرصدة بالعملات متقيّمة بسعرها.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">الحساب</th>
                <th className="px-3 py-2 text-end font-medium">الرصيد</th>
                <th className="px-3 py-2 text-end font-medium">قيمته في الدفاتر</th>
                <th className="px-3 py-2 text-end font-medium">بالسعر</th>
                <th className="px-3 py-2 text-end font-medium">قيمته دلوقتي</th>
                <th className="px-3 py-2 text-end font-medium">الفرق</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.account_id}-${r.party_id ?? ""}-${r.currency}`} className="border-t">
                  <td className="px-3 py-2">
                    {r.party_name ? (
                      <PartyLink id={r.party_id} name={r.party_name} />
                    ) : (
                      r.account_name
                    )}
                    {r.party_name && (
                      <span className="block text-xs text-muted-foreground">{r.account_name}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums" dir="ltr">
                    {fmt(r.balance)} {r.currency}
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={r.base} />
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums" dir="ltr">
                    {rateFmt(r.rate)}
                  </td>
                  <td className="px-3 py-2 text-end">
                    <Amount v={r.target} />
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2 text-end font-semibold",
                      r.diff > 0 ? "text-good" : "text-bad",
                    )}
                  >
                    <Amount v={r.diff} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t bg-muted/40 font-semibold">
                <td className="px-3 py-2" colSpan={5}>
                  {t.net >= 0 ? "صافي ربح فروق العملة" : "صافي خسارة فروق العملة"}
                </td>
                <td className={cn("px-3 py-2 text-end", t.net >= 0 ? "text-good" : "text-bad")}>
                  <Amount v={Math.abs(t.net)} /> ج
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {closed && (
        <p className="border-t px-4 py-2 text-xs text-bad">
          الفترة دي مقفولة — اختار يوم بعد {dateAr(preview.data!.open_from!)} أو افتح الفترة من
          «القيود اليومية».
        </p>
      )}
    </section>
  );
}
