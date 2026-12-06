import { Fragment, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { dateAr } from "@/features/operations/model";
import { Amount } from "@/features/ledger/components";
import { fmt0 } from "@/features/ledger/model";
import { forecastQuery } from "@/features/receivables/api";
import { supplierChequesQuery } from "@/features/cheques/supplier-api";
import {
  KIND_LABEL,
  firstShortfall,
  weekly,
  withSupplierCheques,
  type ForecastItem,
} from "@/features/receivables/model";

// «توقع الكاش»: money expected in and out week by week for the next 12 weeks, and the balance it leaves.
export const Route = createFileRoute("/_authenticated/cash-forecast")({
  head: () => ({
    meta: [
      { title: "توقع الكاش — Valley X" },
      { name: "description", content: "الفلوس الداخلة والخارجة الأسابيع الجاية." },
    ],
  }),
  component: ForecastPage,
});

const short = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  return x.toLocaleDateString("ar-EG", { day: "numeric", month: "short" });
};

function ForecastPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const raw = useQuery({ ...forecastQuery(84), enabled: can });
  // our cheques to suppliers move their money to the cheque's own date (owner 2026-12-01)
  const scq = useQuery({ ...supplierChequesQuery(""), enabled: can, retry: false });
  const merged = useMemo(
    () => (raw.data ? withSupplierCheques(raw.data, scq.data ?? []) : undefined),
    [raw.data, scq.data],
  );
  const data = { data: merged, error: raw.error };
  const [cur, setCur] = useState("EGP");
  const [tentative, setTentative] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const weeks = useMemo(
    () => (data.data ? weekly(data.data, cur, { tentative }) : []),
    [data.data, cur, tentative],
  );
  if (!can) return <NoAccess what="توقع الكاش" />;
  const f = data.data;
  const opening = Number(f?.opening[cur] ?? 0);
  const inflow = weeks.reduce((s, w) => s + w.inflow, 0);
  const outflow = weeks.reduce((s, w) => s + w.outflow, 0);
  const low = weeks.reduce(
    (m, w) => (w.closing < m.closing ? w : m),
    weeks[0] ?? { closing: opening, start: "" },
  );
  const short1 = firstShortfall(weeks);
  const lateIn = (f?.items ?? []).filter(
    (x) => x.currency === cur && x.kind === "customer" && x.late && (tentative || !x.tentative),
  );
  const currencies = f
    ? [...new Set([...Object.keys(f.opening), ...f.items.map((x) => x.currency)])]
    : [];
  const chart = weeks.map((w) => ({
    name: short(w.start),
    in: w.inflow,
    out: -w.outflow,
    bal: w.closing,
  }));

  return (
    <>
      <PageHeader
        title="توقع الكاش"
        description="من رصيد الخزن والبنوك النهارده: الداخل من العملاء (يوم الخدمة، أو اليوم اللي العميل وعد فيه) والخارج للموردين (أقساط جدول الدفع) والمصروفات الثابتة وطلبات التحويل اللي المدير وافق عليها وشيكاتنا للموردين في تاريخها — أسبوع بأسبوع لـ12 أسبوع."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {currencies.length > 1 && (
          <div className="flex gap-1 rounded-xl border bg-card p-1">
            {currencies.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCur(c)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm",
                  c === cur ? "bg-primary-solid text-primary-foreground" : "text-muted-foreground",
                )}
              >
                {c}
              </button>
            ))}
          </div>
        )}
        <label className="flex h-10 items-center gap-2 rounded-xl border bg-card px-3 text-sm">
          <input
            type="checkbox"
            checked={tentative}
            onChange={(e) => setTentative(e.target.checked)}
          />
          احسب الحجوزات اللي لسه ماتأكدتش
        </label>
      </div>
      {data.error ? (
        <ErrorBox error={data.error} />
      ) : !f ? (
        <Loading label="جارٍ الحساب" />
      ) : (
        <>
          {short1 && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-bad/40 bg-bad/5 p-3 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" />
              <span>
                الرصيد هينزل تحت الصفر أسبوع <b>{dateAr(short1.start)}</b> (
                <span dir="ltr">{fmt0(short1.closing)}</span> {cur}). حصّل المتأخر أو أجّل دفعة
                لمورد.
              </span>
            </div>
          )}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card label="رصيد النهارده" value={opening} cur={cur} />
            <Card label="داخل في 12 أسبوع" value={inflow} cur={cur} tone="good" />
            <Card label="خارج في 12 أسبوع" value={-outflow} cur={cur} tone="bad" />
            <Card
              label="الرصيد بعد 12 أسبوع"
              value={weeks[weeks.length - 1]?.closing ?? opening}
              cur={cur}
              strong
            />
            <Card
              label={`أقل رصيد (أسبوع ${low.start ? short(low.start) : "—"})`}
              value={low.closing}
              cur={cur}
              tone={low.closing < 0 ? "bad" : undefined}
            />
          </div>
          <div className="vx-card mb-4 h-72 p-3" dir="ltr">
            <ResponsiveContainer>
              <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} reversed />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                  width={52}
                  orientation="right"
                />
                <Tooltip formatter={(v: number) => fmt0(v)} />
                <Bar dataKey="in" name="داخل" fill="var(--good)" radius={[3, 3, 0, 0]} />
                <Bar dataKey="out" name="خارج" fill="var(--bad)" radius={[0, 0, 3, 3]} />
                <Line
                  dataKey="bal"
                  name="الرصيد"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  type="monotone"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="vx-card overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="w-8 px-2 py-2" />
                  <th className="px-3 py-2 text-start font-medium">الأسبوع</th>
                  <th className="px-3 py-2 text-end font-medium">{KIND_LABEL.customer}</th>
                  <th className="px-3 py-2 text-end font-medium">{KIND_LABEL.supplier}</th>
                  <th className="px-3 py-2 text-end font-medium">{KIND_LABEL.expense}</th>
                  <th className="px-3 py-2 text-end font-medium">{KIND_LABEL.request}</th>
                  <th className="px-3 py-2 text-end font-medium">{KIND_LABEL.cheque}</th>
                  <th className="px-3 py-2 text-end font-medium">الصافي</th>
                  <th className="px-3 py-2 text-end font-medium">الرصيد آخر الأسبوع</th>
                </tr>
              </thead>
              <tbody>
                {weeks.map((w, i) => {
                  const isOpen = open === w.start;
                  return (
                    <Fragment key={w.start}>
                      <tr
                        onClick={() => setOpen(isOpen ? null : w.start)}
                        className={cn(
                          "cursor-pointer border-t hover:bg-lime/10",
                          w.closing < 0 && "bg-bad/5",
                        )}
                      >
                        <td className="px-2 py-2">
                          <ChevronDown
                            className={cn(
                              "size-4 transition-transform",
                              !isOpen && "ltr:-rotate-90 rtl:rotate-90",
                            )}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {i === 0 ? "الأسبوع ده" : `${short(w.start)} – ${short(w.end)}`}
                          <span className="block text-xs text-muted-foreground">
                            {w.items.length} بند
                          </span>
                        </td>
                        <td className="px-3 py-2 text-end text-good">
                          <Amount v={w.byKind.customer} zero="" />
                        </td>
                        <td className="px-3 py-2 text-end">
                          <Amount v={w.byKind.supplier} zero="" />
                        </td>
                        <td className="px-3 py-2 text-end">
                          <Amount v={w.byKind.expense} zero="" />
                        </td>
                        <td className="px-3 py-2 text-end">
                          <Amount v={w.byKind.request} zero="" />
                        </td>
                        <td className="px-3 py-2 text-end">
                          <Amount v={w.byKind.cheque} zero="" />
                        </td>
                        <td className="px-3 py-2 text-end font-medium">
                          <Amount v={w.net} zero="0" />
                        </td>
                        <td
                          className={cn(
                            "px-3 py-2 text-end font-semibold",
                            w.closing < 0 && "text-bad",
                          )}
                        >
                          <Amount v={w.closing} zero="0" />
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-muted/20">
                          <td />
                          <td colSpan={8} className="px-3 pb-3">
                            <Items items={w.items} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {lateIn.length > 0 &&
              `فيه ${lateIn.length} حجز متأخر تحصيله اتحسب في الأسبوع ده — سجّل وعد العميل من «متابعة التحصيل» عشان يتحط في يومه. `}
            {Number(f.beyond[cur] ?? 0) !== 0 &&
              `وبعد 12 أسبوع: صافي ${fmt0(Number(f.beyond[cur]))} ${cur}.`}
          </p>
        </>
      )}
    </>
  );
}

