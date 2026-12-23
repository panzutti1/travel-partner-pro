// «كشف الحساب» of one customer / supplier in one currency: summary, the running ledger, every booking
// (hotel / service, dates, rooms, receiver names) and every transfer — with Excel export and print.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BedDouble,
  Briefcase,
  Bus,
  FileSpreadsheet,
  Loader2,
  Phone,
  Users,
  X,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { DOC_KINDS } from "@/features/finance/model";
import { statementQuery, type PartyKind, type StatementRow } from "@/features/finance/api";
import { StatementPdfDialog } from "./StatementPdfDialog";
import { useCompany } from "@/features/company/api";
import {
  StatementChequesBox,
  SupplierStatementChequesBox,
} from "@/features/cheques/StatementCheques";
import { statementDetailQuery, type StatementBooking, type StatementDetail } from "./api";
import {
  CHECK_LABEL,
  bookingStatus,
  meal,
  moveLabel,
  roomsText,
  serviceKind,
  totals,
} from "./model";

type Tab = "ledger" | "bookings" | "moves";
const TABS: { key: Tab; label: string }[] = [
  { key: "ledger", label: "كشف الحساب" },
  { key: "bookings", label: "الحجوزات" },
  { key: "moves", label: "التحويلات" },
];

const monthStart = (iso: string, back: number) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - back);
  return d.toISOString().slice(0, 10);
};

