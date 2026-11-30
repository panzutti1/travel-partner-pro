// «طلبات التحويل» in the GM desk (`/gm-desk?tab=requests`) — the owner's reference screenshot + specification
// (2026-11-30): four KPI cards, the requests table (search, status / department / period filters, sorting, pages)
// and the selected request's details with «اعتماد التحويل» / «رفض الطلب». Same data and rules as before:
// `transfer_requests_list('all')`, decisions through `transfer_request_decide` (GM only, checked by the server).
// Approval never pays: an approved request waits for finance in «التحويلات».
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowUpDown,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleX,
  Coins,
  Download,
  Eye,
  FileText,
  Filter,
  History,
  Inbox,
  Landmark,
  NotebookPen,
  Paperclip,
  Search,
  Target,
  User,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { NettingHint } from "@/features/party-net/NettingHint";
import { gmKeys } from "@/features/gm/api";
import {
  decideRequest,
  receiptUrl,
  requestsQuery,
  sourcesQuery,
  trKeys,
  type SourceAccount,
  type TransferRequest,
} from "./api";
import { categoryLabel, purposeLabel } from "./model";
import {
  STATUS_LOOK,
  cairoDay,
  filterRows,
  kpis,
  pageOf,
  payeeOf,
  sortRows,
  type Filters,
  type Period,
  type SortKey,
  type StatusFilter,
} from "./approvals";

