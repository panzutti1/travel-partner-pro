// «المركز المالي» › التفاصيل (owner 2026-12-11): three sections — العملاء (customers only), الموردين (suppliers only) and
// عملاء وموردين (parties that are both). Each has total boxes on top (a click FILTERS the table below in the same page,
// click again to clear) and a small table (search + status filter; a click on a row opens that party's account). The
// boxes are the TOTALS of the section — they never follow the search / filter of the table.
import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Coins, Landmark, Search, Wallet, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { companyPositionPartiesQuery, type CustomerRow, type SupplierRow } from "./api";
import { FinancialKpiCard } from "./components";
import { BankIllustration, CoinStacksIllustration, WalletIllustration } from "./illustrations";
import {
  filterParties,
  partyStatus,
  r2,
  splitParties,
  type BothRow,
  type PartyStatus,
} from "./model";
import { PALETTE, egp } from "./tokens";

const PAGE = 25;

/** a total box that FILTERS the table below (same page); `on` = this filter is active */
function FilterBox({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "block w-full cursor-pointer rounded-2xl text-start transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
        on && "ring-2 ring-orange-400 ring-offset-2",
      )}
    >
      {children}
    </button>
  );
}

const STATUS_STYLE: Record<PartyStatus, string> = {
  pos: "bg-emerald-50 text-emerald-700",
  neg: "bg-red-50 text-red-700",
  zero: "bg-slate-100 text-slate-500",
};

function Money({ v, strong }: { v: number; strong?: boolean }) {
  return (
    <span
      dir="ltr"
      className={cn(
        "whitespace-nowrap tabular-nums",
        strong && "font-bold",
        v === 0 && "text-slate-300",
      )}
    >
      {v === 0 ? "—" : egp(v)}
    </span>
  );
}

type Col<T> = { head: string; cell: (r: T) => ReactNode; total?: (rows: T[]) => ReactNode };

