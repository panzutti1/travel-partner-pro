// «الإلغاء» in the GM desk (`/gm-desk?tab=cancels`) — the same look and flow as «طلبات التحويل» (owner 2026-11-30):
// four KPI cards over one table on the left, the picked item's details on the right with its decision buttons
// pinned at the bottom. Three kinds wait here: a cancelled booking's money (fees + balance or refund), rooms that did
// not check in, and an early exit. Every decision still runs through its own form and RPC
// (`cancellation_decide`, `hotel_room_noshow_decide`, `hotel_early_exit_decide`); nothing is decided on this page.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  BedDouble,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Database,
  DoorOpen,
  ExternalLink,
  FileText,
  Filter,
  Inbox,
  Landmark,
  LogOut,
  NotebookPen,
  Scale,
  Search,
  User,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NoAccess } from "@/features/master-data/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { gmInboxQuery, gmKeys } from "@/features/gm/api";
import { BookingDialog } from "@/features/hotel-bookings/Pipeline";
import { hbKeys } from "@/features/hotel-bookings/api";
import {
  decideEarlyExit,
  decideRoomNoShow,
  manifestKeys,
  type EarlyExitRequest,
  type RoomNoShowRequest,
} from "@/features/manifest/api";
import { TR_CSS } from "@/features/transfer-requests/ApprovalsPage";
import { cairoDay, pageOf } from "@/features/transfer-requests/approvals";
import { cancellationsQuery } from "./api";
import { SettleForm_ } from "./CancellationCard";
import { RoomNoShowCard } from "./RoomNoShowCard";
import { EarlyExitCard } from "./EarlyExitCard";
import {
  KIND_LABEL,
  cancelItems,
  cancelKpis,
  filterCancels,
  sortCancels,
  type CancelFilters,
  type CancelItem,
  type CancelKind,
  type CancelPeriod,
  type CancelSort,
  type CancelStatus,
} from "./cancel-desk";
import type { Cancellation } from "./model";

const PAGE = 10;
const money = (v: number, cur: string) => formatMoney(v, cur);
const KIND_ICON: Record<CancelKind, typeof Ban> = { cancel: Ban, rooms: BedDouble, exit: LogOut };

