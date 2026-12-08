// «متابعة التحصيل» (`/receivables`) in the owner's reference look (2026-12-05: «نسخة من الصورة دي … في كل حاجة حتى
// الألوان»): toolbar, five cards, the aging analysis (stacked bar + donut), and one row per customer that opens in place
// on his details, open bookings and actions. Every figure comes from `receivables()` (unchanged) and
// `receivables_meta` (types, booking day / seller, confirmed collections); payments go through the existing
// «سداد مديونية» dialog, WhatsApp through the existing reminder (prepared message, the employee sends it), promises /
// notes / instalments as before. Pure helpers in `board.ts`.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Plus,
  RotateCcw,
  Search,
  StickyNote,
  Tag,
  User,
  UserRound,
  Users,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { TextField } from "@/components/app/ui";
import { FormDialog } from "@/components/app/FormDialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormError, NoAccess } from "@/features/master-data/components";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { useCompany } from "@/features/company/api";
import { waLink, waNumber } from "@/features/documents/model";
import { downloadText, toCsv } from "@/features/ledger/model";
import { chequesQuery } from "@/features/cheques/api";
import { coverByParty } from "@/features/cheques/model";
import {
  debtPlansQuery,
  logCollection,
  notesQuery,
  rcvKeys,
  receivablesMetaQuery,
  receivablesQuery,
} from "./api";
import { PayDebtDialog, PlanDialog, PlanItems } from "./DebtPlan";
import { StatementDialog } from "@/features/statements/StatementDialog";
import { overdueUnconfirmed, reminderText, type CustomerDebt } from "./model";
import {
  AGES,
  SEGMENT_WORD,
  STATUS_OPTIONS,
  boardTotals,
  buildBoard,
  filterBoard,
  monthStart,
  pct,
  sortBoard,
  statusText,
  type Age,
  type BoardFilters,
  type BoardRow,
  type BoardSort,
} from "./board";

const PAGE = 25;
/** «الترتيب» (owner 2026-12-05: «فلتر بأكبر مديونية على حد») */
const SORTS: [string, string][] = [
  ["status:desc", "الأكثر تأخيراً"],
  ["total:desc", "أكبر مديونية"],
  ["total:asc", "أقل مديونية"],
  ["bookings:desc", "أكتر حجوزات"],
  ["name:asc", "الاسم"],
];
const EMPTY: BoardFilters = { q: "", status: "", age: "", segment: "", owner: "" };

/** the existing dialogs take the older per-customer shape */
const asDebt = (c: BoardRow): CustomerDebt => ({
  key: c.key,
  customer_id: c.customer_id,
  name: c.name,
  phone: c.phone,
  payment_mode: c.payment_mode,
  currency: c.currency,
  total: c.total,
  late: c.ages.late7 + c.ages.late30 + c.ages.late30p,
  buckets: { upcoming: 0, d30: 0, d60: 0, d90: 0, d90p: 0 },
  maxLate: c.worst ?? 0,
  bookings: c.bookings,
  lastReminder: null,
  promise: c.promise,
  tentative: c.tentative,
});

const num = (v: number) => new Intl.NumberFormat("en-EG", { maximumFractionDigits: 0 }).format(v);
const money = (v: number, cur: string) => `${cur} ${num(v)}`;
const compact = (v: number) =>
  Math.abs(v) >= 1e6
    ? `${(v / 1e6).toFixed(2).replace(/\.?0+$/, "")}M`
    : Math.abs(v) >= 1e3
      ? `${(v / 1e3).toFixed(1).replace(/\.0$/, "")}K`
      : num(v);