function PartyTable<T extends { id: string; name: string; net: number }>({
  title,
  rows,
  cols,
  statusLabels,
  open,
  empty,
  extra,
  extraLabel,
  onClearExtra,
}: {
  title: string;
  rows: T[];
  cols: Col<T>[];
  statusLabels: Record<PartyStatus, string>;
  open: (r: T) => void;
  empty: string;
  /** filter chosen by clicking a total box */
  extra?: ((r: T) => boolean) | null;
  extraLabel?: string | null;
  onClearExtra?: () => void;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<PartyStatus | "all">("all");
  const [shown, setShown] = useState(PAGE);
  const list = useMemo(
    () => filterParties(extra ? rows.filter(extra) : rows, q, status),
    [rows, q, status, extra],
  );
  const filtered = q.trim() !== "" || status !== "all" || !!extra;
  return (
    <section
      className="rounded-2xl border bg-white p-4 shadow-[0_6px_24px_-14px_rgba(23,32,51,.2)] sm:p-5"
      style={{ borderColor: PALETTE.border, color: PALETTE.text }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-bold">
          {title} <span className="text-xs font-normal text-slate-400">({list.length})</span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setShown(PAGE);
              }}
              placeholder="ابحث بالاسم"
              aria-label="بحث بالاسم"
              className="h-9 w-48 rounded-full border bg-white ps-9 pe-3 text-sm outline-none focus:ring-2 focus:ring-orange-300"
              style={{ borderColor: PALETTE.border }}
            />
          </label>
          {(["all", "pos", "neg", "zero"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setStatus(s);
                setShown(PAGE);
              }}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                status === s
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
              )}
            >
              {s === "all" ? "الكل" : statusLabels[s]}
            </button>
          ))}
        </div>
      </div>
      {extra && extraLabel && (
        <button
          type="button"
          onClick={onClearExtra}
          className="mb-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-100"
        >
          فلتر: {extraLabel}
          <X className="size-3.5" />
        </button>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b text-xs text-slate-500" style={{ borderColor: PALETTE.border }}>
              <th className="py-2 text-start font-semibold">الاسم</th>
              {cols.map((c) => (
                <th key={c.head} className="px-2 py-2 text-end font-semibold">
                  {c.head}
                </th>
              ))}
              <th className="px-2 py-2 text-end font-semibold">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, shown).map((r) => (
              <tr
                key={r.id}
                onClick={() => open(r)}
                className="cursor-pointer border-b last:border-0 hover:bg-orange-50/50"
                style={{ borderColor: PALETTE.border }}
              >
                <td className="py-2.5 font-semibold">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      open(r);
                    }}
                    className="cursor-pointer text-start hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
                  >
                    {r.name}
                  </button>
                </td>
                {cols.map((c) => (
                  <td key={c.head} className="px-2 py-2.5 text-end">
                    {c.cell(r)}
                  </td>
                ))}
                <td className="px-2 py-2.5 text-end">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      STATUS_STYLE[partyStatus(r.net)],
                    )}
                  >
                    {statusLabels[partyStatus(r.net)]}
                  </span>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={cols.length + 2} className="py-8 text-center text-slate-400">
                  {filtered ? "مفيش نتيجة للبحث ده." : empty}
                </td>
              </tr>
            )}
          </tbody>
          {list.length > 0 && (
            <tfoot>
              <tr className="border-t-2 font-bold" style={{ borderColor: PALETTE.border }}>
                <td className="py-2.5">{filtered ? "إجمالي النتيجة" : "الإجمالي"}</td>
                {cols.map((c) => (
                  <td key={c.head} className="px-2 py-2.5 text-end">
                    {c.total ? c.total(list) : null}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {list.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
          className="mt-3 cursor-pointer rounded-full border px-4 py-1.5 text-xs font-semibold hover:bg-slate-50"
          style={{ borderColor: PALETTE.border }}
        >
          عرض المزيد ({list.length - shown})
        </button>
      )}
    </section>
  );
}

const sumBy = <T,>(rows: T[], f: (r: T) => number) => r2(rows.reduce((x, r) => x + f(r), 0));

function usePartySplit() {
  const q = useQuery(companyPositionPartiesQuery(true));
  const split = useMemo(
    () => (q.data ? splitParties(q.data.customers, q.data.suppliers) : null),
    [q.data],
  );
  return { q, split };
}

function Err({ e }: { e: unknown }) {
  return (
    <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
      {(e as Error).message}
    </p>
  );
}

export function CustomersTab() {
  const nav = useNavigate();
  const { q, split } = usePartySplit();
  const [sel, setSel] = useState<"debt" | "credit" | null>(null);
  const rows = split?.customersOnly ?? [];
  const debt = sumBy(rows, (r) => r.debt);
  const credit = sumBy(rows, (r) => r.credit);
  const net = r2(debt - credit);
  const toggle = (k: "debt" | "credit") => setSel((c) => (c === k ? null : k));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <FilterBox
          on={sel === "debt"}
          label="مديونية العملاء — فلترة الجدول"
          onClick={() => toggle("debt")}
        >
          <FinancialKpiCard
            tone="green"
            title="مديونية العملاء"
            amount={debt}
            icon={<Landmark className="size-5" />}
            illustration={<BankIllustration className="w-full" />}
            pct={null}
            subtitle="اللي العملاء عليهم لينا على حجوزات بدأت + رصيد افتتاحي — دوس عشان تفلتر"
          />
        </FilterBox>
        <FilterBox
          on={sel === "credit"}
          label="رصيد العملاء عندنا — فلترة الجدول"
          onClick={() => toggle("credit")}
        >
          <FinancialKpiCard
            tone="red"
            title="رصيد العملاء عندنا"
            amount={credit}
            icon={<Wallet className="size-5" />}
            illustration={<WalletIllustration className="w-full" />}
            pct={null}
            subtitle="رصيدهم الحر + اللي دفعوه على حجوزات لسه ما بدأتش (علينا ليهم لحد ما التنفيذ يبدأ) — دوس عشان تفلتر"
          />
        </FilterBox>
        <FilterBox on={false} label="الصافي — إظهار كل العملاء" onClick={() => setSel(null)}>
          <FinancialKpiCard
            tone="blue"
            title="الصافي"
            amount={net}
            negative={net < 0}
            icon={<Coins className="size-5" />}
            illustration={<CoinStacksIllustration tone="blue" className="w-full" />}
            pct={null}
            subtitle="المديونية − رصيد العملاء عندنا (عملاء بس، من غير اللي هما موردين كمان)"
          />
        </FilterBox>
      </div>
      {q.isError && <Err e={q.error} />}
      {split ? (
        <PartyTable<CustomerRow>
          title="العملاء"
          rows={rows}
          statusLabels={{ pos: "مدين", neg: "دائن", zero: "صفر" }}
          empty="مفيش عملاء عليهم أو لهم أرصدة."
          open={(r) => void nav({ to: "/customer", search: { id: r.id } as never })}
          extra={sel === "debt" ? (r) => r.debt > 0 : sel === "credit" ? (r) => r.credit > 0 : null}
          extraLabel={sel === "debt" ? "عليهم مديونية" : sel === "credit" ? "لهم رصيد عندنا" : null}
          onClearExtra={() => setSel(null)}
          cols={[
            {
              head: "عليه",
              cell: (r) => <Money v={r.debt} />,
              total: (x) => <Money v={sumBy(x, (r) => r.debt)} strong />,
            },
            {
              head: "له عندنا",
              cell: (r) => <Money v={r.credit} />,
              total: (x) => <Money v={sumBy(x, (r) => r.credit)} strong />,
            },
            {
              head: "منه مقدم على حجوزات لسه ما بدأتش",
              cell: (r) => <Money v={r.prepaid} />,
              total: (x) => <Money v={sumBy(x, (r) => r.prepaid)} strong />,
            },
            {
              head: "الصافي",
              cell: (r) => <Money v={r.net} strong />,
              total: (x) => <Money v={sumBy(x, (r) => r.net)} strong />,
            },
          ]}
        />
      ) : (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      )}
    </div>
  );
}

export function SuppliersTab() {
  const nav = useNavigate();
  const { q, split } = usePartySplit();
  const [sel, setSel] = useState<"owed" | "held" | null>(null);
  const rows = split?.suppliersOnly ?? [];
  const owed = sumBy(rows, (r) => r.owed);
  const held = sumBy(rows, (r) => r.held);
  const ins = sumBy(rows, (r) => r.insurance);
  const bal = sumBy(rows, (r) => r.balance);
  const net = r2(held - owed);
  const toggle = (k: "owed" | "held") => setSel((c) => (c === k ? null : k));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <FilterBox
          on={sel === "owed"}
          label="علينا للموردين — فلترة الجدول"
          onClick={() => toggle("owed")}
        >
          <FinancialKpiCard
            tone="red"
            title="علينا للموردين"
            amount={owed}
            icon={<Wallet className="size-5" />}
            illustration={<WalletIllustration className="w-full" />}
            pct={null}
            subtitle="زي صفحة المورد: حجوزات بدأت بعد المقدم والمقاصة — دوس عشان تفلتر"
          />
        </FilterBox>
        <FilterBox
          on={sel === "held"}
          label="أصول الشركة عند الموردين — فلترة الجدول"
          onClick={() => toggle("held")}
        >
          <FinancialKpiCard
            tone="green"
            title="أصول الشركة"
            amount={held}
            icon={<Landmark className="size-5" />}
            illustration={<BankIllustration className="w-full" />}
            pct={null}
            subtitle={
              <>
                رصيد ومقدم <bdi className="whitespace-nowrap">{egp(bal)}</bdi> + تأمين{" "}
                <bdi className="whitespace-nowrap">{egp(ins)}</bdi> — دوس عشان تفلتر
              </>
            }
          />
        </FilterBox>
        <FilterBox on={false} label="الصافي — إظهار كل الموردين" onClick={() => setSel(null)}>
          <FinancialKpiCard
            tone="blue"
            title="الصافي"
            amount={net}
            negative={net < 0}
            icon={<Coins className="size-5" />}
            illustration={<CoinStacksIllustration tone="blue" className="w-full" />}
            pct={null}
            subtitle="أصول الشركة عند الموردين − علينا للموردين (موردين بس، من غير اللي هما عملاء كمان)"
          />
        </FilterBox>
      </div>
      {q.isError && <Err e={q.error} />}
      {split ? (
        <PartyTable<SupplierRow>
          title="الموردين"
          rows={rows}
          statusLabels={{ pos: "لنا عنده", neg: "علينا له", zero: "صفر" }}
          empty="مفيش موردين عليهم أو لهم أرصدة."
          open={(r) => void nav({ to: "/suppliers", search: { id: r.id } as never })}
          extra={sel === "owed" ? (r) => r.owed > 0 : sel === "held" ? (r) => r.held > 0 : null}
          extraLabel={
            sel === "owed"
              ? "علينا لهم"
              : sel === "held"
                ? "لينا عندهم رصيد أو مقدم أو تأمين"
                : null
          }
          onClearExtra={() => setSel(null)}
          cols={[
            {
              head: "علينا",
              cell: (r) => <Money v={r.owed} />,
              total: (x) => <Money v={sumBy(x, (r) => r.owed)} strong />,
            },
            {
              head: "رصيد ومقدم عنده",
              cell: (r) => <Money v={r.balance} />,
              total: (x) => <Money v={sumBy(x, (r) => r.balance)} strong />,
            },
            {
              head: "تأمين عنده",
              cell: (r) => <Money v={r.insurance} />,
              total: (x) => <Money v={sumBy(x, (r) => r.insurance)} strong />,
            },
            {
              head: "الصافي",
              cell: (r) => <Money v={r.net} strong />,
              total: (x) => <Money v={sumBy(x, (r) => r.net)} strong />,
            },
          ]}
        />
      ) : (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      )}
    </div>
  );
}