export function CancelDeskPage() {
  const { allows } = useAuth();
  const canSee = allows("transfer_requests.approve");
  const today = todayCairo();
  const inbox = useQuery({ ...gmInboxQuery, enabled: canSee });
  const done = useQuery({ ...cancellationsQuery("done"), enabled: canSee });
  const [f, setF] = useState<CancelFilters>({
    status: "pending",
    kind: "",
    period: "",
    custom: { from: "", to: "" },
    q: "",
  });
  const [sort, setSort] = useState<{ key: CancelSort; dir: "asc" | "desc" }>({
    key: "date",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const all = useMemo(
    () => (inbox.data ? cancelItems(inbox.data, done.data ?? []) : null),
    [inbox.data, done.data],
  );
  const loading = !all;
  const k = useMemo(() => cancelKpis(all ?? [], today), [all, today]);
  const rows = useMemo(
    () => sortCancels(filterCancels(all ?? [], f, today), sort.key, sort.dir),
    [all, f, today, sort],
  );
  const pg = pageOf(rows, page, PAGE);
  const current = rows.find((x) => x.key === picked) ?? null;

  useEffect(() => {
    if (!rows.length) return;
    if (!picked || !rows.some((x) => x.key === picked)) setPicked(pg.rows[0]?.key ?? null);
  }, [rows, picked, pg.rows]);

  if (!canSee) return <NoAccess what="قرارات الإلغاء" />;

  const setFilter = (patch: Partial<CancelFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const sortBy = (key: CancelSort) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const pick = (key: string) => {
    setPicked(key);
    if (typeof window !== "undefined" && window.innerWidth < 1280)
      document
        .getElementById("vxt-details")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const sumText = (v: Record<string, number>) =>
    Object.entries(v)
      .map(([c, n]) => money(n, c))
      .join(" + ") || money(0, "EGP");

  return (
    <div className="vxt" dir="rtl">
      <style>{TR_CSS}</style>
      <header className="space-y-1.5">
        <h1 className="vxt-title">
          الإلغاء <Ban aria-hidden />
        </h1>
        <p className="vxt-sub">
          حجوزات اتلغت، غرف ما سكنتش، وخروج مبكر — الغرامات وفلوس العميل مستنية قرارك.
        </p>
      </header>

      <div className="vxt-main">
        <aside id="vxt-details" className="vxt-panel" aria-label="تفاصيل الإلغاء">
          {loading ? (
            <div className="grid gap-3">
              <div className="vxt-sk h-8 w-2/3" />
              <div className="vxt-sk h-28" />
              <div className="vxt-sk h-16" />
              <div className="vxt-sk h-16" />
            </div>
          ) : current ? (
            <Details key={current.key} x={current} />
          ) : (
            <p className="py-10 text-center text-[var(--t-tx2)]">اختار إلغاء من الجدول.</p>
          )}
        </aside>

        <div className="vxt-left">
          <section className="vxt-kpis" aria-label="ملخص الإلغاءات">
            <Kpi
              icon={<Inbox aria-hidden className="text-[var(--t-acc)]" />}
              title="بانتظار القرار"
              value={all ? String(k.pending) : null}
              on={f.status === "pending"}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<Database aria-hidden className="text-[var(--t-acc)]" />}
              title="فلوس العملاء عليها"
              sub="اللي العملاء دفعوه على المستني"
              value={all ? sumText(k.value) : null}
              on={false}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<CircleCheck aria-hidden className="text-[var(--t-acc)]" />}
              title="اتقفل اليوم"
              value={all ? String(k.closedToday) : null}
              on={f.status === "closed_today"}
              onClick={() => setFilter({ status: "closed_today" })}
            />
            <Kpi
              icon={<Landmark aria-hidden className="text-[var(--t-warn)]" />}
              title="رد فلوس اليوم"
              sub="طلبات تحويل اتعملت للعملاء"
              value={all ? String(k.refundsToday) : null}
              on={f.status === "refund_today"}
              onClick={() => setFilter({ status: "refund_today" })}
            />
          </section>

          {inbox.error ? (
            <div className="vxt-box text-[var(--t-bad)]">تعذر التحميل. جرّب تاني بعد شوية.</div>
          ) : null}

          <section className="vxt-list" aria-label="الإلغاءات">
            <div className="vxt-bar">
              <label className="vxt-srch">
                <span className="sr-only">ابحث برقم الحجز أو اسم العميل</span>
                <Search aria-hidden />
                <input
                  className="vxt-in"
                  value={f.q}
                  onChange={(e) => setFilter({ q: e.target.value })}
                  placeholder="ابحث برقم الحجز أو اسم العميل أو الفندق..."
                />
                {f.q ? (
                  <button
                    type="button"
                    className="absolute end-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--t-tx2)]"
                    onClick={() => setFilter({ q: "" })}
                    aria-label="امسح البحث"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </label>
              <label className="vxt-sel">
                <span className="sr-only">الفترة</span>
                <CalendarDays className="s" aria-hidden />
                <select
                  className="vxt-in"
                  value={f.period}
                  onChange={(e) => setFilter({ period: e.target.value as CancelPeriod })}
                >
                  <option value="">الفترة</option>
                  <option value="today">النهارده</option>
                  <option value="week">آخر 7 أيام</option>
                  <option value="month">الشهر ده</option>
                  <option value="custom">من … إلى …</option>
                </select>
                <ChevronDown className="e" aria-hidden />
              </label>
              <label className="vxt-sel">
                <span className="sr-only">الحالة</span>
                <ChevronDown className="s" aria-hidden />
                <select
                  className="vxt-in"
                  value={f.status}
                  onChange={(e) => setFilter({ status: e.target.value as CancelStatus })}
                >
                  <option value="">الحالة: الكل</option>
                  <option value="pending">بانتظار القرار</option>
                  <option value="done">اتقفل</option>
                  <option value="closed_today">اتقفل اليوم</option>
                  <option value="refund_today">رد فلوس اليوم</option>
                </select>
                <ChevronDown className="e" aria-hidden />
              </label>
              <button
                type="button"
                className="vxt-funnel"
                aria-pressed={showFilters || !!f.kind}
                aria-label="فلاتر تانية"
                onClick={() => setShowFilters((v) => !v)}
              >
                <Filter />
              </button>
            </div>
            {showFilters || f.period === "custom" || f.kind ? (
              <div className="mt-3 flex flex-wrap items-end gap-2 px-2">
                <label className="grid min-w-[10rem] flex-1 gap-1 text-xs text-[var(--t-tx2)]">
                  النوع
                  <select
                    className="vxt-in"
                    value={f.kind}
                    onChange={(e) => setFilter({ kind: e.target.value as CancelKind | "" })}
                  >
                    <option value="">كل الأنواع</option>
                    {(Object.keys(KIND_LABEL) as CancelKind[]).map((kk) => (
                      <option key={kk} value={kk}>
                        {KIND_LABEL[kk]}
                      </option>
                    ))}
                  </select>
                </label>
                {f.period === "custom" ? (
                  <>
                    <label className="grid gap-1 text-xs text-[var(--t-tx2)]">
                      من
                      <input
                        type="date"
                        className="vxt-in num"
                        value={f.custom.from}
                        onChange={(e) =>
                          setFilter({ custom: { ...f.custom, from: e.target.value } })
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-xs text-[var(--t-tx2)]">
                      إلى
                      <input
                        type="date"
                        className="vxt-in num"
                        value={f.custom.to}
                        onChange={(e) => setFilter({ custom: { ...f.custom, to: e.target.value } })}
                      />
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}

            <div className="vxt-tablewrap">
              {loading ? (
                <div className="grid gap-2 px-2" aria-label="جاري التحميل">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="vxt-sk h-12" />
                  ))}
                </div>
              ) : !rows.length ? (
                <p className="py-14 text-center text-[var(--t-tx2)]">
                  {f.q || f.kind || f.period
                    ? "لم يتم العثور على إلغاءات مطابقة لبحثك."
                    : f.status === "pending"
                      ? "لا توجد إلغاءات بانتظار قرارك حالياً."
                      : "مفيش إلغاءات بالحالة دي."}
                </p>
              ) : (
                <table className="vxt-table">
                  <thead>
                    <tr>
                      <th>
                        <SortHead k="ref" s={sort} on={sortBy}>
                          رقم الحجز
                        </SortHead>
                      </th>
                      <th>النوع</th>
                      <th>
                        <SortHead k="customer" s={sort} on={sortBy}>
                          العميل
                        </SortHead>
                      </th>
                      <th>الفندق / الخدمة</th>
                      <th>
                        <SortHead k="paid" s={sort} on={sortBy}>
                          العميل دفع
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="date" s={sort} on={sortBy}>
                          التاريخ
                        </SortHead>
                      </th>
                      <th>الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pg.rows.map((x) => (
                      <tr
                        key={x.key}
                        aria-selected={x.key === current?.key}
                        tabIndex={0}
                        onClick={() => pick(x.key)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            pick(x.key);
                          }
                        }}
                      >
                        <td data-label="رقم الحجز">
                          <span className="num">{x.ref}</span>
                        </td>
                        <td data-label="النوع">{KIND_LABEL[x.kind]}</td>
                        <td className="cut" data-label="العميل">
                          {x.customer}
                        </td>
                        <td className="cut" data-label="الفندق / الخدمة">
                          {x.title}
                        </td>
                        <td className="font-extrabold" data-label="العميل دفع">
                          <span className="num">{money(x.paid, x.currency)}</span>
                        </td>
                        <td data-label="التاريخ">
                          <span className="num">{dayOf(x.at)}</span>
                        </td>
                        <td>
                          <StateChip x={x} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="vxt-foot">
              <span>
                عرض <span className="num">{pg.rows.length}</span> من{" "}
                <span className="num">{rows.length}</span>
              </span>
              <nav className="vxt-pg" aria-label="الصفحات">
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page <= 1}
                  onClick={() => setPage(pg.page - 1)}
                  aria-label="الصفحة اللي قبلها"
                >
                  <ChevronRight />
                </button>
                {Array.from({ length: pg.pages }, (_, i) => i + 1)
                  .filter((n) => Math.abs(n - pg.page) <= 2 || n === 1 || n === pg.pages)
                  .map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="vxt-page num"
                      aria-current={n === pg.page}
                      onClick={() => setPage(n)}
                    >
                      {n}
                    </button>
                  ))}
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page >= pg.pages}
                  onClick={() => setPage(pg.page + 1)}
                  aria-label="الصفحة اللي بعدها"
                >
                  <ChevronLeft />
                </button>
              </nav>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

const dayOf = (at: string) => (at.length > 10 ? cairoDay(at) : at);

function Kpi({
  icon,
  title,
  sub,
  value,
  on,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  sub?: string;
  value: string | null;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="vxt-kpi" aria-pressed={on} onClick={onClick}>
      <span className="h">
        {icon}
        <span className="min-w-0">
          <b className="block truncate">{title}</b>
          {sub ? <span className="sub">{sub}</span> : null}
        </span>
      </span>
      {value == null ? (
        <span className="vxt-sk mx-auto block h-7 w-24" />
      ) : (
        <span className="v num block" title={value}>
          {value}
        </span>
      )}
    </button>
  );
}

function SortHead({
  k,
  s,
  on,
  children,
}: {
  k: CancelSort;
  s: { key: CancelSort; dir: "asc" | "desc" };
  on: (k: CancelSort) => void;
  children: ReactNode;
}) {
  const active = s.key === k;
  return (
    <button
      type="button"
      className="vxt-sort"
      data-on={active}
      onClick={() => on(k)}
      aria-label={`رتّب بـ ${String(children)}`}
    >
      {children}
      <ChevronDown aria-hidden className={cn(active && s.dir === "asc" && "rotate-180")} />
    </button>
  );
}

function StateChip({ x, long }: { x: CancelItem; long?: boolean }) {
  if (x.status === "pending")
    return <span className="vxt-chip warn">{long ? "بانتظار قرارك" : "بانتظار القرار"}</span>;
  return (
    <span className="vxt-chip good">
      {x.way === "refund" ? "اتقفل — طلب رد" : long ? "اتقفل — فضل رصيد" : "اتقفل"}
    </span>
  );
}

function Fact({
  icon,
  k,
  v,
  className,
}: {
  icon: ReactNode;
  k: string;
  v: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("vxt-fact", className)}>
      {icon}
      <span className="t">
        <span className="k">{k}</span>
        <span className="v">{v}</span>
      </span>
    </div>
  );
}

// ── the picked item ─────────────────────────────────────────────────────────────────────────────────────
function Details({ x }: { x: CancelItem }) {
  const [dialog, setDialog] = useState<"decide" | "reject" | null>(null);
  const [booking, setBooking] = useState(false);
  const Icon = KIND_ICON[x.kind];
  return (
    <>
      <div className="vxt-ph">
        <h2>
          <FileText aria-hidden /> تفاصيل {KIND_LABEL[x.kind]}
        </h2>
        <StateChip x={x} long />
      </div>
      <p className="vxt-ref">
        <span className="num">{x.ref}</span>
        <ChevronDown aria-hidden />
      </p>

      {x.kind === "cancel" ? <CancelFacts c={x.c} /> : null}
      {x.kind === "rooms" ? <RoomsFacts c={x.c} /> : null}
      {x.kind === "exit" ? <ExitFacts c={x.c} /> : null}

      <section className="vxt-sec">
        <h3>
          <Icon aria-hidden /> سبب {x.kind === "cancel" ? "الإلغاء" : "الطلب"}
        </h3>
        <div className="vxt-box">{x.c.reason?.trim() || "—"}</div>
        <div className="vxt-meta">
          <span>
            <User aria-hidden /> {x.c.by ?? "—"}
          </span>
          {x.kind === "cancel" ? (
            <span>
              <CalendarDays aria-hidden /> <span className="num">{dateTimeAr(x.c.at)}</span>
            </span>
          ) : null}
          <span>
            <ExternalLink aria-hidden />
            <button
              type="button"
              className="text-[var(--t-acc)] underline-offset-2 hover:underline"
              onClick={() => setBooking(true)}
            >
              افتح الحجز
            </button>
          </span>
        </div>
      </section>

      {x.kind === "cancel" ? <Proposal c={x.c} /> : null}
      {x.kind === "rooms" ? <RoomsList c={x.c} /> : null}
      {x.kind === "cancel" && x.status === "done" ? <Closed c={x.c} /> : null}

      {x.status === "pending" ? (
        <div className="vxt-actions">
          <button type="button" className="vxt-btn ok" onClick={() => setDialog("decide")}>
            <Check aria-hidden />
            {x.kind === "cancel" ? "اعتماد التسوية" : "موافقة وتنفيذ"}
          </button>
          {x.kind === "cancel" ? (
            <span className="grid place-items-center text-center text-xs text-[var(--t-tx2)]">
              الغرامات وفلوس العميل بتتحدد في التسوية
            </span>
          ) : (
            <button type="button" className="vxt-btn no" onClick={() => setDialog("reject")}>
              <X aria-hidden /> رفض الطلب
            </button>
          )}
        </div>
      ) : null}

      {dialog === "decide" ? (
        <DecideModal x={x} onClose={() => setDialog(null)} />
      ) : dialog === "reject" && x.kind !== "cancel" ? (
        <RejectModal x={x} onClose={() => setDialog(null)} />
      ) : null}
      {booking ? <BookingDialog id={x.reservation_id} onClose={() => setBooking(false)} /> : null}
    </>
  );
}

function CancelFacts({ c }: { c: Cancellation }) {
  const cur = c.currency;
  return (
    <div className="vxt-facts">
      <Fact icon={<User aria-hidden />} k="العميل" v={c.customer ?? "—"} />
      <Fact
        icon={<Database aria-hidden />}
        k="سعر الحجز"
        v={<span className="num">{money(c.sell, cur)}</span>}
      />
      <Fact
        icon={<Wallet aria-hidden />}
        k="العميل كان دافع"
        v={<span className="num">{money(c.paid, cur)}</span>}
      />
      <Fact className="wide" icon={<Building2 aria-hidden />} k="الخدمة / الفندق" v={c.title} />
      <Fact
        className="mid"
        icon={<CalendarCheck aria-hidden />}
        k="كان ميعاده"
        v={<span className="num">{c.start ? dateAr(c.start) : "—"}</span>}
      />
      <Fact icon={<Landmark aria-hidden />} k="المورد" v={c.supplier ?? "—"} />
      <Fact
        icon={<Scale aria-hidden />}
        k="التكلفة"
        v={<span className="num">{c.cost === null ? "—" : money(c.cost, cur)}</span>}
      />
      <Fact
        icon={<Wallet aria-hidden />}
        k="دفعنا للمورد"
        v={
          <span className="num">
            {c.supplier_paid === null ? "—" : money(c.supplier_paid, cur)}
          </span>
        }
      />
    </div>
  );
}

function RoomsFacts({ c }: { c: RoomNoShowRequest }) {
  const cur = c.currency;
  return (
    <div className="vxt-facts">
      <Fact icon={<User aria-hidden />} k="العميل" v={c.customer ?? "—"} />
      <Fact
        icon={<Wallet aria-hidden />}
        k="العميل دفع"
        v={<span className="num">{money(c.paid, cur)}</span>}
      />
      <Fact
        icon={<Database aria-hidden />}
        k="الغرف اللي سكنت"
        v={<span className="num">{money(c.kept_sell, cur)}</span>}
      />
      <Fact className="wide" icon={<Building2 aria-hidden />} k="الفندق" v={c.hotel ?? "—"} />
      <Fact
        className="mid"
        icon={<CalendarCheck aria-hidden />}
        k="الإقامة"
        v={
          <span className="num">
            {dateAr(c.check_in)} ← {dateAr(c.check_out)}
          </span>
        }
      />
      <Fact
        icon={<Scale aria-hidden />}
        k="غرامة الفندق المقترحة"
        v={<span className="num">{money(c.hotel_fee, cur)}</span>}
      />
      <Fact
        icon={<Scale aria-hidden />}
        k="غرامة العميل المقترحة"
        v={<span className="num">{money(c.customer_fee, cur)}</span>}
      />
      <Fact
        icon={<Landmark aria-hidden />}
        k={c.owes > 0 ? "العميل عليه" : "يرجع للعميل"}
        v={<span className="num">{money(c.owes > 0 ? c.owes : c.refund_amount, cur)}</span>}
      />
    </div>
  );
}

function ExitFacts({ c }: { c: EarlyExitRequest }) {
  const cur = c.currency;
  return (
    <div className="vxt-facts">
      <Fact icon={<User aria-hidden />} k="العميل" v={c.customer ?? "—"} />
      <Fact
        icon={<Wallet aria-hidden />}
        k="العميل دفع"
        v={<span className="num">{money(c.paid, cur)}</span>}
      />
      <Fact
        icon={<Database aria-hidden />}
        k="سعر الليالي المخصومة"
        v={<span className="num">{money(c.cut_sell, cur)}</span>}
      />
      <Fact
        className="wide"
        icon={<Building2 aria-hidden />}
        k="الفندق / الغرفة"
        v={`${[c.hotel, c.room].filter(Boolean).join(" — ") || "—"} #${c.unit_idx + 1}`}
      />
      <Fact
        className="mid"
        icon={<DoorOpen aria-hidden />}
        k="الخروج"
        v={
          <span className="num">
            {dateAr(c.new_out)} بدل {dateAr(c.old_out)}
          </span>
        }
      />
      <Fact
        icon={<CalendarCheck aria-hidden />}
        k="الليالي"
        v={`اتسكن ${c.nights_used} · اتخصم ${c.nights_cut}`}
      />
      <Fact
        icon={<Scale aria-hidden />}
        k="الغرامات المقترحة"
        v={
          <span className="num">
            {money(c.hotel_fee, cur)} / {money(c.customer_fee, cur)}
          </span>
        }
      />
      <Fact
        icon={<Landmark aria-hidden />}
        k="راجع للعميل حوالي"
        v={<span className="num">{money(c.refund_amount, cur)}</span>}
      />
    </div>
  );
}

function Proposal({ c }: { c: Cancellation }) {
  const cur = c.currency;
  return (
    <section className="vxt-sec">
      <h3>
        <NotebookPen aria-hidden /> اقتراح الموظف
      </h3>
      <div className="vxt-box">
        غرامة على العميل <b className="num mx-1">{money(c.proposed_customer_fee, cur)}</b> · الفندق
        / المورد ياخد <b className="num mx-1">{money(c.proposed_supplier_fee, cur)}</b>
        {c.open_withdrawal ? `\nفيه طلب سحب مفتوح للعميل (${c.open_withdrawal}).` : ""}
      </div>
    </section>
  );
}

function RoomsList({ c }: { c: RoomNoShowRequest }) {
  const cur = c.currency;
  return (
    <section className="vxt-sec">
      <h3>
        <BedDouble aria-hidden /> الغرف
      </h3>
      <ul className="vxt-box !block space-y-1 !whitespace-normal">
        {c.rooms.map((r) => (
          <li key={`${r.name}${r.unit_idx}`} className="flex justify-between gap-3 text-sm">
            <span>
              <span className="vxt-chip bad me-2 !h-5">ما سكنتش</span>
              {r.name} #{r.unit_idx + 1}
              {r.note ? ` — ${r.note}` : ""}
            </span>
            <span className="num">{money(r.sell, cur)}</span>
          </li>
        ))}
        {c.postponed.map((r) => (
          <li key={`${r.code}${r.unit_idx}`} className="flex justify-between gap-3 text-sm">
            <span>
              <span className="vxt-chip warn me-2 !h-5">مؤجلة</span>
              {r.name} #{r.unit_idx + 1}
            </span>
            <span className="num">
              {money(r.old_sell, cur)} ← {money(r.new_sell ?? 0, cur)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Closed({ c }: { c: Cancellation }) {
  const cur = c.currency;
  return (
    <section className="vxt-sec">
      <h3>
        <CircleCheck aria-hidden /> القرار
      </h3>
      <div className="vxt-box">
        {`اتقفلت — ${c.decided_by ?? "—"}${c.decided_at ? ` · ${dateTimeAr(c.decided_at)}` : ""}`}
        {`\nغرامة العميل ${money(c.customer_fee, cur)} · المورد ياخد ${money(c.supplier_fee, cur)}`}
        {c.way === "refund"
          ? `\nفلوس العميل: طلب تحويل ${c.request_ref ?? ""} بـ ${money(c.refund_amount ?? 0, cur)}`
          : "\nفلوس العميل: فضلت رصيد ليه عندنا"}
        {c.note ? `\nملاحظة: ${c.note}` : ""}
      </div>
    </section>
  );
}

/** the decision itself = the existing form of that kind, inside the page's dialog */
function DecideModal({ x, onClose }: { x: CancelItem; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="vxt-modal max-h-[90dvh] max-w-2xl gap-4 overflow-y-auto" dir="rtl">
        <div className="mh">
          <span className="ic ok">
            <CircleCheck aria-hidden />
          </span>
          <div>
            <DialogTitle className="text-[17px] font-extrabold">
              {x.kind === "cancel" ? `تسوية إلغاء ${x.ref}` : `${KIND_LABEL[x.kind]} — ${x.ref}`}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[12.5px] text-[var(--t-tx2)]">
              {x.kind === "cancel"
                ? "عدّل الغرامتين لو محتاج، واختار فلوس العميل تفضل رصيد ولا ترجعله بطلب تحويل، وبعدين «تمام»."
                : "عدّل الغرامتين لو محتاج، و«موافقة وتنفيذ» بيتنفذ على الحجز على طول."}
            </DialogDescription>
          </div>
        </div>
        {x.kind === "cancel" ? (
          <SettleForm_ c={x.c} onDone={onClose} />
        ) : x.kind === "rooms" ? (
          <RoomNoShowCard c={x.c} onDone={onClose} />
        ) : (
          <EarlyExitCard c={x.c} onDone={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function RejectModal({
  x,
  onClose,
}: {
  x: Extract<CancelItem, { kind: "rooms" | "exit" }>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const base = {
        id: x.c.id,
        approve: false,
        hotelFee: x.c.hotel_fee,
        customerFee: x.c.customer_fee,
        note: reason.trim(),
      };
      return x.kind === "rooms"
        ? decideRoomNoShow({ ...base, payDate: null })
        : decideEarlyExit(base);
    },
    onSuccess: () => {
      toast.success(`اترفض الطلب على ${x.ref}`);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      void qc.invalidateQueries({ queryKey: manifestKeys.all });
      void qc.invalidateQueries({ queryKey: gmKeys.inbox });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الرفض"),
  });
  const missing = tried && reason.trim().length < 3;
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-[520px] gap-4" dir="rtl">
        <div className="mh">
          <span className="ic no">
            <CircleX aria-hidden />
          </span>
          <div>
            <DialogTitle className="text-[17px] font-extrabold">
              هل أنت متأكد من رفض الطلب؟
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[12.5px] text-[var(--t-tx2)]">
              {KIND_LABEL[x.kind]} على {x.ref} — مفيش حاجة هتتنفذ، والسبب هيوصل للموظف.
            </DialogDescription>
          </div>
        </div>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            setTried(true);
            if (reason.trim().length < 3) return;
            save.mutate();
          }}
        >
          <label className="fld">
            <span className="lb">
              سبب الرفض <span className="text-[var(--t-bad)]">*</span>
            </span>
            <input
              className="in"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-required="true"
              aria-invalid={missing}
              maxLength={500}
            />
            {missing ? <span className="err">اكتب سبب الرفض</span> : null}
          </label>
          {error ? <p className="err">{error}</p> : null}
          <div className="mf">
            <button type="submit" className="vxt-btn no" disabled={save.isPending}>
              <X aria-hidden />
              {save.isPending ? "بيتحفظ…" : "رفض الطلب"}
            </button>
            <button
              type="button"
              className="vxt-btn ghost"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
