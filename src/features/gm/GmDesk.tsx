// «مكتب المدير العام» (owner 2026-11-18): everything that waits for the general manager, on one page, decided
// where it stands. Transfer requests, supplier bills above the cost, leaves and attendance are approved or
// refused inline (existing RPCs); budgets, payroll and the year close open their own pages.
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BookCheck,
  CalendarClock,
  CalendarOff,
  Check,
  ChevronLeft,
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
import { dateAr, dateTimeAr } from "@/features/operations/model";
import { decideRequest, trKeys } from "@/features/transfer-requests/api";
import { purposeLabel } from "@/features/transfer-requests/model";
import { decideBillLine, fcKeys } from "@/features/finance-controls/api";
import { decideAttendance, decideLeave, hrKeys } from "@/features/hr/api";
import { LEAVE_LABEL, type LeaveKind } from "@/features/hr/model";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import {
  gmInboxQuery,
  gmKeys,
  inboxCount,
  type GmInbox,
  type InboxAttendance,
  type InboxBill,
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

type SectionKey = "transfers" | "bills" | "leaves" | "attendance" | "money";

/** The parts of the page in order, with how many items each holds (only the parts this user may decide). */
export function inboxSections(d: GmInbox): { key: SectionKey; label: string; count: number }[] {
  const out: { key: SectionKey; label: string; count: number }[] = [];
  if (d.transfers) out.push({ key: "transfers", label: "طلبات تحويل", count: d.transfers.length });
  if (d.bills)
    out.push({ key: "bills", label: "فواتير موردين أعلى من التكلفة", count: d.bills.length });
  if (d.leaves) out.push({ key: "leaves", label: "إجازات", count: d.leaves.length });
  if (d.attendance)
    out.push({ key: "attendance", label: "حضور وانصراف", count: d.attendance.length });
  const money = (d.budgets?.length ?? 0) + (d.payroll?.length ?? 0) + (d.year_close?.length ?? 0);
  if (d.budgets || d.payroll || d.year_close)
    out.push({ key: "money", label: "اعتمادات الحسابات", count: money });
  return out;
}

export function GmDeskPage() {
  const q = useQuery(gmInboxQuery);
  const d = q.data;
  const total = inboxCount(d);
  return (
    <div className="space-y-6">
      <PageHeader
        title="مكتب المدير العام"
        description="كل حاجة مستنية موافقتك في مكان واحد: وافق أو ارفض من هنا على طول."
      />
      {q.error ? (
        <ErrorBox error={q.error} />
      ) : !d ? (
        <Loading label="بنجمع اللي مستنيك" />
      ) : (
        <>
          <nav className="flex flex-wrap items-center gap-2" aria-label="أقسام المكتب">
            <span className="me-2 text-sm text-muted-foreground">
              {total === 0 ? "مفيش حاجة مستنياك دلوقتي." : `${total} حاجة مستنية قرارك`}
            </span>
            {inboxSections(d).map((s) => (
              <a
                key={s.key}
                href={`#gm-${s.key}`}
                className={
                  s.count > 0
                    ? "inline-flex items-center gap-1.5 rounded-full bg-gold/15 px-3 py-1 text-xs font-medium text-foreground ring-1 ring-gold/30 hover:bg-gold/25"
                    : "inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground"
                }
              >
                {s.label}
                <span className="tabular-nums">{s.count}</span>
              </a>
            ))}
          </nav>

          {d.transfers && (
            <Section
              id="transfers"
              icon={ArrowLeftRight}
              title="طلبات تحويل مستنية موافقتك"
              link={{ to: "/transfer-requests", search: { tab: "approval" }, label: "كل الطلبات" }}
              empty="مفيش طلبات تحويل مستنية."
              count={d.transfers.length}
            >
              {d.transfers.map((t) => (
                <TransferCard key={t.id} t={t} />
              ))}
            </Section>
          )}

          {d.bills && (
            <Section
              id="bills"
              icon={FileWarning}
              title="فواتير موردين أعلى من التكلفة المتسجلة"
              link={{ to: "/supplier-bills", search: { tab: "open" }, label: "فواتير الموردين" }}
              empty="مفيش فواتير أعلى من التكلفة."
              count={d.bills.length}
            >
              {d.bills.map((b) => (
                <BillCard key={b.id} b={b} />
              ))}
            </Section>
          )}

          {d.leaves && (
            <Section
              id="leaves"
              icon={CalendarOff}
              title="طلبات إجازة"
              link={{ to: "/hr", label: "الحضور والإجازات" }}
              empty="مفيش طلبات إجازة."
              count={d.leaves.length}
            >
              {d.leaves.map((l) => (
                <LeaveCard key={l.id} l={l} />
              ))}
            </Section>
          )}

          {d.attendance && (
            <Section
              id="attendance"
              icon={CalendarClock}
              title="حضور وانصراف من بره المكان أو بعذر"
              link={{ to: "/hr", label: "الحضور والإجازات" }}
              empty="مفيش تسجيلات مستنية."
              count={d.attendance.length}
            >
              {d.attendance.map((a) => (
                <AttendanceCard key={a.id} a={a} />
              ))}
            </Section>
          )}

          {(d.budgets || d.payroll || d.year_close) && (
            <Section
              id="money"
              icon={BookCheck}
              title="اعتمادات الحسابات"
              empty="مفيش موازنة ولا مرتبات ولا قفل سنة مستنيين اعتمادك."
              count={
                (d.budgets?.length ?? 0) + (d.payroll?.length ?? 0) + (d.year_close?.length ?? 0)
              }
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
          )}
        </>
      )}
    </div>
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
  no: string;
  noteFor: "no" | "both";
  decide: (approve: boolean, note: string) => Promise<unknown>;
  extraKeys: readonly (readonly unknown[])[];
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"" | "yes" | "no">("");
  const [error, setError] = useState("");
  const go = async (approve: boolean) => {
    const needs = noteFor === "both" || !approve;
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
        placeholder={noteFor === "both" ? "السبب (لازم)" : "ملاحظة (لازم لو هترفض)"}
        aria-label="ملاحظة على القرار"
        maxLength={300}
      />
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void go(true)} disabled={!!busy}>
          <Check className="size-4" />
          {busy === "yes" ? "لحظة…" : yes}
        </Button>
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

function TransferCard({ t }: { t: InboxTransfer }) {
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

function BillCard({ b }: { b: InboxBill }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            فاتورة <span dir="ltr">{b.invoice_no || b.bill}</span> ·{" "}
            <SupplierLink id={b.supplier_id}>{b.supplier ?? "—"}</SupplierLink>
          </p>
          <p className="font-display text-xl font-semibold text-bad tabular-nums">
            زيادة {money(b.over, b.currency)}
          </p>
        </div>
        {b.status === "disputed" && (
          <span className="rounded-full bg-warn/15 px-2 py-0.5 text-xs">معترض عليها</span>
        )}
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
        لو قبلت، تكلفة الحجز تبقى زي الفاتورة والمستحق للمورد يزيد.
      </p>
      <Decide
        yes="اقبل الزيادة"
        no="اعترض"
        noteFor="both"
        decide={(ok, note) => decideBillLine(b.id, ok ? "accept" : "dispute", note)}
        extraKeys={[fcKeys.all]}
      />
    </Card>
  );
}

function LeaveCard({ l }: { l: InboxLeave }) {
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{l.who}</p>
        <p className="text-xs text-muted-foreground">اتطلبت {dateTimeAr(l.at)}</p>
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

function AttendanceCard({ a }: { a: InboxAttendance }) {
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
        <p className="text-xs text-muted-foreground">{dateAr(a.day)}</p>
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

function GoCard({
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