/** parties that are customer AND supplier: both sides on one line, netted like the «الكل» page */
export function BothTab() {
  const nav = useNavigate();
  const { q, split } = usePartySplit();
  const [sel, setSel] = useState<"ours" | "theirs" | null>(null);
  const rows = split?.both ?? [];
  const ours = sumBy(rows, (r) => r.debt + r.balance);
  const theirs = sumBy(rows, (r) => r.credit + r.owed);
  const ins = sumBy(rows, (r) => r.insurance);
  const net = r2(ours - theirs);
  const toggle = (k: "ours" | "theirs") => setSel((c) => (c === k ? null : k));
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <FilterBox
          on={sel === "ours"}
          label="لينا عندهم — فلترة الجدول"
          onClick={() => toggle("ours")}
        >
          <FinancialKpiCard
            tone="green"
            title="لينا عندهم"
            amount={ours}
            icon={<Landmark className="size-5" />}
            illustration={<BankIllustration className="w-full" />}
            pct={null}
            subtitle="مديونيتهم كعملاء + رصيدنا عندهم كموردين — دوس عشان تفلتر"
          />
        </FilterBox>
        <FilterBox
          on={sel === "theirs"}
          label="علينا لهم — فلترة الجدول"
          onClick={() => toggle("theirs")}
        >
          <FinancialKpiCard
            tone="red"
            title="علينا لهم"
            amount={theirs}
            icon={<Wallet className="size-5" />}
            illustration={<WalletIllustration className="w-full" />}
            pct={null}
            subtitle="رصيدهم عندنا كعملاء + اللي علينا لهم كموردين — دوس عشان تفلتر"
          />
        </FilterBox>
        <FilterBox on={false} label="الصافي — إظهار الكل" onClick={() => setSel(null)}>
          <FinancialKpiCard
            tone="blue"
            title="الصافي"
            amount={net}
            negative={net < 0}
            icon={<Coins className="size-5" />}
            illustration={<CoinStacksIllustration tone="blue" className="w-full" />}
            pct={null}
            subtitle={
              <>
                لينا − علينا. التأمين <bdi className="whitespace-nowrap">{egp(ins)}</bdi> مش داخل
                (زي صفحة «الكل»)
              </>
            }
          />
        </FilterBox>
      </div>
      {q.isError && <Err e={q.error} />}
      {split ? (
        <PartyTable<BothRow>
          title="عملاء وموردين"
          rows={rows}
          statusLabels={{ pos: "لنا", neg: "علينا", zero: "صفر" }}
          empty="مفيش جهات عميل ومورد في نفس الوقت عليها أرصدة."
          open={(r) => void nav({ to: "/party", search: { id: r.id } as never })}
          extra={
            sel === "ours"
              ? (r) => r.debt + r.balance > 0
              : sel === "theirs"
                ? (r) => r.credit + r.owed > 0
                : null
          }
          extraLabel={sel === "ours" ? "لينا عندهم" : sel === "theirs" ? "علينا لهم" : null}
          onClearExtra={() => setSel(null)}
          cols={[
            {
              head: "عليه كعميل",
              cell: (r) => <Money v={r.debt} />,
              total: (x) => <Money v={sumBy(x, (r) => r.debt)} strong />,
            },
            {
              head: "له كعميل",
              cell: (r) => <Money v={r.credit} />,
              total: (x) => <Money v={sumBy(x, (r) => r.credit)} strong />,
            },
            {
              head: "علينا كمورد",
              cell: (r) => <Money v={r.owed} />,
              total: (x) => <Money v={sumBy(x, (r) => r.owed)} strong />,
            },
            {
              head: "رصيدنا عنده",
              cell: (r) => <Money v={r.balance} />,
              total: (x) => <Money v={sumBy(x, (r) => r.balance)} strong />,
            },
            {
              head: "الصافي",
              cell: (r) => <Money v={r.net} strong />,
              total: (x) => <Money v={sumBy(x, (r) => r.net)} strong />,
            },
          ]}
        />
      ) : (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      )}
    </div>
  );
}
