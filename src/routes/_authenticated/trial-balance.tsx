import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Download, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { NoAccess } from "@/features/master-data/components";
import { todayCairo } from "@/features/finance/model";
import { accountsQuery, trialQuery } from "@/features/ledger/api";
import { Amount, PeriodBar } from "@/features/ledger/components";
import {
  buildTree,
  downloadText,
  flatten,
  readLedgerSearch,
  round2,
  toCsv,
  ALL_CUR,
  curLabel,
} from "@/features/ledger/model";

// «ميزان المراجعة»: opening, period debit/credit and closing for every account — debits always equal credits.
export const Route = createFileRoute("/_authenticated/trial-balance")({
  validateSearch: readLedgerSearch,
  head: () => ({
    meta: [
      { title: "ميزان المراجعة — Valley X" },
      { name: "description", content: "أرصدة وحركة كل الحسابات في فترة." },
    ],
  }),
  component: TrialPage,
});

const dc = (v: number): [number, number] => (v > 0 ? [v, 0] : [0, -v]);

function TrialPage() {
  const { allows } = useAuth();
  const can = allows("finance.view");
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayCairo();
  const from = s.from ?? `${today.slice(0, 4)}-01-01`;
  const to = s.to ?? today;
  const cur = s.cur ?? ALL_CUR;
  const [detail, setDetail] = useState(true);
  const accounts = useQuery({ ...accountsQuery("", cur), enabled: can });
  const tb = useQuery({ ...trialQuery(from, to, cur), enabled: can });

  const view = useMemo(() => {
    if (!accounts.data || !tb.data) return null;
    const by = new Map(tb.data.map((r) => [r.account_id, r]));
    const col = (k: "opening" | "debit" | "credit" | "closing") =>
      buildTree(accounts.data, new Map(tb.data.map((r) => [r.account_id, r[k]])));
    const [o, d, c, z] = [col("opening"), col("debit"), col("credit"), col("closing")];
    const fo = flatten(o);
    const fd = new Map(flatten(d).map((n) => [n.id, n.total]));
    const fc = new Map(flatten(c).map((n) => [n.id, n.total]));
    const fz = new Map(flatten(z).map((n) => [n.id, n.total]));
    const rows = fo
      .map((n) => ({
        ...n,
        opening: n.total,
        debit: fd.get(n.id) ?? 0,
        credit: fc.get(n.id) ?? 0,
        closing: fz.get(n.id) ?? 0,
      }))
      .filter(
        (r) =>
          Math.abs(r.opening) + r.debit + r.credit + Math.abs(r.closing) >= 0.005 &&
          (detail ? true : r.is_group || r.depth === 0),
      );
    const leaves = tb.data.filter(
      (r) => !accounts.data.find((a) => a.id === r.account_id)?.is_group,
    );
    const sum = (f: (r: (typeof leaves)[number]) => number) =>
      round2(leaves.reduce((x, r) => x + f(r), 0));
    const totals = {
      openDr: sum((r) => Math.max(r.opening, 0)),
      openCr: sum((r) => Math.max(-r.opening, 0)),
      dr: sum((r) => r.debit),
      cr: sum((r) => r.credit),
      closeDr: sum((r) => Math.max(r.closing, 0)),
      closeCr: sum((r) => Math.max(-r.closing, 0)),
    };
    return { rows, totals, by };
  }, [accounts.data, tb.data, detail]);

  if (!can) return <NoAccess what="ميزان المراجعة" />;
  const ok = view
    ? Math.abs(view.totals.dr - view.totals.cr) < 0.01 &&
      Math.abs(view.totals.closeDr - view.totals.closeCr) < 0.01
    : true;

  const exportCsv = () =>
    view &&
    downloadText(
      toCsv(
        [
          "الكود",
          "الحساب",
          "أول المدة مدين",
          "أول المدة دائن",
          "حركة مدين",
          "حركة دائن",
          "آخر المدة مدين",
          "آخر المدة دائن",
        ],
        view.rows.map((r) => [
          r.code,
          "  ".repeat(r.depth) + r.name,
          ...dc(r.opening),
          r.debit,
          r.credit,
          ...dc(r.closing),
        ]),
      ),
      `ميزان المراجعة ${from} - ${to}.csv`,
    );

  return (
    <>
      <PageHeader
        title="ميزان المراجعة"
        description="رصيد أول المدة وحركة الفترة ورصيد آخر المدة لكل حساب. لازم المدين يساوي الدائن دايمًا."
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> طباعة
            </Button>
            <Button variant="outline" onClick={exportCsv} disabled={!view}>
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
      >
        <label className="flex h-8 items-center gap-1.5 text-xs">
          <input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)} />
          كل الحسابات
        </label>
      </PeriodBar>
      {tb.error || accounts.error ? (
        <ErrorBox error={tb.error ?? accounts.error} />
      ) : !view ? (
        <Loading label="جارٍ تجهيز الميزان" />
      ) : (
        <>
          <p
            className={cn(
              "mb-3 inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm",
              ok ? "bg-good/10 text-good" : "bg-bad/10 text-bad",
            )}
          >
            {ok ? <CircleCheck className="size-4" /> : <CircleAlert className="size-4" />}
            {ok ? "الميزان متوازن" : "الميزان مش متوازن — بلّغ الدعم الفني"}
          </p>
          <div className="vx-card overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th rowSpan={2} className="px-3 py-2 text-start font-medium">
                    الحساب
                  </th>
                  <th colSpan={2} className="border-s px-3 py-1 text-center font-medium">
                    أول المدة
                  </th>
                  <th colSpan={2} className="border-s px-3 py-1 text-center font-medium">
                    حركة الفترة
                  </th>
                  <th colSpan={2} className="border-s px-3 py-1 text-center font-medium">
                    آخر المدة
                  </th>
                </tr>
                <tr>
                  {["مدين", "دائن", "مدين", "دائن", "مدين", "دائن"].map((h, i) => (
                    <th
                      key={i}
                      className={cn("px-3 py-1 text-end font-medium", i % 2 === 0 && "border-s")}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.rows.map((r) => {
                  const [od, oc] = dc(r.opening);
                  const [zd, zc] = dc(r.closing);
                  return (
                    <tr
                      key={r.id}
                      className={cn(
                        "border-t",
                        r.is_group && "font-semibold",
                        r.depth === 0 && "bg-muted/30",
                      )}
                    >
                      <td className="px-3 py-1.5">
                        <span
                          style={{ paddingInlineStart: `${r.depth * 1}rem` }}
                          className="inline-flex gap-2"
                        >
                          <span dir="ltr" className="w-14 text-xs text-muted-foreground">
                            {r.code}
                          </span>
                          {r.is_group ? (
                            r.name
                          ) : (
                            <Link
                              to="/account-ledger"
                              search={{ account: r.id, from, to, cur }}
                              className="hover:text-primary hover:underline"
                            >
                              {r.name}
                            </Link>
                          )}
                        </span>
                      </td>
                      {[od, oc, r.debit, r.credit, zd, zc].map((v, i) => (
                        <td
                          key={i}
                          className={cn("px-3 py-1.5 text-end", i % 2 === 0 && "border-s")}
                        >
                          <Amount v={v} zero="" />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 bg-muted/40 font-semibold">
                  <td className="px-3 py-2">الإجمالي · {curLabel(cur)}</td>
                  {[
                    view.totals.openDr,
                    view.totals.openCr,
                    view.totals.dr,
                    view.totals.cr,
                    view.totals.closeDr,
                    view.totals.closeCr,
                  ].map((v, i) => (
                    <td key={i} className={cn("px-3 py-2 text-end", i % 2 === 0 && "border-s")}>
                      <Amount v={v} zero="0.00" />
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </>
  );
}
