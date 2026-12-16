// «كل الحجوزات» (`/booking-stages`) as one workspace (owner 2026-12-06, reference screenshot + prompt): the bookings
// table on the left, the picked booking's «تعديل سريع» on the right (`?quick=`), «تعديل كامل» = the booking's page as
// it is (`?open=`, unchanged). Same data as before: `booking_board` (+ the server search for guest names /
// confirmation numbers), one row per booking (services booked together = one row, `groupBoard`), the same stage
// views, priorities and filters (`filterRows`). The older sheet stays one click away («الشيت»).
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  FileText,
  Filter,
  FilterX,
  Hotel,
  Layers,
  Loader2,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  RefreshCw,
  Search,
  Send,
  Table2,
  Wallet,
  X,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { ErrorBox } from "@/components/app/ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useDebounced } from "@/features/master-data/components";
import { todayCairo } from "@/features/finance/model";
import { formatMoney } from "@/features/operations/model";
import { hbKeys } from "@/features/hotel-bookings/api";
import { useBoard } from "@/features/hotel-bookings/Pipeline";
import { PROCESS, SECTION_ORDER, type SectionKey } from "@/features/hotel-bookings/model";
import {
  ALERT_LABEL,
  PAY_LABEL,
  PRIORITY_LABELS,
  activeFilters,
  emptyFilters,
  filterRows,
  groupBoard,
  groupTypes,
  hasOutstanding,
  isUpcoming,
  leftWithExtra,
  prioritizeRows,
  typeLabel,
  type BookingPriority,
  type SheetFilters,
} from "@/features/hotel-bookings/sheet";
import { bookingNo } from "@/features/bookings/number";
import { QuickPanel, type PanelControl } from "./QuickPanel";
import { depositStatusQuery, type DepositStatus } from "@/features/transfer-requests/api";
import { QuickDepositDialog, depositButton } from "@/features/transfer-requests/QuickDeposit";
import {
  PAGE_SIZES,
  groupOfId,
  hotelsOf,
  inStatus,
  pageButtons,
  pageOf,
  payWord,
  shortDay,
  sortTable,
  isOver,
  statusOf,
  titleOf,
  type StatusView,
  type TableSort,
} from "./model";
import { WS_CSS } from "./styles";

type Props = {
  status: StatusView;
  priority: BookingPriority;
  quick: string | undefined;
  onStatus: (v: StatusView) => void;
  onPriority: (p: BookingPriority) => void;
  onQuick: (id: string | undefined) => void;
  onFull: (id: string) => void;
  onSheet: () => void;
  onOffers: () => void;
  assign: React.ReactNode;
};

const STATUS_VIEWS: StatusView[] = [
  "open",
  ...SECTION_ORDER.filter((k) => k !== "awaiting" && k !== "done"),
  "cancelled",
  "all",
];
const viewLabel = (v: StatusView) =>
  v === "open"
    ? "الحجوزات الشغالة"
    : v === "all"
      ? "كل الحالات"
      : v === "cancelled"
        ? "الملغية"
        : PROCESS[v as SectionKey].label;