function Items({ items }: { items: ForecastItem[] }) {
  if (!items.length)
    return <p className="py-2 text-xs text-muted-foreground">مفيش حاجة الأسبوع ده.</p>;
  return (
    <ul className="divide-y text-sm">
      {items.map((x, i) => (
        <li key={i} className="flex items-center justify-between gap-3 py-1.5">
          <span className="min-w-0">
            <span className="text-xs text-muted-foreground">
              {short(x.date)} · {KIND_LABEL[x.kind]}
            </span>{" "}
            {x.ref && (
              <span dir="ltr" className="font-medium">
                {x.ref}
              </span>
            )}{" "}
            {x.label}
            {x.late && <span className="ms-1 rounded bg-bad/10 px-1 text-xs text-bad">متأخر</span>}
            {x.promised && (
              <span className="ms-1 rounded bg-sky-500/12 px-1 text-xs text-sky-800">وعد</span>
            )}
            {x.tentative && (
              <span className="ms-1 rounded bg-amber-500/15 px-1 text-xs text-amber-800">
                تحت التأكيد
              </span>
            )}
          </span>
          <Amount v={x.amount} className="font-semibold" />
        </li>
      ))}
    </ul>
  );
}

function Card({
  label,
  value,
  cur,
  tone,
  strong,
}: {
  label: string;
  value: number;
  cur: string;
  tone?: "good" | "bad" | undefined;
  strong?: boolean;
}) {
  return (
    <div className={cn("vx-card p-4", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums",
          tone === "good" && "text-good",
          (tone === "bad" || value < 0) && "text-bad",
        )}
        dir="ltr"
      >
        {fmt0(value, "0")}
      </div>
      <div className="text-xs text-muted-foreground">{cur}</div>
    </div>
  );
}
