// «مركز المتابعة والنشاط» (`/audit`, owner 2026-12-11; look = the owner's reference screenshot «Exact UI/UX
// Implementation: Activity & Audit Center»): who did what, on which record, when, and what changed — in business
// words. Reads `audit_feed` (row security: `audit.view`, cost keys stripped for non-cost readers) and names records
// through the reader's own access. Read-only: there is no edit / delete of history anywhere on this page.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  Banknote,
  Building2,
  Calculator,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Circle,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  IdCard,
  Info,
  KeyRound,
  LayoutGrid,
  Layers,
  List,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  Settings,
  ShieldAlert,
  SquarePen,
  Tag,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TriangleAlert,
  Undo2,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NoAccess } from "@/features/master-data/components";
import { todayCairo } from "@/features/finance/model";
import {
  emptyFilters,
  firstLogDay,
  loadActorStats,
  loadAll,
  loadPage,
  loadPeople,
  loadSummary,
  resolveRecords,
  sameOperation,
  type AuditFilters,
  type PeopleData,
  type Resolved,
  type Scope,
} from "./api";
import {
  KINDS,
  MODULES,
  actorName,
  addDays,
  classify,
  delta,
  describe,
  diffLines,
  factLines,
  moduleOf,
  previousPeriod,
  type ActionKind,
  type AuditRow,
  type Lang,
  type ModuleKey,
  type RecordRef,
} from "./model";

const SIZES = [10, 25, 50, 100];

/** the operation badge of the reference: short word + icon + soft colour */
const KIND_BADGE: Record<ActionKind, { ar: string; en: string; icon: LucideIcon; tone: string }> = {
  create: { ar: "إنشاء", en: "Created", icon: Plus, tone: "bg-emerald-50 text-emerald-700" },
  update: { ar: "تعديل", en: "Updated", icon: SquarePen, tone: "bg-blue-50 text-blue-700" },
  delete: { ar: "حذف", en: "Deleted", icon: Trash2, tone: "bg-rose-50 text-rose-700" },
  cancel: { ar: "إلغاء", en: "Cancelled", icon: Ban, tone: "bg-rose-50 text-rose-700" },
  reverse: { ar: "عكس", en: "Reversed", icon: Undo2, tone: "bg-orange-50 text-orange-700" },
  confirm: { ar: "اعتماد", en: "Confirmed", icon: CheckCheck, tone: "bg-teal-50 text-teal-700" },
  approve: { ar: "موافقة", en: "Approved", icon: ThumbsUp, tone: "bg-teal-50 text-teal-700" },
  reject: { ar: "رفض", en: "Rejected", icon: ThumbsDown, tone: "bg-rose-50 text-rose-700" },
  permission: {
    ar: "صلاحيات",
    en: "Permissions",
    icon: KeyRound,
    tone: "bg-violet-50 text-violet-700",
  },
  financial: { ar: "مالية", en: "Financial", icon: Banknote, tone: "bg-amber-50 text-amber-800" },
  other: { ar: "أخرى", en: "Other", icon: Circle, tone: "bg-muted text-muted-foreground" },
};

/** short module words for the table (the long ones stay in the filters) */
const MODULE_SHORT: Record<ModuleKey, [string, string]> = {
  bookings: ["الحجوزات", "Bookings"],
  finance: ["الحسابات", "Finance"],
  partners: ["العملاء والموردين", "Parties"],
  hotels: ["الفنادق", "Hotels"],
  pricing: ["الأسعار", "Prices"],
  users: ["المستخدمين", "Users"],
  settings: ["الإعدادات", "Settings"],
  hr: ["الموارد البشرية", "HR"],
  strategy: ["مكتب المدير", "GM office"],
  other: ["أخرى", "Other"],
};

const MODULE_ICON: Record<ModuleKey, LucideIcon> = {
  bookings: CalendarDays,
  finance: Calculator,
  partners: Users,
  hotels: Building2,
  pricing: Tag,
  users: UserCog,
  settings: Settings,
  hr: IdCard,
  strategy: Crown,
  other: Layers,
};

