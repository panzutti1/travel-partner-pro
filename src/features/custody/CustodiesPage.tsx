// «العهد» — every custody for finance and the general manager (owner 2026-12-02): cards on top, filters, the sheet, and
// one custody in a side panel to review its lines or decide on what is left.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, ClipboardCheck, HandCoins, Search, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Empty, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { KPI_CSS, KpiCard, KpiLine } from "@/features/customers/CustomerTotals";
import { dateAr, formatMoney } from "@/features/operations/model";
import { custodiesBoardQuery, custodyDetailQuery } from "./api";
import { BOARD_FILTERS, boardTotals, filterBoard, matchesBoard, type BoardFilter } from "./model";
import { CustodyView, StatusChip } from "./CustodyView";

const money = (n: number) => formatMoney(n, "EGP");

function Panel({ id, onClose }: { id: string; onClose: () => void }) {
  const { allows, profile } = useAuth();
  const me = profile?.id ?? "";
  const q = useQuery(custodyDetailQuery(id));
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetTitle className="sr-only">العهدة</SheetTitle>
        {q.error ? (
          <ErrorBox error={q.error} />
        ) : !q.data ? (
          <Loading label="جارٍ التحميل" />
        ) : (
          <div className="p-1">
            <CustodyView
              c={q.data}
              mine={false}
              // nobody reviews his own custody's lines (the GM excepted) — the server refuses it too
              reviewer={
                allows("transfer_requests.approve") ||
                (allows("transfer_requests.execute") && q.data.user_id !== me)
              }
              gm={allows("transfer_requests.approve")}
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function CustodiesPage() {
  const q = useQuery(custodiesBoardQuery);
  const [filter, setFilter] = useState<BoardFilter>("open");
  const [search, setSearch] = useState("");
  const [user, setUser] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const rows = q.data ?? [];
  const shown = useMemo(() => filterBoard(rows, filter, search, user), [rows, filter, search, user]);
  const t = useMemo(() => boardTotals(filterBoard(rows, "all", search, user)), [rows, search, user]);
  const people = useMemo(
    () => [...new Map(rows.map((c) => [c.user_id, c.user_name ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1], "ar")),
    [rows],
  );
  return (
    <div className="space-y-2.5">
      <PageHeader
        title="العهد"
        description="فلوس الشركة اللي مع الموظفين: مين معاه كام، لحد إمتى، والبنود اللي مستنية المراجعة. دوس على أي عهدة تراجعها أو تاخد قرار فيها."
      />
      {q.data ? (
        <section className="vxk" aria-label="إجماليات العهد">
          <style>{KPI_CSS}</style>
          <KpiCard icon={<Wallet aria-hidden />} label="مع الموظفين دلوقتي" value={money(t.open)}>
            <KpiLine label="عهد مفتوحة" value={String(t.openCount)} />
          </KpiCard>
          <KpiCard icon={<AlarmClock aria-hidden />} label="متأخرة" value={money(t.late)}>
            <KpiLine label="عهد عدّى ميعادها" value={String(t.lateCount)} tone={t.lateCount ? "bad" : undefined} />
            <span>المدير العام يقرر فيها</span>
          </KpiCard>
          <KpiCard icon={<ClipboardCheck aria-hidden />} label="مستني المراجعة" value={money(t.review)}>
            <KpiLine label="بنود" value={String(t.reviewCount)} tone={t.reviewCount ? "warn" : undefined} />
          </KpiCard>
          <KpiCard icon={<HandCoins aria-hidden />} label="اتصرف الشهر ده" value={money(t.givenMonth)}>
            <KpiLine label="عهد" value={String(t.givenMonthCount)} />
          </KpiCard>
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="دوّر بالرقم، الموظف، الغرض…" className="h-10 pe-9" />
        </label>
        <NativeSelect aria-label="الموظف" className="h-10 w-52" value={user} onChange={(e) => setUser(e.target.value)}>
          <option value="">كل الموظفين</option>
          {people.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {BOARD_FILTERS.map(([k, v]) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm transition-colors",
              filter === k ? "border-primary bg-primary font-semibold text-primary-foreground" : "bg-muted/20 hover:bg-primary/8",
            )}
          >
            {v} <span className="tabular-nums opacity-70">{rows.filter((c) => matchesBoard(c, k) && (!user || c.user_id === user)).length}</span>
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : q.isLoading ? (
        <Loading label="جارٍ التحميل" />
      ) : shown.length === 0 ? (
        <Empty title="مفيش عهد هنا" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-primary/15 bg-card shadow-sm">
          <table className="vx-stack w-full text-sm">
            <thead className="border-b bg-primary/8 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 text-start">العهدة</th>
                <th className="px-3 py-2.5 text-start">الموظف</th>
                <th className="px-3 py-2.5 text-start">الغرض</th>
                <th className="px-3 py-2.5 text-start">المبلغ</th>
                <th className="px-3 py-2.5 text-start">الباقي معاه</th>
                <th className="px-3 py-2.5 text-start">مستني المراجعة</th>
                <th className="px-3 py-2.5 text-start">التسوية قبل</th>
                <th className="px-3 py-2.5 text-start">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr
                  key={c.id}
                  role="link"
                  tabIndex={0}
                  onClick={() => setOpen(c.id)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(c.id)}
                  className="cursor-pointer border-t transition-colors even:bg-muted/10 hover:bg-primary/10"
                >
                  <td data-label="العهدة" className="px-3 py-2 font-semibold" dir="ltr">
                    {c.ref}
                  </td>
                  <td data-label="الموظف" className="px-3 py-2">{c.user_name}</td>
                  <td data-label="الغرض" className="max-w-64 truncate px-3 py-2 text-muted-foreground">{c.purpose}</td>
                  <td data-label="المبلغ" className="px-3 py-2 tabular-nums" dir="ltr">{money(c.amount)}</td>
                  <td data-label="الباقي معاه" className={cn("px-3 py-2 font-semibold tabular-nums", c.overdue && "text-bad")} dir="ltr">
                    {c.status === "open" ? money(c.left) : "—"}
                  </td>
                  <td data-label="مستني المراجعة" className="px-3 py-2 tabular-nums">
                    {c.pending_count > 0 ? `${c.pending_count} بند · ${money(c.pending)}` : "—"}
                  </td>
                  <td data-label="التسوية قبل" className="px-3 py-2 whitespace-nowrap">{dateAr(c.due_on)}</td>
                  <td data-label="الحالة" className="px-3 py-2">
                    <StatusChip c={c} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <Panel id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
