// «مكتب المدير العام» (owner 2026-11-18): everything that waits for the general manager, on one page, decided
// where it stands. Transfer requests, supplier bills above the cost, leaves and attendance are approved or
// refused inline (existing RPCs); budgets, payroll and the year close open their own pages.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { NettingHint } from "@/features/party-net/NettingHint";
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { custodiesBoardQuery } from "@/features/custody/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock,
  Ban,
  ShieldAlert,
  ArrowLeftRight,
  BookCheck,
  CalendarClock,
  CalendarOff,
  Banknote,
  Check,
  ChevronLeft,
  CreditCard,
  FileWarning,
  Lock,
  PiggyBank,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, PageHeader } from "@/components/app/ui";
import { money } from "@/lib/format";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { shortDay } from "@/features/new-booking/facts";
import { lateDays } from "@/features/hotel-bookings/LateInstallments";
import { PriceDecide, PriceFacts } from "@/features/hotel-bookings/PriceApproval";
import type { PriceApproval } from "@/features/hotel-bookings/api";
import { decideRequest, trKeys } from "@/features/transfer-requests/api";
import { BatchNote } from "@/features/transfer-requests/SupplierBatch";
import { purposeLabel } from "@/features/transfer-requests/model";
import { TransferApprovalsPage } from "@/features/transfer-requests/ApprovalsPage";
import { CancelDeskPage } from "@/features/cancellations/CancelDeskPage";
import { decideBillLine, fcKeys } from "@/features/finance-controls/api";
import { decideAttendance, decideLeave, hrKeys } from "@/features/hr/api";
import { creditApprove, verifyTransfer } from "@/features/hotel-bookings/api";
import { confirmCashbox } from "@/features/payments/api";
import { LEAVE_LABEL, type LeaveKind } from "@/features/hr/model";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { RoomNoShowCard } from "@/features/cancellations/RoomNoShowCard";
import { EarlyExitCard } from "@/features/cancellations/EarlyExitCard";
import { CancellationCard } from "@/features/cancellations/CancellationCard";
import { CheckinExCard } from "@/features/hotel-bookings/CheckinException";
import { ApprovalCenter } from "./ApprovalCenter";
import {
  DESK_TABS,
  gmInboxQuery,
  gmKeys,
  tabCount,
  type DeskTab,
  type GmInbox,
  type InboxAttendance,
  type InboxBill,
  type InboxCheck,
  type InboxCredit,
  type InboxLeave,
  type InboxTransfer,
} from "./api";

const MONTHS_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
export function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return m && y ? `${MONTHS_AR[m - 1]} ${y}` : ym;
}

type SectionKey =
  | "checkin_ex"
  | "transfers"
  | "checks"
  | "bills"
  | "money"
  | "prices"
  | "cancels"
  | "credit"
  | "late_pay"
  | "leaves"
  | "attendance";

/** Which sections a department shows, in order (only the ones this user may decide come back from the server). */
const TAB_SECTIONS: Record<Exclude<DeskTab, "">, SectionKey[]> = {
  requests: ["transfers"],
  finance: ["checks", "bills", "money"],
  bookings: ["checkin_ex", "prices", "credit", "late_pay"],
  cancels: ["cancels"],
  hr: ["leaves", "attendance"],
};

export function sectionCount(d: GmInbox, k: SectionKey): number | null {
  switch (k) {
    case "money":
      return d.budgets || d.payroll || d.year_close
        ? (d.budgets?.length ?? 0) + (d.payroll?.length ?? 0) + (d.year_close?.length ?? 0)
        : null;
    default: {
      const v = d[k];
      return v ? v.length : null;
    }
  }
}