function useDebounced<T>(v: T, ms = 350): T {
  const [x, setX] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setX(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return x;
}

const roleWord = (code: string, lang: Lang, roles: Record<string, string> | undefined) =>
  lang === "en"
    ? code.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
    : (roles?.[code] ?? code);

const pad = (n: number) => String(n).padStart(2, "0");
/** keep «R26-00032» on one line inside a sentence (non-breaking hyphen) */
const keepRefs = (t: string) => t.replace(/([A-Za-z0-9])-(?=\d)/g, "$1\u2011");
/** «12/11/2026 – 10:42 ص» in the reader's own time zone (Latin digits, like the reference) */
const fullTime = (iso: string, lang: Lang) => {
  const d = new Date(iso);
  const h = d.getHours();
  const h12 = h % 12 || 12;
  const ampm = lang === "en" ? (h < 12 ? "AM" : "PM") : h < 12 ? "ص" : "م";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} – ${pad(h12)}:${pad(d.getMinutes())} ${ampm}`;
};
const clock = (t: number, lang: Lang) => {
  const d = new Date(t);
  const h = d.getHours();
  const ampm = lang === "en" ? (h < 12 ? "AM" : "PM") : h < 12 ? "ص" : "م";
  return `${pad(h % 12 || 12)}:${pad(d.getMinutes())} ${ampm}`;
};

type Preset = "today" | "7" | "30" | "month" | "custom";
const monthStart = (day: string) => `${day.slice(0, 8)}01`;

export function AuditCenter() {
  const { allows } = useAuth();
  const { lang, tr } = useI18n();
  const qc = useQueryClient();
  const can = allows("audit.view");
  const canSeeCost = allows("supplier_costs.view");
  const today = todayCairo();

  const [preset, setPreset] = useState<Preset>("7");
  const [f, setF] = useState<AuditFilters>(() => ({
    ...emptyFilters(addDays(today, -6), today),
    scope: "",
    q: "",
  }));
  const [text, setText] = useState("");
  const q = useDebounced(text);
  const filters = useMemo(() => ({ ...f, q }), [f, q]);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);
  const [view, setView] = useState<"table" | "list">("table");
  const [open, setOpen] = useState<{
    row?: AuditRow | undefined;
    actor?: string | null | undefined;
    back?: boolean | undefined;
  } | null>(null);
  useEffect(() => setPage(0), [filters, size]);

  const peopleQ = useQuery({
    queryKey: ["audit-center", "people"],
    queryFn: loadPeople,
    enabled: can,
    staleTime: 5 * 60_000,
  });
  const people = peopleQ.data?.people ?? {};
  const firstQ = useQuery({
    queryKey: ["audit-center", "first"],
    queryFn: firstLogDay,
    enabled: can && peopleQ.isSuccess,
    staleTime: 60 * 60_000,
  });

  const pageQ = useQuery({
    queryKey: ["audit-center", "page", filters, page, size],
    queryFn: () => loadPage(filters, people, page, size),
    enabled: can && peopleQ.isSuccess,
    placeholderData: keepPreviousData,
  });
  const rows = pageQ.data?.rows ?? [];
  const total = pageQ.data?.total ?? 0;
  const resolvedQ = useQuery({
    queryKey: ["audit-center", "resolve", lang, rows.map((r) => r.id)],
    queryFn: () => resolveRecords(rows, people, lang),
    enabled: rows.length > 0,
    placeholderData: keepPreviousData,
  });
  const resolved: Resolved = resolvedQ.data ?? { records: {}, names: {} };

  const prev = previousPeriod(f.from, f.to, firstQ.data ?? null);
  const sumQ = useQuery({
    queryKey: ["audit-center", "summary", f.from, f.to],
    queryFn: () => loadSummary(f.from, f.to, people),
    enabled: can && peopleQ.isSuccess,
  });
  const prevQ = useQuery({
    queryKey: ["audit-center", "summary", prev?.from, prev?.to],
    queryFn: () => loadSummary(prev!.from, prev!.to, people),
    enabled: can && peopleQ.isSuccess && !!prev,
  });

  if (!can) return <NoAccess what={tr("سجل النشاط", "the activity log")} />;

  const setPeriod = (p: Preset) => {
    setPreset(p);
    if (p === "today") setF((x) => ({ ...x, from: today, to: today }));
    if (p === "7") setF((x) => ({ ...x, from: addDays(today, -6), to: today }));
    if (p === "30") setF((x) => ({ ...x, from: addDays(today, -29), to: today }));
    if (p === "month") setF((x) => ({ ...x, from: monthStart(today), to: today }));
  };
  const reset = () => {
    setPreset("7");
    setF({ ...emptyFilters(addDays(today, -6), today), scope: "", q: "" });
    setText("");
  };
  const anyFilter =
    preset !== "7" ||
    !!f.module ||
    !!f.kind ||
    f.sensitive ||
    !!f.role ||
    !!f.actor ||
    !!f.scope ||
    !!text;
  const pick = (patch: Partial<AuditFilters>) =>
    setF((x) => ({ ...x, kind: "", sensitive: false, scope: "" as Scope, ...patch }));

  const s = sumQ.data;
  const p = prevQ.data;
  const pages = Math.max(1, Math.ceil(total / size));
  const updatedAt = Math.max(pageQ.dataUpdatedAt, sumQ.dataUpdatedAt);
  const refreshing = pageQ.isFetching || sumQ.isFetching;
  const card =
    !f.kind && !f.sensitive && !f.scope
      ? "total"
      : f.sensitive
        ? "alerts"
        : f.kind === "update"
          ? "updated"
          : f.scope || "";
  const chg = (k: "total" | "updated" | "docs" | "requests" | "sensitive" | "finance") =>
    s && p ? delta(s[k], p[k]) : null;
  const peopleList = Object.values(people).sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const advancedOn = !!f.role || f.sensitive;

  return (
    <div
      className="mx-auto w-full max-w-[1500px] space-y-4 pb-10"
      dir={lang === "en" ? "ltr" : "rtl"}
    >
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-1 text-primary" aria-hidden>
            <Activity className="size-8" strokeWidth={2.25} />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {tr("مركز المتابعة والنشاط", "Activity & Audit Center")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {tr(
                "متابعة شاملة لكل ما يتم داخل النظام من عمليات وتعديلات.",
                "A full view of every operation and change made in the system.",
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => qc.invalidateQueries({ queryKey: ["audit-center"] })}
              className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-medium shadow-sm transition-colors hover:border-primary/40"
            >
              <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
              {tr("تحديث البيانات", "Refresh data")}
            </button>
            <ExportButton
              filters={filters}
              data={peopleQ.data}
              lang={lang}
              canSeeCost={canSeeCost}
            />
          </div>
          {updatedAt > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Info className="size-3.5" />
              {tr("آخر تحديث: اليوم", "Last updated: today")} {clock(updatedAt, lang)}
            </span>
          )}
        </div>
      </div>

      {/* period */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="me-1 text-sm font-semibold">{tr("الفترة:", "Period:")}</span>
        {(
          [
            ["today", tr("اليوم", "Today")],
            ["7", tr("آخر 7 أيام", "Last 7 days")],
            ["30", tr("آخر 30 يوم", "Last 30 days")],
            ["month", tr("هذا الشهر", "This month")],
          ] as const
        ).map(([k, label]) => (
          <Pill key={k} on={preset === k} onClick={() => setPeriod(k)}>
            {label}
          </Pill>
        ))}
        <Pill on={preset === "custom"} onClick={() => setPeriod("custom")}>
          <CalendarDays className="size-4" />
          {tr("نطاق مخصص", "Custom range")}
        </Pill>
        {preset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5">
              {tr("من", "From")}
              <input
                type="date"
                value={f.from}
                min={firstQ.data ?? undefined}
                max={f.to}
                onChange={(e) => e.target.value && setF((x) => ({ ...x, from: e.target.value }))}
                className="h-9 rounded-lg border bg-card px-2"
              />
            </label>
            <label className="flex items-center gap-1.5">
              {tr("إلى", "To")}
              <input
                type="date"
                value={f.to}
                min={f.from}
                max={today}
                onChange={(e) => e.target.value && setF((x) => ({ ...x, to: e.target.value }))}
                className="h-9 rounded-lg border bg-card px-2"
              />
            </label>
          </div>
        )}
      </div>

      {/* six cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 min-[1440px]:grid-cols-6">
        <Kpi
          title={tr("إجمالي العمليات", "Total operations")}
          note={tr("إجمالي الأنشطة المسجلة", "All recorded activity")}
          icon={Activity}
          tone="orange"
          value={s?.total}
          change={chg("total")}
          noCompare={!prev}
          on={card === "total"}
          onClick={() => pick({})}
        />
        <Kpi
          title={tr("سجلات معدلة", "Updated records")}
          note={tr("سجلات تم تعديل بياناتها", "Records whose data changed")}
          icon={CalendarClock}
          tone="violet"
          value={s?.updated}
          change={chg("updated")}
          noCompare={!prev}
          on={card === "updated"}
          onClick={() => pick(card === "updated" ? {} : { kind: "update" })}
        />
        <Kpi
          title={tr("سندات أو فواتير", "Vouchers")}
          note={tr("سندات تم إنشاؤها أو تعديلها", "Vouchers created or changed")}
          icon={FileText}
          tone="orange"
          value={s?.docs}
          change={chg("docs")}
          noCompare={!prev}
          on={card === "docs"}
          onClick={() => pick(card === "docs" ? {} : { scope: "docs" })}
        />
        <Kpi
          title={tr("طلبات التعديل", "Edit requests")}
          note={tr("طلبات موافقة على أسعار وتعديلات", "Price / amendment approvals")}
          icon={Layers}
          tone="blue"
          value={s?.requests}
          change={chg("requests")}
          noCompare={!prev}
          on={card === "requests"}
          onClick={() => pick(card === "requests" ? {} : { scope: "requests" })}
        />
        <Kpi
          title={tr("مخالفات أو تنبيهات", "Alerts")}
          note={tr("تتطلب مراجعة سريعة", "Need a quick review")}
          icon={TriangleAlert}
          tone="orange"
          value={s?.sensitive}
          change={chg("sensitive")}
          noCompare={!prev}
          on={card === "alerts"}
          onClick={() => pick(card === "alerts" ? {} : { sensitive: true })}
        />
        <Kpi
          title={tr("عمليات محاسبية", "Accounting operations")}
          note={tr("عمليات مالية وقيود محاسبية", "Money and accounting operations")}
          icon={Users}
          tone="violet"
          value={s?.finance}
          change={chg("finance")}
          noCompare={!prev}
          on={card === "finance"}
          onClick={() => pick(card === "finance" ? {} : { scope: "finance" })}
        />
      </div>

      {/* filters */}
      <div className="flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-sm lg:flex-row lg:items-center">
        <label className="relative flex min-w-0 flex-1 items-center">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tr(
              "ابحث باسم المستخدم، رقم العملية، أو وصف النشاط...",
              "Search by user, reference or activity…",
            )}
            aria-label={tr("بحث", "Search")}
            className="h-11 w-full rounded-xl border bg-card ps-4 pe-10 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          />
          {text ? (
            <button
              type="button"
              onClick={() => setText("")}
              className="absolute end-3 text-muted-foreground hover:text-foreground"
              aria-label={tr("مسح", "Clear")}
            >
              <X className="size-4" />
            </button>
          ) : (
            <Search className="pointer-events-none absolute end-3.5 size-4 text-muted-foreground" />
          )}
        </label>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <IconSelect
            icon={Circle}
            label={tr("الحالة", "Status")}
            value=""
            onChange={() => undefined}
            all={tr("كل الحالة", "All statuses")}
            options={[["done", tr("تمت", "Done")]]}
            disabledOption={tr("فشلت — لا تُسجَّل", "Failed — not logged")}
          />
          <IconSelect
            icon={LayoutGrid}
            label={tr("الوحدة", "Module")}
            value={f.module}
            onChange={(v) => setF((x) => ({ ...x, module: v as ModuleKey | "" }))}
            all={tr("كل الوحدات", "All modules")}
            options={(Object.keys(MODULES) as ModuleKey[]).map((m) => [
              m,
              lang === "en" ? MODULES[m][1] : MODULES[m][0],
            ])}
          />
          <IconSelect
            icon={Layers}
            label={tr("نوع العملية", "Operation type")}
            value={f.kind}
            onChange={(v) => setF((x) => ({ ...x, kind: v as ActionKind | "" }))}
            all={tr("كل العمليات", "All operations")}
            options={(Object.keys(KINDS) as ActionKind[]).map((k) => [
              k,
              lang === "en" ? KINDS[k][1] : KINDS[k][0],
            ])}
          />
          <IconSelect
            icon={Users}
            label={tr("المستخدم", "User")}
            value={f.actor ?? ""}
            onChange={(v) => setF((x) => ({ ...x, actor: v || undefined }))}
            all={tr("المستخدمين", "Users")}
            options={peopleList.map((x) => [x.id, x.name])}
          />
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 sm:col-span-1",
                  advancedOn && "ring-2 ring-primary/30 ring-offset-2",
                )}
              >
                <Filter className="size-4" />
                {tr("تصفية متقدمة", "Advanced filter")}
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="w-72 space-y-3 rounded-xl p-4"
              dir={lang === "en" ? "ltr" : "rtl"}
            >
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-muted-foreground">
                  {tr("دور الموظف", "Employee role")}
                </div>
                <select
                  value={f.role}
                  onChange={(e) => setF((x) => ({ ...x, role: e.target.value }))}
                  className="h-10 w-full rounded-lg border bg-card px-2 text-sm"
                >
                  <option value="">{tr("كل الأدوار", "All roles")}</option>
                  {Object.entries(peopleQ.data?.roles ?? {})
                    .filter(([code]) => Object.values(people).some((x) => x.roles.includes(code)))
                    .map(([code]) => (
                      <option key={code} value={code}>
                        {roleWord(code, lang, peopleQ.data?.roles)}
                      </option>
                    ))}
                </select>
              </div>
              <button
                type="button"
                aria-pressed={f.sensitive}
                onClick={() => setF((x) => ({ ...x, sensitive: !x.sensitive }))}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-sm",
                  f.sensitive ? "border-amber-300 bg-amber-50 text-amber-900" : "hover:bg-muted/50",
                )}
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldAlert className="size-4" />
                  {tr("العمليات الحساسة بس", "Sensitive only")}
                </span>
                {f.sensitive && <Check className="size-4" />}
              </button>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {tr(
                  "السجل بيحفظ العمليات اللي تمت بس — المحاولات اللي فشلت مش بتتسجل.",
                  "Only completed operations are logged — failed attempts are not recorded.",
                )}
              </p>
              {anyFilter && (
                <button
                  type="button"
                  onClick={reset}
                  className="w-full rounded-lg py-2 text-xs font-medium text-primary hover:bg-primary/5"
                >
                  {tr("مسح كل الفلاتر", "Reset all filters")}
                </button>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* table */}
      <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="text-base font-bold">
            {pageQ.isFetching && !pageQ.data ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                {total.toLocaleString("en-US")} {tr("عملية مسجلة", "recorded operations")}
              </>
            )}
          </span>
          <div className="hidden items-center gap-1 xl:flex">
            <ViewBtn
              on={view === "list"}
              onClick={() => setView("list")}
              label={tr("قائمة", "List")}
            >
              <List className="size-4" />
            </ViewBtn>
            <ViewBtn
              on={view === "table"}
              onClick={() => setView("table")}
              label={tr("جدول", "Table")}
            >
              <Rows3 className="size-4" />
            </ViewBtn>
          </div>
        </div>
        {pageQ.isError ? (
          <p className="p-10 text-center text-sm text-destructive">
            {tr("تعذر تحميل سجل النشاط.", "Couldn't load the activity log.")}
          </p>
        ) : rows.length === 0 && !pageQ.isFetching ? (
          <p className="p-12 text-center text-sm text-muted-foreground">
            {tr("مفيش عمليات بالفلاتر دي.", "No activity matches these filters.")}
          </p>
        ) : (
          <>
            {view === "table" && (
              <div className="hidden px-3 xl:block">
                <table className="w-full table-fixed text-sm">
                  <colgroup>
                    <col className="w-[15%]" />
                    <col className="w-[10%]" />
                    <col className="w-[10%]" />
                    <col className="w-[10%]" />
                    <col />
                    <col className="w-[14%]" />
                    <col className="w-[8%]" />
                    <col className="w-[132px]" />
                  </colgroup>
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      {[
                        tr("المستخدم", "User"),
                        tr("نوع العملية", "Operation"),
                        tr("الوحدة", "Module"),
                        tr("المرجع", "Reference"),
                        tr("الوصف", "Description"),
                        tr("التاريخ والوقت", "Date & time"),
                        tr("الحالة", "Status"),
                        tr("إجراءات", "Actions"),
                      ].map((h, i, all) => (
                        <th
                          key={i}
                          className={cn(
                            "bg-primary/[0.07] px-3 py-3 text-start font-semibold",
                            i === 0 && "rounded-s-xl",
                            i === all.length - 1 && "rounded-e-xl",
                          )}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <Row
                        key={r.id}
                        r={r}
                        zebra={i % 2 === 1}
                        rec={resolved.records[r.id]}
                        data={peopleQ.data}
                        lang={lang}
                        onOpen={() => setOpen({ row: r })}
                        onActor={() => setOpen({ actor: r.actor_id })}
                        onFilterActor={() =>
                          r.actor_id && setF((x) => ({ ...x, actor: r.actor_id! }))
                        }
                        onFilterRef={(ref) => setText(ref)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ul
              className={cn(
                "grid gap-2 px-3 pb-1",
                view === "table" ? "md:grid-cols-2 xl:hidden" : "md:grid-cols-2 2xl:grid-cols-3",
              )}
            >
              {rows.map((r) => (
                <MobileRow
                  key={r.id}
                  r={r}
                  rec={resolved.records[r.id]}
                  data={peopleQ.data}
                  lang={lang}
                  onOpen={() => setOpen({ row: r })}
                />
              ))}
            </ul>
          </>
        )}
        {/* pages */}
        <div className="mt-2 flex flex-col items-center gap-3 border-t px-4 py-3 text-sm md:flex-row md:justify-between">
          <span className="text-muted-foreground">
            {total === 0
              ? tr("مفيش نتائج", "No results")
              : tr(
                  `عرض من ${page * size + 1} إلى ${Math.min(total, (page + 1) * size)} من إجمالي ${total.toLocaleString("en-US")} عملية`,
                  `Showing ${page * size + 1}–${Math.min(total, (page + 1) * size)} of ${total.toLocaleString("en-US")}`,
                )}
          </span>
          <Pager page={page} pages={pages} onPage={setPage} lang={lang} />
          <label className="flex items-center gap-2 text-muted-foreground">
            {tr("عدد النتائج في الصفحة", "Rows per page")}
            <select
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="h-9 rounded-lg border bg-card px-2 font-medium text-foreground"
            >
              {SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-0 sm:max-w-xl"
          dir={lang === "en" ? "ltr" : "rtl"}
        >
          {open?.row ? (
            <Details
              key={open.row.id}
              r={open.row}
              data={peopleQ.data}
              lang={lang}
              canSeeCost={canSeeCost}
              onActor={(a) => setOpen({ actor: a })}
              onBack={
                open.back && open.actor !== undefined
                  ? () => setOpen({ actor: open.actor })
                  : undefined
              }
            />
          ) : open && open.actor !== undefined ? (
            <Profile
              key={open.actor ?? "system"}
              actor={open.actor}
              data={peopleQ.data}
              from={f.from}
              to={f.to}
              lang={lang}
              onOpen={(r) => setOpen({ row: r, actor: open.actor, back: true })}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ───────────── pieces ───────────── */

function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full border px-5 text-sm font-medium transition-colors",
        on
          ? "border-primary bg-primary text-primary-foreground shadow-sm"
          : "bg-card text-foreground hover:border-primary/40",
      )}
    >
      {children}
    </button>
  );
}

const TONES = {
  orange: "bg-primary/10 text-primary",
  violet: "bg-violet-100 text-violet-600",
  blue: "bg-blue-100 text-blue-600",
} as const;

function Kpi({
  title,
  note,
  icon: Icon,
  tone,
  value,
  change,
  noCompare,
  on,
  onClick,
}: {
  title: string;
  note: string;
  icon: LucideIcon;
  tone: keyof typeof TONES;
  value: number | undefined;
  change: number | null;
  noCompare: boolean;
  on: boolean;
  onClick: () => void;
}) {
  const { tr } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "flex min-h-[132px] flex-col justify-between gap-2 rounded-2xl border bg-card p-4 text-start shadow-sm transition-colors",
        on
          ? "border-primary/70 bg-primary/[0.04] ring-1 ring-primary/20"
          : "hover:border-primary/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm leading-snug font-bold">{title}</div>
          <div className="mt-2 text-2xl font-bold tabular-nums sm:text-3xl">
            {value === undefined ? (
              <span className="text-muted-foreground">…</span>
            ) : (
              value.toLocaleString("en-US")
            )}
          </div>
        </div>
        <span
          className={cn(
            "inline-flex size-10 shrink-0 items-center justify-center rounded-xl sm:size-12",
            TONES[tone],
          )}
        >
          <Icon className="size-5 sm:size-6" />
        </span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className="text-xs leading-snug text-muted-foreground">{note}</span>
        {change !== null ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
              change >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
            )}
            dir="ltr"
          >
            {change >= 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
            {change > 0 ? "+" : ""}
            {change}%
          </span>
        ) : (
          <span
            title={
              noCompare
                ? tr("مفيش بيانات قبل الفترة دي للمقارنة", "No earlier data to compare")
                : tr("مفيش مقارنة", "No comparison")
            }
            className="inline-flex shrink-0 items-center rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"
          >
            —
          </span>
        )}
      </div>
    </button>
  );
}

function IconSelect({
  icon: Icon,
  label,
  value,
  onChange,
  all,
  options,
  disabledOption,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  onChange: (v: string) => void;
  all: string;
  options: Array<[string, string]>;
  disabledOption?: string;
}) {
  return (
    <label className="relative flex items-center">
      <Icon className="pointer-events-none absolute start-3 size-4 text-muted-foreground" />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-11 w-full min-w-0 appearance-none rounded-xl border bg-card ps-9 pe-8 text-sm font-medium sm:w-auto sm:min-w-[9.5rem]",
          value && "border-primary/50 text-primary",
        )}
      >
        <option value="">{all}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
        {disabledOption && <option disabled>{disabledOption}</option>}
      </select>
      <ChevronDown className="pointer-events-none absolute end-3 size-4 text-muted-foreground" />
    </label>
  );
}

function ViewBtn({
  on,
  onClick,
  label,
  children,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg border transition-colors",
        on
          ? "border-primary/40 bg-primary/10 text-primary"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Pager({
  page,
  pages,
  onPage,
  lang,
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
  lang: Lang;
}) {
  const rtl = lang !== "en";
  const First = rtl ? ChevronsRight : ChevronsLeft;
  const Prev = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;
  const Last = rtl ? ChevronsLeft : ChevronsRight;
  const start = Math.max(0, Math.min(page - 1, pages - 4));
  const nums = Array.from({ length: Math.min(4, pages) }, (_, i) => start + i);
  const btn =
    "inline-flex size-9 items-center justify-center rounded-lg border bg-card text-sm disabled:opacity-40";
  return (
    <div className="flex items-center gap-1.5" dir={rtl ? "rtl" : "ltr"}>
      <button
        type="button"
        className={btn}
        disabled={page === 0}
        onClick={() => onPage(0)}
        aria-label="first"
      >
        <First className="size-4" />
      </button>
      <button
        type="button"
        className={btn}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        aria-label="previous"
      >
        <Prev className="size-4" />
      </button>
      {nums.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onPage(n)}
          aria-current={n === page ? "page" : undefined}
          className={cn(
            btn,
            "font-semibold tabular-nums",
            n === page && "border-primary bg-primary text-primary-foreground",
          )}
        >
          {n + 1}
        </button>
      ))}
      <button
        type="button"
        className={btn}
        disabled={page + 1 >= pages}
        onClick={() => onPage(page + 1)}
        aria-label="next"
      >
        <Next className="size-4" />
      </button>
      <button
        type="button"
        className={btn}
        disabled={page + 1 >= pages}
        onClick={() => onPage(pages - 1)}
        aria-label="last"
      >
        <Last className="size-4" />
      </button>
    </div>
  );
}

function KindBadge({ r, lang }: { r: AuditRow; lang: Lang }) {
  const c = classify(r, lang);
  const b = KIND_BADGE[c.kind];
  const Icon = b.icon;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap",
          b.tone,
        )}
      >
        <Icon className="size-3.5" />
        {lang === "en" ? b.en : b.ar}
      </span>
      {c.sensitive && <SensitiveMark lang={lang} />}
    </span>
  );
}

function SensitiveMark({ lang }: { lang: Lang }) {
  return (
    <span
      title={lang === "en" ? "Sensitive action" : "عملية حساسة"}
      aria-label={lang === "en" ? "Sensitive action" : "عملية حساسة"}
      className="inline-flex size-5 items-center justify-center rounded-full bg-amber-50 text-amber-700"
    >
      <ShieldAlert className="size-3" />
    </span>
  );
}

function Who({
  id,
  data,
  lang,
  small,
}: {
  id: string | null;
  data: PeopleData | undefined;
  lang: Lang;
  small?: boolean;
}) {
  const p = id ? data?.people[id] : undefined;
  const name = actorName(id, data?.people ?? {}, lang);
  const role = p?.roles.map((r) => roleWord(r, lang, data?.roles))[0];
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <PersonAvatar name={name} path={p?.avatar} size={small ? 30 : 36} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">
          <bdi>{name}</bdi>
        </span>
        {role && <span className="block truncate text-[11px] text-muted-foreground">{role}</span>}
      </span>
    </span>
  );
}

function ModuleCell({ r, lang }: { r: AuditRow; lang: Lang }) {
  const m = moduleOf(r.entity);
  const Icon = MODULE_ICON[m];
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <span className="truncate text-sm" title={lang === "en" ? MODULES[m][1] : MODULES[m][0]}>
        {lang === "en" ? MODULE_SHORT[m][1] : MODULE_SHORT[m][0]}
      </span>
    </span>
  );
}

function RefBadge({ rec }: { rec: RecordRef | undefined }) {
  if (!rec) return <span className="text-muted-foreground">…</span>;
  if (!rec.label) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span
      title={rec.sub ?? rec.noun}
      className="inline-block max-w-full truncate rounded-md bg-indigo-50 px-2 py-1 text-xs font-bold tracking-wide text-indigo-700"
    >
      <bdi>{rec.label}</bdi>
    </span>
  );
}

function Done({ lang }: { lang: Lang }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold whitespace-nowrap text-emerald-700">
      <Check className="size-3.5" />
      {lang === "en" ? "Done" : "تمت"}
    </span>
  );
}

function Row({
  r,
  zebra,
  rec,
  data,
  lang,
  onOpen,
  onActor,
  onFilterActor,
  onFilterRef,
}: {
  r: AuditRow;
  zebra: boolean;
  rec: RecordRef | undefined;
  data: PeopleData | undefined;
  lang: Lang;
  onOpen: () => void;
  onActor: () => void;
  onFilterActor: () => void;
  onFilterRef: (ref: string) => void;
}) {
  const en = lang === "en";
  return (
    <tr
      className={cn(
        "cursor-pointer align-middle transition-colors hover:bg-primary/[0.04]",
        zebra && "bg-muted/40",
      )}
      onClick={onOpen}
    >
      <td className="rounded-s-xl px-3 py-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onActor();
          }}
          className="max-w-full rounded-md text-start hover:underline"
        >
          <Who id={r.actor_id} data={data} lang={lang} />
        </button>
      </td>
      <td className="px-3 py-2.5">
        <KindBadge r={r} lang={lang} />
      </td>
      <td className="overflow-hidden px-3 py-2.5">
        <ModuleCell r={r} lang={lang} />
      </td>
      <td className="overflow-hidden px-3 py-2.5">
        <RefBadge rec={rec} />
      </td>
      <td className="px-3 py-2.5">
        <span className="line-clamp-2 text-sm">
          <bdi>{keepRefs(describe(r, rec ?? null, lang))}</bdi>
        </span>
      </td>
      <td className="px-3 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          <CalendarDays className="size-3.5 shrink-0" />
          <bdi>{fullTime(r.created_at, lang)}</bdi>
        </span>
      </td>
      <td className="px-3 py-2.5">
        <Done lang={lang} />
      </td>
      <td className="rounded-e-xl px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs font-semibold hover:border-primary/50 hover:text-primary"
          >
            <Eye className="size-3.5" />
            {en ? "Details" : "التفاصيل"}
          </button>
          <DropdownMenu dir={en ? "ltr" : "rtl"}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={en ? "More" : "المزيد"}
                className="inline-flex size-8 items-center justify-center rounded-lg border bg-card hover:border-primary/50"
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={onOpen}>
                <Eye className="size-4" />
                {en ? "Details" : "التفاصيل"}
              </DropdownMenuItem>
              {rec?.link && (
                <DropdownMenuItem asChild>
                  <Link to={rec.link.to as never} search={rec.link.search as never}>
                    <ExternalLink className="size-4" />
                    {en ? "Open the record" : "افتح السجل"}
                  </Link>
                </DropdownMenuItem>
              )}
              {rec?.label && (
                <DropdownMenuItem
                  onClick={() => {
                    void navigator.clipboard?.writeText(rec.label);
                    toast.success(en ? "Copied" : "اتنسخ");
                  }}
                >
                  <Copy className="size-4" />
                  {en ? "Copy reference" : "انسخ المرجع"}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {r.actor_id && (
                <DropdownMenuItem onClick={onActor}>
                  <UserRound className="size-4" />
                  {en ? "Employee activity" : "نشاط الموظف"}
                </DropdownMenuItem>
              )}
              {r.actor_id && (
                <DropdownMenuItem onClick={onFilterActor}>
                  <Filter className="size-4" />
                  {en ? "Only this employee" : "عمليات الموظف ده بس"}
                </DropdownMenuItem>
              )}
              {rec?.label && (
                <DropdownMenuItem onClick={() => onFilterRef(rec.label)}>
                  <Search className="size-4" />
                  {en ? "Everything on this reference" : "كل اللي حصل على المرجع ده"}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </tr>
  );
}

function MobileRow({
  r,
  rec,
  data,
  lang,
  onOpen,
}: {
  r: AuditRow;
  rec: RecordRef | undefined;
  data: PeopleData | undefined;
  lang: Lang;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-2.5 rounded-xl border bg-card p-3 text-start transition-colors hover:border-primary/40"
      >
        <div className="flex w-full items-start justify-between gap-2">
          <Who id={r.actor_id} data={data} lang={lang} small />
          <KindBadge r={r} lang={lang} />
        </div>
        <span className="text-sm">
          <bdi>{keepRefs(describe(r, rec ?? null, lang))}</bdi>
        </span>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <ModuleCell r={r} lang={lang} />
          <RefBadge rec={rec} />
        </div>
        <div className="flex w-full items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <CalendarDays className="size-3.5" />
            <bdi>{fullTime(r.created_at, lang)}</bdi>
          </span>
          <Done lang={lang} />
        </div>
      </button>
    </li>
  );
}

/* ───────────── details drawer ───────────── */

const REASON_KEYS = [
  "reason",
  "cancel_reason",
  "release_reason",
  "archive_reason",
  "close_reason",
  "late_entry_note",
  "note",
];

function reasonOf(r: AuditRow): string | null {
  const d = (r.details ?? {}) as Record<string, unknown>;
  const c = (d["changes"] ?? {}) as Record<string, unknown>;
  for (const k of REASON_KEYS) {
    const v = c[k] as unknown;
    const val =
      v && typeof v === "object" && "after" in (v as object) ? (v as { after: unknown }).after : v;
    if (typeof val === "string" && val.trim()) return val;
    if (typeof d[k] === "string" && (d[k] as string).trim()) return d[k] as string;
  }
  return null;
}

function Details({
  r,
  data,
  lang,
  canSeeCost,
  onActor,
  onBack,
}: {
  r: AuditRow;
  data: PeopleData | undefined;
  lang: Lang;
  canSeeCost: boolean;
  onActor: (a: string | null) => void;
  onBack?: (() => void) | undefined;
}) {
  const { tr } = useI18n();
  const people = data?.people ?? {};
  const resQ = useQuery({
    queryKey: ["audit-center", "resolve", lang, [r.id]],
    queryFn: () => resolveRecords([r], people, lang),
  });
  const rec = resQ.data?.records[r.id];
  const names = resQ.data?.names ?? {};
  const c = classify(r, lang);
  const m = moduleOf(r.entity);
  const diff = diffLines(r, { lang, names, canSeeCost });
  const facts = factLines(r, { lang, names, canSeeCost });
  const deleted = c.kind === "delete";
  const reason = reasonOf(r);
  const sameQ = useQuery({
    queryKey: ["audit-center", "same", r.id],
    queryFn: async () => {
      const rows = await sameOperation(r);
      const res = rows.length
        ? await resolveRecords(rows, people, lang)
        : { records: {}, names: {} };
      return { rows, res };
    },
  });

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 border-b bg-card py-4 pr-12 pl-5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {lang === "en" ? (
              <ArrowLeft className="size-3.5" />
            ) : (
              <ArrowRight className="size-3.5" />
            )}
            {tr("رجوع لنشاط الموظف", "Back to employee activity")}
          </button>
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SheetTitle className="text-base leading-snug">
              <bdi>{keepRefs(describe(r, rec ?? null, lang))}</bdi>
            </SheetTitle>
            <SheetDescription className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
              <KindBadge r={r} lang={lang} />
              <span>·</span>
              <span>{lang === "en" ? MODULES[m][1] : MODULES[m][0]}</span>
            </SheetDescription>
          </div>
        </div>
      </div>

      <div className="space-y-5 px-5 py-5">
        {/* A */}
        <Section title={tr("بيانات العملية", "Activity information")}>
          <button
            type="button"
            onClick={() => onActor(r.actor_id)}
            className="mb-3 flex w-full items-center justify-between rounded-lg border p-2.5 text-start hover:border-primary/40"
          >
            <Who id={r.actor_id} data={data} lang={lang} />
            <span className="text-xs text-primary">{tr("نشاطه", "Activity")}</span>
          </button>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            <Fact k={tr("الإجراء", "Action")} v={c.verb} />
            <Fact k={tr("القسم", "Module")} v={lang === "en" ? MODULES[m][1] : MODULES[m][0]} />
            <Fact k={tr("نوع السجل", "Record type")} v={rec?.noun ?? "…"} />
            <Fact k={tr("السجل", "Record")} v={rec ? rec.label || "—" : "…"} />
            <Fact k={tr("التاريخ والوقت", "Date & time")} v={fullTime(r.created_at, lang)} />
            <Fact k={tr("الحالة", "Status")} v={<Done lang={lang} />} />
            <Fact k={tr("رقم النشاط", "Activity ID")} v={`#${r.id}`} />
          </dl>
        </Section>

        {/* B */}
        <Section title={tr("إيه اللي اتغيّر؟", "What changed?")}>
          {deleted && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              <Trash2 className="size-4" />
              {tr(
                "السجل ده اتحذف / اتلغى — دي البيانات اللي اتحفظت وقتها.",
                "This record was deleted — below is what was kept at the time.",
              )}
            </div>
          )}
          {r.action === "md_update" ? (
            diff.length ? (
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-start font-medium">{tr("الحقل", "Field")}</th>
                      <th className="px-3 py-2 text-start font-medium">
                        {tr("القيمة القديمة", "Previous value")}
                      </th>
                      <th className="px-3 py-2 text-start font-medium">
                        {tr("القيمة الجديدة", "New value")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {diff.map((d) => (
                      <tr key={d.key} className="align-top">
                        <td className="px-3 py-2 text-xs font-medium">
                          {d.label}
                          {d.raw && (
                            <span className="block text-[10px] font-normal text-muted-foreground">
                              {d.raw}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs break-words text-muted-foreground">
                          <span
                            className={cn(
                              !d.masked &&
                                "rounded bg-rose-50 px-1 text-rose-800 line-through decoration-rose-300",
                            )}
                          >
                            <bdi>{d.before}</bdi>
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs break-words">
                          <span
                            className={cn(
                              !d.masked &&
                                "rounded bg-emerald-50 px-1 font-medium text-emerald-800",
                            )}
                          >
                            <bdi>{d.after}</bdi>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>
                {tr(
                  "مفيش حقول ظاهرة اتغيّرت في العملية دي.",
                  "No visible fields changed in this activity.",
                )}
              </Empty>
            )
          ) : facts.length ? (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                {r.action === "md_insert"
                  ? tr(
                      "البيانات اللي اتسجلت وقت الإنشاء (مفيش قيمة قديمة لسجل جديد):",
                      "Data recorded at creation (a new record has no previous value):",
                    )
                  : tr("التفاصيل اللي العملية حفظتها:", "Details stored with this activity:")}
              </p>
              <dl className="grid grid-cols-1 gap-y-1.5 rounded-lg border p-3 text-sm sm:grid-cols-2 sm:gap-x-4">
                {facts.map((x) => (
                  <Fact key={x.key} k={x.label} v={x.value} raw={x.raw} />
                ))}
              </dl>
            </>
          ) : (
            <Empty>{tr("العملية دي ماحفظتش تفاصيل.", "This activity stored no details.")}</Empty>
          )}
          {!canSeeCost &&
            ((r.details as { masked?: boolean } | null)?.masked === true ||
              diff.some((d) => d.masked) ||
              facts.some((x) => x.masked)) && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {tr(
                  "بيانات التكلفة مخفية حسب صلاحياتك.",
                  "Cost data is hidden for your permissions.",
                )}
              </p>
            )}
        </Section>

        {/* C */}
        <Section title={tr("معلومات مرتبطة", "Related information")}>
          <div className="space-y-2 text-sm">
            {rec?.link ? (
              <Link
                to={rec.link.to as never}
                search={rec.link.search as never}
                className="flex items-center justify-between rounded-lg border p-2.5 hover:border-primary/40"
              >
                <span>
                  <span className="block font-medium">
                    <bdi>{rec.label}</bdi>
                  </span>
                  <span className="block text-xs text-muted-foreground">{rec.sub ?? rec.noun}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-primary">
                  {tr("افتح", "Open")}
                  <ExternalLink className="size-3.5" />
                </span>
              </Link>
            ) : (
              <Empty>
                {deleted
                  ? tr(
                      "السجل مش موجود دلوقتي، فمفيش لينك ليه.",
                      "The record no longer exists, so there is no link.",
                    )
                  : tr("مفيش صفحة تتفتح للسجل ده.", "No page to open for this record.")}
              </Empty>
            )}
            {reason && (
              <div className="rounded-lg bg-muted/50 p-2.5">
                <div className="text-[11px] text-muted-foreground">
                  {tr("السبب / الملاحظة", "Reason / note")}
                </div>
                <div>
                  <bdi>{reason}</bdi>
                </div>
              </div>
            )}
            {sameQ.data && sameQ.data.rows.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Layers className="size-3.5" />
                  {tr("حصل في نفس العملية", "Part of the same operation")} ({sameQ.data.rows.length}
                  )
                </div>
                <ul className="divide-y rounded-lg border">
                  {sameQ.data.rows.slice(0, 12).map((x) => (
                    <li
                      key={x.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs"
                    >
                      <span className="min-w-0 truncate">
                        <bdi>{describe(x, sameQ.data.res.records[x.id] ?? null, lang)}</bdi>
                      </span>
                      <span className="shrink-0 text-muted-foreground">#{x.id}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Section>

        <details className="text-[11px] text-muted-foreground">
          <summary className="cursor-pointer select-none">
            {tr("مرجع تقني (للدعم الفني)", "Technical reference (for support)")}
          </summary>
          <div className="mt-1 font-mono" dir="ltr">
            {r.action} · {r.entity}
            {r.entity_id ? ` · ${r.entity_id}` : ""}
          </div>
        </details>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}
function Fact({ k, v, raw }: { k: string; v: ReactNode; raw?: string | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">
        {k}
        {raw && <span className="ms-1 opacity-70">({raw})</span>}
      </dt>
      <dd className="break-words">{typeof v === "string" ? <bdi>{v}</bdi> : v}</dd>
    </div>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{children}</p>
  );
}

/* ───────────── employee profile ───────────── */

function Profile({
  actor,
  data,
  from,
  to,
  lang,
  onOpen,
}: {
  actor: string | null;
  data: PeopleData | undefined;
  from: string;
  to: string;
  lang: Lang;
  onOpen: (r: AuditRow) => void;
}) {
  const { tr } = useI18n();
  const people = data?.people ?? {};
  const [limit, setLimit] = useState(20);
  const statsQ = useQuery({
    queryKey: ["audit-center", "actor", actor, from, to],
    queryFn: () => loadActorStats(actor ?? "", from, to, people),
    enabled: !!actor,
  });
  const listQ = useQuery({
    queryKey: ["audit-center", "actor-list", actor, from, to, limit],
    queryFn: () => loadPage({ ...emptyFilters(from, to), actor: actor ?? "" }, people, 0, limit),
    enabled: !!actor,
    placeholderData: keepPreviousData,
  });
  const rows = listQ.data?.rows ?? [];
  const resQ = useQuery({
    queryKey: ["audit-center", "resolve", lang, rows.map((r) => r.id)],
    queryFn: () => resolveRecords(rows, people, lang),
    enabled: rows.length > 0,
    placeholderData: keepPreviousData,
  });
  const s = statsQ.data;
  const max = Math.max(1, ...(s?.modules.map((x) => x.n) ?? [1]));
  const name = actorName(actor, people, lang);

  return (
    <div>
      <div className="border-b bg-card py-4 pr-12 pl-5">
        <SheetTitle className="sr-only">{name}</SheetTitle>
        <SheetDescription className="sr-only">
          {tr("نشاط الموظف", "Employee activity")}
        </SheetDescription>
        <Who id={actor} data={data} lang={lang} />
        <p className="mt-2 text-[11px] text-muted-foreground">
          {tr(
            "الأرقام عن الفترة المختارة في الصفحة",
            "Figures cover the period chosen on the page",
          )}
        </p>
      </div>
      {!actor ? (
        <p className="p-5 text-sm text-muted-foreground">
          {tr(
            "العمليات دي عملها النظام لوحده (مهام تلقائية)، مش موظف.",
            "These were done by the system itself (automatic jobs), not an employee.",
          )}
        </p>
      ) : (
        <div className="space-y-5 px-5 py-5">
          <div className="grid grid-cols-3 gap-2">
            <Mini label={tr("إجمالي", "Total")} v={s?.total} />
            <Mini label={tr("إنشاء", "Created")} v={s?.created} />
            <Mini label={tr("تعديل", "Updated")} v={s?.updated} />
            <Mini label={tr("حذف", "Deleted")} v={s?.deleted} />
            <Mini label={tr("حساسة", "Sensitive")} v={s?.sensitive} warn />
            <Mini
              label={tr("آخر نشاط", "Most recent")}
              text={rows[0] ? fullTime(rows[0].created_at, lang) : s ? "—" : undefined}
            />
          </div>
          <Section title={tr("حسب القسم", "By module")}>
            {s && s.modules.length === 0 ? (
              <Empty>{tr("مفيش نشاط في الفترة دي.", "No activity in this period.")}</Empty>
            ) : (
              <ul className="space-y-1.5">
                {(s?.modules ?? []).map((x) => (
                  <li
                    key={x.module}
                    className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-2 text-xs"
                  >
                    <span className="truncate">
                      {lang === "en" ? MODULES[x.module][1] : MODULES[x.module][0]}
                    </span>
                    <span className="h-2 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary/70"
                        style={{ width: `${(x.n / max) * 100}%` }}
                      />
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {x.n.toLocaleString("en-US")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={tr("الخط الزمني", "Activity timeline")}>
            <ol className="relative space-y-3 border-s ps-4">
              {rows.map((r) => {
                const rec = resQ.data?.records[r.id];
                const c = classify(r, lang);
                return (
                  <li key={r.id} className="relative">
                    <span
                      className={cn(
                        "absolute -start-[1.4rem] top-1.5 size-2.5 rounded-full ring-2 ring-card",
                        c.sensitive ? "bg-amber-500" : "bg-primary/60",
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => onOpen(r)}
                      className="w-full text-start hover:underline"
                    >
                      <span className="block text-[13px]">
                        <bdi>{keepRefs(describe(r, rec ?? null, lang))}</bdi>
                      </span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {fullTime(r.created_at, lang)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {listQ.data && listQ.data.total > rows.length && (
              <button
                type="button"
                onClick={() => setLimit((n) => n + 20)}
                className="mt-3 w-full rounded-md border py-2 text-xs hover:border-primary/40"
              >
                {listQ.isFetching ? (
                  <Loader2 className="mx-auto size-4 animate-spin" />
                ) : (
                  tr("اعرض أكتر", "Show more")
                )}
              </button>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}

function Mini({
  label,
  v,
  text,
  warn,
}: {
  label: string;
  v?: number | undefined;
  text?: string | undefined;
  warn?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border p-2.5", warn && "border-amber-200 bg-amber-50/50")}>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn("font-semibold tabular-nums", text ? "text-xs" : "text-lg")}>
        {text ?? (v === undefined ? "…" : v.toLocaleString("en-US"))}
      </div>
    </div>
  );
}

/* ───────────── Excel ───────────── */

function ExportButton({
  filters,
  data,
  lang,
  canSeeCost,
}: {
  filters: AuditFilters;
  data: PeopleData | undefined;
  lang: Lang;
  canSeeCost: boolean;
}) {
  const { tr } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!data) return;
    setBusy(true);
    try {
      const { rows, capped } = await loadAll(filters, data.people);
      const records: Resolved["records"] = {};
      for (let i = 0; i < rows.length; i += 400) {
        const res = await resolveRecords(rows.slice(i, i + 400), data.people, lang);
        Object.assign(records, res.records);
      }
      const { auditWorkbook } = await import("./excel");
      const blob = await auditWorkbook(rows, records, data, lang, canSeeCost);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${lang === "en" ? "Activity log" : "سجل النشاط"} ${filters.from} - ${filters.to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      if (capped)
        toast.warning(
          tr(
            "الملف فيه أول 10,000 عملية بس — ضيّق الفلاتر لو محتاج الباقي.",
            "The file holds the first 10,000 activities — narrow the filters for the rest.",
          ),
        );
    } catch {
      toast.error(tr("تعذر تجهيز ملف Excel.", "Couldn't prepare the Excel file."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={run}
      disabled={busy || !data}
      className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-medium shadow-sm transition-colors hover:border-primary/40 disabled:opacity-50"
    >
      {busy ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <FileSpreadsheet className="size-4 text-emerald-700" />
      )}
      {tr("تصدير إلى Excel", "Export to Excel")}
    </button>
  );
}
