import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Download, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, splitQuery, trialQuery } from "@/features/ledger/api";
import { Amount, PeriodBar } from "@/features/ledger/components";
import {
  balanceSheet,
  downloadText,
  readLedgerSearch,
  toCsv,
  type BsSection,
  ALL_CUR,
  curLabel,
} from "@/features/ledger/model";

// «الميزانية» (المركز المالي): what the company has and owes on a date.
export const Route = createFileRoute("/_authenticated/balance-sheet")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "الميزانية — Valley X" },
      { name: "description", content: "الأصول والالتزامات وحقوق الملكية في يوم." },
    ],
  }),
  component: BalanceSheetPage,
});

function BalanceSheetPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const to = s.to ?? todayCairo();
  const cur = s.cur ?? ALL_CUR;
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const tb = useQuery({ ...trialQuery("", to, cur), enabled: can });
  const split = useQuery({ ...splitQuery(to, cur), enabled: can });
  const bs = useMemo(
    () =>
      accounts.data && tb.data && split.data
        ? balanceSheet(
            accounts.data,
            new Map(tb.data.map((r) => [r.account_id, r.closing])),
            split.data,
          )
        : null,
    [accounts.data, tb.data, split.data],
  );
  if (!can) return <NoAccess what="الميزانية" />;
  const error = accounts.error ?? tb.error ?? split.error;

  const exportCsv = () => {
    if (!bs) return;
    const rows: (string | number)[][] = [];
    const add = (secs: BsSection[]) => {
      for (const sec of secs) {
        rows.push([sec.title]);
        for (const l of sec.lines) rows.push([l.label, l.amount]);
        rows.push([`إجمالي ${sec.title}`, sec.total]);
      }
    };
    rows.push(["الأصول"]);
    add(bs.assets);
    rows.push(["إجمالي الأصول", bs.totalAssets]);
    rows.push(["الالتزامات وحقوق الملكية"]);
    add([...bs.liabilities, bs.equity]);
    rows.push(["إجمالي الالتزامات وحقوق الملكية", bs.totalLiabilities + bs.totalEquity]);
    downloadText(toCsv(["البند", `المبلغ ${curLabel(cur)}`], rows), `الميزانية ${to}.csv`);
  };

  return (
    <>
      <PageHeader
        title="الميزانية"
        description="اللي الشركة عندها (فلوس، مستحق على العملاء، مدفوع مقدم للموردين) قصاد اللي عليها (للموردين، مقدمات العملاء) وحقوق الملكية."
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> طباعة
            </Button>
            <Button variant="outline" onClick={exportCsv} disabled={!bs}>
              <Download className="size-4" /> Excel
            </Button>
          </>
        }
      />
      <PeriodBar
        asOf
        to={to}
        currency={cur}
        onChange={(p) =>
          void navigate({
            search: (o) => ({
              ...o,
              ...(p.to ? { to: p.to } : {}),
              ...(p.currency ? { cur: p.currency } : {}),
            }),
          })
        }
      />
      {error ? (
        <ErrorBox error={error} />
      ) : !bs ? (
        <Loading label="جارٍ تجهيز الميزانية" />
      ) : (
        <>
          <p
            className={cn(
              "mb-3 inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm",
              bs.balanced ? "bg-good/10 text-good" : "bg-bad/10 text-bad",
            )}
          >
            {bs.balanced ? <CircleCheck className="size-4" /> : <CircleAlert className="size-4" />}
            {bs.balanced ? `متوازنة في ${dateAr(to)}` : "الميزانية مش متوازنة — بلّغ الدعم الفني"}
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <Side title="الأصول" sections={bs.assets} total={bs.totalAssets} cur={cur} to={to} />
            <Side
              title="الالتزامات وحقوق الملكية"
              sections={[...bs.liabilities, bs.equity]}
              total={bs.totalLiabilities + bs.totalEquity}
              cur={cur}
              to={to}
            />
          </div>
        </>
      )}
    </>
  );
}

function Side({
  title,
  sections,
  total,
  cur,
  to,
}: {
  title: string;
  sections: BsSection[];
  total: number;
  cur: string;
  to: string;
}) {
  return (
    <section className="vx-card overflow-hidden">
      <h2 className="border-b bg-muted/40 px-4 py-2.5 font-semibold">{title}</h2>
      {sections.map((sec) => (
        <div key={sec.title} className="border-b px-4 py-3 last:border-0">
          <h3 className="mb-1.5 text-sm font-medium text-muted-foreground">{sec.title}</h3>
          {sec.lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">—</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {sec.lines.map((l) => (
                <li key={l.label} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    {l.account_id ? (
                      <Link
                        to="/account-ledger"
                        search={{ account: l.account_id, to, cur }}
                        className="hover:text-primary hover:underline"
                      >
                        {l.label}
                      </Link>
                    ) : (
                      l.label
                    )}
                    {l.hint && (
                      <span className="ms-1.5 text-xs text-muted-foreground">{l.hint}</span>
                    )}
                  </span>
                  <Amount v={l.amount} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex justify-between border-t border-dashed pt-1.5 text-sm font-semibold">
            <span>الإجمالي</span>
            <Amount v={sec.total} zero="0.00" />
          </div>
        </div>
      ))}
      <div className="flex justify-between bg-lime/25 px-4 py-3 font-semibold">
        <span>إجمالي {title}</span>
        <span>
          <Amount v={total} zero="0.00" />{" "}
          <span className="text-xs font-normal">{curLabel(cur)}</span>
        </span>
      </div>
    </section>
  );
}