/** The departments shown on a tab ('' = all of them) with their sections that this user may decide. */
export function deskLayout(d: GmInbox, tab: DeskTab) {
  const tabs = (
    tab ? [tab] : (["requests", "finance", "bookings", "cancels", "hr"] as const)
  ) as Exclude<DeskTab, "">[];
  return tabs
    .map((t) => ({
      tab: t,
      label: DESK_TABS.find((x) => x.tab === t)?.label ?? t,
      count: tabCount(d, t),
      sections: TAB_SECTIONS[t].filter((k) => sectionCount(d, k) !== null),
    }))
    .filter((x) => x.sections.length > 0);
}

export function GmDeskPage({ tab = "" }: { tab?: DeskTab }) {
  // «كل اللي مستنيك» is the approval center (owner 2026-11-30); the department tabs keep their cards
  if (!tab)
    return (
      <>
        <LateCustodies />
        <ApprovalCenter />
      </>
    );
  // «طلبات التحويل» has its own page in the owner's look (2026-11-30): table + details + decisions
  if (tab === "requests") return <TransferApprovalsPage />;
  // «الإلغاء» in the same look (owner 2026-11-30)
  if (tab === "cancels") return <CancelDeskPage />;
  if (tab === "finance")
    return (
      <>
        <LateCustodies />
        <ApprovalCenter scope="finance" />
      </>
    );
  if (tab === "bookings") return <ApprovalCenter scope="bookings" />;
  if (tab === "hr") return <ApprovalCenter scope="hr" />;
  return <DeskTabPage tab={tab} />;
}

/** custodies past their settle-by date wait for the GM's decision (owner 2026-12-02) */
function LateCustodies() {
  const q = useQuery(custodiesBoardQuery);
  const late = (q.data ?? []).filter((c) => c.overdue);
  if (late.length === 0) return null;
  const sum = late.reduce((s, c) => s + c.left, 0);
  return (
    <Link
      to="/custodies"
      className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-bad/30 bg-bad/8 p-3 text-sm hover:bg-bad/12"
    >
      <span>
        <b>{late.length} عهدة عدّى ميعاد تسويتها</b> — مع الموظفين {formatMoney(sum, "EGP")}. مستنية
        قرارك: تمدّ الميعاد، تخصمها من المرتب، أو تشيلها على الشركة.
      </span>
      <span className="font-semibold text-bad whitespace-nowrap">افتح العهد</span>
    </Link>
  );
}

