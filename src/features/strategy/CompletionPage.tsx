// «اكتمال الحجوزات» — Strategy Command Center (owner 2026-11-29, on screen): opens on the bookings whose service is
// done but whose money is not closed; grouped by reason, employee, customer / supplier or age; a side panel per
// booking with the money behind each reason and a link to the booking; GM only. The three labels come from
// strat_private.booking_completion (H1 / K5), the same as «القيادة التنفيذية», each as its own share (never summed).
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Crown, ExternalLink, Layers, ListChecks, RefreshCw } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { completionQuery } from "./api";
import { EXEC_CSS } from "./ExecutivePage";
import { Fact, Kpi, dayText, money } from "./CustomersPage";
import {
  GROUP_LABEL,
  TAB_LABEL,
  ageDays,
  groupRows,
  moneyOf,
  reasonLabel,
  states,
  tabOf,
  type CompletionRow,
  type GroupBy,
  type Tab,
} from "./completion";
import { SEGMENT_LABEL, cairoToday, fmtMoney, serviceLabel } from "./model";

const TABS: Tab[] = ["done_open", "running", "closed"];
const ageText = (d: number) => (d === 0 ? "النهارده" : `من ${d} يوم`);

export function CompletionPage() {
  const today = cairoToday();
  const q = useQuery(completionQuery());
  const [tab, setTab] = useState<Tab>("done_open");
  const [by, setBy] = useState<GroupBy>("reason");
  const [open, setOpen] = useState<string | null>(null);

  const all = useMemo(() => q.data?.bookings ?? [], [q.data]);
  const st = useMemo(() => states(all), [all]);
  const rows = useMemo(() => all.filter((r) => tabOf(r) === tab), [all, tab]);
  const groups = useMemo(() => groupRows(rows, by, today), [rows, by, today]);
  const m = useMemo(() => moneyOf(rows), [rows]);
  const openRow = all.find((r) => r.bk === open) ?? null;

  return (
    <div className="vxe" dir="rtl">
      <style>{EXEC_CSS}</style>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--e-accent)]">
            <Crown className="size-4" aria-hidden /> مركز القيادة الاستراتيجية
          </div>
          <h1 className="vxe-h1">اكتمال الحجوزات</h1>
          <p className="text-sm text-[var(--e-tx2)]">
            كل حجز حي من أول ما بدأنا: اتنفذ ولا لأ، فلوسه اتقفلت ولا لأ، ولو مش مقفول — ليه وبكام.
            نفس قواعد «القيادة التنفيذية» (هناك بتتعد حجوزات الفترة بس).
          </p>
        </div>
        <button
          type="button"
          className="vxe-btn"
          onClick={() => void q.refetch()}
          disabled={q.isFetching}
        >
          <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} aria-hidden /> حدّث
        </button>
      </header>

      {q.error ? (
        <div className="vxe-card vxe-bad">{(q.error as Error).message}</div>
      ) : !q.data ? (
        <div className="vxe-card text-[var(--e-muted)]">بيحمّل الحجوزات…</div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi
              label="حجوزات حية"
              value={String(st.bookings)}
              sub={`لحد ${dayText(q.data.as_of)}`}
            />
            <Kpi
              icon={<ListChecks className="size-4" aria-hidden />}
              label="مكتمل تشغيلياً"
              value={String(st.ops)}
              sub={st.opsPct == null ? "" : `${st.opsPct}% من الحجوزات`}
            />
            <Kpi
              label="مكتمل مالياً"
              value={String(st.fin)}
              sub={st.finPct == null ? "" : `${st.finPct}% من الحجوزات`}
            />
            <Kpi
              icon={<CircleCheck className="size-4" aria-hidden />}
              label="مكتمل ومسوّى"
              value={String(st.both)}
              sub={st.bothPct == null ? "" : `${st.bothPct}% من الحجوزات`}
            />
          </section>
          <p className="text-xs text-[var(--e-muted)]">
            كل رقم نسبته من كل الحجوزات لوحده — مش بيتجمعوا. «مكتمل تشغيلياً» = الخدمة اتنفذت فعلاً
            (خرج من الفندق / رجع من الرحلة / الخدمة اتعلّمت إنها اتنفذت). «مكتمل مالياً» = العميل
            دفع كله مؤكد وحساب كل مورد على الحجز مقفول ومفيش حاجة مستنية.
          </p>

          <div className="vxe-card flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap gap-2" role="tablist">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={cn("vxe-btn", tab === t && "on")}
                  onClick={() => setTab(t)}
                >
                  {TAB_LABEL[t]}{" "}
                  <bdi className="vxe-num">{all.filter((r) => tabOf(r) === t).length}</bdi>
                </button>
              ))}
            </div>
            <label className="grid gap-1 text-xs font-semibold text-[var(--e-tx2)]">
              قسّم حسب
              <select
                className="vxe-field"
                value={by}
                onChange={(e) => setBy(e.target.value as GroupBy)}
              >
                {(Object.keys(GROUP_LABEL) as GroupBy[]).map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABEL[g]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Fact label="العملاء لسه عليهم (في التاب ده)" value={money(m.customerOwed)} />
            <Fact label="علينا للموردين (في التاب ده)" value={money(m.supplierPayable)} />
            <Fact label="فلوس مستنية تأكيد" value={money(m.pending)} />
          </section>

          {groups.length ? (
            groups.map((g) => (
              <div key={g.key} className="vxe-card space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="vxe-h2 flex items-center gap-2">
                    <Layers className="size-5 text-[var(--e-accent)]" aria-hidden /> {g.label}
                  </h2>
                  <span className="text-sm text-[var(--e-tx2)]">
                    <bdi className="vxe-num">{g.rows.length}</bdi> حجز
                    {g.customerOwed ? ` · العملاء عليهم ${money(g.customerOwed)}` : ""}
                    {g.supplierPayable ? ` · للموردين ${money(g.supplierPayable)}` : ""}
                  </span>
                </div>
                <ul className="divide-y divide-[var(--e-line)]">
                  {g.rows.map((r) => (
                    <RowLine key={`${g.key}-${r.bk}`} r={r} today={today} onOpen={setOpen} />
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <div className="vxe-card text-sm text-[var(--e-muted)]">مفيش حجوزات هنا.</div>
          )}
          {by !== "seller" && by !== "customer" && by !== "age" ? (
            <p className="text-xs text-[var(--e-muted)]">
              الحجز اللي ليه أكتر من سبب أو أكتر من مورد بيظهر تحت كل واحد منهم.
            </p>
          ) : null}
        </>
      )}

      <BookingPanel row={openRow} today={today} onClose={() => setOpen(null)} />
    </div>
  );
}

function RowLine({
  r,
  today,
  onOpen,
}: {
  r: CompletionRow;
  today: string;
  onOpen: (bk: string) => void;
}) {
  const age = ageDays(r, today);
  return (
    <li>
      <button
        type="button"
        className="grid w-full gap-1 py-2 text-start text-sm hover:bg-[var(--e-sub)] sm:grid-cols-[1fr_auto]"
        onClick={() => onOpen(r.bk)}
      >
        <span className="min-w-0">
          <span className="vxe-num font-semibold">{r.ref ?? "—"}</span>
          <span className="ms-2 font-semibold">{r.customer ?? "—"}</span>
          <span className="block text-xs text-[var(--e-muted)]">
            {r.services.map(serviceLabel).join(" + ")} · {r.seller ?? "—"} ·{" "}
            {age == null
              ? `لسه — ${dayText(r.first_day)}`
              : `آخر يوم ${dayText(r.last_day)} (${ageText(age)})`}
          </span>
          {r.reasons.length ? (
            <span className="mt-1 flex flex-wrap gap-1">
              {[...new Set(r.reasons)].map((x) => (
                <span key={x} className="vxe-chip vxe-warn">
                  {reasonLabel(x)}
                </span>
              ))}
            </span>
          ) : null}
        </span>
        <span className="vxe-num text-end text-xs text-[var(--e-tx2)]">
          {r.customer_owed > 0.005 ? (
            <span className="block">عليه {money(r.customer_owed)}</span>
          ) : null}
          {r.customer_credit > 0.005 ? (
            <span className="block">ليه عندنا {money(r.customer_credit)}</span>
          ) : null}
          {r.supplier_payable > 0.005 ? (
            <span className="block">للمورد {money(r.supplier_payable)}</span>
          ) : null}
          {r.pending > 0.005 ? <span className="block">مستني تأكيد {money(r.pending)}</span> : null}
        </span>
      </button>
    </li>
  );
}

function BookingPanel({
  row,
  today,
  onClose,
}: {
  row: CompletionRow | null;
  today: string;
  onClose: () => void;
}) {
  const age = row ? ageDays(row, today) : null;
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="left"
        className="vxe-drawer w-full max-w-none overflow-y-auto p-0 sm:w-[520px] sm:max-w-[520px]"
      >
        {row ? (
          <div className="space-y-5 p-5" dir="rtl">
            <div className="space-y-1 pe-8">
              <SheetTitle className="vxe-num text-xl font-bold">{row.ref ?? "—"}</SheetTitle>
              <SheetDescription className="text-sm text-[var(--e-tx2)]">
                {row.customer ?? "—"} · {SEGMENT_LABEL[row.segment] ?? ""} · {row.seller ?? "—"}
              </SheetDescription>
              {row.rid ? (
                <Link
                  to="/booking-stages"
                  search={{ open: row.rid } as never}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--e-accent)] hover:underline"
                >
                  افتح الحجز <ExternalLink className="size-3.5" aria-hidden />
                </Link>
              ) : null}
              {row.refs.length > 1 ? (
                <p className="vxe-num text-xs text-[var(--e-muted)]">{row.refs.join(" · ")}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <span className={cn("vxe-chip", row.ops_done ? "vxe-good" : "")}>
                {row.ops_done ? "اتنفذ" : "لسه ماتنفذش"}
              </span>
              <span className={cn("vxe-chip", row.fin_settled ? "vxe-good" : "vxe-warn")}>
                {row.fin_settled ? "فلوسه مقفولة" : "فلوسه مش مقفولة"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Fact label="قيمة الحجز" value={money(row.sales)} />
              <Fact
                label="آخر يوم في الخدمة"
                value={
                  row.last_day
                    ? `${dayText(row.last_day)}${age == null ? "" : ` (${ageText(age)})`}`
                    : "—"
                }
              />
              <Fact label="العميل لسه عليه" value={money(row.customer_owed)} />
              <Fact label="علينا للموردين" value={money(row.supplier_payable)} />
            </div>

            {row.reasons.length ? (
              <section className="space-y-2">
                <h3 className="font-semibold">ليه مش مقفول</h3>
                <ul className="space-y-1 text-sm">
                  {[...new Set(row.reasons)].map((x) => (
                    <li key={x}>• {reasonLabel(x)}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="space-y-2">
              <h3 className="font-semibold">حساب العميل</h3>
              {row.customer_by_currency.length ? (
                <ul>
                  {row.customer_by_currency.map((c) => (
                    <li key={c.currency} className="vxe-row">
                      <span>{c.owed >= 0 ? "عليه" : "ليه عندنا"}</span>
                      <bdi className="vxe-num">{fmtMoney(Math.abs(c.owed), c.currency)}</bdi>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--e-muted)]">مفيش حاجة عليه على الحجز ده.</p>
              )}
              {row.customer_due_date ? (
                <p className="text-xs text-[var(--e-muted)]">
                  ميعاد السداد {dayText(row.customer_due_date)}
                </p>
              ) : null}
              {row.pending > 0.005 ? (
                <p className="text-xs text-[var(--e-warn)]">
                  منه {money(row.pending)} اتدفع ومستني تأكيد الحسابات أو الخزنة.
                </p>
              ) : null}
              {row.planned_at_supplier > 0.005 ? (
                <p className="text-xs text-[var(--e-muted)]">
                  هيدفع {money(row.planned_at_supplier)} عند المورد مباشرة (لسه ماتسجلش).
                </p>
              ) : null}
            </section>

            <section className="space-y-2">
              <h3 className="font-semibold">حساب الموردين</h3>
              {row.suppliers.length ? (
                <ul>
                  {row.suppliers.map((s) => (
                    <li key={`${s.supplier_id}-${s.currency}`} className="vxe-row">
                      <span className="min-w-0">
                        <span className="font-semibold">{s.supplier}</span>
                        <span className="vxe-num block text-xs text-[var(--e-muted)]">
                          التكلفة {fmtMoney(s.cost, s.currency)} · دفعنا{" "}
                          {fmtMoney(s.paid, s.currency)}
                        </span>
                      </span>
                      <span className="vxe-num text-end text-xs">
                        {s.payable > 0.005 ? (
                          <span className="block">علينا {fmtMoney(s.payable, s.currency)}</span>
                        ) : null}
                        {s.our_credit > 0.005 ? (
                          <span className="block">
                            لينا عنده {fmtMoney(s.our_credit, s.currency)}
                          </span>
                        ) : null}
                        {s.planned > 0.005 ? (
                          <span className="block">
                            هيحصّل من العميل {fmtMoney(s.planned, s.currency)}
                          </span>
                        ) : null}
                        {s.status !== "ok" ? (
                          <span className="block text-[var(--e-warn)]">
                            {reasonLabel(s.status)}
                          </span>
                        ) : null}
                        {s.payable <= 0.005 &&
                        s.our_credit <= 0.005 &&
                        s.planned <= 0.005 &&
                        s.status === "ok" ? (
                          <span className="block text-[var(--e-good)]">مقفول</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--e-muted)]">مفيش مورد على الحجز.</p>
              )}
              {row.missing_cost ? (
                <p className="text-xs text-[var(--e-warn)]">
                  {row.missing_cost} خدمة من غير تكلفة.
                </p>
              ) : null}
            </section>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