export function CollectionBoard() {
  const { allows } = useAuth();
  const can = allows("finance.view") || allows("receipts.create");
  const company = useCompany();
  const qc = useQueryClient();
  const today = todayCairo();
  const [range, setRange] = useState({ from: monthStart(today), to: today });
  const rows = useQuery({ ...receivablesQuery, enabled: can });
  const meta = useQuery({ ...receivablesMetaQuery(range.from, range.to), enabled: can });
  const notes = useQuery({ ...notesQuery(""), enabled: can });
  const plans = useQuery({ ...debtPlansQuery, enabled: can });
  const cheques = useQuery({ ...chequesQuery(""), enabled: can });
  const cover = useMemo(() => coverByParty(cheques.data ?? []), [cheques.data]);
  const [cur, setCur] = useState("EGP");
  const [noTentative, setNoTentative] = useState(false);
  const [f, setF] = useState<BoardFilters>(EMPTY);
  const [sort, setSort] = useState<{ key: BoardSort; dir: "asc" | "desc" }>({
    key: "status",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"table" | "cards">("table");
  const [dialog, setDialog] = useState<{ c: BoardRow; kind: "promise" | "note" } | null>(null);
  const [action, setAction] = useState<{ c: BoardRow; kind: "plan" | "pay" } | null>(null);
  const [picker, setPicker] = useState(false);
  // «عرض كشف حساب»: the statement paper in a dialog, not the old page (owner 2026-12-05)
  const [statement, setStatement] = useState<BoardRow | null>(null);

  const board = useMemo(
    () =>
      buildBoard(
        (rows.data ?? []).filter(
          (r) => r.currency === cur && (!noTentative || r.status !== "pending_confirmation"),
        ),
        meta.data,
        notes.data ?? [],
        today,
      ),
    [rows.data, meta.data, notes.data, cur, noTentative, today],
  );
  const shown = useMemo(
    () => sortBoard(filterBoard(board, f, today), sort.key, sort.dir),
    [board, f, today, sort],
  );
  const t = useMemo(() => boardTotals(shown, today), [shown, today]);
  const owners = useMemo(
    () => [...new Set(board.flatMap((c) => c.owners))].sort((a, b) => a.localeCompare(b, "ar")),
    [board],
  );
  const segments = useMemo(() => [...new Set(board.map((c) => c.segment))], [board]);
  const currencies = useMemo(
    () => [...new Set((rows.data ?? []).map((r) => r.currency))],
    [rows.data],
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const pg = Math.min(page, pages);
  const pageRows = shown.slice((pg - 1) * PAGE, pg * PAGE);
  const planOf = (c: BoardRow) =>
    plans.data?.find((p) => p.party_id === c.customer_id && p.currency === c.currency);

  useEffect(() => setPage(1), [f, cur, noTentative]);

  const remind = useMutation({
    mutationFn: (c: BoardRow) =>
      logCollection({
        party: c.customer_id ?? "",
        kind: "reminder",
        note: "واتساب",
        amount: c.total,
        currency: c.currency,
        refs: c.bookings.map((b) => b.ref),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: rcvKeys.all }),
  });

  if (!can) return <NoAccess what="متابعة التحصيل" />;

  const set = (patch: Partial<BoardFilters>) => setF((x) => ({ ...x, ...patch }));
  const filtered =
    f.q !== "" || f.status !== "" || f.age !== "" || f.segment !== "" || f.owner !== "";
  const sortBy = (key: BoardSort) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));

  // the existing reminder: the message is written with the bookings, amounts and bank, WhatsApp opens with it and
  // the employee sends it himself; the reminder is logged as before
  const whatsapp = (c: BoardRow) => {
    if (!c.customer_id) return;
    if (!waNumber(c.phone)) {
      toast.error("مفيش رقم موبايل صالح للعميل ده — زوّده من «العملاء والموردون»");
      return;
    }
    const text = reminderText(asDebt(c), company.name, company.bank_details, dateAr);
    window.open(waLink(c.phone, text), "_blank", "noopener");
    remind.mutate(c);
  };

  const exportCsv = () =>
    downloadText(
      toCsv(
        [
          "العميل",
          "النوع",
          "التليفون",
          "الحجز",
          "تاريخ الحجز",
          "الخدمة",
          "تاريخ الاستحقاق",
          "الحالة",
          "الإجمالي",
          "المدفوع",
          "المتبقي",
          "العملة",
          "الموظف",
        ],
        shown.flatMap((c) =>
          c.bookings.map((b) => [
            c.name,
            SEGMENT_WORD[c.segment] ?? "",
            c.phone ?? "",
            b.ref,
            b.created_on ?? "",
            b.title ?? "",
            b.start_date ?? "",
            AGES.find((a) => a.key === b.age)?.label ?? "",
            b.due,
            b.paid,
            b.outstanding,
            b.currency,
            b.seller_name ?? "",
          ]),
        ),
      ),
      `متابعة التحصيل ${today}.csv`,
    );

  const error = rows.error ?? meta.error;
  const loading = !rows.data;

  return (
    <div className="vxcb" dir="rtl">
      <style>{CB_CSS}</style>

      <header className="cb-head">
        <div className="cb-titles">
          <h1>
            متابعة التحصيل <Database aria-hidden />
          </h1>
          <p>متابعة أرصدة العملاء وعمليات التحصيل، وإدارة المتأخرات وفق فترات الاستحقاق.</p>
        </div>
        <div className="cb-tools">
          <label className="cb-sel" title="فترة الاستحقاق">
            <CalendarDays aria-hidden />
            <select value={f.age} onChange={(e) => set({ age: e.target.value as Age | "" })}>
              <option value="">فترة الاستحقاق</option>
              {AGES.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </select>
            <ChevronDown className="cv" aria-hidden />
          </label>
          <label className="cb-sel" title="حالة التحصيل">
            <Tag aria-hidden />
            <select
              value={f.status}
              onChange={(e) => set({ status: e.target.value as BoardFilters["status"] })}
            >
              {STATUS_OPTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <ChevronDown className="cv" aria-hidden />
          </label>
          <label className="cb-sel" title="نوع العميل">
            <Users aria-hidden />
            <select value={f.segment} onChange={(e) => set({ segment: e.target.value })}>
              <option value="">كل العملاء</option>
              {segments.map((s) => (
                <option key={s} value={s}>
                  {SEGMENT_WORD[s] ?? s}
                </option>
              ))}
            </select>
            <ChevronDown className="cv" aria-hidden />
          </label>
          <label className="cb-sel" title="الترتيب">
            <ArrowDown aria-hidden />
            <select
              value={`${sort.key}:${sort.dir}`}
              onChange={(e) => {
                const [key, dir] = e.target.value.split(":") as [BoardSort, "asc" | "desc"];
                setSort({ key, dir });
              }}
            >
              {SORTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
              {!SORTS.some(([v]) => v === `${sort.key}:${sort.dir}`) && (
                <option value={`${sort.key}:${sort.dir}`}>ترتيب من الجدول</option>
              )}
            </select>
            <ChevronDown className="cv" aria-hidden />
          </label>
          <label className="cb-sel" title="الموظف المسؤول">
            <User aria-hidden />
            <select value={f.owner} onChange={(e) => set({ owner: e.target.value })}>
              <option value="">كل الموظفين</option>
              {owners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
            <ChevronDown className="cv" aria-hidden />
          </label>
          <div className="cb-range" title="فترة التحصيل (للكارت «تم تحصيله خلال الفترة»)">
            <CalendarRange aria-hidden />
            <input
              type="date"
              aria-label="من"
              value={range.from}
              max={range.to}
              onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))}
            />
            <span aria-hidden>–</span>
            <input
              type="date"
              aria-label="إلى"
              value={range.to}
              min={range.from}
              max={today}
              onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))}
            />
          </div>
          <button
            type="button"
            className="cb-btn ghost"
            onClick={exportCsv}
            disabled={!shown.length}
          >
            <Download aria-hidden /> تصدير
          </button>
          <button type="button" className="cb-btn pri" onClick={() => setPicker(true)}>
            <Plus aria-hidden /> تسجيل سداد جديد
          </button>
        </div>
      </header>

      {error ? (
        <div className="cb-card cb-err" role="alert">
          {error instanceof Error ? error.message : "تعذر تحميل البيانات."}
        </div>
      ) : null}

      <section className="cb-kpis" aria-label="ملخص التحصيل">
        <Kpi
          tone="acc"
          strong
          icon={Wallet}
          title="إجمالي المستحق"
          value={loading ? null : money(t.total, cur)}
          sub={loading ? "" : `${t.customers} عميل`}
          on={!f.status && !f.age}
          onClick={() => set({ status: "", age: "" })}
        />
        <Kpi
          tone="bad"
          icon={AlertTriangle}
          title="متأخر (أكثر من 7 أيام)"
          value={loading ? null : money(t.late, cur)}
          sub={loading ? "" : `${pct(t.late, t.total)}% من المستحق`}
          on={f.status === "late"}
          onClick={() => set({ status: f.status === "late" ? "" : "late", age: "" })}
        />
        <Kpi
          tone="warn"
          icon={CalendarClock}
          title="مستحق قريباً (≤ 7 أيام)"
          value={loading ? null : money(t.soon, cur)}
          sub={loading ? "" : `${pct(t.soon, t.total)}% من المستحق`}
          on={f.age === "soon"}
          onClick={() => set({ age: f.age === "soon" ? "" : "soon", status: "" })}
        />
        <Kpi
          tone="good"
          icon={Coins}
          title="تم تحصيله خلال الفترة"
          value={meta.data ? money(t.collected, cur) : null}
          sub={
            meta.data ? (
              t.collectedChange === null ? (
                <span>{`${dateAr(range.from)} – ${dateAr(range.to)}`}</span>
              ) : (
                <span className={t.collectedChange >= 0 ? "up" : "down"}>
                  {t.collectedChange >= 0 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}
                  {`${t.collectedChange >= 0 ? "+" : ""}${t.collectedChange}% عن الفترة اللي قبلها`}
                </span>
              )
            ) : (
              ""
            )
          }
        />
        <Kpi
          tone="acc"
          icon={Users}
          title="عملاء بحاجة لمتابعة"
          value={loading ? null : String(t.follow)}
          sub={loading ? "" : "متأخرين ومحدش كلّمهم من أكتر من 7 أيام"}
          on={f.status === "follow"}
          onClick={() => set({ status: f.status === "follow" ? "" : "follow", age: "" })}
        />
      </section>

      <Aging
        totals={t}
        cur={cur}
        age={f.age}
        onAge={(age) => set({ age: f.age === age ? "" : age })}
      />

      <section className="cb-card cb-list" aria-label="قائمة العملاء">
        <div className="cb-listhead">
          <h2>
            <Users aria-hidden /> قائمة العملاء <span className="num">({shown.length} عميل)</span>
          </h2>
          <div className="cb-listtools">
            {currencies.length > 1 && (
              <div className="cb-seg" role="group" aria-label="العملة">
                {currencies.map((c) => (
                  <button key={c} type="button" aria-pressed={c === cur} onClick={() => setCur(c)}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            <label className="cb-check">
              <input
                type="checkbox"
                checked={noTentative}
                onChange={(e) => setNoTentative(e.target.checked)}
              />
              من غير اللي لسه ماتأكدتش
            </label>
            {filtered && (
              <button type="button" className="cb-btn ghost sm" onClick={() => setF(EMPTY)}>
                <RotateCcw aria-hidden /> مسح الفلاتر
              </button>
            )}
            <label className="cb-search">
              <Search aria-hidden />
              <input
                value={f.q}
                onChange={(e) => set({ q: e.target.value })}
                placeholder="بحث داخل العملاء… الاسم، التليفون أو رقم الحجز"
                aria-label="بحث داخل العملاء"
              />
              {f.q && (
                <button type="button" aria-label="مسح البحث" onClick={() => set({ q: "" })}>
                  <X />
                </button>
              )}
            </label>
            <div className="cb-seg icons" role="group" aria-label="شكل العرض">
              <button
                type="button"
                aria-pressed={view === "table"}
                aria-label="جدول"
                onClick={() => setView("table")}
              >
                <List />
              </button>
              <button
                type="button"
                aria-pressed={view === "cards"}
                aria-label="كروت"
                onClick={() => setView("cards")}
              >
                <LayoutGrid />
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="cb-skel" aria-busy>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="cb-empty">
            <Coins aria-hidden />
            <p>{filtered ? "مفيش عملاء على الفلاتر دي." : "مفيش فلوس على حد. 🎉"}</p>
            {filtered && (
              <button type="button" className="cb-btn ghost" onClick={() => setF(EMPTY)}>
                <RotateCcw aria-hidden /> مسح الفلاتر
              </button>
            )}
          </div>
        ) : (
          <>
            <div className={cn("cb-tablewrap", view === "cards" && "as-cards")}>
              <table className="cb-table">
                <thead>
                  <tr>
                    <th className="c-n">#</th>
                    <Th icon={UserRound} k="name" sort={sort} on={sortBy}>
                      العميل
                    </Th>
                    <th>
                      <span className="th">
                        <Phone aria-hidden /> الهاتف
                      </span>
                    </th>
                    <Th icon={CalendarDays} k="bookings" sort={sort} on={sortBy}>
                      عدد الحجوزات
                    </Th>
                    <Th icon={Database} k="total" sort={sort} on={sortBy}>
                      إجمالي المستحق
                    </Th>
                    <Th icon={Tag} k="status" sort={sort} on={sortBy}>
                      فترة الاستحقاق / الحالة
                    </Th>
                    <Th icon={CalendarDays} k="contact" sort={sort} on={sortBy}>
                      آخر تواصل
                    </Th>
                    <Th icon={User} k="owner" sort={sort} on={sortBy}>
                      الموظف المسؤول
                    </Th>
                    <th className="c-act">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((c, i) => {
                    const isOpen = open === c.key;
                    const x = cover.get(`${c.customer_id}|${c.currency}`);
                    return (
                      <Fragment key={c.key}>
                        <tr
                          className={cn("cb-row", isOpen && "open")}
                          aria-expanded={isOpen}
                          tabIndex={0}
                          onClick={() => setOpen(isOpen ? null : c.key)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setOpen(isOpen ? null : c.key);
                            }
                          }}
                        >
                          <td className="c-n">
                            <span className="num">{(pg - 1) * PAGE + i + 1}</span>
                            <ChevronDown className={cn("chev", isOpen && "up")} aria-hidden />
                          </td>
                          <td className="c-name">
                            <span className="who">
                              <Building2 aria-hidden />
                              <span>
                                <b>{c.name}</b>
                                <small>
                                  عميل {SEGMENT_WORD[c.segment] ?? "شركة"}
                                  {c.payment_mode === "credit" ? " · كريديت" : ""}
                                </small>
                              </span>
                            </span>
                          </td>
                          <td data-label="الهاتف">
                            <span className="phone num" dir="ltr">
                              {c.phone ?? "—"}
                              {c.phone ? <Phone aria-hidden /> : null}
                            </span>
                          </td>
                          <td data-label="عدد الحجوزات" className="num b">
                            {c.bookingCount}
                          </td>
                          <td data-label="إجمالي المستحق" className="c-total">
                            <b className="num">{money(c.total, c.currency)}</b>
                            {x && x.amount > 0 && (
                              <small className="info">مغطاة بشيكات {num(x.amount)}</small>
                            )}
                            {x && x.bounced > 0 && (
                              <small className="bad">شيكات مرتدة {num(x.bounced)}</small>
                            )}
                          </td>
                          <td data-label="الحالة">
                            <StatusPill c={c} />
                          </td>
                          <td data-label="آخر تواصل">
                            {c.lastContact ? (
                              <span className="contact">
                                <MessageCircle aria-hidden />
                                <span className="num">
                                  {dateAr(c.lastContact.created_at.slice(0, 10))}
                                </span>
                              </span>
                            ) : (
                              <span className="muted">لسه</span>
                            )}
                            {c.promise && (
                              <small className="info">
                                وعد يدفع {dateAr(c.promise.promised_date)}
                              </small>
                            )}
                          </td>
                          <td data-label="الموظف" className="b">
                            {c.owner ?? <span className="muted">—</span>}
                          </td>
                          <td className="c-act" onClick={(e) => e.stopPropagation()}>
                            <span className="acts">
                              {c.status === "late" ? (
                                <button
                                  type="button"
                                  className="cb-btn wa"
                                  disabled={!c.customer_id}
                                  onClick={() => whatsapp(c)}
                                >
                                  <MessageCircle aria-hidden /> مراسلة واتساب
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="cb-btn wa"
                                  disabled={!c.customer_id}
                                  onClick={() => setAction({ c, kind: "pay" })}
                                >
                                  <CreditCard aria-hidden /> تسجيل سداد
                                </button>
                              )}
                              <RowMenu
                                c={c}
                                planned={!!planOf(c)}
                                onPay={() => setAction({ c, kind: "pay" })}
                                onWhatsapp={() => whatsapp(c)}
                                onPromise={() => setDialog({ c, kind: "promise" })}
                                onNote={() => setDialog({ c, kind: "note" })}
                                onPlan={() => setAction({ c, kind: "plan" })}
                                onStatement={() => setStatement(c)}
                              />
                            </span>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="cb-open">
                            <td colSpan={9}>
                              <Expanded
                                c={c}
                                plan={planOf(c)}
                                onPay={() => setAction({ c, kind: "pay" })}
                                onWhatsapp={() => whatsapp(c)}
                                onPromise={() => setDialog({ c, kind: "promise" })}
                                onNote={() => setDialog({ c, kind: "note" })}
                                onPlan={() => setAction({ c, kind: "plan" })}
                                onStatement={() => setStatement(c)}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="cb-foot">
              <span>
                عرض <b className="num">{(pg - 1) * PAGE + 1}</b> –{" "}
                <b className="num">{Math.min(pg * PAGE, shown.length)}</b> من{" "}
                <b className="num">{shown.length}</b> عميل
              </span>
              {pages > 1 && (
                <nav className="cb-pg" aria-label="الصفحات">
                  <button
                    type="button"
                    disabled={pg <= 1}
                    onClick={() => setPage(pg - 1)}
                    aria-label="اللي قبل"
                  >
                    <ChevronRight />
                  </button>
                  {Array.from({ length: pages }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      className="num"
                      aria-current={i + 1 === pg ? "page" : undefined}
                      onClick={() => setPage(i + 1)}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={pg >= pages}
                    onClick={() => setPage(pg + 1)}
                    aria-label="اللي بعد"
                  >
                    <ChevronLeft />
                  </button>
                </nav>
              )}
            </div>
          </>
        )}
      </section>

      {dialog && dialog.c.customer_id && (
        <NoteDialog c={dialog.c} kind={dialog.kind} onClose={() => setDialog(null)} />
      )}
      {action?.kind === "plan" && action.c.customer_id && (
        <PlanDialog
          party={action.c.customer_id}
          name={action.c.name}
          currency={action.c.currency}
          total={action.c.total}
          plan={planOf(action.c)}
          onClose={() => setAction(null)}
        />
      )}
      {action?.kind === "pay" && action.c.customer_id && (
        <PayDebtDialog
          party={action.c.customer_id}
          name={action.c.name}
          currency={action.c.currency}
          onClose={() => setAction(null)}
        />
      )}
      {statement?.customer_id && (
        <StatementDialog
          party={statement.customer_id}
          currency={statement.currency}
          name={statement.name}
          onClose={() => setStatement(null)}
        />
      )}
      {picker && (
        <PickCustomer
          list={board}
          onClose={() => setPicker(false)}
          onPick={(c) => {
            setPicker(false);
            setAction({ c, kind: "pay" });
          }}
        />
      )}
    </div>
  );
}

function Kpi({
  icon: Icon,
  title,
  value,
  sub,
  tone,
  strong,
  on,
  onClick,
}: {
  icon: typeof Wallet;
  title: string;
  value: string | null;
  sub: ReactNode;
  tone: "acc" | "bad" | "warn" | "good";
  strong?: boolean;
  on?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={cn("ic", tone)}>
        <Icon aria-hidden />
      </span>
      <span className="tx">
        <span className="tt">{title}</span>
        {value === null ? (
          <span className="cb-sk" />
        ) : (
          <b className={cn("vv num", tone === "bad" && "bad", tone === "warn" && "warn")}>
            {value}
          </b>
        )}
        <span className="sb">{sub}</span>
      </span>
    </>
  );
  return onClick ? (
    <button
      type="button"
      className={cn("cb-kpi", strong && "strong")}
      aria-pressed={!!on}
      onClick={onClick}
    >
      {body}
    </button>
  ) : (
    <div className={cn("cb-kpi", strong && "strong")}>{body}</div>
  );
}

/** «ملخص أعمار المستحقات» (stacked bar) + «توزيع الأعمار» (donut with legend); a piece filters the list */
function Aging({
  totals,
  cur,
  age,
  onAge,
}: {
  totals: ReturnType<typeof boardTotals>;
  cur: string;
  age: Age | "";
  onAge: (a: Age) => void;
}) {
  const parts = AGES.map((a) => ({
    ...a,
    v: totals.ages[a.key],
    p: pct(totals.ages[a.key], totals.total),
  }));
  const shown = parts.filter((x) => x.v > 0.004);
  // the donut: one arc per group, drawn with stroke-dasharray on a circle of circumference 100
  let acc = 0;
  return (
    <section className="cb-card cb-aging" aria-label="أعمار المستحقات">
      <div className="bar">
        <h2>
          <BarChart3 aria-hidden /> ملخص أعمار المستحقات
        </h2>
        {totals.total > 0 ? (
          <div className="stack" role="list">
            {shown.map((x) => (
              <button
                key={x.key}
                type="button"
                role="listitem"
                className={cn("seg", x.tone, age === x.key && "on")}
                style={{ flexGrow: Math.max(x.v, totals.total * 0.04) }}
                title={`${x.label}: ${money(x.v, cur)} (${x.p}%)`}
                onClick={() => onAge(x.key)}
              >
                <span className="num">{x.p}%</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">مفيش مستحقات على الفلاتر دي.</p>
        )}
      </div>
      <div className="donut">
        <div className="legend">
          <h3>توزيع الأعمار (إجمالي المستحق)</h3>
          <ul>
            {parts.map((x) => (
              <li key={x.key}>
                <button
                  type="button"
                  className={cn(age === x.key && "on")}
                  onClick={() => onAge(x.key)}
                  aria-pressed={age === x.key}
                >
                  <i className={cn("dot", x.tone)} />
                  <span className="lb">{x.label}</span>
                  <span className="am num">{money(x.v, cur)}</span>
                  <span className="pc num">({x.p}%)</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <svg viewBox="0 0 42 42" className="ring" role="img" aria-label="توزيع الأعمار">
          <circle cx="21" cy="21" r="15.915" className="track" />
          {shown.map((x) => {
            const len = (x.v / totals.total) * 100;
            const el = (
              <circle
                key={x.key}
                cx="21"
                cy="21"
                r="15.915"
                className={cn("arc", x.tone)}
                strokeDasharray={`${len} ${100 - len}`}
                strokeDashoffset={25 - acc}
              />
            );
            acc += len;
            return el;
          })}
          <text x="21" y="20.5" className="big">
            {compact(totals.total)}
          </text>
          <text x="21" y="26" className="small">
            {cur}
          </text>
        </svg>
      </div>
    </section>
  );
}

function Th({
  icon: Icon,
  k,
  sort,
  on,
  children,
}: {
  icon: typeof Wallet;
  k: BoardSort;
  sort: { key: BoardSort; dir: "asc" | "desc" };
  on: (k: BoardSort) => void;
  children: ReactNode;
}) {
  const active = sort.key === k;
  return (
    <th aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="th" onClick={() => on(k)}>
        <Icon aria-hidden /> {children}
        {active ? (
          sort.dir === "asc" ? (
            <ArrowUp className="srt" aria-hidden />
          ) : (
            <ArrowDown className="srt" aria-hidden />
          )
        ) : null}
      </button>
    </th>
  );
}

function StatusPill({ c }: { c: BoardRow }) {
  const tone = c.status === "late" ? "bad" : c.status === "soon" ? "warn" : "good";
  const Icon = c.status === "late" ? AlertTriangle : CalendarDays;
  return (
    <span className={cn("cb-pill", tone)}>
      <Icon aria-hidden /> {statusText(c)}
    </span>
  );
}

function RowMenu({
  c,
  planned,
  onPay,
  onWhatsapp,
  onPromise,
  onNote,
  onPlan,
  onStatement,
}: {
  c: BoardRow;
  planned: boolean;
  onPay: () => void;
  onWhatsapp: () => void;
  onPromise: () => void;
  onNote: () => void;
  onPlan: () => void;
  onStatement: () => void;
}) {
  const off = !c.customer_id;
  return (
    <DropdownMenu dir="rtl">
      <DropdownMenuTrigger asChild>
        <button type="button" className="cb-more" aria-label={`إجراءات ${c.name}`}>
          <MoreHorizontal />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem disabled={off} onSelect={onPay}>
          <CreditCard className="size-4" /> تسجيل سداد
        </DropdownMenuItem>
        <DropdownMenuItem disabled={off} onSelect={onWhatsapp}>
          <MessageCircle className="size-4" /> مراسلة واتساب
        </DropdownMenuItem>
        <DropdownMenuItem disabled={off} onSelect={onPromise}>
          <CalendarCheck className="size-4" /> وعد بالدفع
        </DropdownMenuItem>
        <DropdownMenuItem disabled={off} onSelect={onNote}>
          <StickyNote className="size-4" /> ملاحظة
        </DropdownMenuItem>
        <DropdownMenuItem disabled={off} onSelect={onPlan}>
          <CalendarRange className="size-4" /> {planned ? "عدّل الأقساط" : "قسّط المديونية"}
        </DropdownMenuItem>
        {c.customer_id && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onStatement}>
              <FileText className="size-4" /> عرض كشف حساب
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/customer" search={{ id: c.customer_id } as never}>
                <ExternalLink className="size-4" /> صفحة العميل
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** the opened row: «تفاصيل العميل» · «الحجوزات المفتوحة» · «إجراءات» */
function Expanded({
  c,
  plan,
  onPay,
  onWhatsapp,
  onPromise,
  onNote,
  onPlan,
  onStatement,
}: {
  c: BoardRow;
  plan: Parameters<typeof PlanItems>[0]["plan"] | undefined;
  onPay: () => void;
  onWhatsapp: () => void;
  onPromise: () => void;
  onNote: () => void;
  onPlan: () => void;
  onStatement: () => void;
}) {
  const today = todayCairo();
  const notes = useQuery({ ...notesQuery(c.customer_id ?? ""), enabled: !!c.customer_id });
  const off = !c.customer_id;
  return (
    <div className="cb-exp">
      <section className="p det">
        <h3>
          <Building2 aria-hidden /> تفاصيل العميل
        </h3>
        <dl>
          <div>
            <dt>
              <UserRound aria-hidden />
            </dt>
            <dd>
              {c.customer_id ? (
                <Link to="/customer" search={{ id: c.customer_id } as never} className="nm">
                  {c.name}
                </Link>
              ) : (
                <b>{c.name}</b>
              )}
              <small>عميل {SEGMENT_WORD[c.segment] ?? "شركة"}</small>
            </dd>
          </div>
          <div>
            <dt>
              <Phone aria-hidden />
            </dt>
            <dd>
              هاتف:{" "}
              <span className="num" dir="ltr">
                {c.phone ?? "—"}
              </span>
            </dd>
          </div>
          <div>
            <dt>
              <Wallet aria-hidden />
            </dt>
            <dd>
              الرصيد الحالي: <b className="num">{money(c.total, c.currency)}</b>
            </dd>
          </div>
          <div>
            <dt>
              <CalendarDays aria-hidden />
            </dt>
            <dd>
              عدد الحجوزات: <b className="num">{c.bookingCount}</b>
            </dd>
          </div>
          {c.tentative > 0 && (
            <div>
              <dt>
                <CalendarClock aria-hidden />
              </dt>
              <dd className="warn">منهم تحت تأكيد الفندق: {money(c.tentative, c.currency)}</dd>
            </div>
          )}
          {c.promise && (
            <div>
              <dt>
                <CalendarCheck aria-hidden />
              </dt>
              <dd className="info">
                وعد يدفع {dateAr(c.promise.promised_date)}
                {c.promise.amount ? ` — ${money(c.promise.amount, c.currency)}` : ""}
              </dd>
            </div>
          )}
        </dl>
        {plan && <PlanItems plan={plan} />}
      </section>

      <section className="p bk">
        <h3>
          <CalendarDays aria-hidden /> الحجوزات المفتوحة{" "}
          <span className="num">({c.bookings.length})</span>
        </h3>
        <div className="mini-wrap">
          <table className="mini">
            <thead>
              <tr>
                <th>رقم الحجز</th>
                <th>تاريخ الحجز</th>
                <th>الخدمة</th>
                <th>إجمالي الحجز</th>
                <th>المسدد</th>
                <th>المتبقي</th>
                <th>تاريخ الاستحقاق</th>
              </tr>
            </thead>
            <tbody>
              {c.bookings.map((b) => (
                <tr key={b.reservation_id ?? `opening-${b.currency}`}>
                  <td data-label="رقم الحجز">
                    {b.reservation_id ? (
                      <Link
                        to="/booking-stages"
                        search={{ open: b.reservation_id } as never}
                        className="ref num"
                        dir="ltr"
                      >
                        {b.ref}
                      </Link>
                    ) : (
                      <span className="ref bad">{b.ref}</span>
                    )}
                  </td>
                  <td data-label="تاريخ الحجز" className="num">
                    {b.created_on ? dateAr(b.created_on) : "—"}
                  </td>
                  <td data-label="الخدمة" className="svc">
                    {b.title || "—"}
                    {b.status === "pending_confirmation" && (
                      <small
                        className={
                          overdueUnconfirmed(b.status, b.start_date, today) ? "bad" : "warn"
                        }
                      >
                        {overdueUnconfirmed(b.status, b.start_date, today)
                          ? "ميعاده فات ولسه مستني تأكيد الفندق"
                          : "تحت التأكيد"}
                      </small>
                    )}
                    {!b.reservation_id && <small>بيتحصل كإيداع من صفحة العميل</small>}
                    {(b.at_supplier ?? 0) > 0 && (
                      <small>
                        + {formatMoney(b.at_supplier ?? 0, b.currency)} هيدفعها للفندق / المورد (مش
                        محسوبة هنا)
                      </small>
                    )}
                  </td>
                  <td data-label="إجمالي الحجز" className="num b">
                    {money(b.due, b.currency)}
                  </td>
                  <td data-label="المسدد" className="num">
                    {money(b.paid, b.currency)}
                  </td>
                  <td data-label="المتبقي" className="num b">
                    {money(b.outstanding, b.currency)}
                  </td>
                  <td
                    data-label="تاريخ الاستحقاق"
                    className={cn("num", (b.days_late ?? 0) > 0 && "bad")}
                  >
                    {dateAr(b.start_date)}
                    {(b.days_late ?? 0) > 0 && (
                      <small className="bad">متأخر {b.days_late} يوم</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {notes.data && notes.data.length > 0 && (
          <details className="log">
            <summary>سجل المتابعة ({notes.data.length})</summary>
            <ul>
              {notes.data.slice(0, 8).map((n) => (
                <li key={n.id}>
                  <b>
                    {n.kind === "reminder"
                      ? "تذكير واتساب"
                      : n.kind === "promise"
                        ? `وعد يدفع ${dateAr(n.promised_date)}`
                        : "ملاحظة"}
                  </b>
                  {n.note && n.kind !== "reminder" ? ` — ${n.note}` : ""}
                  <small>
                    {dateTimeAr(n.created_at)} · {n.created_by_name ?? ""}
                  </small>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="p act">
        <h3>
          <Zap aria-hidden /> إجراءات
        </h3>
        <button type="button" className="cb-btn pri wide" disabled={off} onClick={onPay}>
          <CreditCard aria-hidden /> تسجيل سداد
        </button>
        <button type="button" className="cb-btn line wide" disabled={off} onClick={onWhatsapp}>
          <MessageCircle aria-hidden /> مراسلة واتساب
        </button>
        {c.customer_id ? (
          <button type="button" className="cb-btn line wide" onClick={onStatement}>
            <FileText aria-hidden /> عرض كشف حساب
          </button>
        ) : null}
        <div className="twin">
          <button type="button" className="cb-btn ghost" disabled={off} onClick={onPromise}>
            <CalendarCheck aria-hidden /> وعد بالدفع
          </button>
          <button type="button" className="cb-btn ghost" disabled={off} onClick={onNote}>
            <StickyNote aria-hidden /> ملاحظة
          </button>
        </div>
        <button type="button" className="cb-btn ghost wide" disabled={off} onClick={onPlan}>
          <CalendarRange aria-hidden /> {plan ? "عدّل الأقساط" : "قسّط المديونية"}
        </button>
      </section>
    </div>
  );
}

/** «تسجيل سداد جديد»: pick the customer, then the existing «سداد مديونية» dialog */
function PickCustomer({
  list,
  onPick,
  onClose,
}: {
  list: readonly BoardRow[];
  onPick: (c: BoardRow) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const f = filterBoard(list, { ...EMPTY, q }, todayCairo()).filter((c) => c.customer_id);
    return [...f].sort((a, b) => b.total - a.total).slice(0, 40);
  }, [list, q]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg gap-3" dir="rtl">
        <DialogTitle>تسجيل سداد جديد</DialogTitle>
        <DialogDescription>اختار العميل، وبعدها سجّل اللي دفعه.</DialogDescription>
        <label className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="اسم العميل، التليفون أو رقم الحجز"
            className="h-10 w-full rounded-lg border bg-background ps-9 pe-3 text-sm"
            aria-label="بحث عن عميل"
          />
        </label>
        <ul className="max-h-[50vh] overflow-y-auto rounded-lg border">
          {rows.length === 0 ? (
            <li className="p-4 text-center text-sm text-muted-foreground">
              مفيش عميل بالاسم ده عليه فلوس.
            </li>
          ) : (
            rows.map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 border-b px-3 py-2.5 text-start text-sm hover:bg-muted/60"
                  onClick={() => onPick(c)}
                >
                  <span>
                    <b className="block">{c.name}</b>
                    <small className="text-muted-foreground" dir="ltr">
                      {c.phone ?? ""}
                    </small>
                  </span>
                  <span className="font-semibold tabular-nums">{money(c.total, c.currency)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function NoteDialog({
  c,
  kind,
  onClose,
}: {
  c: BoardRow;
  kind: "promise" | "note";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState(String(c.total));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      logCollection({
        party: c.customer_id ?? "",
        kind,
        note,
        ...(kind === "promise"
          ? { promised: date, amount: Number(amount) || c.total, currency: c.currency }
          : {}),
        refs: c.bookings.map((b) => b.ref),
      }),
    onSuccess: async () => {
      toast.success("اتسجل");
      await qc.invalidateQueries({ queryKey: rcvKeys.all });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الحفظ"),
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={kind === "promise" ? `${c.name} وعد يدفع` : `ملاحظة على ${c.name}`}
      {...(kind === "promise"
        ? { description: "التاريخ ده بيستخدم في «توقع الكاش» بدل يوم الخدمة." }
        : {})}
      submitLabel="سجّل"
      busy={save.isPending}
      onSubmit={() => {
        setError("");
        save.mutate();
      }}
    >
      {kind === "promise" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="هيدفع يوم"
            type="date"
            min={todayCairo()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <TextField
            label={`المبلغ (${c.currency})`}
            inputMode="decimal"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
      )}
      <TextField
        label={kind === "promise" ? "ملاحظة (اختياري)" : "الملاحظة"}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={1000}
      />
      <FormError message={error} />
    </FormDialog>
  );
}

// the owner's palette (2026-12-05) under .dark; light tokens by default, like the other redesigned pages
const CB_CSS = `
.vxcb{--b-bg:var(--vx-bg);--b-card:var(--vx-surface);--b-card2:var(--vx-surface-2);--b-up:var(--vx-bg-2);--b-line:var(--vx-line);--b-row:var(--vx-divider);
--b-acc:var(--vx-teal);--b-acc2:var(--vx-teal-hover);--b-good:var(--vx-success);--b-warn:var(--vx-warning);--b-amber:#C98A00;--b-orange:#D7702A;--b-bad:var(--vx-danger);
--b-tx:var(--vx-text);--b-tx2:var(--vx-text-2);--b-info:var(--vx-info);--b-okfg:#FFFFFF;--b-glow:rgba(229,88,43,.14);--b-shadow:0 6px 18px rgba(23,23,23,.07);
--b-wa:var(--vx-teal-soft);--b-wafg:var(--vx-teal-hover)}
.dark .vxcb{--b-bg:#0D0D0D;--b-card:#141414;--b-card2:#111111;--b-up:#1A1A1A;--b-line:#2A2A2A;--b-row:#212121;
--b-acc:#FF6A3D;--b-acc2:#E5582B;--b-good:#22C58B;--b-warn:#F3C65B;--b-amber:#F3C65B;--b-orange:#F29B59;--b-bad:#F07878;
--b-tx:#F4F4F4;--b-tx2:#9F9F9F;--b-info:#6CC4F0;--b-okfg:#171717;--b-glow:rgba(255,106,61,.2);--b-shadow:0 10px 28px rgba(0,0,0,.28);
--b-wa:rgba(255,106,61,.12);--b-wafg:#FF7A51}
.vxcb{font-family:"Cairo",var(--font-sans);color:var(--b-tx);background:var(--b-bg);border-radius:16px;padding:16px 16px 22px;display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.vxcb .num{font-variant-numeric:tabular-nums;unicode-bidi:isolate}
.vxcb svg{flex:none}
.vxcb .muted{color:var(--b-tx2)}
.vxcb small{display:block;font-size:11px;font-weight:500;color:var(--b-tx2)}
.vxcb small.info,.vxcb .info{color:var(--b-info)}
.vxcb small.bad,.vxcb .bad{color:var(--b-bad)}
.vxcb small.warn,.vxcb .warn{color:var(--b-warn)}
.cb-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px}
.cb-titles h1{display:flex;align-items:center;gap:10px;font-size:27px;font-weight:800;line-height:1.2}
.cb-titles h1 svg{width:30px;height:30px;color:var(--b-acc)}
.cb-titles p{margin-top:4px;font-size:12.5px;color:var(--b-tx2)}
.cb-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cb-sel{position:relative;display:inline-flex;align-items:center;height:40px;border:1px solid var(--b-line);border-radius:10px;background:var(--b-card);color:var(--b-tx)}
.cb-sel>svg:first-child{position:absolute;inset-inline-start:11px;width:16px;height:16px;color:var(--b-tx2);pointer-events:none}
.cb-sel .cv{position:absolute;inset-inline-end:9px;width:15px;height:15px;color:var(--b-tx2);pointer-events:none}
.cb-sel select{appearance:none;height:100%;background:transparent;border:0;color:inherit;font:inherit;font-size:13px;font-weight:600;padding:0 34px;cursor:pointer;border-radius:10px}
.cb-sel select:focus-visible{outline:2px solid var(--b-acc);outline-offset:1px}
.cb-sel select option{background:var(--b-card);color:var(--b-tx)}
.cb-range{display:inline-flex;align-items:center;gap:6px;height:40px;border:1px solid var(--b-line);border-radius:10px;background:var(--b-card);padding:0 10px;font-size:13px}
.cb-range>svg{width:16px;height:16px;color:var(--b-acc)}
.cb-range input{background:transparent;border:0;color:var(--b-tx);font:inherit;font-size:12.5px;font-weight:600;width:8.6rem;color-scheme:light}
.dark .cb-range input{color-scheme:dark}
.cb-range input:focus-visible{outline:2px solid var(--b-acc);outline-offset:2px;border-radius:4px}
.cb-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:40px;padding:0 16px;border-radius:10px;font-size:13.5px;font-weight:700;border:1px solid var(--b-line);background:var(--b-card);color:var(--b-tx);cursor:pointer;white-space:nowrap;transition:filter .15s,background .15s}
.cb-btn svg{width:17px;height:17px}
.cb-btn:hover:not(:disabled){filter:brightness(1.08)}
.cb-btn:focus-visible{outline:2px solid var(--b-acc);outline-offset:2px}
.cb-btn:disabled{opacity:.5;cursor:not-allowed}
.cb-btn.pri{background:var(--b-acc);border-color:var(--b-acc);color:var(--b-okfg);box-shadow:0 0 18px var(--b-glow)}
.cb-btn.ghost{background:transparent}
.cb-btn.line{background:transparent;border-color:var(--b-tx2)}
.cb-btn.sm{height:34px;padding:0 10px;font-size:12.5px}
.cb-btn.wa{height:34px;padding:0 12px;font-size:12.5px;background:var(--b-wa);border-color:color-mix(in oklab,var(--b-acc) 45%,transparent);color:var(--b-wafg)}
.cb-btn.wide{width:100%}
.cb-card{border:1px solid var(--b-line);border-radius:14px;background:linear-gradient(180deg,var(--b-card),var(--b-card2));box-shadow:var(--b-shadow);min-width:0}
.cb-err{padding:14px;color:var(--b-bad)}
.cb-kpis{display:grid;gap:12px;grid-template-columns:repeat(5,minmax(0,1fr))}
.cb-kpi{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:14px;min-height:96px;padding:14px 16px;border:1px solid var(--b-line);border-radius:14px;background:linear-gradient(180deg,var(--b-card),var(--b-card2));box-shadow:var(--b-shadow);min-width:0}
button.cb-kpi{cursor:pointer}
button.cb-kpi:hover{border-color:var(--b-acc2)}
.cb-kpi:focus-visible{outline:2px solid var(--b-acc);outline-offset:2px}
.cb-kpi.strong,.cb-kpi[aria-pressed=true]{border:1.5px solid var(--b-acc);box-shadow:0 0 20px var(--b-glow)}
.cb-kpi .ic{display:grid;place-items:center;width:46px;height:46px;border-radius:12px;flex:none;background:var(--b-up)}
.cb-kpi .ic svg{width:24px;height:24px}
.cb-kpi .ic.acc svg{color:var(--b-acc)}.cb-kpi .ic.bad{background:color-mix(in oklab,var(--b-bad) 16%,transparent)}.cb-kpi .ic.bad svg{color:var(--b-bad)}
.cb-kpi .ic.warn{background:color-mix(in oklab,var(--b-warn) 16%,transparent)}.cb-kpi .ic.warn svg{color:var(--b-warn)}
.cb-kpi .ic.good svg{color:var(--b-good)}
.cb-kpi .tx{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}
.cb-kpi .tt{font-size:13px;font-weight:700}
.cb-kpi .vv{font-size:21px;font-weight:800;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cb-kpi .vv.bad{color:var(--b-bad)}.cb-kpi .vv.warn{color:var(--b-warn)}
.cb-kpi .sb{font-size:11px;color:var(--b-tx2)}
.cb-kpi .sb .up,.cb-kpi .sb .down{display:inline-flex;align-items:center;gap:3px;font-weight:700}
.cb-kpi .sb .up{color:var(--b-good)}.cb-kpi .sb .down{color:var(--b-bad)}
.cb-kpi .sb svg{width:12px;height:12px}
.cb-sk{display:block;height:24px;width:70%;border-radius:6px;background:var(--b-up);animation:cbp 1.2s ease-in-out infinite}
@keyframes cbp{50%{opacity:.5}}
.cb-aging{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:0;align-items:stretch}
.cb-aging .bar{padding:16px 18px;border-inline-end:1px solid var(--b-line);display:flex;flex-direction:column;gap:22px;justify-content:center}
.cb-aging h2,.cb-aging h3{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:800}
.cb-aging h2 svg{width:20px;height:20px;color:var(--b-acc)}
.cb-aging .stack{display:flex;height:30px;border-radius:9px;overflow:hidden;gap:2px}
.cb-aging .seg{border:0;display:grid;place-items:center;min-width:44px;font-size:12px;font-weight:800;color:#082022;cursor:pointer;transition:filter .15s}
.cb-aging .seg:hover{filter:brightness(1.1)}
.cb-aging .seg.on{outline:2px solid var(--b-tx);outline-offset:-2px}
.cb-aging .seg:focus-visible{outline:2px solid var(--b-tx);outline-offset:-2px}
.seg.good,.arc.good{background:var(--b-good);stroke:var(--b-good)}
.seg.warn,.arc.warn{background:var(--b-warn);stroke:var(--b-warn)}
.seg.amber,.arc.amber{background:#E8B04A;stroke:#E8B04A}
.seg.orange,.arc.orange{background:var(--b-orange);stroke:var(--b-orange)}
.seg.bad,.arc.bad{background:var(--b-bad);stroke:var(--b-bad)}
.cb-aging .donut{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 18px}
.cb-aging .legend{flex:1;min-width:0}
.cb-aging .legend h3{margin-bottom:8px}
.cb-aging .legend ul{display:grid;gap:3px}
.cb-aging .legend button{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:12px minmax(0,1fr) auto auto;align-items:center;gap:8px;width:100%;padding:3px 6px;border-radius:6px;font-size:12px}
.cb-aging .legend button:hover,.cb-aging .legend button.on{background:var(--b-up)}
.cb-aging .legend button:focus-visible{outline:2px solid var(--b-acc)}
.cb-aging .legend .lb{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cb-aging .legend .am{font-weight:700}
.cb-aging .legend .pc{color:var(--b-tx2);font-size:11px}
.cb-aging .dot{display:block;width:10px;height:10px;border-radius:50%}
.dot.good{background:var(--b-good)}.dot.warn{background:var(--b-warn)}.dot.amber{background:#E8B04A}.dot.orange{background:var(--b-orange)}.dot.bad{background:var(--b-bad)}
.cb-aging .ring{width:128px;height:128px;flex:none;transform:rotate(0deg)}
.cb-aging .ring .track{fill:none;stroke:var(--b-up);stroke-width:5}
.cb-aging .ring .arc{fill:none;stroke-width:5;background:none}
.cb-aging .ring text{text-anchor:middle;fill:var(--b-tx);font-family:"Cairo",var(--font-sans)}
.cb-aging .ring .big{font-size:6px;font-weight:800}
.cb-aging .ring .small{font-size:3.6px;font-weight:700;fill:var(--b-tx2)}
.cb-list{padding:14px 10px 8px}
.cb-listhead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:0 6px 12px}
.cb-listhead h2{display:flex;align-items:center;gap:8px;font-size:19px;font-weight:800}
.cb-listhead h2 svg{width:22px;height:22px;color:var(--b-acc)}
.cb-listhead h2 .num{font-size:14px;font-weight:600;color:var(--b-tx2)}
.cb-listtools{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cb-search{position:relative;display:flex;align-items:center;height:38px;min-width:15rem;border:1px solid var(--b-line);border-radius:10px;background:var(--b-card);padding:0 10px;gap:6px}
.cb-search>svg{width:16px;height:16px;color:var(--b-tx2)}
.cb-search input{flex:1;min-width:0;background:transparent;border:0;color:var(--b-tx);font:inherit;font-size:13px}
.cb-search input:focus{outline:none}
.cb-search:focus-within{outline:2px solid var(--b-acc);outline-offset:1px}
.cb-search button{display:grid;place-items:center;color:var(--b-tx2)}
.cb-search button svg{width:15px;height:15px}
.cb-seg{display:inline-flex;border:1px solid var(--b-line);border-radius:10px;overflow:hidden;background:var(--b-card)}
.cb-seg button{height:36px;min-width:42px;padding:0 10px;font-size:12.5px;font-weight:700;color:var(--b-tx2)}
.cb-seg button[aria-pressed=true]{background:var(--b-acc);color:var(--b-okfg)}
.cb-seg button:focus-visible{outline:2px solid var(--b-acc);outline-offset:-2px}
.cb-seg.icons button svg{width:18px;height:18px;margin:auto}
.cb-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--b-tx2);cursor:pointer}
.cb-check input{accent-color:var(--b-acc)}
.cb-tablewrap{overflow-x:auto}
.cb-table{width:100%;min-width:1040px;border-collapse:separate;border-spacing:0;font-size:13px}
.cb-table thead th{height:46px;padding:0 10px;font-size:12.5px;font-weight:700;color:var(--b-tx2);border-top:1px solid var(--b-line);border-bottom:1px solid var(--b-line);background:var(--b-up);text-align:start;white-space:nowrap}
.cb-table thead th:first-child{border-start-start-radius:10px;border-end-start-radius:10px;border-inline-start:1px solid var(--b-line)}
.cb-table thead th:last-child{border-start-end-radius:10px;border-end-end-radius:10px;border-inline-end:1px solid var(--b-line)}
.cb-table .th{display:inline-flex;align-items:center;gap:6px;color:inherit;font:inherit;white-space:nowrap}
.cb-table .th svg{width:16px;height:16px}
.cb-table .th .srt{width:13px;height:13px;color:var(--b-acc)}
.cb-table button.th:focus-visible{outline:2px solid var(--b-acc);border-radius:4px}
.cb-table td{padding:10px;border-bottom:1px solid var(--b-row);vertical-align:middle}
.cb-row{cursor:pointer;transition:background .15s}
.cb-row:hover td{background:color-mix(in oklab,var(--b-acc) 5%,transparent)}
.cb-row:focus-visible{outline:2px solid var(--b-acc);outline-offset:-2px}
.cb-row.open td{background:color-mix(in oklab,var(--b-acc) 8%,transparent);border-top:1.5px solid var(--b-acc);border-bottom-color:transparent}
.cb-row.open td:first-child{border-inline-start:1.5px solid var(--b-acc);border-start-start-radius:10px}
.cb-row.open td:last-child{border-inline-end:1.5px solid var(--b-acc);border-start-end-radius:10px}
.cb-table .c-n{width:58px;white-space:nowrap;color:var(--b-tx2)}
.cb-table .c-n .chev{display:inline-block;width:16px;height:16px;margin-inline-start:6px;vertical-align:-3px;transition:transform .15s}
.cb-table .c-n .chev.up{transform:rotate(180deg);color:var(--b-acc)}
.cb-table .b{font-weight:700}
.cb-table .who{display:inline-flex;align-items:center;gap:10px}
.cb-table .who>svg{width:22px;height:22px;color:var(--b-tx2)}
.cb-table .who b{display:block;font-size:14px;font-weight:800}
.cb-table .phone{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.cb-table .phone svg{width:15px;height:15px;color:var(--b-tx2)}
.cb-table .c-total b{font-size:14.5px;font-weight:800;white-space:nowrap}
.cb-table .contact{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.cb-table .contact svg{width:15px;height:15px;color:var(--b-acc)}
.cb-table .c-act{white-space:nowrap}
.cb-table .acts{display:inline-flex;align-items:center;gap:8px}
.cb-more{display:grid;place-items:center;width:40px;height:34px;border-radius:9px;border:1px solid var(--b-line);background:var(--b-card);color:var(--b-tx)}
.cb-more:focus-visible{outline:2px solid var(--b-acc)}
.cb-more svg{width:18px;height:18px}
.cb-pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap;border:1px solid}
.cb-pill svg{width:15px;height:15px}
.cb-pill.bad{color:var(--b-bad);border-color:color-mix(in oklab,var(--b-bad) 45%,transparent);background:color-mix(in oklab,var(--b-bad) 14%,transparent)}
.cb-pill.warn{color:var(--b-warn);border-color:color-mix(in oklab,var(--b-warn) 45%,transparent);background:color-mix(in oklab,var(--b-warn) 13%,transparent)}
.cb-pill.good{color:var(--b-good);border-color:color-mix(in oklab,var(--b-good) 40%,transparent);background:color-mix(in oklab,var(--b-good) 12%,transparent)}
.cb-open td{padding:0 0 12px;border-bottom:1px solid var(--b-row)}
.cb-open>td{background:color-mix(in oklab,var(--b-acc) 4%,transparent);border-inline:1.5px solid var(--b-acc);border-bottom:1.5px solid var(--b-acc);border-end-start-radius:10px;border-end-end-radius:10px}
.cb-exp{display:grid;grid-template-columns:minmax(220px,1fr) minmax(0,2.4fr) minmax(200px,.9fr);gap:12px;padding:8px 12px 4px}
.cb-exp .p{border:1px solid var(--b-line);border-radius:12px;background:var(--b-card);padding:12px 14px;min-width:0;display:flex;flex-direction:column;gap:10px}
.cb-exp h3{display:flex;align-items:center;gap:8px;font-size:14.5px;font-weight:800}
.cb-exp h3 svg{width:18px;height:18px;color:var(--b-acc)}
.cb-exp dl{display:grid;gap:9px}
.cb-exp dl>div{display:flex;align-items:flex-start;gap:9px;font-size:13px}
.cb-exp dt svg{width:16px;height:16px;color:var(--b-tx2);margin-top:2px}
.cb-exp dd .nm{font-weight:800;color:var(--b-tx);text-decoration:underline;text-decoration-color:var(--b-line);text-underline-offset:3px}
.cb-exp dd .nm:hover{color:var(--b-acc)}
.cb-exp .mini-wrap{overflow-x:auto}
.cb-exp .mini{width:100%;border-collapse:collapse;font-size:12.5px}
.cb-exp .mini th{height:32px;padding:0 8px;background:var(--b-up);font-size:11.5px;font-weight:700;color:var(--b-tx2);text-align:start;white-space:nowrap}
.cb-exp .mini td{padding:7px 8px;border-bottom:1px solid var(--b-row);white-space:nowrap}
.cb-exp .mini td.svc{white-space:normal;min-width:9rem}
.cb-exp .mini .ref{font-weight:800;color:var(--b-acc)}
.cb-exp .mini .ref.bad{color:var(--b-bad)}
.cb-exp .log summary{cursor:pointer;font-size:12.5px;font-weight:700;color:var(--b-tx2)}
.cb-exp .log ul{display:grid;gap:5px;margin-top:6px;font-size:12px}
.cb-exp .log li{border:1px solid var(--b-row);border-radius:8px;padding:6px 8px}
.cb-exp .act .twin{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.cb-exp .act .twin .cb-btn{padding:0 8px;font-size:12.5px}
.cb-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 8px 4px;font-size:12.5px;color:var(--b-tx2)}
.cb-pg{display:flex;gap:4px}
.cb-pg button{min-width:34px;height:34px;border-radius:9px;border:1px solid var(--b-line);background:var(--b-card);color:var(--b-tx);font-size:12.5px;font-weight:700;display:grid;place-items:center}
.cb-pg button svg{width:16px;height:16px}
.cb-pg button[aria-current=page]{background:var(--b-acc);border-color:var(--b-acc);color:var(--b-okfg)}
.cb-pg button:disabled{opacity:.4}
.cb-skel{display:grid;gap:8px;padding:6px}
.cb-skel div{height:48px;border-radius:10px;background:var(--b-up);animation:cbp 1.2s ease-in-out infinite}
.cb-empty{display:grid;justify-items:center;gap:10px;padding:46px 10px;color:var(--b-tx2)}
.cb-empty>svg{width:38px;height:38px;color:var(--b-acc)}
/* cards: the toggle, and always under 768 px */
.as-cards .cb-table,.as-cards .cb-table tbody{display:block;min-width:0}
.as-cards .cb-table thead{display:none}
.as-cards .cb-table tbody{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
.as-cards .cb-row{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;padding:12px;border:1px solid var(--b-line);border-radius:12px;background:var(--b-card)}
.as-cards .cb-row td{display:block;padding:0;border:0!important;background:none!important;border-radius:0!important}
.as-cards .cb-row td[data-label]::before{content:attr(data-label);display:block;font-size:10.5px;font-weight:600;color:var(--b-tx2);margin-bottom:2px}
.as-cards .cb-row .c-n{display:none}
.as-cards .cb-row .c-name,.as-cards .cb-row .c-act{grid-column:1/-1}
.as-cards .cb-row .c-act .acts{display:flex}
.as-cards .cb-row .c-act .cb-btn.wa{flex:1}
.as-cards .cb-row.open{border-color:var(--b-acc);box-shadow:0 0 16px var(--b-glow)}
.as-cards .cb-open{display:block;grid-column:1/-1}
.as-cards .cb-open>td{display:block;border:1.5px solid var(--b-acc);border-radius:12px}
@media (max-width:1439px){.cb-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.cb-exp{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.cb-exp .bk{grid-column:1/-1;order:-1}}
@media (max-width:1023px){.cb-aging{grid-template-columns:minmax(0,1fr)}.cb-aging .bar{border-inline-end:0;border-bottom:1px solid var(--b-line)}.cb-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:767px){
.vxcb{padding:10px;border-radius:12px}
.cb-titles h1{font-size:22px}
.cb-tools{width:100%}.cb-tools>*{flex:1 1 calc(50% - 8px)}.cb-sel select{width:100%}.cb-range{flex-basis:100%;justify-content:space-between}.cb-range input{width:auto;flex:1}
.cb-tools .cb-btn{flex:1 1 calc(50% - 8px)}
.cb-kpis{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.cb-kpi{min-height:84px;padding:12px;gap:10px}.cb-kpi .ic{width:38px;height:38px}.cb-kpi .vv{font-size:16px;white-space:normal;overflow:visible}.cb-kpi .tt{font-size:12px}
.cb-kpis>.cb-kpi:first-child{grid-column:1/-1}
@media (max-width:420px){.cb-kpis{grid-template-columns:minmax(0,1fr)}}
.cb-aging .donut{flex-direction:column-reverse;align-items:stretch}.cb-aging .ring{margin:auto}
.cb-search{min-width:0;flex:1 1 100%}
.cb-seg.icons{display:none}
.cb-tablewrap .cb-table,.cb-tablewrap .cb-table tbody{display:block;min-width:0}
.cb-tablewrap .cb-table thead{display:none}
.cb-tablewrap .cb-table tbody{display:grid;gap:10px}
.cb-tablewrap .cb-row{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;padding:12px;border:1px solid var(--b-line);border-radius:12px;background:var(--b-card)}
.cb-tablewrap .cb-row td{display:block;padding:0;border:0!important;background:none!important;border-radius:0!important}
.cb-tablewrap .cb-row td[data-label]::before{content:attr(data-label);display:block;font-size:10.5px;font-weight:600;color:var(--b-tx2);margin-bottom:2px}
.cb-tablewrap .cb-row .c-n{display:none}
.cb-tablewrap .cb-row .c-name,.cb-tablewrap .cb-row .c-act{grid-column:1/-1}
.cb-tablewrap .cb-row .c-act .acts{display:flex}.cb-tablewrap .cb-row .c-act .cb-btn.wa{flex:1}
.cb-tablewrap .cb-row.open{border-color:var(--b-acc)}
.cb-tablewrap .cb-open{display:block}
.cb-tablewrap .cb-open>td{display:block;border:1.5px solid var(--b-acc);border-radius:12px}
.cb-exp{grid-template-columns:minmax(0,1fr);padding:8px}
.cb-exp .mini thead{display:none}
.cb-exp .mini,.cb-exp .mini tbody{display:block}
.cb-exp .mini tr{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;padding:8px 0;border-bottom:1px solid var(--b-row)}
.cb-exp .mini td{display:block;padding:0;border:0;white-space:normal}
.cb-exp .mini td::before{content:attr(data-label);display:block;font-size:10px;color:var(--b-tx2)}
}
`;