/* The owner's palette (dark) and a light mapping; scoped to this page. */
const TR_CSS = `
.vxt{--t-bg:#F3F6F7;--t-bg2:#EAF1F2;--t-card:#FFFFFF;--t-up:#F1F7F7;--t-acc:#087D76;--t-acc2:#0A9A8C;--t-tx:#142C32;--t-tx2:#52686D;
--t-line:#D5E3E4;--t-warn:#956200;--t-bad:#C43B4A;--t-good:#15774C;--t-info:#216C9E;--t-glow:rgba(8,125,118,.08);
font-family:"Cairo",var(--font-sans);color:var(--t-tx);background:var(--t-bg);border-radius:16px;padding:20px;display:grid;gap:16px;
grid-template-columns:minmax(0,1fr)}
.dark .vxt{--t-bg:#001316;--t-bg2:#031D20;--t-card:#062729;--t-up:#0A3032;--t-acc:#19DCC7;--t-acc2:#10B9A8;--t-tx:#F1F7F6;--t-tx2:#91AEAA;
--t-line:#12474A;--t-warn:#F2B832;--t-bad:#F04450;--t-good:#13C98B;--t-info:#39B8E9;--t-glow:rgba(25,220,199,.10);
background:radial-gradient(60% 40% at 85% 0%,rgba(25,220,199,.06),transparent 70%),var(--t-bg)}
.vxt>*{min-width:0}
.vxt .num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxt-card{background:var(--t-card);border:1px solid var(--t-line);border-radius:16px}
.vxt-title{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:800;line-height:1.2}
.vxt-title svg{width:34px;height:34px;color:var(--t-acc)}
.vxt-kpis{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:1024px){.vxt-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
.vxt-kpi{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;justify-content:center;gap:10px;min-height:96px;padding:16px 20px;border-radius:14px;border:1px solid var(--t-line);background:var(--t-card);min-width:0}
.vxt-kpi .head{display:flex;align-items:center;gap:12px}
.vxt-kpi:hover{border-color:var(--t-acc2)}
.vxt-kpi:focus-visible{outline:2px solid var(--t-acc);outline-offset:2px}
.vxt-kpi[aria-pressed=true]{border:2px solid var(--t-acc);background:color-mix(in oklab,var(--t-acc) 9%,var(--t-card));box-shadow:0 0 18px var(--t-glow)}
.vxt-kpi .t{font-size:14px;font-weight:700}
.vxt-kpi .v{font-size:26px;font-weight:800;text-align:start}
.vxt-kpi svg{width:30px;height:30px;flex:none}
.vxt-main{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.vxt-main>aside{order:2}
@media(min-width:1280px){.vxt-main{grid-template-columns:minmax(0,34fr) minmax(0,66fr);align-items:stretch}.vxt-main>aside{order:0}}
.vxt-left{display:flex;flex-direction:column;gap:16px;min-width:0}
.vxt-list{flex:1;display:flex;flex-direction:column;padding:16px;min-width:0}
.vxt-tablewrap{flex:1;overflow-x:auto}
@media(min-width:1280px){.vxt-tablewrap{overflow-x:visible}}
.vxt-in{height:44px;border-radius:10px;border:1px solid var(--t-line);background:var(--t-bg2);color:var(--t-tx);font-size:13px;padding:0 12px}
.vxt-in:focus-visible{outline:2px solid var(--t-acc);outline-offset:1px}
.vxt-ico{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:10px;border:1px solid var(--t-acc);background:color-mix(in oklab,var(--t-acc) 14%,transparent);color:var(--t-acc)}
.vxt-ico[aria-pressed=false]{border-color:var(--t-line);background:var(--t-bg2);color:var(--t-tx2)}
.vxt-table{width:100%;border-collapse:separate;border-spacing:0 6px;font-size:13.5px;table-layout:auto}
.vxt-table th{height:52px;padding:0 10px;text-align:start;font-size:13px;font-weight:700;color:var(--t-tx);background:var(--t-up);white-space:nowrap}
.vxt-table th:first-child{border-start-start-radius:10px;border-end-start-radius:10px}
.vxt-table th:last-child{border-start-end-radius:10px;border-end-end-radius:10px}
.vxt-table td{height:58px;padding:0 10px;white-space:nowrap;border-block:1px solid transparent}
.vxt-table td.cut{max-width:11rem;overflow:hidden;text-overflow:ellipsis}
.vxt-table td:first-child{border-inline-start:1px solid transparent;border-start-start-radius:10px;border-end-start-radius:10px}
.vxt-table td:last-child{border-inline-end:1px solid transparent;border-start-end-radius:10px;border-end-end-radius:10px}
.vxt-table tbody tr{cursor:pointer}
.vxt-table tbody tr:hover td{background:color-mix(in oklab,var(--t-acc) 5%,transparent)}
.vxt-table tbody tr[aria-selected=true] td{background:color-mix(in oklab,var(--t-acc) 12%,transparent);border-color:var(--t-acc)}
.vxt-table tbody tr:focus-visible{outline:2px solid var(--t-acc);outline-offset:-2px}
.vxt-sort{display:inline-flex;align-items:center;gap:4px}
.vxt-sort svg{width:13px;height:13px;opacity:.6}
.vxt-sort[data-on=true]{color:var(--t-acc)}
.vxt-sort[data-on=true] svg{opacity:1}
.vxt-check{width:20px;height:20px;accent-color:var(--t-acc);cursor:pointer}
.vxt-table td.pick,.vxt-table th.pick{width:44px;text-align:center}
.vxt-bulk{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;border-radius:12px;border:1px solid var(--t-acc);background:color-mix(in oklab,var(--t-acc) 10%,var(--t-card));padding:8px 12px;font-size:14px}
.vxt-chip{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:3px 12px;font-size:12px;font-weight:700;border:1px solid}
.vxt-chip.warn{color:var(--t-warn);border-color:color-mix(in oklab,var(--t-warn) 60%,transparent);background:color-mix(in oklab,var(--t-warn) 14%,transparent)}
.vxt-chip.act{color:var(--t-acc);border-color:color-mix(in oklab,var(--t-acc) 55%,transparent);background:color-mix(in oklab,var(--t-acc) 12%,transparent)}
.vxt-chip.good{color:var(--t-good);border-color:color-mix(in oklab,var(--t-good) 55%,transparent);background:color-mix(in oklab,var(--t-good) 12%,transparent)}
.vxt-chip.bad{color:var(--t-bad);border-color:color-mix(in oklab,var(--t-bad) 55%,transparent);background:color-mix(in oklab,var(--t-bad) 12%,transparent)}
.vxt-chip.mute{color:var(--t-tx2);border-color:var(--t-line)}
.vxt-page{display:inline-grid;place-items:center;min-width:40px;height:40px;border-radius:10px;border:1px solid var(--t-line);background:var(--t-bg2);font-weight:700}
.vxt-page[aria-current=true]{background:var(--t-acc);border-color:var(--t-acc);color:var(--t-bg)}
.vxt-page:disabled{opacity:.4}
.vxt-panel{padding:20px;display:flex;flex-direction:column;gap:16px;min-width:0}
.vxt-h{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:800}
.vxt-h svg{width:22px;height:22px;color:var(--t-acc)}
.vxt-facts{display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))}
@media(max-width:480px){.vxt-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.vxt-fact{border-radius:12px;border:1px solid var(--t-line);background:var(--t-up);padding:10px 12px;display:grid;gap:4px;min-width:0;align-content:start}
.vxt-fact .k{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--t-tx2)}
.vxt-fact .k svg{width:16px;height:16px;color:var(--t-acc)}
.vxt-fact .v{font-size:14px;font-weight:700;overflow-wrap:anywhere}
.vxt-box{border-radius:12px;border:1px solid var(--t-line);background:var(--t-up);padding:12px 14px;font-size:14px;line-height:1.8;white-space:pre-line}
.vxt-meta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:var(--t-tx2)}
.vxt-meta span{display:inline-flex;align-items:center;gap:5px}
.vxt-meta svg{width:15px;height:15px;color:var(--t-acc)}
.vxt-hist summary{list-style:none}.vxt-hist summary::-webkit-details-marker{display:none}
.vxt-actions{margin-top:auto;padding-top:16px;border-top:1px solid var(--t-line);display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.vxt-file{display:flex;align-items:center;justify-content:space-between;gap:10px;border-radius:12px;border:1px solid var(--t-line);background:var(--t-up);padding:10px 12px}
.vxt-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border-radius:12px;padding:0 16px;font-size:15px;font-weight:800;border:1px solid}
.vxt-btn:focus-visible{outline:2px solid var(--t-acc);outline-offset:2px}
.vxt-btn:disabled{opacity:.55}
.vxt-btn.ok{background:linear-gradient(90deg,#19DCC7,#10B9A8);border-color:transparent;color:#03262A}
.vxt-btn.no{background:color-mix(in oklab,var(--t-bad) 16%,var(--t-card));border-color:var(--t-bad);color:var(--t-bad)}
.vxt-btn.ghost{background:var(--t-bg2);border-color:var(--t-acc);color:var(--t-tx)}
.vxt-mini{display:inline-flex;align-items:center;gap:4px;min-height:36px;padding:0 10px;border-radius:999px;border:1px solid var(--t-line);font-size:12px;font-weight:700;color:var(--t-acc)}
.vxt-sk{border-radius:10px;background:linear-gradient(90deg,var(--t-up),var(--t-bg2),var(--t-up));background-size:200% 100%;animation:vxtsk 1.2s infinite}
@keyframes vxtsk{to{background-position:-200% 0}}
@media(max-width:767px){.vxt{padding:12px}.vxt-title{font-size:22px}
.vxt-table thead{display:none}.vxt-table,.vxt-table tbody,.vxt-table tr,.vxt-table td{display:block;width:100%}
.vxt-table tbody tr{border:1px solid var(--t-line);border-radius:12px;margin-bottom:8px;padding:8px 4px}
.vxt-table tbody tr[aria-selected=true]{border-color:var(--t-acc)}
.vxt-table td{height:auto;padding:3px 10px;border:0!important}
.vxt-table td[data-label]::before{content:attr(data-label) ": ";color:var(--t-tx2);font-size:12px}
.vxt-table td.cut{max-width:none;white-space:normal}
.vxt-table tbody tr[aria-selected=true]{background:color-mix(in oklab,var(--t-acc) 12%,transparent)}
.vxt-table tbody tr td{background:transparent!important}
.vxt-table th.pick{display:none}}
`;