export function BookingsWorkspace(p: Props) {
  const { allows } = useAuth();
  const canManage = allows("hotel_bookings.manage");
  const seeStaff = allows("kpis.view_all");
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const hits = useBoard("all", q, q.length > 0);
  const full = useBoard("all", "");
  const [f, setF] = useState<SheetFilters>(emptyFilters);
  const [hotel, setHotel] = useState("");
  const [adv, setAdv] = useState(false);
  const [sort, setSort] = useState<TableSort>({ key: "start", dir: 1 });
  const [sorted, setSorted] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const control = useRef<PanelControl | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // the panel is as tall as the screen: bring it up under the top bar so its save button shows
  useEffect(() => {
    if (!p.quick || typeof window === "undefined") return;
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    const el = gridRef.current;
    if (el && el.getBoundingClientRect().top > 80)
      el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [p.quick]);
  const [ask, setAsk] = useState<null | (() => void)>(null);
  const [hideList, setHideList] = useState(false);
  const today = todayCairo();

  // bookings that are over live in «المكتملة» (الوصول والإقامة), not here
  const groups = useMemo(
    () => groupBoard(full.data ?? []).filter((g) => !isOver(g, today)),
    [full.data, today],
  );
  const hitIds = useMemo(
    () => new Set((hits.data ?? []).map((r) => r.reservation_id)),
    [hits.data],
  );
  const searched = useMemo(() => {
    if (!q) return groups;
    const needle = q.toLowerCase();
    // the server search (guest names, confirmation no.) plus the row's own words
    return groups.filter(
      (g) =>
        g.members.some((m) => hitIds.has(m.reservation_id)) ||
        g.members.some((m) =>
          [
            m.ref,
            bookingNo(m.ref),
            m.customer_name,
            m.customer_phone,
            m.title,
            m.subtitle,
            m.confirmation_no,
          ]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(needle)),
        ),
    );
  }, [groups, q, hitIds]);
  const inView = searched.filter((g) => inStatus(g.section, p.status));
  const filtered = filterRows(inView, f).filter(
    (g) => !hotel || g.members.some((m) => m.title === hotel),
  );
  // a priority («أقرب وصول»…) orders the list unless a column was sorted by hand
  const ordered = sorted
    ? sortTable(prioritizeRows(filtered, p.priority === "newest" ? "all" : p.priority, today), sort)
    : prioritizeRows(filtered, p.priority, today);
  const pg = pageOf(ordered, page, size);
  const picked = groupOfId(groups, p.quick);
  const hotels = useMemo(() => hotelsOf(groups), [groups]);
  const types = useMemo(() => [...new Set(groups.flatMap(groupTypes))], [groups]);
  const staff = useMemo(
    () =>
      [...new Set((full.data ?? []).map((r) => r.created_by_name).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ar"),
      ),
    [full.data],
  );
  const open = groups.filter((g) => inStatus(g.section, "open"));
  const counts = {
    due_soon: open.filter((g) => hasOutstanding(g) && isUpcoming(g, today)).length,
    upcoming: open.filter((g) => isUpcoming(g, today)).length,
    unpaid: open.filter(hasOutstanding).length,
  };
  const countOf = (v: StatusView) => groups.filter((g) => inStatus(g.section, v)).length;
  const panel = Boolean(p.quick);
  const deposits = useQuery({
    ...depositStatusQuery(pg.rows.flatMap((g) => g.members.map((m) => m.reservation_id))),
    enabled: canManage && !panel && pg.rows.length > 0,
  });
  const [deposit, setDeposit] = useState<{ s: DepositStatus; title: string } | null>(null);
  /** the row's «طلب تحويل للمورد»: its first service that can ask, else what stops it */
  const askOf = (g: (typeof pg.rows)[number]) => {
    if (!deposits.data) return null;
    let why = "";
    for (const m of g.members) {
      const s = deposits.data.get(m.reservation_id);
      const b = depositButton(s);
      if (s && b.can) return { s, title: m.title, why: "" };
      if (!why && b.label) why = b.label;
    }
    return { s: null, title: "", why: why || "مفيش تحويل للمورد" };
  };

  /** leaving a booking with unsaved changes asks first (save / leave them / stay) */
  const guard = (then: () => void) => {
    if ((control.current?.dirty ?? 0) > 0 && p.quick) setAsk(() => then);
    else then();
  };
  const pick = (id: string) => {
    if (p.quick === id) return;
    guard(() => p.onQuick(id));
  };
  const setFilter = (patch: Partial<SheetFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const sortBy = (key: TableSort["key"]) => {
    setSorted(true);
    setSort((s) =>
      s.key === key
        ? { key, dir: (s.dir * -1) as 1 | -1 }
        : { key, dir: key === "due" || key === "left" ? -1 : 1 },
    );
    setPage(1);
  };
  const SortIcon = ({ k }: { k: TableSort["key"] }) =>
    !sorted || sort.key !== k ? (
      <ArrowUpDown aria-hidden />
    ) : sort.dir === 1 ? (
      <ArrowUp aria-hidden />
    ) : (
      <ArrowDown aria-hidden />
    );
  const filtersOn = activeFilters(f) + (hotel ? 1 : 0) + (search ? 1 : 0);
  const clearAll = () => {
    setF(emptyFilters());
    setHotel("");
    setSearch("");
    setPage(1);
  };
  const Th = ({
    k,
    children,
    c,
  }: {
    k: TableSort["key"];
    children: React.ReactNode;
    c?: string;
  }) => (
    <th
      scope="col"
      className={c}
      aria-sort={
        sorted && sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : undefined
      }
    >
      <button type="button" onClick={() => sortBy(k)}>
        {children} <SortIcon k={k} />
      </button>
    </th>
  );

  return (
    <div className="vxws" dir="rtl">
      <style>{WS_CSS}</style>
      <header className="ws-pagehead">
        <div className="tt">
          <h1>
            <Layers aria-hidden /> كل الحجوزات
          </h1>
          <p>إدارة ومتابعة جميع حجوزات العملاء مع إمكانية البحث والتصفية والتعديل السريع.</p>
        </div>
        <div className="acts">
          <button
            type="button"
            className="ws-btn"
            onClick={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
          >
            {full.isFetching ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <RefreshCw aria-hidden />
            )}{" "}
            تحديث
          </button>
          <button
            type="button"
            className="ws-btn"
            onClick={() => guard(p.onSheet)}
            title="الشيت القديم بكل أعمدته (التحويل للمورد، التصدير…)"
          >
            <Table2 aria-hidden /> الشيت
          </button>
          {canManage && (
            <>
              <button type="button" className="ws-btn" onClick={p.onOffers}>
                <FileText aria-hidden /> إنشاء عروض
              </button>
              {p.assign}
              <Link to="/new-booking" className="ws-btn pri">
                <CirclePlus aria-hidden /> حجز جديد
              </Link>
            </>
          )}
        </div>
      </header>

      <div className="ws-chips" aria-label="أولويات الحجوزات">
        {(
          [
            ["due_soon", AlertTriangle, "وصول ≤ 7 أيام وعليه تحصيل", "bad"],
            ["upcoming", CalendarClock, "وصول خلال 7 أيام", "info"],
            ["unpaid", Wallet, "عليها مبالغ لم تُحصّل", "wait"],
          ] as const
        ).map(([k, Icon, label, tone]) => (
          <button
            key={k}
            type="button"
            className={`ws-chip ${tone}`}
            aria-pressed={p.priority === k}
            onClick={() => {
              p.onPriority(p.priority === k ? "all" : k);
              if (p.status !== "open") p.onStatus("open");
              setPage(1);
            }}
          >
            <Icon aria-hidden /> {label} <b className="num">{full.data ? counts[k] : "—"}</b>
          </button>
        ))}
        <label className="ws-sel slim">
          <span className="k">الترتيب:</span>
          <select
            value={sorted ? "" : p.priority}
            onChange={(e) => {
              setSorted(false);
              p.onPriority(e.target.value as BookingPriority);
              setPage(1);
            }}
          >
            {sorted && <option value="">حسب العمود</option>}
            {(Object.keys(PRIORITY_LABELS) as BookingPriority[]).map((v) => (
              <option key={v} value={v}>
                {PRIORITY_LABELS[v]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        ref={gridRef}
        className={`ws-grid ${panel ? "has-panel" : ""} ${panel && hideList ? "no-list" : ""}`}
      >
        {p.quick && (
          <div className="ws-panelwrap">
            <QuickPanel
              key={p.quick}
              id={picked?.lead.reservation_id ?? p.quick}
              status={picked ? statusOf(picked.section) : { label: "—", tone: "off" }}
              control={control}
              onClose={() => guard(() => p.onQuick(undefined))}
              onFull={() => guard(() => p.onFull(p.quick!))}
              listToggle={
                <button
                  type="button"
                  className="ws-ico ws-split-only"
                  aria-pressed={hideList}
                  aria-label={hideList ? "اظهر قائمة الحجوزات" : "اخفي قائمة الحجوزات"}
                  title={hideList ? "اظهر قائمة الحجوزات" : "اخفي القائمة عشان مساحة أكبر للتعديل"}
                  onClick={() => setHideList((x) => !x)}
                >
                  {hideList ? <PanelLeftOpen /> : <PanelLeftClose />}
                </button>
              }
            />
          </div>
        )}

        <section className="ws-listcard" aria-label="قائمة الحجوزات">
          <div className="ws-filters">
            <label className="ws-search">
              <Search aria-hidden />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="ابحث في الحجوزات (رقم، عميل، تليفون، فندق، رقم تأكيد…)"
                aria-label="بحث في الحجوزات"
              />
              {hits.isFetching && <Loader2 className="animate-spin" aria-hidden />}
              {search && (
                <button type="button" aria-label="امسح البحث" onClick={() => setSearch("")}>
                  <X />
                </button>
              )}
            </label>
            <label className="ws-sel">
              <Hotel aria-hidden />
              <select
                value={hotel}
                onChange={(e) => (setHotel(e.target.value), setPage(1))}
                aria-label="الفندق"
              >
                <option value="">كل الفنادق</option>
                {hotels.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-sel">
              <Layers aria-hidden />
              <select
                value={f.type}
                onChange={(e) => setFilter({ type: e.target.value })}
                aria-label="نوع الخدمة"
              >
                <option value="">كل الأنواع</option>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {typeLabel(t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-sel">
              <select
                value={p.status}
                onChange={(e) => {
                  p.onStatus(e.target.value as StatusView);
                  setPage(1);
                }}
                aria-label="حالة الحجز"
              >
                {STATUS_VIEWS.map((v) => (
                  <option key={v} value={v}>
                    {viewLabel(v)}
                    {full.data ? ` (${countOf(v)})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`ws-btn ${adv ? "on" : ""}`}
              aria-expanded={adv}
              onClick={() => setAdv((v) => !v)}
            >
              <Filter aria-hidden /> تصفية متقدمة
              {activeFilters(f) - (f.type ? 1 : 0) > 0
                ? ` (${activeFilters(f) - (f.type ? 1 : 0)})`
                : ""}
            </button>
            {filtersOn > 0 && (
              <button type="button" className="ws-btn ghost" onClick={clearAll}>
                <FilterX aria-hidden /> مسح الفلاتر
              </button>
            )}
          </div>
          {adv && (
            <div className="ws-adv">
              <label className="ws-sel">
                <span className="k">التاريخ:</span>
                <select
                  value={f.dateField}
                  onChange={(e) =>
                    setFilter({ dateField: e.target.value as SheetFilters["dateField"] })
                  }
                >
                  <option value="start">تاريخ الخدمة</option>
                  <option value="created">تاريخ الحجز</option>
                </select>
              </label>
              <label className="ws-date">
                من{" "}
                <input
                  type="date"
                  dir="ltr"
                  value={f.from}
                  max={f.to || undefined}
                  onChange={(e) => setFilter({ from: e.target.value })}
                />
              </label>
              <label className="ws-date">
                إلى{" "}
                <input
                  type="date"
                  dir="ltr"
                  value={f.to}
                  min={f.from || undefined}
                  onChange={(e) => setFilter({ to: e.target.value })}
                />
              </label>
              <label className="ws-sel">
                <span className="k">الدفع:</span>
                <select
                  value={f.pay}
                  onChange={(e) => setFilter({ pay: e.target.value as SheetFilters["pay"] })}
                >
                  <option value="">الكل</option>
                  {Object.entries(PAY_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {seeStaff && (
                <label className="ws-sel">
                  <span className="k">الموظف:</span>
                  <select value={f.staff} onChange={(e) => setFilter({ staff: e.target.value })}>
                    <option value="">الكل</option>
                    {staff.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="ws-sel">
                <span className="k">العميل:</span>
                <select
                  value={f.mode}
                  onChange={(e) => setFilter({ mode: e.target.value as SheetFilters["mode"] })}
                >
                  <option value="">كاش وكريديت</option>
                  <option value="cash">كاش</option>
                  <option value="credit">كريديت</option>
                </select>
              </label>
              <label className="ws-sel">
                <span className="k">تنبيه:</span>
                <select
                  value={f.alert}
                  onChange={(e) => setFilter({ alert: e.target.value as SheetFilters["alert"] })}
                >
                  <option value="">الكل</option>
                  {Object.entries(ALERT_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {full.error ? (
            <div className="p-3">
              <ErrorBox error={full.error} />
              <button type="button" className="ws-btn mt-2" onClick={() => void full.refetch()}>
                حاول تاني
              </button>
            </div>
          ) : !full.data ? (
            <div className="ws-sk">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} />
              ))}
            </div>
          ) : ordered.length === 0 ? (
            <p className="ws-empty">
              {inView.length
                ? "مفيش حجوزات بالفلاتر دي — غيّرها أو امسحها."
                : "مفيش حجوزات في الحالة دي."}
            </p>
          ) : (
            <>
              <div className="ws-tablewrap">
                <table className={`ws-table ${panel ? "compact" : ""}`}>
                  <thead>
                    <tr>
                      <th scope="col" className="c-no">
                        #
                      </th>
                      <Th k="ref">رقم الحجز</Th>
                      <Th k="customer">العميل</Th>
                      <th scope="col" className="c-hotel">
                        الفندق / البرنامج
                      </th>
                      <Th k="start" c="c-in">
                        الدخول
                      </Th>
                      <Th k="end" c="c-out">
                        الخروج
                      </Th>
                      <Th k="due" c="c-total">
                        الإجمالي
                      </Th>
                      {!panel && (
                        <th scope="col" className="c-paid">
                          المدفوع
                        </th>
                      )}
                      {!panel && <Th k="left">المتبقي</Th>}
                      {!panel && <th scope="col">الدفع</th>}
                      <th scope="col" className="c-act">
                        إجراءات
                      </th>
                      {!panel && <th scope="col">الموظف</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {pg.rows.map((g, i) => {
                      const pw = payWord(g);
                      const dep = !panel && canManage ? askOf(g) : null;
                      const id = g.lead.reservation_id;
                      const on = picked?.key === g.key;
                      return (
                        <tr
                          key={g.key}
                          aria-selected={on}
                          tabIndex={0}
                          onClick={() => pick(id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") pick(id);
                          }}
                          className={g.section === "cancelled" ? "off" : ""}
                        >
                          <td className="num muted c-no">{pg.start + i + 1}</td>
                          <td>
                            <span className="ref num">{bookingNo(g.lead.ref)}</span>
                            {g.members.length > 1 && (
                              <small className="muted">{g.members.length} خدمات</small>
                            )}
                          </td>
                          <td className="nm">
                            <span className="cut" title={g.lead.customer_name}>
                              {g.lead.customer_name}
                            </span>
                          </td>
                          <td className="nm c-hotel">
                            <span className="cut" title={titleOf(g)}>
                              {titleOf(g)}
                            </span>
                          </td>
                          <td className="num c-in" data-label="الدخول">
                            {g.start ? shortDay(g.start) : "—"}
                          </td>
                          <td className="num c-out" data-label="الخروج">
                            {g.end ? shortDay(g.end) : "—"}
                          </td>
                          <td className="num b c-total" data-label="الإجمالي">
                            {g.money.map((m) => (
                              <span key={m.currency} className="block">
                                {formatMoney(m.due, m.currency)}
                              </span>
                            ))}
                          </td>
                          {!panel && (
                            <td className="num good c-paid" data-label="المدفوع">
                              {g.money.map((m) => (
                                <span key={m.currency} className="block">
                                  {formatMoney(m.paid, m.currency)}
                                </span>
                              ))}
                            </td>
                          )}
                          {!panel && (
                            <td className="num" data-label="المتبقي">
                              {g.money.map((m) => (
                                <span
                                  key={m.currency}
                                  className={`block ${leftWithExtra(m) > 0 ? "bad" : ""}`}
                                >
                                  {formatMoney(leftWithExtra(m), m.currency)}
                                  {(m.extra ?? 0) > 0 && m.outstanding >= -0.005 && (
                                    <small className="block muted">
                                      منها {formatMoney(m.extra!, m.currency)} زيادة رصيد
                                    </small>
                                  )}
                                </span>
                              ))}
                            </td>
                          )}
                          {!panel && (
                            <td>
                              <span className={`ws-badge ${pw.tone}`}>{pw.label}</span>
                            </td>
                          )}
                          <td className="c-act" onClick={(e) => e.stopPropagation()}>
                            <span className="acts">
                              <button
                                type="button"
                                className={`ws-act ${on ? "on" : ""}`}
                                onClick={() => pick(id)}
                                title="تعديل سريع — يفتح جنب الجدول"
                              >
                                <PanelRight aria-hidden /> <span className="lbl">سريع</span>
                              </button>
                              <button
                                type="button"
                                className="ws-act"
                                onClick={() => guard(() => p.onFull(id))}
                                title="تعديل كامل — صفحة الحجز"
                              >
                                <Maximize2 aria-hidden /> <span className="lbl">كامل</span>
                              </button>
                              {dep && (
                                <button
                                  type="button"
                                  className="ws-act"
                                  disabled={!dep.s}
                                  onClick={() =>
                                    dep.s && setDeposit({ s: dep.s, title: dep.title })
                                  }
                                  title={dep.s ? "طلب تحويل للمورد" : dep.why}
                                >
                                  <Send aria-hidden /> <span className="lbl">تحويل للمورد</span>
                                </button>
                              )}
                            </span>
                          </td>
                          {!panel && (
                            <td className="muted" data-label="الموظف">
                              {g.lead.created_by_name || "—"}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="ws-foot2">
                <span>
                  إجمالي <b className="num">{ordered.length}</b> حجز
                </span>
                {pg.pages > 1 && (
                  <nav className="ws-pg" aria-label="الصفحات">
                    <button
                      type="button"
                      disabled={pg.page <= 1}
                      onClick={() => setPage(pg.page - 1)}
                      aria-label="الصفحة اللي قبل"
                    >
                      <ChevronRight />
                    </button>
                    {pageButtons(pg.page, pg.pages).map((n, i) =>
                      n === 0 ? (
                        <span key={`g${i}`}>…</span>
                      ) : (
                        <button
                          key={n}
                          type="button"
                          className="num"
                          aria-current={n === pg.page ? "page" : undefined}
                          onClick={() => setPage(n)}
                        >
                          {n}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      disabled={pg.page >= pg.pages}
                      onClick={() => setPage(pg.page + 1)}
                      aria-label="الصفحة اللي بعد"
                    >
                      <ChevronLeft />
                    </button>
                  </nav>
                )}
                <label className="ws-sel slim">
                  <span className="k">لكل صفحة</span>
                  <select
                    value={size}
                    onChange={(e) => (setSize(Number(e.target.value)), setPage(1))}
                  >
                    {PAGE_SIZES.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
        </section>
      </div>

      <AlertDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)}>
        <AlertDialogContent dir="rtl">
          <AlertDialogTitle>فيه تعديلات ما اتحفظتش</AlertDialogTitle>
          <AlertDialogDescription>
            عدّلت في الحجز ده ولسه ما حفظتش. تحب تحفظ الأول، ولا تسيب التعديلات وتكمل؟
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>ارجع للحجز</AlertDialogCancel>
            <AlertDialogAction
              className="bg-transparent text-bad border border-bad/50 hover:bg-bad/10"
              onClick={() => {
                const then = ask;
                setAsk(null);
                control.current?.discard();
                then?.();
              }}
            >
              سيبها ومتحفظش
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                const then = ask;
                setAsk(null);
                void control.current?.save().then((ok) => {
                  if (ok) then?.();
                });
              }}
            >
              احفظ وكمّل
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {deposit && (
        <QuickDepositDialog s={deposit.s} title={deposit.title} onClose={() => setDeposit(null)} />
      )}
    </div>
  );
}
