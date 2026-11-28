import { CustomerLink } from "@/features/customers/CustomerLink";
import { DecorArt, EmptyArt, SectionBanner } from "@/features/customers/ProfileArt";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { dateAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { Amount } from "@/features/ledger/components";
import { fmt } from "@/features/ledger/model";
import { monthLabel } from "@/features/kpis/model";
import { TabBar } from "@/features/finance-controls/components";
import { mineQuery } from "@/features/payroll/api";
import {
  STATE_LABEL,
  commissionState,
  kindLabel,
  mySummary,
  type CommissionState,
} from "@/features/payroll/model";

// «عمولاتي»: every employee sees their own bookings on the way to a commission and their payslips.
export const Route = createFileRoute("/_authenticated/my-commissions")({
  head: () => ({
    meta: [
      { title: "عمولاتي — Valley X" },
      { name: "description", content: "عمولتك من كل حجز وقسائم مرتبك." },
    ],
  }),
  component: MyCommissionsPage,
});

const TONE: Record<CommissionState, string> = {
  paid: "bg-good/10 text-good",
  due: "bg-lime/30 text-foreground",
  waiting_payment: "bg-amber-500/15 text-amber-800",
  waiting_service: "bg-sky-500/12 text-sky-800",
  missing_cost: "bg-amber-500/15 text-amber-800",
  cancelled: "bg-muted text-muted-foreground",
  no_profit: "bg-muted text-muted-foreground",
};

type Tab = "bookings" | "slips";

function MyCommissionsPage() {
  const q = useQuery(mineQuery);
  const [tab, setTab] = useState<Tab>("bookings");
  const today = todayCairo();
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading label="جارٍ التحميل" />;
  const { pay, bookings, payslips } = q.data;
  const s = mySummary(bookings, today);
  const kinds = Object.entries(pay?.commission_by_kind ?? {});

  return (
    <>
      <SectionBanner name="money-topographic" />
      <PageHeader
        title="عمولاتي"
        description={
          pay && (pay.commission_pct > 0 || kinds.length)
            ? `عمولتك ${pay.commission_pct}% من ربح كل حجز${kinds.length ? ` (${kinds.map(([k, v]) => `${kindLabel(k)} ${v}%`).join("، ")})` : ""}. بتستحق لما الحجز يتحصّل بالكامل والخدمة تخلص، وبتنزل في مرتب الشهر ده.`
            : "مفيش نسبة عمولة متسجلة ليك لسه — اسأل المدير العام."
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="اتصرفت لحد دلوقتي" value={s.paid} tone="good" />
        <Stat label="هتنزل في المرتب الجاي" value={s.due} strong />
        <Stat label={`مستنية (${s.waitingCount} حجز)`} value={s.waiting} hint="لو اتحصّلت وخلصت" />
      </div>
      <div className="mb-3">
        <TabBar
          tabs={{ bookings: "حجوزاتي", slips: "قسائم المرتب" }}
          value={tab}
          onChange={setTab}
          counts={{ slips: payslips.length }}
        />
      </div>
      {tab === "bookings" ? (
        bookings.length === 0 ? (
          <Empty>مفيش حجوزات باسمك لسه.</Empty>
        ) : (
          <div className="vx-card overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">الحجز</th>
                  <th className="px-3 py-2 text-start font-medium">الخدمة تخلص</th>
                  <th className="px-3 py-2 text-end font-medium">الربح</th>
                  <th className="px-3 py-2 text-end font-medium">اتحصّل</th>
                  <th className="px-3 py-2 text-end font-medium">عمولتك</th>
                  <th className="px-3 py-2 text-start font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => {
                  const st = commissionState(b, today);
                  const pct = b.sell > 0 ? Math.min(100, Math.round((b.paid / b.sell) * 100)) : 0;
                  return (
                    <tr key={`${b.reservation_id}-${b.currency}`} className="border-t">
                      <td className="px-3 py-2">
                        <Link
                          to="/booking-stages"
                          search={{ open: b.reservation_id } as never}
                          className="font-medium hover:underline"
                          dir="ltr"
                        >
                          {b.ref}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          <CustomerLink reservation={b.reservation_id} name={b.customer} /> ·{" "}
                          {kindLabel(b.kind)}
                        </span>
                      </td>
                      <td className="px-3 py-2">{b.end_date ? dateAr(b.end_date) : "—"}</td>
                      <td className="px-3 py-2 text-end tabular-nums" dir="ltr">
                        {b.missing_cost ? "—" : `${fmt(b.profit)} ${b.currency}`}
                      </td>
                      <td className="px-3 py-2 text-end">
                        <span className="tabular-nums">{pct}%</span>
                        <span className="mt-1 block h-1 w-16 overflow-hidden rounded bg-muted ms-auto">
                          <span className="block h-full bg-primary" style={{ width: `${pct}%` }} />
                        </span>
                      </td>
                      <td className="px-3 py-2 text-end font-semibold">
                        <Amount v={st === "paid" ? b.commissioned : b.expected} zero="—" />
                        <span className="block text-xs font-normal text-muted-foreground">
                          {b.rate_pct}%
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn("rounded-full px-2 py-0.5 text-xs", TONE[st])}>
                          {STATE_LABEL[st]}
                          {st === "paid" && b.paid_in ? ` — ${monthLabel(b.paid_in)}` : ""}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : payslips.length === 0 ? (
        <Empty>لسه مفيش مرتبات اتعتمدت.</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {payslips.map((p) => (
            <div key={p.month} className="vx-card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-semibold">{monthLabel(p.month)}</h3>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs",
                    p.paid ? "bg-good/10 text-good" : "bg-amber-500/15 text-amber-800",
                  )}
                >
                  {p.paid ? "اتصرف" : "لسه ماتصرفش"}
                </span>
              </div>
              <dl className="space-y-1 text-sm">
                <Row k="المرتب" v={p.base_salary} />
                <Row k="بدلات ومكافآت" v={p.allowance + p.bonus} />
                <Row k="العمولة" v={p.commission} />
                <Row k="خصومات" v={-p.deduction} />
                <Row k="قسط سلفة" v={-p.advance_recovery} />
                <div className="flex justify-between border-t pt-1.5 text-base font-semibold">
                  <dt>الصافي</dt>
                  <dd>
                    <Amount v={p.net} />
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Row({ k, v }: { k: string; v: number }) {
  if (!v) return null;
  return (
    <div className="flex justify-between">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={cn(v < 0 && "text-bad")}>
        <Amount v={v} />
      </dd>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  strong,
  hint,
}: {
  label: string;
  value: number;
  tone?: "good";
  strong?: boolean;
  hint?: string;
}) {
  return (
    <div
      className={cn(
        "vx-card relative overflow-hidden p-4",
        strong && "border-primary/40 bg-lime/15",
      )}
    >
      <DecorArt
        name={strong ? "money-globe" : tone === "good" ? "money-topographic" : "overview-teal-wave"}
        className="inset-y-0 start-0 h-full w-24 opacity-20 [mask-image:linear-gradient(to_right,black,transparent)] rtl:[mask-image:linear-gradient(to_left,black,transparent)]"
      />
      <div className="relative text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "relative mt-1 text-2xl font-semibold tabular-nums",
          tone === "good" && "text-good",
        )}
        dir="ltr"
      >
        {fmt(value)}
      </div>
      <div className="relative text-xs text-muted-foreground">جنيه{hint ? ` · ${hint}` : ""}</div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="vx-card px-4 py-10 text-center text-sm text-muted-foreground">
      <EmptyArt name="data-passport" />
      {children}
    </div>
  );
}