const PAGE = 10;
const DEPTS_FALLBACK = "بدون جهة";

const money = (t: Pick<TransferRequest, "amount" | "currency">) =>
  formatMoney(Number(t.amount), t.currency);

export function TransferApprovalsPage() {
  const { allows } = useAuth();
  const canApprove = allows("transfer_requests.approve");
  const today = todayCairo();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const all = useQuery({ ...requestsQuery("all", ""), enabled: canApprove });
  const found = useQuery({ ...requestsQuery("all", q), enabled: canApprove && !!q });
  const [f, setF] = useState<Filters>({
    status: "pending",
    department: "",
    period: "",
    custom: { from: "", to: "" },
  });
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "date",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);

  const base = q ? found.data : all.data;
  const loading = !all.data || (!!q && !found.data);
  const k = useMemo(() => kpis(all.data ?? [], today), [all.data, today]);
  const rows = useMemo(
    () => sortRows(filterRows(base ?? [], f, today), sort.key, sort.dir),
    [base, f, today, sort],
  );
  const pg = pageOf(rows, page, PAGE);
  const departments = useMemo(
    () => [...new Set((all.data ?? []).map((t) => t.department || DEPTS_FALLBACK))].sort(),
    [all.data],
  );
  const chosenRows = (all.data ?? []).filter((t) => chosen.has(t.id) && t.status === "pending");
  const pagePending = pg.rows.filter((t) => t.status === "pending");
  const allOnPage = pagePending.length > 0 && pagePending.every((t) => chosen.has(t.id));
  const toggle = (id: string) =>
    setChosen((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const current =
    rows.find((t) => t.id === picked) ?? (all.data ?? []).find((t) => t.id === picked) ?? null;

  // keep a request selected: the first one on the page when nothing (or something gone) is picked
  useEffect(() => {
    if (!rows.length) return;
    if (!picked || !rows.some((t) => t.id === picked)) setPicked(pg.rows[0]?.id ?? null);
  }, [rows, picked, pg.rows]);

  if (!canApprove) return <NoAccess what="موافقة طلبات التحويل" />;

  const setFilter = (patch: Partial<Filters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const sortBy = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const valueText =
    Object.entries(k.value)
      .map(([c, v]) => formatMoney(v, c))
      .join(" + ") || formatMoney(0, "EGP");

  return (
    <div className="vxt" dir="rtl">
      <style>{TR_CSS}</style>
      <header className="space-y-1 pb-1">
        <h1 className="vxt-title">
          طلبات التحويل <ArrowLeftRight aria-hidden />
        </h1>
        <p className="text-sm text-[var(--t-tx2)]">
          مراجعة واعتماد طلبات تحويل الأموال قبل تنفيذها في الحسابات. الاعتماد مش تحويل: الطلب
          المعتمد بيروح للحسابات في «التحويلات» عشان تحوّله.
        </p>
      </header>

      <div className="vxt-main">
        <aside className="vxt-card vxt-panel" aria-label="تفاصيل طلب التحويل">
          {loading && !current ? (
            <div className="grid gap-3">
              <div className="vxt-sk h-8 w-2/3" />
              <div className="vxt-sk h-24" />
              <div className="vxt-sk h-16" />
              <div className="vxt-sk h-16" />
            </div>
          ) : current ? (
            <Details key={current.id} t={current} />
          ) : (
            <p className="py-10 text-center text-[var(--t-tx2)]">اختار طلب من الجدول.</p>
          )}
        </aside>
        <div className="vxt-left">
          <section className="vxt-kpis" aria-label="ملخص الطلبات">
            <Kpi
              icon={<Inbox aria-hidden className="text-[var(--t-acc)]" />}
              title="بانتظار الموافقة"
              value={all.data ? String(k.pending) : null}
              on={f.status === "pending"}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<Coins aria-hidden className="text-[var(--t-acc)]" />}
              title="إجمالي قيمة الطلبات"
              sub="اللي بانتظار الموافقة"
              value={all.data ? valueText : null}
              on={false}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<CalendarCheck aria-hidden className="text-[var(--t-good)]" />}
              title="معتمد اليوم"
              value={all.data ? String(k.approvedToday) : null}
              on={f.status === "approved_today"}
              onClick={() => setFilter({ status: "approved_today" })}
            />
            <Kpi
              icon={<CircleX aria-hidden className="text-[var(--t-bad)]" />}
              title="مرفوض اليوم"
              value={all.data ? String(k.rejectedToday) : null}
              on={f.status === "rejected_today"}
              onClick={() => setFilter({ status: "rejected_today" })}
            />
          </section>
          {all.error ? (
            <div className="vxt-card p-4 text-[var(--t-bad)]">
              تعذر تحميل الطلبات. جرّب تاني بعد شوية.
            </div>
          ) : null}
          <section className="vxt-card vxt-list" aria-label="الطلبات">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[14rem] flex-[2]">
                <span className="sr-only">بحث</span>
                <Search
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--t-tx2)]"
                  aria-hidden
                />
                <input
                  className="vxt-in w-full ps-9 pe-9"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="ابحث برقم الطلب أو اسم المستفيد أو مقدم الطلب…"
                  aria-label="ابحث برقم الطلب أو اسم المستفيد"
                />
                {search ? (
                  <button
                    type="button"
                    className="absolute end-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-[var(--t-tx2)]"
                    onClick={() => setSearch("")}
                    aria-label="امسح البحث"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </label>
              <select
                className="vxt-in flex-1"
                value={f.period}
                onChange={(e) => setFilter({ period: e.target.value as Period })}
                aria-label="الفترة"
              >
                <option value="">الفترة: كل التواريخ</option>
                <option value="today">النهارده</option>
                <option value="week">آخر 7 أيام</option>
                <option value="month">الشهر ده</option>
                <option value="custom">من … إلى …</option>
              </select>
              <select
                className="vxt-in flex-1"
                value={f.status}
                onChange={(e) => setFilter({ status: e.target.value as StatusFilter })}
                aria-label="الحالة"
              >
                <option value="">الحالة: الكل</option>
                {Object.entries(STATUS_LOOK).map(([s, l]) => (
                  <option key={s} value={s}>
                    {l.label}
                  </option>
                ))}
                <option value="approved_today">معتمد اليوم</option>
                <option value="rejected_today">مرفوض اليوم</option>
              </select>
              <button
                type="button"
                className="vxt-ico"
                aria-pressed={showFilters || !!f.department}
                aria-label="فلاتر تانية"
                onClick={() => setShowFilters((v) => !v)}
              >
                <Filter className="size-5" />
              </button>
            </div>
            {showFilters || f.period === "custom" || f.department ? (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="grid min-w-[10rem] flex-1 gap-1 text-xs text-[var(--t-tx2)]">
                  جهة الطلب
                  <select
                    className="vxt-in"
                    value={f.department}
                    onChange={(e) => setFilter({ department: e.target.value })}
                  >
                    <option value="">كل الجهات</option>
                    {departments.map((d) => (
                      <option key={d} value={d === DEPTS_FALLBACK ? "" : d}>
                        {d}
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

            {chosenRows.length ? (
              <div className="vxt-bulk mt-3" role="status">
                <span>
                  مختار <span className="num font-bold">{chosenRows.length}</span> طلب —{" "}
                  <span className="num font-bold">{totalsText(chosenRows)}</span>
                </span>
                <span className="flex gap-2">
                  <button type="button" className="vxt-mini" onClick={() => setChosen(new Set())}>
                    الغي الاختيار
                  </button>
                  <button
                    type="button"
                    className="vxt-btn ok !min-h-10"
                    onClick={() => setBulk(true)}
                  >
                    <Check className="size-4" aria-hidden /> اعتمد المختار
                  </button>
                </span>
              </div>
            ) : null}

            <div className="vxt-tablewrap mt-3">
              {loading ? (
                <div className="grid gap-2 py-2" aria-label="جاري التحميل">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="vxt-sk h-12" />
                  ))}
                </div>
              ) : !rows.length ? (
                <p className="py-14 text-center text-[var(--t-tx2)]">
                  {q || f.department || f.period
                    ? "لم يتم العثور على طلبات مطابقة لبحثك."
                    : f.status === "pending"
                      ? "لا توجد طلبات تحويل بانتظار الموافقة حالياً."
                      : "مفيش طلبات بالحالة دي."}
                </p>
              ) : (
                <table className="vxt-table">
                  <thead>
                    <tr>
                      <th>
                        <SortHead k="ref" s={sort} on={sortBy}>
                          رقم الطلب
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="amount" s={sort} on={sortBy}>
                          المبلغ
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="payee" s={sort} on={sortBy}>
                          المستفيد
                        </SortHead>
                      </th>
                      <th>جهة الطلب</th>
                      <th>الغرض من التحويل</th>
                      <th>
                        <SortHead k="date" s={sort} on={sortBy}>
                          تاريخ الطلب
                        </SortHead>
                      </th>
                      <th>الحالة</th>
                      <th className="pick">
                        <input
                          type="checkbox"
                          className="vxt-check"
                          checked={allOnPage}
                          disabled={!pagePending.length}
                          onChange={() =>
                            setChosen((c) => {
                              const n = new Set(c);
                              for (const t of pagePending) {
                                if (allOnPage) n.delete(t.id);
                                else n.add(t.id);
                              }
                              return n;
                            })
                          }
                          aria-label="اختار كل الطلبات اللي بانتظار الموافقة في الصفحة دي"
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pg.rows.map((t) => {
                      const sel = t.id === current?.id;
                      return (
                        <tr
                          key={t.id}
                          aria-selected={sel}
                          tabIndex={0}
                          onClick={() => setPicked(t.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setPicked(t.id);
                            }
                          }}
                        >
                          <td className="font-semibold" data-label="رقم الطلب">
                            <span className="num">{t.ref}</span>
                          </td>
                          <td className="font-bold" data-label="المبلغ">
                            <span className="num">{money(t)}</span>
                          </td>
                          <td className="cut" data-label="المستفيد">
                            {payeeOf(t)}
                          </td>
                          <td data-label="جهة الطلب">{t.department || "—"}</td>
                          <td className="cut" data-label="الغرض">
                            {purposeLabel(t.purpose)}
                          </td>
                          <td data-label="تاريخ الطلب">
                            <span className="num">{cairoDay(t.created_at)}</span>
                          </td>
                          <td>
                            <StatusChip s={t.status} short />
                          </td>
                          <td className="pick" onClick={(e) => e.stopPropagation()}>
                            {t.status === "pending" ? (
                              <input
                                type="checkbox"
                                className="vxt-check"
                                checked={chosen.has(t.id)}
                                onChange={() => toggle(t.id)}
                                aria-label={`اختار ${t.ref} للاعتماد مع غيره`}
                              />
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--t-line)] pt-3">
              <span className="text-sm text-[var(--t-tx2)]">
                عرض <span className="num">{pg.rows.length}</span> من{" "}
                <span className="num">{rows.length}</span> طلبات
              </span>
              <nav className="flex items-center gap-1.5" aria-label="الصفحات">
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page <= 1}
                  onClick={() => setPage(pg.page - 1)}
                  aria-label="الصفحة اللي قبلها"
                >
                  <ChevronRight className="size-4" />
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
                  <ChevronLeft className="size-4" />
                </button>
              </nav>
            </div>
          </section>
        </div>
      </div>
      {bulk ? (
        <BulkApproveModal
          rows={chosenRows}
          onClose={() => setBulk(false)}
          onDone={(ok) =>
            setChosen((c) => {
              const n = new Set(c);
              for (const id of ok) n.delete(id);
              return n;
            })
          }
        />
      ) : null}
    </div>
  );
}

const totalsText = (rows: readonly TransferRequest[]) => {
  const by: Record<string, number> = {};
  for (const t of rows) by[t.currency] = (by[t.currency] ?? 0) + Number(t.amount);
  return Object.entries(by)
    .map(([c, v]) => formatMoney(v, c))
    .join(" + ");
};

/** «اعتمد المختار»: one decision per request through the same RPC; each one checked by the server on its own */
function BulkApproveModal({
  rows,
  onClose,
  onDone,
}: {
  rows: readonly TransferRequest[];
  onClose: () => void;
  onDone: (approved: string[]) => void;
}) {
  const done = useDone();
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<{ ref: string; why: string }[]>([]);
  const save = useMutation({
    mutationFn: async () => {
      const ok: string[] = [];
      const bad: { ref: string; why: string }[] = [];
      for (const t of rows) {
        try {
          await decideRequest(t.id, true, null, note.trim());
          ok.push(t.id);
        } catch (e) {
          bad.push({ ref: t.ref, why: e instanceof Error ? e.message : "تعذر الاعتماد" });
        }
      }
      return { ok, bad };
    },
    onSuccess: ({ ok, bad }) => {
      done();
      onDone(ok);
      if (ok.length)
        toast.success(`اتعتمد ${ok.length} طلب — عند الحسابات في «التحويلات» عشان يتحوّلوا`);
      if (bad.length) setFailed(bad);
      else onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-xl" dir="rtl">
        <DialogTitle>هل أنت متأكد من اعتماد {rows.length} طلب تحويل؟</DialogTitle>
        <DialogDescription>
          كل طلب بيتعتمد لوحده بنفس شروطه، والتحويل من الحساب اللي في الطلب أو اللي تحدده الحسابات.
          الاعتماد مش تحويل.
        </DialogDescription>
        {failed.length ? (
          <div className="space-y-2">
            <p className="font-semibold text-destructive">الطلبات دي ما اتعتمدتش:</p>
            <ul className="space-y-1 text-sm">
              {failed.map((f) => (
                <li key={f.ref} className="rounded-lg bg-destructive/10 p-2">
                  <span className="num font-bold">{f.ref}</span> — {f.why}
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <button type="button" className="h-11 rounded-lg border px-4" onClick={onClose}>
                تمام
              </button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="max-h-64 overflow-auto rounded-xl border">
              <table className="w-full text-sm">
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id} className="border-b last:border-0">
                      <td className="num p-2 font-semibold">{t.ref}</td>
                      <td className="p-2">{payeeOf(t)}</td>
                      <td className="p-2">{t.department || "—"}</td>
                      <td className="num p-2 text-end font-bold">{money(t)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm">
              الإجمالي: <span className="num font-bold">{totalsText(rows)}</span>
            </p>
            <label className="grid gap-1 text-sm font-medium">
              ملاحظة على الاعتماد (اختياري، على كل الطلبات)
              <textarea
                className="min-h-16 rounded-lg border bg-background p-3"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="h-11 rounded-lg border px-4"
                onClick={onClose}
                disabled={save.isPending}
              >
                رجوع
              </button>
              <button
                type="submit"
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 font-bold text-primary-foreground disabled:opacity-60"
                disabled={save.isPending || !rows.length}
              >
                <Check className="size-4" aria-hidden />
                {save.isPending ? "بيتعتمد…" : `اعتمد ${rows.length} طلب`}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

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
      <span className="head">
        <span className="min-w-0">
          <span className="t block">{title}</span>
          {sub ? <span className="block text-[11px] text-[var(--t-tx2)]">{sub}</span> : null}
        </span>
        {icon}
      </span>
      {value == null ? (
        <span className="vxt-sk block h-7 w-24" />
      ) : (
        <span className="v num block truncate" title={value}>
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
  k: SortKey;
  s: { key: SortKey; dir: "asc" | "desc" };
  on: (k: SortKey) => void;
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
      <ArrowUpDown aria-hidden />
      {active ? <span className="sr-only">{s.dir === "desc" ? "تنازلي" : "تصاعدي"}</span> : null}
    </button>
  );
}

function StatusChip({ s, short }: { s: string; short?: boolean }) {
  const l = STATUS_LOOK[s] ?? { label: s, short: s, tone: "mute" as const };
  return <span className={cn("vxt-chip", l.tone)}>{short ? l.short : l.label}</span>;
}

function Fact({ icon, k, v }: { icon: ReactNode; k: string; v: ReactNode }) {
  return (
    <div className="vxt-fact">
      <span className="k">
        {icon}
        {k}
      </span>
      <span className="v">{v}</span>
    </div>
  );
}

// ── the selected request ───────────────────────────────────────────────────────────────────────────────
function Details({ t }: { t: TransferRequest }) {
  const [dialog, setDialog] = useState<"approve" | "reject" | null>(null);
  const pending = t.status === "pending";
  const canReject = t.status === "pending" || t.status === "approved";
  const category = categoryLabel(t.category);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="vxt-h">
            <FileText aria-hidden /> تفاصيل طلب التحويل
          </h2>
          <p className="num text-2xl font-extrabold">{t.ref}</p>
        </div>
        <StatusChip s={t.status} />
      </div>

      <div className="vxt-facts">
        <Fact icon={<User aria-hidden />} k="مقدم الطلب" v={t.requested_by_name || "—"} />
        <Fact icon={<Users aria-hidden />} k="جهة الطلب" v={t.department || "—"} />
        <Fact
          icon={<Coins aria-hidden />}
          k="المبلغ المطلوب"
          v={<span className="num">{money(t)}</span>}
        />
        <Fact
          icon={<Building2 aria-hidden />}
          k="المستفيد"
          v={
            <>
              {payeeOf(t)}
              {t.payee_bank || t.payee_account ? (
                <span className="block text-xs font-normal text-[var(--t-tx2)]">
                  {[t.payee_bank, t.payee_account].filter(Boolean).join(" — ")}
                </span>
              ) : null}
            </>
          }
        />
        <Fact
          icon={<CalendarDays aria-hidden />}
          k="تاريخ الطلب"
          v={<span className="num">{cairoDay(t.created_at)}</span>}
        />
      </div>

      <section className="space-y-2">
        <h3 className="vxt-h">
          <Target aria-hidden /> الغرض من التحويل
        </h3>
        <div className="vxt-box">
          {purposeLabel(t.purpose)}
          {category ? ` — ${category}` : ""}
          {t.booking_title ? `\n${t.booking_title}` : ""}
        </div>
        <div className="vxt-meta">
          <span>
            <Landmark aria-hidden /> التحويل من:{" "}
            {t.approved_account_name ||
              t.source_account_name ||
              (t.source_kind === "cashbox" ? "خزينة" : "البنك — تحدده الحسابات")}
          </span>
          {t.booking_ref ? (
            <span>
              <FileText aria-hidden /> الحجز:{" "}
              <Link
                to="/booking-stages"
                search={{ open: t.reservation_id } as never}
                className="num text-[var(--t-acc)] underline-offset-2 hover:underline"
              >
                {t.booking_ref}
              </Link>
            </span>
          ) : null}
          {t.party_name && t.party_name !== payeeOf(t) ? (
            <span>
              <Building2 aria-hidden /> {t.party_name}
            </span>
          ) : null}
        </div>
      </section>

      {t.purpose.startsWith("supplier_") && pending ? (
        <NettingHint party={t.party_id} currency={t.currency} amount={Number(t.amount)} />
      ) : null}

      <Attachments t={t} />

      <section className="space-y-2">
        <h3 className="vxt-h">
          <NotebookPen aria-hidden /> ملاحظات الطلب
        </h3>
        <div className="vxt-box">
          {t.description?.trim() || "لا توجد ملاحظات مرفقة بهذا الطلب."}
        </div>
      </section>

      <HistoryBlock t={t} />

      {pending || canReject ? (
        <div className="vxt-actions">
          {pending ? (
            <button type="button" className="vxt-btn ok" onClick={() => setDialog("approve")}>
              <Check className="size-5" aria-hidden /> اعتماد التحويل
            </button>
          ) : null}
          <button type="button" className="vxt-btn no" onClick={() => setDialog("reject")}>
            <X className="size-5" aria-hidden /> رفض الطلب
          </button>
        </div>
      ) : null}

      {dialog === "approve" ? <ApproveModal t={t} onClose={() => setDialog(null)} /> : null}
      {dialog === "reject" ? <RejectModal t={t} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

/** Only the finance transfer receipt exists today (uploaded when the money is sent). */
function Attachments({ t }: { t: TransferRequest }) {
  const [view, setView] = useState<string | null>(null);
  const open = useMutation({
    mutationFn: () => receiptUrl(t.receipt_path),
    onError: () => toast.error("تعذر فتح المرفق. جرّب تاني."),
  });
  const files = t.receipt_path ? [t.receipt_path] : [];
  const name = (p: string) => p.split("/").pop() ?? p;
  const isPdf = (p: string) => /\.pdf$/i.test(p);
  return (
    <section className="space-y-2">
      <h3 className="vxt-h">
        <Paperclip aria-hidden /> المرفقات (<span className="num">{files.length}</span>)
      </h3>
      {files.length ? (
        files.map((p) => (
          <div key={p} className="vxt-file">
            <span className="flex min-w-0 items-center gap-2">
              <FileText className="size-6 shrink-0 text-[var(--t-bad)]" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate font-semibold">إيصال التحويل</span>
                <span className="num block truncate text-xs text-[var(--t-tx2)]">{name(p)}</span>
              </span>
            </span>
            <span className="flex shrink-0 gap-1.5">
              <button
                type="button"
                className="vxt-mini"
                disabled={open.isPending}
                onClick={() => open.mutate(undefined, { onSuccess: (u) => setView(u) })}
              >
                <Eye className="size-4" aria-hidden /> عرض
              </button>
              <button
                type="button"
                className="vxt-mini"
                disabled={open.isPending}
                aria-label="تنزيل"
                onClick={() =>
                  open.mutate(undefined, {
                    onSuccess: (u) => {
                      const a = document.createElement("a");
                      a.href = u;
                      a.download = name(p);
                      a.target = "_blank";
                      a.rel = "noopener";
                      a.click();
                    },
                  })
                }
              >
                <Download className="size-4" aria-hidden />
              </button>
            </span>
          </div>
        ))
      ) : (
        <div className="vxt-box text-[var(--t-tx2)]">
          لا توجد مرفقات بهذا الطلب. إيصال التحويل بيتحط هنا لما الحسابات تحوّل.
        </div>
      )}
      {view ? (
        <Dialog open onOpenChange={(o) => !o && setView(null)}>
          <DialogContent className="max-w-3xl">
            <DialogTitle>إيصال التحويل — {t.ref}</DialogTitle>
            <DialogDescription className="sr-only">معاينة المرفق</DialogDescription>
            {isPdf(t.receipt_path) ? (
              <iframe title="إيصال التحويل" src={view} className="h-[70vh] w-full rounded-lg" />
            ) : (
              <img
                src={view}
                alt="إيصال التحويل"
                className="max-h-[70vh] w-full rounded-lg object-contain"
              />
            )}
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}

/** what happened to the request, from its own dates (created → decided → transferred) */
function HistoryBlock({ t }: { t: TransferRequest }) {
  const steps: [string, string | null, string | null, string | null][] = [
    ["اتطلب", t.created_at, t.requested_by_name, null],
    [
      t.status === "rejected" ? "اترفض" : "اتعتمد",
      t.decided_at,
      t.decided_by_name,
      t.decision_note || null,
    ],
    [
      "اتحوّل",
      t.executed_at,
      t.executed_by_name,
      [t.paid_from, t.transfer_ref ? `رقم التحويل ${t.transfer_ref}` : ""]
        .filter(Boolean)
        .join(" — ") || null,
    ],
  ];
  const done = steps.filter(([, at]) => !!at);
  return (
    <details className="vxt-hist">
      <summary className="vxt-h cursor-pointer">
        <History aria-hidden /> سجل القرار
      </summary>
      <ol className="vxt-box mt-2 grid gap-2 !whitespace-normal">
        {done.map(([what, at, by, note]) => (
          <li key={what} className="text-sm">
            <span className="font-bold">{what}</span>{" "}
            <span className="text-[var(--t-tx2)]">
              {by ? `— ${by} ` : ""}· <span className="num">{dateTimeAr(at as string)}</span>
            </span>
            {note ? <span className="block text-[var(--t-tx2)]">{note}</span> : null}
          </li>
        ))}
        {t.status === "approved" ? (
          <li className="text-sm text-[var(--t-acc)]">مستني الحسابات تحوّله في «التحويلات».</li>
        ) : null}
      </ol>
    </details>
  );
}

function useDone() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: trKeys.all });
    void qc.invalidateQueries({ queryKey: gmKeys.inbox });
  };
}

const accountLabel = (a: SourceAccount) =>
  `${a.kind === "cashbox" ? "خزينة" : a.kind === "wallet" ? "محفظة" : "حساب"}: ${a.name}${
    a.bank_name ? ` — ${a.bank_name}` : ""
  } (${a.currency})`;

function Summary({ t }: { t: TransferRequest }) {
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-sm">
      {(
        [
          [
            "رقم الطلب",
            <span key="r" className="num">
              {t.ref}
            </span>,
          ],
          ["المستفيد", payeeOf(t)],
          [
            "المبلغ",
            <span key="a" className="num font-bold">
              {money(t)}
            </span>,
          ],
          ["جهة الطلب", t.department || "—"],
        ] as [string, ReactNode][]
      ).map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ApproveModal({ t, onClose }: { t: TransferRequest; onClose: () => void }) {
  const done = useDone();
  const sources = useQuery(sourcesQuery);
  const [account, setAccount] = useState(
    t.source_kind === "cashbox" ? (t.source_account_id ?? "") : "",
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const accounts = (sources.data ?? []).filter((a) => a.currency === t.currency);
  const save = useMutation({
    mutationFn: () => decideRequest(t.id, true, account || null, note.trim()),
    onSuccess: () => {
      toast.success("اتعتمد — الطلب عند الحسابات في «التحويلات» عشان يتحوّل");
      done();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الاعتماد"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-lg" dir="rtl">
        <DialogTitle>هل أنت متأكد من اعتماد طلب التحويل؟</DialogTitle>
        <DialogDescription>
          الاعتماد مش تحويل: الحسابات هي اللي هتحوّل الفلوس بعد كده وترفع الإيصال.
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <Summary t={t} />
          <label className="grid gap-1 text-sm font-medium">
            التحويل من
            <select
              className="h-11 rounded-lg border bg-background px-3"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="">
                {t.source_kind === "cashbox" ? "نفس الخزينة المطلوبة" : "تحدده الحسابات"}
              </option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {accountLabel(a)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            ملاحظة على الاعتماد (اختياري)
            <textarea
              className="min-h-20 rounded-lg border bg-background p-3"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          </label>
          {error ? (
            <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{error}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="h-11 rounded-lg border px-4"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
            <button
              type="submit"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-5 font-bold text-primary-foreground disabled:opacity-60"
              disabled={save.isPending}
            >
              <Check className="size-4" aria-hidden />
              {save.isPending ? "بيتحفظ…" : "اعتماد التحويل"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectModal({ t, onClose }: { t: TransferRequest; onClose: () => void }) {
  const done = useDone();
  const [reason, setReason] = useState("");
  const [more, setMore] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      decideRequest(
        t.id,
        false,
        null,
        [reason.trim(), more.trim()].filter(Boolean).join("\n").slice(0, 1000),
      ),
    onSuccess: () => {
      toast.success("اترفض الطلب");
      done();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الرفض"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-lg" dir="rtl">
        <DialogTitle>هل أنت متأكد من رفض طلب التحويل؟</DialogTitle>
        <DialogDescription>
          {t.status === "approved"
            ? "الطلب ده اتعتمد قبل كده ولسه ما اتحوّلش — رفضه هيشيله من «التحويلات»."
            : "اكتب سبب الرفض، وهيظهر لمقدم الطلب."}
        </DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            if (!reason.trim()) {
              setError("اكتب سبب الرفض");
              return;
            }
            save.mutate();
          }}
        >
          <Summary t={t} />
          <label className="grid gap-1 text-sm font-medium">
            سبب الرفض *
            <input
              className="h-11 rounded-lg border bg-background px-3"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-required="true"
              maxLength={300}
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            ملاحظات إضافية (اختياري)
            <textarea
              className="min-h-20 rounded-lg border bg-background p-3"
              value={more}
              onChange={(e) => setMore(e.target.value)}
              maxLength={700}
            />
          </label>
          {error ? (
            <p className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{error}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="h-11 rounded-lg border px-4"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
            <button
              type="submit"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-destructive px-5 font-bold text-destructive-foreground disabled:opacity-60"
              disabled={save.isPending}
            >
              <X className="size-4" aria-hidden />
              {save.isPending ? "بيتحفظ…" : "رفض الطلب"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
