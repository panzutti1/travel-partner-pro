// «المركز المالي» tabs العملاء / الموردين (owner 2026-12-11): total boxes on top (each opens its page) and a small table
// below (search + status filter, a click on a row opens that party's account). The boxes are the TOTALS of everything —
// they never follow the search / filter of the table.
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Coins, Landmark, Search, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  companyPositionPartiesQuery,
  type CompanyPosition,
  type CustomerRow,
  type SupplierRow,
} from "./api";
import { FinancialKpiCard } from "./components";
import { BankIllustration, CoinStacksIllustration, WalletIllustration } from "./illustrations";
import { filterParties, partyStatus, r2, type PartyStatus } from "./model";
import { PALETTE, egp } from "./tokens";

const PAGE = 25;

function BoxLink({ to, label, children }: { to: string; label: string; children: ReactNode }) {
  return (
    <Link
      to={to as never}
      aria-label={label}
      className="block rounded-2xl transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
    >
      {children}
    </Link>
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
}: {
  title: string;
  rows: T[];
  cols: Col<T>[];
  statusLabels: Record<PartyStatus, string>;
  open: (r: T) => void;
  empty: string;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<PartyStatus | "all">("all");
  const [shown, setShown] = useState(PAGE);
  const list = useMemo(() => filterParties(rows, q, status), [rows, q, status]);
  const filtered = q.trim() !== "" || status !== "all";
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

const sumBy = <T,>(rows: T[], f: (r: T) => number) => r2(rows.reduce((s, r) => s + f(r), 0));

export function CustomersTab({ d }: { d: CompanyPosition }) {
  const nav = useNavigate();
  const q = useQuery(companyPositionPartiesQuery(true));
  const debt = r2(d.now.assets.customers + d.now.assets.customers_opening);
  const credit = d.now.liabilities.customers_credit;
  const net = r2(debt - credit);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <BoxLink to="/receivables" label="مديونية العملاء — فتح متابعة التحصيل">
          <FinancialKpiCard
            tone="green"
            title="مديونية العملاء"
            amount={debt}
            icon={<Landmark className="size-5" />}
            illustration={<BankIllustration className="w-full" />}
            pct={null}
            subtitle="اللي العملاء عليهم لينا (حجوزات + رصيد افتتاحي)"
          />
        </BoxLink>
        <BoxLink to="/customer-accounts" label="رصيد العملاء عندنا — فتح أرصدة العملاء">
          <FinancialKpiCard
            tone="red"
            title="رصيد العملاء عندنا"
            amount={credit}
            icon={<Wallet className="size-5" />}
            illustration={<WalletIllustration className="w-full" />}
            pct={null}
            subtitle="فلوس العملاء اللي لينا عندنا ولسه ما اتخصمتش من حجز"
          />
        </BoxLink>
        <BoxLink to="/customer-accounts" label="صافي العملاء — فتح أرصدة العملاء">
          <FinancialKpiCard
            tone="blue"
            title="الصافي"
            amount={net}
            negative={net < 0}
            icon={<Coins className="size-5" />}
            illustration={<CoinStacksIllustration tone="blue" className="w-full" />}
            pct={null}
            subtitle="المديونية − رصيد العملاء عندنا"
          />
        </BoxLink>
      </div>
      {q.isError && (
        <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
          {(q.error as Error).message}
        </p>
      )}
      {q.data ? (
        <PartyTable<CustomerRow>
          title="العملاء"
          rows={q.data.customers}
          statusLabels={{ pos: "مدين", neg: "دائن", zero: "صفر" }}
          empty="مفيش عملاء عليهم أو لهم أرصدة."
          open={(r) => void nav({ to: "/customer", search: { id: r.id } as never })}
          cols={[
            {
              head: "عليه",
              cell: (r) => <Money v={r.debt} />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.debt)} strong />,
            },
            {
              head: "له عندنا",
              cell: (r) => <Money v={r.credit} />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.credit)} strong />,
            },
            {
              head: "الصافي",
              cell: (r) => <Money v={r.net} strong />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.net)} strong />,
            },
          ]}
        />
      ) : (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      )}
    </div>
  );
}

export function SuppliersTab({ d }: { d: CompanyPosition }) {
  const nav = useNavigate();
  const q = useQuery(companyPositionPartiesQuery(true));
  const owed = r2(d.now.liabilities.suppliers_owed + d.now.liabilities.suppliers_opening);
  const held = d.now.assets.suppliers_held;
  const ins = Math.min(d.insurance, held);
  const bal = r2(Math.max(held - ins, 0));
  const net = r2(held - owed);
  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <BoxLink to="/payables" label="علينا للموردين — فتح مستحقات الدفع">
          <FinancialKpiCard
            tone="red"
            title="علينا للموردين"
            amount={owed}
            icon={<Wallet className="size-5" />}
            illustration={<WalletIllustration className="w-full" />}
            pct={null}
            subtitle={
              d.now.future_supplier_cost > 0 ? (
                <>
                  حجوزات بدأ تنفيذها فقط. جاية لسه:{" "}
                  <bdi className="whitespace-nowrap">{egp(d.now.future_supplier_cost)}</bdi> (مش
                  داخلة)
                </>
              ) : (
                "حجوزات بدأ تنفيذها فقط"
              )
            }
          />
        </BoxLink>
        <BoxLink to="/suppliers" label="أصول الشركة عند الموردين — فتح الموردين">
          <FinancialKpiCard
            tone="green"
            title="أصول الشركة"
            amount={held}
            icon={<Landmark className="size-5" />}
            illustration={<BankIllustration className="w-full" />}
            pct={null}
            subtitle={
              <>
                رصيد <bdi className="whitespace-nowrap">{egp(bal)}</bdi> + تأمين{" "}
                <bdi className="whitespace-nowrap">{egp(ins)}</bdi> عند الموردين
              </>
            }
          />
        </BoxLink>
        <BoxLink to="/suppliers" label="صافي الموردين — فتح الموردين">
          <FinancialKpiCard
            tone="blue"
            title="الصافي"
            amount={net}
            negative={net < 0}
            icon={<Coins className="size-5" />}
            illustration={<CoinStacksIllustration tone="blue" className="w-full" />}
            pct={null}
            subtitle="أصول الشركة عند الموردين − علينا للموردين"
          />
        </BoxLink>
      </div>
      {q.isError && (
        <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
          {(q.error as Error).message}
        </p>
      )}
      {q.data ? (
        <PartyTable<SupplierRow>
          title="الموردين"
          rows={q.data.suppliers}
          statusLabels={{ pos: "لنا عنده", neg: "علينا له", zero: "صفر" }}
          empty="مفيش موردين عليهم أو لهم أرصدة."
          open={(r) => void nav({ to: "/suppliers", search: { id: r.id } as never })}
          cols={[
            {
              head: "علينا",
              cell: (r) => <Money v={r.owed} />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.owed)} strong />,
            },
            {
              head: "رصيد عنده",
              cell: (r) => <Money v={r.balance} />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.balance)} strong />,
            },
            {
              head: "تأمين عنده",
              cell: (r) => <Money v={r.insurance} />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.insurance)} strong />,
            },
            {
              head: "الصافي",
              cell: (r) => <Money v={r.net} strong />,
              total: (rows) => <Money v={sumBy(rows, (r) => r.net)} strong />,
            },
          ]}
        />
      ) : (
        <p className="text-sm text-muted-foreground">بيتحمل…</p>
      )}
    </div>
  );
}