function DeskTabPage({ tab }: { tab: DeskTab }) {
  const q = useQuery(gmInboxQuery);
  const d = q.data;
  const title = tab ? (DESK_TABS.find((x) => x.tab === tab)?.label ?? "") : "كل اللي مستنيك";
  return (
    <div className="space-y-6">
      <PageHeader
        title={`مكتب المدير العام — ${title}`}
        description="كل حاجة مستنية موافقتك، أو موافقتك أو موافقة حد تاني معاك: وافق أو ارفض من هنا على طول."
      />
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !d ? (
        <Loading label="بنجمع اللي مستنيك" />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {tabCount(d, tab) === 0
              ? "مفيش حاجة مستنياك هنا دلوقتي."
              : `${tabCount(d, tab)} حاجة مستنية قرار`}
          </p>
          {deskLayout(d, tab).map((dept) => (
            <div key={dept.tab} className="space-y-6">
              {!tab && (
                <div className="flex items-center gap-3 border-b pb-2">
                  <h2 className="font-display text-xl font-semibold">{dept.label}</h2>
                  <span className="rounded-full bg-gold/20 px-2 text-xs font-medium tabular-nums">
                    {dept.count}
                  </span>
                  <Link
                    to="/gm-desk"
                    search={{ tab: dept.tab } as never}
                    className="ms-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                  >
                    افتح {dept.label}
                    <ChevronLeft className="size-4 ltr:rotate-180" />
                  </Link>
                </div>
              )}
              {dept.sections.map((k) => (
                <DeskSection key={k} k={k} d={d} />
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function DeskSection({ k, d }: { k: SectionKey; d: GmInbox }) {
  const count = sectionCount(d, k) ?? 0;
  switch (k) {
    case "transfers":
      return (
        <Section
          id={k}
          icon={ArrowLeftRight}
          title="طلبات تحويل مستنية موافقتك"
          link={{ to: "/transfer-requests", search: { tab: "approval" }, label: "كل الطلبات" }}
          empty="مفيش طلبات تحويل مستنية."
          count={count}
        >
          {d.transfers?.map((t) => (
            <TransferCard key={t.id} t={t} />
          ))}
        </Section>
      );
    case "checks":
      return (
        <Section
          id={k}
          icon={Banknote}
          title="فلوس متسجلة إنها وصلت — اتأكد إنها وصلت فعلًا"
          link={{ to: "/transfer-checks", label: "تأكيد التحويلات" }}
          empty="مفيش تحويلات ولا تحصيلات مستنية تأكيد."
          count={count}
        >
          {groupChecks(d.checks ?? []).map((g) =>
            g.length === 1 ? (
              <CheckCard key={g[0]!.doc} c={g[0]!} />
            ) : (
              <CheckGroupCard key={g[0]!.doc} rows={g} />
            ),
          )}
        </Section>
      );
    case "bills":
      return (
        <Section
          id={k}
          icon={FileWarning}
          title="فواتير موردين مستنية قرار"
          link={{ to: "/supplier-bills", search: { tab: "open" }, label: "فواتير الموردين" }}
          empty="مفيش فواتير موردين مستنية."
          count={count}
        >
          {d.bills?.map((b) => (
            <BillCard key={b.id} b={b} />
          ))}
        </Section>
      );
    case "money":
      return (
        <Section
          id={k}
          icon={BookCheck}
          title="اعتمادات الموازنة والمرتبات وقفل السنة"
          empty="مفيش موازنة ولا مرتبات ولا قفل سنة مستنيين اعتمادك."
          count={count}
        >
          {d.budgets?.map((b) => (
            <GoCard
              key={`b${b.year}`}
              icon={PiggyBank}
              title={`موازنة سنة ${b.year} مستنية اعتمادك`}
              text={`آخر تعديل ${dateTimeAr(b.at)}${b.notes ? ` — ${b.notes}` : ""}`}
              to="/budgets"
              search={{ year: b.year }}
              action="راجعها واعتمدها"
            />
          ))}
          {d.payroll?.map((p) => (
            <GoCard
              key={`p${p.month}`}
              icon={Wallet}
              title={`مرتبات ${monthName(p.month)} لسه مااتعتمدتش`}
              text="المرتبات والعمولات والسلف — بعد الاعتماد الحسابات تقدر تصرف."
              to="/payroll"
              search={{ tab: "month", month: p.month }}
              action="راجع المرتبات"
            />
          ))}
          {d.year_close?.map((y) => (
            <GoCard
              key={`y${y.year}`}
              icon={Lock}
              title={`سنة ${y.year} المالية لسه ماتقفلتش`}
              text="قفل السنة بيرحّل الأرباح ويقفل القيود على اللي فات."
              to="/year-close"
              search={{ year: y.year }}
              action="افتح قفل السنة"
            />
          ))}
        </Section>
      );
    case "credit":
      return (
        <Section
          id={k}
          icon={CreditCard}
          title="حجوزات عملاء كريديت عدّت الحد"
          link={{ to: "/customer-accounts", label: "أرصدة العملاء" }}
          empty="مفيش حجوزات واقفة على الحد الائتماني."
          count={count}
        >
          {d.credit?.map((c) => (
            <CreditCard_ key={c.reservation_id} c={c} />
          ))}
        </Section>
      );
    case "checkin_ex":
      return (
        <Section
          id={k}
          icon={ShieldAlert}
          title="استثناء تسكين — العميل لسه مادفعش"
          link={{ to: "/manifest", label: "كشف الوصول" }}
          empty="مفيش طلبات استثناء تسكين."
          count={count}
        >
          {d.checkin_ex?.map((x) => (
            <CheckinExCard key={x.id} x={x} />
          ))}
        </Section>
      );
    case "prices":
      return (
        <Section
          id={k}
          icon={ShieldAlert}
          title="بيع بأقل من الحد الأدنى أو التكلفة"
          link={{ to: "/booking-stages", label: "مستني موافقة المدير" }}
          empty="مفيش حجوزات مستنية موافقتك على السعر."
          count={count}
        >
          {d.prices?.map((p) => (
            <PriceCard key={p.id} p={p} />
          ))}
        </Section>
      );
    case "cancels":
      return (
        <Section
          id={k}
          icon={Ban}
          title="حجوزات اتلغت — فلوسها مستنية قرار"
          link={{ to: "/cancellations", label: "صفحة الإلغاء" }}
          empty="مفيش إلغاءات مستنية قرار."
          count={count}
        >
          <div className="lg:col-span-2">
            <WhoCan also="الحسابات" />
          </div>
          {d.rooms?.map((c) => (
            <RoomNoShowCard key={c.id} c={c} />
          ))}
          {d.early_exits?.map((c) => (
            <EarlyExitCard key={c.id} c={c} />
          ))}
          {d.cancels?.map((c) => (
            <CancellationCard key={c.reservation_id} c={c} />
          ))}
        </Section>
      );
    case "late_pay":
      return (
        <Section
          id={k}
          icon={AlarmClock}
          title="دفعات عملاء فات ميعادها"
          link={{ to: "/collections", label: "تحصيل الحجوزات" }}
          empty="مفيش دفعات عملاء متأخرة."
          count={count}
        >
          {d.late_pay?.map((r) => (
            <GoCard
              key={r.reservation_id}
              icon={AlarmClock}
              title={`${r.customer ?? "عميل"} — ${formatMoney(Number(r.late_amount), r.currency)} فات ميعادها`}
              text={`${r.ref} · ${r.late_count === 1 ? "دفعة" : `${r.late_count} دفعات`} ميعادها ${shortDay(r.first_date)} (${lateDays(Number(r.days))}) · تنبيه بس، الحجز ماشي`}
              to="/booking-stages"
              search={{ open: r.reservation_id }}
              action="افتح الحجز"
            />
          ))}
        </Section>
      );
    case "leaves":
      return (
        <Section
          id={k}
          icon={CalendarOff}
          title="طلبات إجازة"
          link={{ to: "/hr", label: "الحضور والإجازات" }}
          empty="مفيش طلبات إجازة."
          count={count}
        >
          {d.leaves?.map((l) => (
            <LeaveCard key={l.id} l={l} />
          ))}
        </Section>
      );
    case "attendance":
      return (
        <Section
          id={k}
          icon={CalendarClock}
          title="حضور وانصراف من بره المكان أو بعذر"
          link={{ to: "/hr", label: "الحضور والإجازات" }}
          empty="مفيش تسجيلات مستنية."
          count={count}
        >
          {d.attendance?.map((a) => (
            <AttendanceCard key={a.id} a={a} />
          ))}
        </Section>
      );
  }
}

/** Who may decide this item: only you, or you and someone else. */
function WhoCan({ also }: { also?: string | null }) {
  return (
    <span
      className={
        also
          ? "inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[0.7rem] font-medium text-primary"
          : "inline-flex rounded-full bg-gold/20 px-2 py-0.5 text-[0.7rem] font-medium"
      }
    >
      {also ? `إنت أو ${also}` : "موافقتك إنت بس"}
    </span>
  );
}

function Section({
  id,
  icon: Icon,
  title,
  link,
  empty,
  count,
  children,
}: {
  id: SectionKey;
  icon: typeof Check;
  title: string;
  link?: { to: string; search?: Record<string, unknown>; label: string };
  empty: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section id={`gm-${id}`} className="scroll-mt-20 space-y-3">
      <header className="flex flex-wrap items-center gap-2">
        <Icon className="size-5 text-gold" />
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        {count > 0 && (
          <span className="rounded-full bg-gold/20 px-2 text-xs font-medium tabular-nums">
            {count}
          </span>
        )}
        {link && (
          <Link
            to={link.to as never}
            search={link.search as never}
            className="ms-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            {link.label}
            <ChevronLeft className="size-4 ltr:rotate-180" />
          </Link>
        )}
      </header>
      {count === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-5 text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">{children}</div>
      )}
    </section>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <article className="vx-card space-y-3 rounded-2xl border p-4">{children}</article>;
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== "");
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Note + approve / refuse, calling `decide`. `noteFor` says which answer needs a note
 * ('no' = only refusing, 'both' = always).
 */
function Decide({
  yes,
  no,
  noteFor,
  decide,
  extraKeys,
}: {
  yes: string;
  /** leave out when the only answer is yes (e.g. credit approval) */
  no?: string;
  noteFor: "no" | "both" | "none";
  decide: (approve: boolean, note: string) => Promise<unknown>;
  extraKeys: readonly (readonly unknown[])[];
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "yes" | "no">("");
  const [error, setError] = useState("");
  const go = async (approve: boolean) => {
    const needs = noteFor === "both" || (noteFor === "no" && !approve);
    if (needs && note.trim().length < 2) {
      setError(approve ? "اكتب السبب الأول." : "اكتب سبب الرفض الأول.");
      return;
    }
    setBusy(approve ? "yes" : "no");
    setError("");
    try {
      await decide(approve, note.trim());
      toast.success(approve ? "اتوافق عليه" : "اترفض");
      await Promise.all([
        qc.invalidateQueries({ queryKey: gmKeys.inbox }),
        ...extraKeys.map((k) => qc.invalidateQueries({ queryKey: k })),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="space-y-2 border-t pt-3">
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={
          noteFor === "both"
            ? "السبب (لازم)"
            : noteFor === "none"
              ? "ملاحظة (اختياري)"
              : "ملاحظة (لازم لو هترفض)"
        }
        aria-label="ملاحظة على القرار"
        maxLength={300}
      />
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void go(true)} disabled={!!busy}>
          <Check className="size-4" />
          {busy === "yes" ? "لحظة…" : yes}
        </Button>
        {no && (
          <Button
            size="sm"
            variant="outline"
            className="text-bad hover:bg-bad/10 hover:text-bad"
            onClick={() => void go(false)}
            disabled={!!busy}
          >
            <X className="size-4" />
            {busy === "no" ? "لحظة…" : no}
          </Button>
        )}
      </div>
    </div>
  );
}

function BookingRef({ id, refNo }: { id: string | null; refNo: string | null }) {
  if (!refNo) return null;
  if (!id) return <span dir="ltr">{refNo}</span>;
  return (
    <Link
      to="/booking-stages"
      search={{ open: id } as never}
      className="text-primary hover:underline"
      dir="ltr"
    >
      {refNo}
    </Link>
  );
}

export function TransferCard({ t }: { t: InboxTransfer }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{t.ref}</span> · {purposeLabel(t.purpose)}
          </p>
          <p className="font-display text-xl font-semibold tabular-nums">
            {money(t.amount, t.currency)}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          {t.by ?? "—"} · {dateTimeAr(t.at)}
        </p>
      </div>
      <Facts
        items={[
          ["لمين", [t.payee, t.bank].filter(Boolean).join(" — ") || t.party],
          ["المورد / العميل", t.party],
          ["الحجز", <BookingRef key="b" id={t.reservation_id} refNo={t.booking} />],
          ["من", t.source],
        ]}
      />
      {t.purpose.startsWith("supplier_") && (
        <NettingHint party={t.party_id} currency={t.currency} amount={Number(t.amount)} />
      )}
      {t.purpose === "supplier_deposit" && <BatchNote id={t.id} currency={t.currency} canReject />}
      {t.description && (
        <p className="whitespace-pre-line rounded-lg bg-muted/50 p-2 text-sm leading-relaxed">
          {t.description}
        </p>
      )}
      <Decide
        yes="وافق على التحويل"
        no="ارفض"
        noteFor="no"
        decide={(ok, note) => decideRequest(t.id, ok, null, note)}
        extraKeys={[trKeys.all]}
      />
    </Card>
  );
}

export function BillCard({ b }: { b: InboxBill }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            فاتورة <span dir="ltr">{b.invoice_no || b.bill}</span> ·{" "}
            <SupplierLink id={b.supplier_id}>{b.supplier ?? "—"}</SupplierLink>
          </p>
          {b.gm_only ? (
            <p className="font-display text-xl font-semibold text-bad tabular-nums">
              زيادة {money(b.over, b.currency)}
            </p>
          ) : (
            <p className="font-display text-xl font-semibold tabular-nums">
              {money(b.billed, b.currency)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <WhoCan also={b.gm_only ? null : "الحسابات"} />
          {b.status === "disputed" && (
            <span className="rounded-full bg-warn/15 px-2 py-0.5 text-xs">معترض عليها</span>
          )}
        </div>
      </div>
      <Facts
        items={[
          ["المورد كاتب", money(b.billed, b.currency)],
          ["المتسجل عندنا", b.cost == null ? "—" : money(b.cost, b.currency)],
          ["الحجز", <BookingRef key="b" id={b.reservation_id} refNo={b.booking} />],
          ["ملاحظة سابقة", b.note],
        ]}
      />
      <p className="text-xs text-muted-foreground">
        {b.gm_only
          ? "لو قبلت، تكلفة الحجز تبقى زي الفاتورة والمستحق للمورد يزيد."
          : "لو قبلت، تكلفة الحجز تتظبط على الفاتورة."}
      </p>
      <Decide
        yes={b.gm_only ? "اقبل الزيادة" : "اقبل الفاتورة"}
        no="اعترض"
        noteFor="both"
        decide={(ok, note) => decideBillLine(b.id, ok ? "accept" : "dispute", note)}
        extraKeys={[fcKeys.all]}
      />
    </Card>
  );
}

export function LeaveCard({ l }: { l: InboxLeave }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{l.who}</p>
        <div className="space-y-1 text-end">
          <WhoCan also={l.manager ? `مديره المباشر (${l.manager})` : null} />
          <p className="text-xs text-muted-foreground">اتطلبت {dateTimeAr(l.at)}</p>
        </div>
      </div>
      <Facts
        items={[
          ["النوع", LEAVE_LABEL[l.kind as LeaveKind] ?? l.kind],
          ["من", dateAr(l.from)],
          ["لحد", dateAr(l.to)],
          ["الأيام", String(l.days)],
          ["السبب", l.reason],
        ]}
      />
      <Decide
        yes="وافق على الإجازة"
        no="ارفض"
        noteFor="no"
        decide={(ok, note) => decideLeave(l.id, ok, note)}
        extraKeys={[hrKeys.all]}
      />
    </Card>
  );
}

export function AttendanceCard({ a }: { a: InboxAttendance }) {
  const part = (at: string | null, reason: string | null, dist: number | null) =>
    at
      ? `${new Date(at).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}${
          dist != null ? ` · ${Math.round(Number(dist))} متر من المكان` : ""
        }${reason ? ` — ${reason}` : ""}`
      : null;
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{a.who}</p>
        <div className="space-y-1 text-end">
          <WhoCan also={a.manager ? `مديره المباشر (${a.manager})` : null} />
          <p className="text-xs text-muted-foreground">{dateAr(a.day)}</p>
        </div>
      </div>
      <Facts
        items={[
          ["الحضور", part(a.in_at, a.in_reason, a.in_distance)],
          ["الانصراف", part(a.out_at, a.out_reason, a.out_distance)],
        ]}
      />
      <Decide
        yes="اعتمد التسجيل"
        no="ارفض"
        noteFor="no"
        decide={(ok, note) => decideAttendance(a.id, ok, note)}
        extraKeys={[hrKeys.all]}
      />
    </Card>
  );
}

/** One bank transfer that paid several bookings is saved as a receipt per booking (same transfer number): shown as ONE. */
function groupChecks(rows: readonly InboxCheck[]): InboxCheck[][] {
  const out: InboxCheck[][] = [];
  const at = new Map<string, InboxCheck[]>();
  for (const c of rows) {
    const ref = (c.transfer_ref ?? "").trim();
    if (c.kind !== "transfer" || !ref) {
      out.push([c]);
      continue;
    }
    const key = [ref, c.account ?? "", c.doc_date, c.customer ?? "", c.currency].join("|");
    const g = at.get(key);
    if (g) g.push(c);
    else {
      const n = [c];
      at.set(key, n);
      out.push(n);
    }
  }
  return out;
}

export function CheckGroupCard({ rows }: { rows: readonly InboxCheck[] }) {
  const c = rows[0]!;
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            {c.method ?? "تحويل"} · تحويل واحد موزّع على {rows.length} حجوزات
          </p>
          <p className="font-display text-xl font-semibold tabular-nums">
            {money(total, c.currency)}
          </p>
        </div>
        <div className="space-y-1 text-end">
          <WhoCan also={checkWho(c)} />
          <p className="text-xs text-muted-foreground">
            {c.by ?? "—"} · {dateTimeAr(c.at)}
          </p>
        </div>
      </div>
      <Facts
        items={[
          [
            "من العميل",
            c.customer && <CustomerLink reservation={c.reservation_id} name={c.customer} />,
          ],
          ["على حساب", c.account],
          ["رقم التحويل", <span dir="ltr">{c.transfer_ref}</span>],
          ["بتاريخ", dateAr(c.doc_date)],
          [
            "الحجوزات",
            <span key="b" className="flex flex-col gap-0.5">
              {rows.map((r) => (
                <span key={r.doc} className="flex flex-wrap items-center gap-x-2">
                  <BookingRef id={r.reservation_id} refNo={r.booking} />
                  <span className="text-muted-foreground tabular-nums">
                    {money(r.amount, r.currency)}
                  </span>
                </span>
              ))}
            </span>,
          ],
        ]}
      />
      <p className="text-xs text-muted-foreground">
        لو قلت «موصلتش» الإيصالات كلها بتتلغي والفلوس بترجع على العميل تاني.
      </p>
      <Decide
        yes="الفلوس وصلت"
        no="موصلتش"
        noteFor="no"
        decide={async (ok, note) => {
          for (const r of rows) await verifyTransfer(r.doc, ok, note);
        }}
        extraKeys={[["hb"]]}
      />
    </Card>
  );
}

/** who else may confirm a money check: the account's responsible employee when it has one (finance can't there,
 *  owner 2026-12-02), otherwise finance */
export function checkWho(c: Pick<InboxCheck, "custodian">): string {
  return c.custodian ? `مسؤول الحساب (${c.custodian})` : "الحسابات";
}

export function CheckCard({ c }: { c: InboxCheck }) {
  const cashbox = c.kind === "cashbox";
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{c.ref}</span> · {cashbox ? "تحصيل في خزنة" : (c.method ?? "تحويل")}
          </p>
          <p className="font-display text-xl font-semibold tabular-nums">
            {money(c.amount, c.currency)}
          </p>
        </div>
        <div className="space-y-1 text-end">
          <WhoCan also={checkWho(c)} />
          <p className="text-xs text-muted-foreground">
            {c.by ?? "—"} · {dateTimeAr(c.at)}
          </p>
        </div>
      </div>
      <Facts
        items={[
          [
            "من العميل",
            c.customer && <CustomerLink reservation={c.reservation_id} name={c.customer} />,
          ],
          ["على حساب", c.account],
          ["رقم التحويل", c.transfer_ref ? <span dir="ltr">{c.transfer_ref}</span> : null],
          ["بتاريخ", dateAr(c.doc_date)],
          ["الحجز", <BookingRef key="b" id={c.reservation_id} refNo={c.booking} />],
        ]}
      />
      <p className="text-xs text-muted-foreground">
        لو قلت «موصلتش» الإيصال بيتلغي والفلوس بترجع على العميل تاني.
      </p>
      <Decide
        yes="الفلوس وصلت"
        no="موصلتش"
        noteFor="no"
        decide={(ok, note) =>
          cashbox ? confirmCashbox(c.doc, ok, note) : verifyTransfer(c.doc, ok, note)
        }
        extraKeys={[["hb"]]}
      />
    </Card>
  );
}

export function PriceCard({ p }: { p: PriceApproval }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            <BookingRef id={p.reservation_id} refNo={p.ref} /> · {p.title ?? "—"}
            {p.start ? ` · ${dateAr(p.start)}` : ""}
          </p>
          <p className="font-semibold">
            {p.customer ? <CustomerLink reservation={p.reservation_id} name={p.customer} /> : "—"}
            {p.kind === "amend" && (
              <span className="ms-2 rounded-full bg-warn/15 px-2 py-0.5 text-xs font-normal text-warn">
                تعديل على حجز
              </span>
            )}
          </p>
        </div>
        <div className="space-y-1 text-end">
          <WhoCan />
          <p className="text-xs text-muted-foreground">
            {p.by ?? "—"} · {dateTimeAr(p.at)}
          </p>
        </div>
      </div>
      {p.issues && <p className="text-xs text-warn">{p.issues}</p>}
      <PriceFacts p={p} />
      <p className="text-sm">
        <span className="text-muted-foreground">سبب الموظف: </span>
        {p.reason}
      </p>
      <p className="text-xs text-muted-foreground">
        {p.kind === "amend"
          ? "الحجز لسه على سعره القديم: لو وافقت التعديل بيتنفذ (والحساب يتغير)؛ لو رفضت بيفضل زي ما هو والموظف بيوصله إشعار."
          : "لو وافقت الحجز بيتبعت للفندق / المورد على طول؛ لو رفضت بيرجع للموظف يعدّل السعر."}
      </p>
      <PriceDecide p={p} />
    </Card>
  );
}

export function CreditCard_({ c }: { c: InboxCredit }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            <BookingRef id={c.reservation_id} refNo={c.ref} /> · {c.title ?? "—"}
          </p>
          <p className="font-semibold">
            <CustomerLink reservation={c.reservation_id} name={c.customer} />
          </p>
        </div>
        <div className="space-y-1 text-end">
          <WhoCan also="الحسابات" />
          <p className="text-xs text-muted-foreground">
            {c.by ?? "—"} · {dateTimeAr(c.at)}
          </p>
        </div>
      </div>
      <Facts
        items={[
          ["قيمة الحجز", money(c.due, c.currency)],
          ["اتدفع", money(c.paid, c.currency)],
          ["البداية", dateAr(c.start)],
          ["السبب", c.why],
        ]}
      />
      <p className="text-xs text-muted-foreground">
        لو وافقت، الحجز بيتبعت للفندق / المورد على طول.
      </p>
      <Decide
        yes="وافق وابعته"
        noteFor="none"
        decide={(_ok, note) => creditApprove(c.reservation_id, note)}
        extraKeys={[["hb"]]}
      />
    </Card>
  );
}

export function GoCard({
  icon: Icon,
  title,
  text,
  to,
  search,
  action,
}: {
  icon: typeof Check;
  title: string;
  text: string;
  to: string;
  search: Record<string, unknown>;
  action: string;
}) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-gold" />
        <div className="min-w-0 space-y-1">
          <p className="font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">{text}</p>
        </div>
      </div>
      <Button asChild size="sm" variant="outline">
        <Link to={to as never} search={search as never}>
          {action}
          <ChevronLeft className="size-4 ltr:rotate-180" />
        </Link>
      </Button>
    </Card>
  );
}