export function StatementView({
  party,
  side,
  currency,
  onClose,
  embedded,
}: {
  party: string;
  side: PartyKind;
  currency: string;
  onClose?: () => void;
  /** inside another page (the supplier profile): no top margin, no scrolling to it */
  embedded?: boolean;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tab, setTab] = useState<Tab>("bookings");
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState(false);
  const company = useCompany();
  const ref = useRef<HTMLElement>(null);
  const detail = useQuery(statementDetailQuery({ party, side, currency, from, to }));
  const ledger = useQuery(statementQuery({ party, side, currency, from, to }));
  const today = todayCairo();
  useEffect(() => {
    if (!embedded) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [party, currency, embedded]);

  const d = detail.data;
  const t = useMemo(() => (d ? totals(d) : null), [d]);
  const closing = ledger.data?.length
    ? Number(ledger.data[ledger.data.length - 1]?.balance ?? 0)
    : (t?.balance ?? 0);
  const cust = side === "customer";

  const presets: [string, string, string][] = [
    ["الكل", "", ""],
    ["الشهر ده", monthStart(today, 0), ""],
    ["آخر 3 شهور", monthStart(today, 2), ""],
    ["السنة دي", `${today.slice(0, 4)}-01-01`, ""],
  ];

  const exportExcel = async () => {
    if (!d || !ledger.data) return;
    setBusy(true);
    try {
      const { downloadStatement } = await import("./excel");
      await downloadStatement(d, ledger.data, company.name);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز ملف Excel");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      ref={ref}
      className={cn(
        "vx-card scroll-mt-20 overflow-hidden print:mt-0 print:border-0 print:shadow-none",
        !embedded && "mt-6",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b bg-gradient-to-l from-lime/25 to-transparent px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">
            {cust ? "كشف حساب عميل" : "كشف حساب مورد"} · {currency}
          </p>
          <h2 className="mt-0.5 text-2xl font-bold">{d?.party.name ?? "…"}</h2>
          {d && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span dir="ltr">{d.party.code}</span>
              {d.party.phone && (
                <a
                  href={`tel:${d.party.phone}`}
                  dir="ltr"
                  className="inline-flex items-center gap-1 hover:underline"
                >
                  <Phone className="size-3.5" /> {d.party.phone}
                </a>
              )}
              {cust ? (
                <span className="rounded-full bg-background px-2 py-0.5 text-xs">
                  {d.party.mode === "credit"
                    ? `كريديت · حد ${formatMoney(d.party.credit_limit, currency)}`
                    : "كاش"}
                </span>
              ) : (
                <span className="rounded-full bg-background px-2 py-0.5 text-xs">
                  الدفع قبل الوصول بـ {d.party.payment_days} يوم
                </span>
              )}
              <span className="hidden print:inline">
                · الفترة: {from || "من البداية"} ← {to || "حتى اليوم"}
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button size="sm" onClick={() => setPaper(true)} disabled={!d || !ledger.data}>
            <FileText className="size-4" /> كشف الحساب PDF
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void exportExcel()}
            disabled={!d || !ledger.data || busy}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="size-4" />
            )}
            Excel
          </Button>
          {onClose && (
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              onClick={onClose}
              aria-label="قفل كشف الحساب"
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3 print:hidden">
        {presets.map(([l, f, tt]) => (
          <button
            key={l}
            type="button"
            onClick={() => {
              setFrom(f);
              setTo(tt);
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              from === f && to === tt
                ? "border-primary bg-primary-solid text-primary-foreground"
                : "hover:bg-muted",
            )}
          >
            {l}
          </button>
        ))}
        <span className="ms-2 text-sm text-muted-foreground">من</span>
        <Input
          type="date"
          dir="ltr"
          aria-label="من تاريخ"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="h-8 w-36"
        />
        <span className="text-sm text-muted-foreground">إلى</span>
        <Input
          type="date"
          dir="ltr"
          aria-label="إلى تاريخ"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="h-8 w-36"
        />
      </div>

      {detail.error ? (
        <div className="p-5">
          <ErrorBox error={detail.error} />
        </div>
      ) : !d || !t ? (
        <div className="p-5">
          <Loading label="جارٍ تحميل كشف الحساب" />
        </div>
      ) : (
        <>
          <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <Figure
              label={cust ? "إجمالي الحجوزات" : "إجمالي التكلفة"}
              hint={`${t.bookings} حجز${t.rooms ? ` · ${t.rooms} غرفة` : ""}`}
              value={formatMoney(t.charged, currency)}
            />
            <Figure
              label={cust ? "اتحول منه لينا" : "اتحول مننا له"}
              hint={[
                t.wht > 0.005
                  ? `+ خصم 3% تحت حساب الضريبة ${formatMoney(t.wht, currency)} (إشعار خصم)`
                  : "",
                t.pending > 0
                  ? `ومستني تأكيد الحسابات ${formatMoney(t.pending, currency)} (مش محسوب)`
                  : `${d.moves.filter((m) => m.direction === (cust ? "in" : "out")).length} حركة`,
              ]
                .filter(Boolean)
                .join(" · ")}
              value={formatMoney((cust ? t.moneyIn : t.moneyOut) - t.wht, currency)}
              icon={
                cust ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />
              }
            />
            <Figure
              label={cust ? "اتردّ له" : "اترد مننا (استرداد)"}
              hint={cust ? "مبالغ رجعت للعميل" : "مبالغ رجعت من المورد"}
              value={formatMoney(cust ? t.moneyOut : t.moneyIn, currency)}
            />
            <Figure
              tone={closing > 0.005 ? (cust ? "bad" : "dark") : "lime"}
              label={
                closing > 0.005
                  ? cust
                    ? "الرصيد: مستحق على العميل"
                    : "الرصيد: مستحق للمورد"
                  : closing < -0.005
                    ? "الرصيد: رصيد مقدم"
                    : "الرصيد"
              }
              hint={from || to ? "حتى آخر الفترة، شامل ما قبلها" : "حتى النهارده"}
              value={formatMoney(Math.abs(closing), currency)}
            />
          </div>

          {cust ? (
            <StatementChequesBox party={party} currency={currency} />
          ) : (
            <SupplierStatementChequesBox party={party} currency={currency} />
          )}

          <nav
            className="flex gap-1 border-y bg-muted/30 px-5 print:hidden"
            aria-label="أقسام كشف الحساب"
          >
            {TABS.map((x) => (
              <button
                key={x.key}
                type="button"
                onClick={() => setTab(x.key)}
                className={cn(
                  "-mb-px border-b-2 px-4 py-2.5 text-sm font-medium",
                  tab === x.key
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {x.label}
                <span className="ms-1.5 rounded-full bg-background px-1.5 text-xs tabular-nums">
                  {x.key === "ledger"
                    ? (ledger.data?.length ?? "…")
                    : x.key === "bookings"
                      ? d.bookings.length
                      : d.moves.length}
                </span>
              </button>
            ))}
          </nav>

          <div className={cn("p-5", tab !== "bookings" && "hidden print:block")}>
            <h3 className="mb-3 hidden text-lg font-semibold print:block">الحجوزات</h3>
            <Bookings d={d} />
          </div>
          <div
            className={cn("p-5 print:break-before-page", tab !== "moves" && "hidden print:block")}
          >
            <h3 className="mb-3 hidden text-lg font-semibold print:block">التحويلات</h3>
            <Moves d={d} />
          </div>
          <div
            className={cn("p-5 print:break-before-page", tab !== "ledger" && "hidden print:block")}
          >
            <h3 className="mb-3 hidden text-lg font-semibold print:block">كشف الحساب</h3>
            {ledger.error ? (
              <ErrorBox error={ledger.error} />
            ) : !ledger.data ? (
              <Loading label="جارٍ التحميل" />
            ) : (
              <Ledger rows={ledger.data} side={side} currency={currency} closing={closing} />
            )}
          </div>
        </>
      )}
      {paper && d && ledger.data && (
        <StatementPdfDialog
          d={d}
          rows={ledger.data}
          today={today}
          onClose={() => setPaper(false)}
        />
      )}
    </section>
  );
}

function Figure({
  label,
  hint,
  value,
  tone = "plain",
  icon,
}: {
  label: string;
  hint: string;
  value: string;
  tone?: "plain" | "dark" | "bad" | "lime";
  icon?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        tone === "dark" && "border-primary bg-primary-solid text-primary-foreground",
        tone === "bad" && "border-bad/30 bg-bad/5",
        tone === "lime" && "border-lime/70 bg-lime/25",
        tone === "plain" && "bg-card",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1 text-sm",
          tone === "dark" ? "text-primary-foreground/80" : "text-muted-foreground",
        )}
      >
        {icon}
        {label}
      </p>
      <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
      <p
        className={cn(
          "text-xs",
          tone === "dark" ? "text-primary-foreground/70" : "text-muted-foreground",
        )}
      >
        {hint}
      </p>
    </div>
  );
}

function Bookings({ d }: { d: StatementDetail }) {
  if (d.bookings.length === 0)
    return <p className="py-8 text-center text-muted-foreground">مفيش حجوزات في الفترة دي.</p>;
  return (
    <ul className="space-y-3">
      {d.bookings.map((b) => (
        <BookingCard key={b.id} b={b} d={d} />
      ))}
    </ul>
  );
}

function BookingCard({ b, d }: { b: StatementBooking; d: StatementDetail }) {
  const remaining = Number(b.amount) - Number(b.paid);
  const cancelled = b.status === "cancelled" || b.stage === "cancelled";
  return (
    <li className={cn("break-inside-avoid rounded-xl border", cancelled && "opacity-70")}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b bg-muted/25 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/reservation"
            search={{ id: b.id }}
            className="font-semibold text-primary hover:underline"
            dir="ltr"
          >
            {b.ref}
          </Link>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs",
              cancelled ? "bg-bad/10 text-bad" : "bg-lime/40 text-primary",
            )}
          >
            {bookingStatus(b)}
          </span>
          {b.customer && (
            <span className="text-sm text-muted-foreground">
              العميل: <CustomerLink reservation={b.id} name={b.customer} />
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
          <span>
            <span className="text-muted-foreground">
              {d.side === "customer" ? "الإجمالي " : "التكلفة "}
            </span>
            <b>{formatMoney(b.amount, d.currency)}</b>
          </span>
          <span>
            <span className="text-muted-foreground">المدفوع </span>
            {formatMoney(b.paid, d.currency)}
          </span>
          {Number(b.at_supplier ?? 0) > 0 && (
            <span className="rounded-full bg-amber-500/10 px-2 text-xs">
              منها {formatMoney(Number(b.at_supplier), d.currency)}{" "}
              {d.side === "customer" ? "عند مقدم الخدمة" : "يحصّلها من العميل"} (بتتسجل مع التسكين /
              التنفيذ)
            </span>
          )}
          <span
            className={cn(
              remaining > 0.005
                ? "text-bad"
                : remaining < -0.005
                  ? "text-primary"
                  : "text-muted-foreground",
            )}
          >
            <span className="text-muted-foreground">المتبقي </span>
            <b>{formatMoney(remaining, d.currency)}</b>
          </span>
        </div>
      </div>
      <ul className="divide-y">
        {b.lines.map((l, i) => (
          <li
            key={i}
            className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
          >
            {l.kind === "stay" ? (
              <>
                <div>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <BedDouble className="size-4 text-muted-foreground" /> {l.title}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    دخول {dateAr(l.check_in)} ← خروج {dateAr(l.check_out)} · {l.nights} ليالي ·{" "}
                    {meal(l.meal_plan)}
                  </p>
                  <p className="text-muted-foreground">
                    {roomsText(l.rooms)}
                    {l.confirmation && ` · تأكيد الفندق ${l.confirmation}`}
                  </p>
                </div>
                <div className="space-y-1">
                  {l.rooms.map((r) => (
                    <p key={r.code}>
                      <span className="me-1 rounded bg-muted px-1.5 text-xs">
                        {r.qty} {r.type}
                      </span>
                      {(r.names ?? []).filter((n) => n?.trim()).join("، ") || (
                        <span className="text-xs text-muted-foreground">بدون أسماء مستلمين</span>
                      )}
                    </p>
                  ))}
                </div>
              </>
            ) : l.kind === "extra" ? (
              <>
                <div>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Briefcase className="size-4 text-muted-foreground" />{" "}
                    {serviceKind(l.service_kind)} — {l.title}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {dateAr(l.date)}
                    {l.persons ? ` · ${l.persons} فرد` : ""}
                    {l.confirmation && ` · تأكيد ${l.confirmation}`}
                  </p>
                </div>
                <p className="flex items-start gap-1.5">
                  <Users className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  {(l.names ?? []).filter((n) => n?.trim()).join("، ") || b.lead_guest || "—"}
                </p>
              </>
            ) : (
              <>
                <p className="flex items-center gap-1.5 font-semibold">
                  <Bus className="size-4 text-muted-foreground" /> نقل {l.title}
                </p>
                <p className="text-muted-foreground">
                  {dateAr(l.date)} · {l.seats} مقعد · {b.lead_guest}
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

function Moves({ d }: { d: StatementDetail }) {
  if (d.moves.length === 0)
    return (
      <p className="py-8 text-center text-muted-foreground">
        مفيش تحويلات أو مدفوعات في الفترة دي.
      </p>
    );
  return (
    <div className="overflow-x-auto rounded-xl border print:overflow-visible">
      <table className="w-full min-w-[900px] text-sm print:min-w-0 print:text-[10px]">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-medium">التاريخ</th>
            <th className="px-3 py-2 text-start font-medium">المرجع والنوع</th>
            <th className="px-3 py-2 text-end font-medium">المبلغ</th>
            <th className="px-3 py-2 text-start font-medium">طريقة الدفع / الحساب</th>
            <th className="px-3 py-2 text-start font-medium">رقم التحويل</th>
            <th className="px-3 py-2 text-start font-medium">على حجوزات</th>
          </tr>
        </thead>
        <tbody>
          {d.moves.map((m) => (
            <tr key={m.id} className="border-t align-top">
              <td className="whitespace-nowrap px-3 py-2">{dateAr(m.date)}</td>
              <td className="px-3 py-2">
                <Link
                  to="/vouchers"
                  search={{ doc: m.id }}
                  dir="ltr"
                  className="font-medium text-primary hover:underline"
                >
                  {m.ref}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {moveLabel(m, d.side)}
                  {m.status === "reversed" && " · معكوس"}
                </p>
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-end">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-semibold tabular-nums",
                    m.direction === "in" ? "text-good" : "text-bad",
                  )}
                >
                  {m.direction === "in" ? (
                    <ArrowDownLeft className="size-3.5" />
                  ) : (
                    <ArrowUpRight className="size-3.5" />
                  )}
                  {formatMoney(m.amount, d.currency)}
                </span>
                <p className="text-xs text-muted-foreground">
                  {m.direction === "in" ? "لينا" : "مننا"}
                </p>
              </td>
              <td className="px-3 py-2">
                {m.method ?? "—"}
                <p className="text-xs text-muted-foreground">{m.account ?? ""}</p>
              </td>
              <td className="px-3 py-2">
                {m.transfer_ref ? (
                  <span dir="ltr" className="font-mono text-xs">
                    {m.transfer_ref}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">{m.counterparty || "—"}</span>
                )}
                {m.check && (
                  <p
                    className={cn(
                      "text-xs",
                      m.check === "confirmed"
                        ? "text-good"
                        : m.check === "rejected"
                          ? "text-bad"
                          : "text-[oklch(0.45_0.12_65)]",
                    )}
                  >
                    {CHECK_LABEL[m.check]}
                  </p>
                )}
              </td>
              <td className="px-3 py-2 text-xs">
                {m.bookings.length
                  ? m.bookings.map((x) => (
                      <span
                        key={x.ref}
                        className="me-1 inline-block rounded bg-muted px-1.5 py-0.5 tabular-nums"
                      >
                        {x.ref} · {formatMoney(x.amount, d.currency)}
                      </span>
                    ))
                  : m.direction === (d.side === "customer" ? "in" : "out") && m.kind !== "reversal"
                    ? "رصيد مقدم"
                    : "—"}
                {m.by && <p className="mt-1 text-muted-foreground">سجله {m.by}</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Ledger({
  rows,
  side,
  currency,
  closing,
}: {
  rows: StatementRow[];
  side: PartyKind;
  currency: string;
  closing: number;
}) {
  const cust = side === "customer";
  return (
    <div className="overflow-x-auto rounded-xl border print:overflow-visible">
      <table className="w-full min-w-[760px] text-sm print:min-w-0 print:text-[10px]">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-medium">التاريخ</th>
            <th className="px-3 py-2 text-start font-medium">المرجع</th>
            <th className="px-3 py-2 text-start font-medium">البيان</th>
            <th className="px-3 py-2 text-end font-medium">
              {cust ? "مدين (مستحق)" : "دائن (مستحق له)"}
            </th>
            <th className="px-3 py-2 text-end font-medium">
              {cust ? "دائن (مدفوع)" : "مدين (مدفوع له)"}
            </th>
            <th className="px-3 py-2 text-end font-medium">الرصيد</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={cn("border-t", r.entry_type === "opening" && "bg-muted/30")}>
              <td className="whitespace-nowrap px-3 py-2">
                {r.entry_type === "opening" ? "—" : dateAr(r.entry_date)}
              </td>
              <td className="px-3 py-2" dir="ltr">
                {r.ref || "—"}
              </td>
              <td className="px-3 py-2">
                {r.entry_type === "opening"
                  ? "رصيد ما قبل الفترة"
                  : r.entry_type === "reservation"
                    ? cust
                      ? "حجز"
                      : "تكلفة حجز"
                    : r.entry_type === "pool_move"
                      ? "تحويل بين الرصيد والتأمين"
                      : r.entry_type === "pool_use"
                        ? "خصم من رصيدنا / التأمين"
                        : r.entry_type === "addition"
                          ? "إضافة"
                          : r.entry_type === "opening_due"
                            ? "رصيد افتتاحي"
                            : (DOC_KINDS[r.entry_type as keyof typeof DOC_KINDS] ?? r.entry_type)}
                <p className="text-xs text-muted-foreground">{r.description}</p>
              </td>
              <td className="px-3 py-2 text-end tabular-nums">
                {Number(r.charge) ? formatMoney(r.charge, currency) : ""}
              </td>
              <td className="px-3 py-2 text-end tabular-nums">
                {Number(r.payment) ? formatMoney(r.payment, currency) : ""}
              </td>
              <td
                className={cn(
                  "px-3 py-2 text-end font-semibold tabular-nums",
                  Number(r.balance) < 0 && "text-good",
                )}
              >
                {formatMoney(r.balance, currency)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 bg-lime/20 font-bold">
            <td colSpan={5} className="px-3 py-2">
              الرصيد الختامي —{" "}
              {closing > 0.005
                ? cust
                  ? "مستحق على العميل"
                  : "مستحق للمورد"
                : closing < -0.005
                  ? "رصيد مقدم"
                  : "مفيش رصيد"}
            </td>
            <td className="px-3 py-2 text-end tabular-nums">{formatMoney(closing, currency)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
