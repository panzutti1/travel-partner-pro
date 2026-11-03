import { Fragment, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, monthlyQuery } from "@/features/ledger/api";
import { Amount, PeriodBar } from "@/features/ledger/components";
import {
  downloadText,
  incomeStatement,
  monthEnd,
  monthLabel,
  readLedgerSearch,
  toCsv,
  ALL_CUR,
  curLabel,
} from "@/features/ledger/model";
import { fmt } from "@/features/ledger/model";

// «قائمة الدخل»: revenue − cost of sales = gross profit; − expenses = net profit, month by month.
export const Route = createFileRoute("/_authenticated/income-statement")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "قائمة الدخل — Valley X" },
      { name: "description", content: "الإيرادات والتكلفة والمصروفات وصافي الربح شهر بشهر." },
    ],
  }),
  component: IncomePage,
});

function IncomePage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? `${today.slice(0, 4)}-01-01`;
  const to = s.to ?? today;
  const cur = s.cur ?? ALL_CUR;
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const monthly = useQuery({ ...monthlyQuery(from, to, cur), enabled: can && Boolean(from && to) });
  const pl = useMemo(
    () =>
      accounts.data && monthly.data ? incomeStatement(accounts.data, monthly.data, from, to) : null,
    [accounts.data, monthly.data, from, to],
  );
  if (!can) return <NoAccess what="قائمة الدخل" />;
  const showMonths = pl ? pl.months.length > 1 && pl.months.length <= 12 : false;

  const exportCsv = () => {
    if (!pl) return;
    const head = ["البند", ...(showMonths ? pl.months.map(monthLabel) : []), "الإجمالي"];
    const rows: (string | number)[][] = [];
    for (const sec of pl.sections) {
      rows.push([sec.title]);
      for (const l of sec.lines)
        rows.push([`${l.code} ${l.name}`, ...(showMonths ? l.months : []), l.amount]);
      rows.push([`إجمالي ${sec.title}`, ...(showMonths ? sec.months : []), sec.total]);
      if (sec.key === "cost")
        rows.push(["مجمل الربح", ...(showMonths ? pl.grossMonths : []), pl.gross]);
    }
    rows.push(["صافي الربح", ...(showMonths ? pl.netMonths : []), pl.net]);
    downloadText(toCsv(head, rows), `قائمة الدخل ${from} - ${to}.csv`);
  };

  const lineLink = (account: string, month?: string) => ({
    account,
    from: month ?? from,
    to: month ? (monthEnd(month) < to ? monthEnd(month) : to) : to,
    cur,
  });

  return (
    <>
      <PageHeader
        title="قائمة الدخل"
        description="الإيراد بيتحسب يوم بداية الخدمة (يوم الوصول أو يوم الخدمة)، ومعاه تكلفتها. الحجوزات اللي لسه مبدأتش مش هنا — شوفها في «ربحية الحجوزات»."
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> طباعة
            </Button>
            <Button variant="outline" onClick={exportCsv} disabled={!pl}>
              <Download className="size-4" /> Excel
            </Button>
          </>
        }
      />
      <PeriodBar
        from={from}
        to={to}
        currency={cur}
        onChange={(p) =>
          void navigate({
            search: (o) => ({
              ...o,
              ...(p.from !== undefined ? { from: p.from } : {}),
              ...(p.to !== undefined ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            }),
          })
        }
      />
      {monthly.error || accounts.error ? (
        <ErrorBox error={monthly.error ?? accounts.error} />
      ) : !pl ? (
        <Loading label="جارٍ تجهيز قائمة الدخل" />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            <Kpi label="الإيرادات" value={pl.revenue} />
            <Kpi
              label="مجمل الربح"
              value={pl.gross}
              sub={pl.revenue ? `${((pl.gross / pl.revenue) * 100).toFixed(1)}% من الإيراد` : ""}
            />
            <Kpi label="المصروفات" value={pl.sections[2]?.total ?? 0} />
            <Kpi
              label="صافي الربح"
              value={pl.net}
              strong
              sub={pl.margin !== null ? `هامش ${pl.margin}%` : ""}
            />
          </div>
          <div className="vx-card overflow-x-auto">
            <table className={cn("w-full text-sm", showMonths && "min-w-[900px]")}>
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="sticky start-0 z-10 min-w-[13rem] bg-muted px-3 py-2 text-start font-medium">
                    البند
                  </th>
                  <th className="border-e px-3 py-2 text-end font-medium">
                    الإجمالي · {curLabel(cur)}
                  </th>
                  {showMonths &&
                    pl.months.map((m) => (
                      <th key={m} className="px-2 py-2 text-end font-medium">
                        {monthLabel(m)}
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {pl.sections.map((sec) => (
                  <Fragment key={sec.key}>
                    <tr className="border-t bg-muted/30">
                      <td
                        className="sticky start-0 bg-muted px-3 py-1.5 font-semibold"
                        colSpan={showMonths ? pl.months.length + 2 : 2}
                      >
                        {sec.title}
                      </td>
                    </tr>
                    {sec.lines.length === 0 && (
                      <tr className="border-t">
                        <td
                          className="px-3 py-1.5 text-muted-foreground"
                          colSpan={showMonths ? pl.months.length + 2 : 2}
                        >
                          مفيش
                        </td>
                      </tr>
                    )}
                    {sec.lines.map((l) => (
                      <tr key={l.id} className="border-t">
                        <td className="sticky start-0 bg-card px-3 py-1.5 ps-6">
                          <Link
                            to="/account-ledger"
                            search={lineLink(l.id)}
                            className="hover:text-primary hover:underline"
                          >
                            <span
                              dir="ltr"
                              className="inline-block w-12 text-start text-xs text-muted-foreground"
                            >
                              {l.code}
                            </span>
                            {l.name}
                          </Link>
                        </td>
                        <td className="border-e px-3 py-1.5 text-end font-medium">
                          <Amount v={l.amount} />
                        </td>
                        {showMonths &&
                          l.months.map((v, i) => (
                            <td key={i} className="px-2 py-1.5 text-end text-xs">
                              <Amount v={v} zero="" whole />
                            </td>
                          ))}
                      </tr>
                    ))}
                    <Total
                      label={`إجمالي ${sec.title}`}
                      months={showMonths ? sec.months : null}
                      total={sec.total}
                    />
                    {sec.key === "cost" && (
                      <Total
                        label="مجمل الربح"
                        months={showMonths ? pl.grossMonths : null}
                        total={pl.gross}
                        strong
                      />
                    )}
                  </Fragment>
                ))}
                <Total
                  label="صافي الربح"
                  months={showMonths ? pl.netMonths : null}
                  total={pl.net}
                  strong
                  final
                />
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            الأرقام بين قوسين بالسالب. الضرايب على الأرباح مش محسوبة هنا.
          </p>
        </>
      )}
    </>
  );
}

function Total({
  label,
  months,
  total,
  strong,
  final,
}: {
  label: string;
  months: number[] | null;
  total: number;
  strong?: boolean;
  final?: boolean;
}) {
  return (
    <tr
      className={cn(
        "border-t font-semibold",
        strong && "bg-lime/20",
        final && "border-t-2 text-base",
      )}
    >
      <td
        className={cn(
          "sticky start-0 px-3 py-2",
          strong ? "bg-[color-mix(in_oklab,var(--lime)_20%,var(--card))]" : "bg-card",
        )}
      >
        {label}
      </td>
      <td className="border-e px-3 py-2 text-end">
        <Amount v={total} zero="0.00" />
      </td>
      {months?.map((v, i) => (
        <td key={i} className="px-2 py-2 text-end text-xs">
          <Amount v={v} zero="" whole />
        </td>
      ))}
    </tr>
  );
}

function Kpi({
  label,
  value,
  sub,
  strong,
}: {
  label: string;
  value: number;
  sub?: string;
  strong?: boolean;
}) {
  return (
    <div className={cn("vx-card p-4", strong && "border-primary/40 bg-lime/15")}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn("mt-1 text-xl font-semibold tabular-nums", value < 0 && "text-bad")}
        dir="ltr"
      >
        {fmt(value, "0.00")}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
