// «مركز التدقيق والنشاط» (`/audit`, owner 2026-12-11): who did what, on which record, when, and what changed — in
// business words. Reads `audit_log` (row security: `audit.view`) and names records through the reader's own access.
// Read-only: there is no edit / delete of history anywhere on this page.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  FilePlus2,
  FilePen,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { PersonAvatar } from "@/components/app/PersonAvatar";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { NoAccess } from "@/features/master-data/components";
import { todayCairo } from "@/features/finance/model";
import {
  activeOn,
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

const SIZES = [25, 50, 100];
const KIND_TONE: Record<ActionKind, string> = {
  create: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  update: "bg-sky-50 text-sky-700 ring-sky-200",
  delete: "bg-rose-50 text-rose-700 ring-rose-200",
  cancel: "bg-rose-50 text-rose-700 ring-rose-200",
  reverse: "bg-orange-50 text-orange-700 ring-orange-200",
  confirm: "bg-teal-50 text-teal-700 ring-teal-200",
  approve: "bg-teal-50 text-teal-700 ring-teal-200",
  reject: "bg-rose-50 text-rose-700 ring-rose-200",
  permission: "bg-violet-50 text-violet-700 ring-violet-200",
  financial: "bg-amber-50 text-amber-800 ring-amber-200",
  other: "bg-muted text-muted-foreground ring-border",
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

const fullTime = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleString(lang === "en" ? "en-GB" : "ar-EG", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

type Preset = "today" | "7" | "30" | "custom";

export function AuditCenter() {
  const { allows } = useAuth();
  const { lang, tr } = useI18n();
  const can = allows("audit.view");
  const canSeeCost = allows("supplier_costs.view");
  const today = todayCairo();

  const [preset, setPreset] = useState<Preset>("7");
  const [f, setF] = useState<AuditFilters>(() => emptyFilters(addDays(today, -6), today));
  const [personText, setPersonText] = useState("");
  const [recordText, setRecordText] = useState("");
  const person = useDebounced(personText);
  const record = useDebounced(recordText);
  const filters = useMemo(() => ({ ...f, person, record }), [f, person, record]);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);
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
    enabled: can,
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
  const yesterday = addDays(today, -1);
  const activeQ = useQuery({
    queryKey: ["audit-center", "active", today],
    queryFn: async () => ({
      today: await activeOn(today),
      yesterday:
        firstQ.data && yesterday >= firstQ.data
          ? await activeOn(yesterday)
          : (null as number | null),
    }),
    enabled: can && firstQ.isSuccess,
  });

  if (!can) return <NoAccess what={tr("سجل النشاط", "the activity log")} />;

  const setPeriod = (p: Preset) => {
    setPreset(p);
    if (p === "today") setF((x) => ({ ...x, from: today, to: today }));
    if (p === "7") setF((x) => ({ ...x, from: addDays(today, -6), to: today }));
    if (p === "30") setF((x) => ({ ...x, from: addDays(today, -29), to: today }));
  };
  const reset = () => {
    setPreset("7");
    setF(emptyFilters(addDays(today, -6), today));
    setPersonText("");
    setRecordText("");
  };
  const anyFilter =
    preset !== "7" ||
    !!f.module ||
    !!f.kind ||
    f.sensitive ||
    !!f.role ||
    !!personText ||
    !!recordText;

  const s = sumQ.data;
  const p = prevQ.data;
  const pages = Math.max(1, Math.ceil(total / size));

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-5 pb-10">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {tr("مركز التدقيق والنشاط", "Audit & Activity Center")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tr(
              "مين عمل إيه، على أنهي سجل، وإمتى — وإيه اللي اتغيّر بالظبط.",
              "Who did what, on which record and when — and exactly what changed.",
            )}
          </p>
        </div>
        <ExportButton filters={filters} data={peopleQ.data} lang={lang} canSeeCost={canSeeCost} />
      </div>

      {/* period */}
      <div className="flex flex-wrap items-center gap-2">
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        {(
          [
            ["today", tr("النهارده", "Today")],
            ["7", tr("آخر 7 أيام", "Last 7 days")],
            ["30", tr("آخر 30 يوم", "Last 30 days")],
            ["custom", tr("فترة مخصصة", "Custom")],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setPeriod(k)}
            aria-pressed={preset === k}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              preset === k
                ? "border-primary bg-primary/10 text-primary"
                : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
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
                className="h-8 rounded-md border bg-card px-2"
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
                className="h-8 rounded-md border bg-card px-2"
              />
            </label>
          </div>
        )}
        {firstQ.data && (
          <span className="ms-auto text-xs text-muted-foreground">
            {tr("السجل بيبدأ من", "Log starts on")}{" "}
            {new Date(`${firstQ.data}T00:00:00Z`).toLocaleDateString(
              lang === "en" ? "en-GB" : "ar-EG",
              {
                dateStyle: "medium",
                timeZone: "UTC",
              },
            )}
          </span>
        )}
      </div>

      {/* cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Card
          icon={<Activity />}
          label={tr("إجمالي العمليات", "Total activities")}
          value={s?.total}
          change={s && p ? delta(s.total, p.total) : null}
          noCompare={!prev}
          active={!f.kind && !f.sensitive}
          onClick={() => setF((x) => ({ ...x, kind: "", sensitive: false }))}
        />
        <Card
          icon={<FilePlus2 />}
          label={tr("سجلات اتعملت", "Created records")}
          value={s?.created}
          change={s && p ? delta(s.created, p.created) : null}
          noCompare={!prev}
          active={f.kind === "create"}
          onClick={() => setF((x) => ({ ...x, kind: x.kind === "create" ? "" : "create" }))}
        />
        <Card
          icon={<FilePen />}
          label={tr("سجلات اتعدّلت", "Updated records")}
          value={s?.updated}
          change={s && p ? delta(s.updated, p.updated) : null}
          noCompare={!prev}
          active={f.kind === "update"}
          onClick={() => setF((x) => ({ ...x, kind: x.kind === "update" ? "" : "update" }))}
        />
        <Card
          icon={<Trash2 />}
          label={tr("سجلات اتحذفت", "Deleted records")}
          value={s?.deleted}
          change={s && p ? delta(s.deleted, p.deleted) : null}
          noCompare={!prev}
          active={f.kind === "delete"}
          onClick={() => setF((x) => ({ ...x, kind: x.kind === "delete" ? "" : "delete" }))}
        />
        <Card
          icon={<Users />}
          label={tr("موظفين نشطين النهارده", "Users active today")}
          value={activeQ.data?.today}
          change={
            activeQ.data && activeQ.data.yesterday !== null
              ? delta(activeQ.data.today, activeQ.data.yesterday)
              : null
          }
          compareText={tr("عن امبارح", "vs yesterday")}
          noCompare={activeQ.data?.yesterday === null}
        />
        <Card
          icon={<ShieldAlert />}
          tone="warn"
          label={tr("عمليات حساسة", "Sensitive actions")}
          value={s?.sensitive}
          change={s && p ? delta(s.sensitive, p.sensitive) : null}
          noCompare={!prev}
          active={f.sensitive}
          onClick={() => setF((x) => ({ ...x, sensitive: !x.sensitive }))}
        />
      </div>

      {/* filters */}
      <div className="rounded-xl border bg-card p-3 shadow-sm">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_1fr_1fr_1fr_auto]">
          <TextBox
            icon={<UserRound className="size-4" />}
            value={personText}
            onChange={setPersonText}
            placeholder={tr("اسم الموظف", "Employee name")}
          />
          <TextBox
            icon={<Search className="size-4" />}
            value={recordText}
            onChange={setRecordText}
            placeholder={tr("رقم حجز، سند، كود أو اسم", "Booking, voucher, code or name")}
          />
          <Select
            label={tr("القسم", "Module")}
            value={f.module}
            onChange={(v) => setF((x) => ({ ...x, module: v as ModuleKey | "" }))}
            options={(Object.keys(MODULES) as ModuleKey[]).map((m) => [
              m,
              lang === "en" ? MODULES[m][1] : MODULES[m][0],
            ])}
          />
          <Select
            label={tr("نوع الإجراء", "Action type")}
            value={f.kind}
            onChange={(v) => setF((x) => ({ ...x, kind: v as ActionKind | "" }))}
            options={(Object.keys(KINDS) as ActionKind[]).map((k) => [
              k,
              lang === "en" ? KINDS[k][1] : KINDS[k][0],
            ])}
          />
          <Select
            label={tr("دور الموظف", "Employee role")}
            value={f.role}
            onChange={(v) => setF((x) => ({ ...x, role: v }))}
            options={Object.entries(peopleQ.data?.roles ?? {})
              .filter(([code]) => Object.values(people).some((x) => x.roles.includes(code)))
              .map(([code]) => [code, roleWord(code, lang, peopleQ.data?.roles)])}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={f.sensitive}
              onClick={() => setF((x) => ({ ...x, sensitive: !x.sensitive }))}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium whitespace-nowrap",
                f.sensitive
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <ShieldAlert className="size-3.5" />
              {tr("الحساسة بس", "Sensitive only")}
            </button>
            {anyFilter && (
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3.5" />
                {tr("مسح الفلاتر", "Reset filters")}
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <CheckCircle2 className="size-3.5 text-emerald-600" />
          {tr(
            "السجل بيحفظ العمليات اللي تمت بنجاح بس — المحاولات اللي فشلت مش بتتسجل، فمفيش فلتر «فشل».",
            "Only completed operations are logged — failed attempts are not recorded, so there is no “failed” filter.",
          )}
        </p>
      </div>

      {/* table */}
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex items-center justify-between border-b px-4 py-2.5 text-sm">
          <span className="font-medium">
            {pageQ.isFetching && !pageQ.data ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                {total.toLocaleString("en-US")} {tr("عملية", "activities")}
              </>
            )}
          </span>
          {pageQ.isFetching && pageQ.data && (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          )}
        </div>
        {pageQ.isError ? (
          <p className="p-8 text-center text-sm text-destructive">
            {tr("تعذر تحميل سجل النشاط.", "Couldn't load the activity log.")}
          </p>
        ) : rows.length === 0 && !pageQ.isFetching ? (
          <p className="p-10 text-center text-sm text-muted-foreground">
            {tr("مفيش عمليات بالفلاتر دي.", "No activity matches these filters.")}
          </p>
        ) : (
          <>
            <table className="hidden w-full text-sm md:table">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  {[
                    tr("الموظف", "User"),
                    tr("الإجراء", "Action"),
                    tr("القسم", "Module"),
                    tr("السجل", "Record"),
                    tr("الوصف", "Description"),
                    tr("التاريخ والوقت", "Date & time"),
                    tr("الحالة", "Status"),
                    "",
                  ].map((h, i) => (
                    <th key={i} className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <Row
                    key={r.id}
                    r={r}
                    rec={resolved.records[r.id]}
                    data={peopleQ.data}
                    lang={lang}
                    onOpen={() => setOpen({ row: r })}
                    onActor={() => setOpen({ actor: r.actor_id })}
                  />
                ))}
              </tbody>
            </table>
            <ul className="divide-y md:hidden">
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
          <label className="flex items-center gap-1.5">
            {tr("في الصفحة", "Per page")}
            <select
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="h-7 rounded-md border bg-card px-1.5"
            >
              {SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1">
            <PageBtn disabled={page === 0} onClick={() => setPage((x) => x - 1)}>
              {lang === "en" ? (
                <ChevronLeft className="size-4" />
              ) : (
                <ChevronRight className="size-4" />
              )}
              {tr("السابق", "Previous")}
            </PageBtn>
            <span className="px-2 tabular-nums">
              {page + 1} / {pages}
            </span>
            <PageBtn disabled={page + 1 >= pages} onClick={() => setPage((x) => x + 1)}>
              {tr("التالي", "Next")}
              {lang === "en" ? (
                <ChevronRight className="size-4" />
              ) : (
                <ChevronLeft className="size-4" />
              )}
            </PageBtn>
          </div>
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

function Card({
  icon,
  label,
  value,
  change,
  noCompare,
  compareText,
  active,
  onClick,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: number | undefined;
  change: number | null;
  noCompare?: boolean;
  compareText?: string;
  active?: boolean;
  onClick?: () => void;
  tone?: "warn";
}) {
  const { tr } = useI18n();
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      aria-pressed={onClick ? !!active : undefined}
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-card p-3.5 text-start shadow-sm transition-colors",
        onClick && "hover:border-primary/40",
        active && "border-primary/60 ring-1 ring-primary/30",
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "inline-flex size-8 items-center justify-center rounded-lg [&>svg]:size-4",
            tone === "warn" ? "bg-amber-50 text-amber-700" : "bg-primary/10 text-primary",
          )}
        >
          {icon}
        </span>
        <span className="text-xs leading-tight text-muted-foreground">{label}</span>
      </div>
      <div className="text-2xl font-semibold tabular-nums">
        {value === undefined ? (
          <span className="text-muted-foreground">…</span>
        ) : (
          value.toLocaleString("en-US")
        )}
      </div>
      <div className="text-[11px] text-muted-foreground">
        {change !== null ? (
          <span className={cn(change > 0 ? "text-emerald-700" : change < 0 ? "text-rose-700" : "")}>
            {change > 0 ? "+" : ""}
            {change}% {compareText ?? tr("عن الفترة اللي قبلها", "vs previous period")}
          </span>
        ) : noCompare ? (
          tr("مفيش بيانات قبلها للمقارنة", "No earlier data to compare")
        ) : (
          " "
        )}
      </div>
    </Tag>
  );
}

function TextBox({
  icon,
  value,
  onChange,
  placeholder,
}: {
  icon: ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="relative flex items-center">
      <span className="pointer-events-none absolute start-2.5 text-muted-foreground">{icon}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-md border bg-card ps-8 pe-7 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute end-2 text-muted-foreground hover:text-foreground"
          aria-label="clear"
        >
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
}) {
  const { tr } = useI18n();
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-9 w-full rounded-md border bg-card px-2 text-sm",
        !value && "text-muted-foreground",
      )}
    >
      <option value="">
        {label}: {tr("الكل", "All")}
      </option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function PageBtn({
  disabled,
  onClick,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1 rounded-md border bg-card px-2.5 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function KindBadge({ r, lang }: { r: AuditRow; lang: Lang }) {
  const c = classify(r, lang);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={cn(
          "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap",
          KIND_TONE[c.kind],
        )}
      >
        {lang === "en" ? KINDS[c.kind][1] : KINDS[c.kind][0]}
      </span>
      {c.sensitive && <SensitiveMark lang={lang} />}
    </span>
  );
}

function SensitiveMark({ lang }: { lang: Lang }) {
  return (
    <span
      title={lang === "en" ? "Sensitive action" : "عملية حساسة"}
      className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200"
    >
      <ShieldAlert className="size-3" />
      {lang === "en" ? "Sensitive" : "حساسة"}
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
    <span className="flex min-w-0 items-center gap-2">
      <PersonAvatar name={name} path={p?.avatar} size={small ? 26 : 32} />
      <span className="min-w-0">
        <span className="block truncate font-medium">
          <bdi>{name}</bdi>
        </span>
        {role && <span className="block truncate text-[11px] text-muted-foreground">{role}</span>}
      </span>
    </span>
  );
}

function RecordCell({ rec, lang }: { rec: RecordRef | undefined; lang: Lang }) {
  if (!rec) return <span className="text-muted-foreground">…</span>;
  return (
    <span className="block min-w-0">
      <span className="block truncate font-medium">
        {rec.label ? (
          <bdi>{rec.label}</bdi>
        ) : (
          <span className="text-muted-foreground">{rec.noun}</span>
        )}
      </span>
      <span className="block truncate text-[11px] text-muted-foreground">
        <bdi>{rec.label ? (rec.sub ?? rec.noun) : lang === "en" ? "not named" : "بدون اسم"}</bdi>
      </span>
    </span>
  );
}

function Row({
  r,
  rec,
  data,
  lang,
  onOpen,
  onActor,
}: {
  r: AuditRow;
  rec: RecordRef | undefined;
  data: PeopleData | undefined;
  lang: Lang;
  onOpen: () => void;
  onActor: () => void;
}) {
  const m = moduleOf(r.entity);
  return (
    <tr className="cursor-pointer align-middle hover:bg-muted/40" onClick={onOpen}>
      <td className="max-w-[180px] px-3 py-2.5">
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
      <td className="px-3 py-2.5 text-xs whitespace-nowrap text-muted-foreground">
        {lang === "en" ? MODULES[m][1] : MODULES[m][0]}
      </td>
      <td className="max-w-[180px] px-3 py-2.5">
        <RecordCell rec={rec} lang={lang} />
      </td>
      <td className="max-w-[320px] px-3 py-2.5">
        <span className="line-clamp-2 text-[13px]">
          <bdi>{describe(r, rec ?? null, lang)}</bdi>
        </span>
      </td>
      <td className="px-3 py-2.5 text-xs whitespace-nowrap tabular-nums text-muted-foreground">
        {fullTime(r.created_at, lang)}
      </td>
      <td className="px-3 py-2.5">
        <Done lang={lang} />
      </td>
      <td className="px-3 py-2.5">
        <button
          type="button"
          className="rounded-md border px-2.5 py-1 text-xs font-medium hover:border-primary/50 hover:text-primary"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {lang === "en" ? "Details" : "التفاصيل"}
        </button>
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
      <button type="button" onClick={onOpen} className="flex w-full flex-col gap-2 p-3 text-start">
        <div className="flex items-start justify-between gap-2">
          <Who id={r.actor_id} data={data} lang={lang} small />
          <KindBadge r={r} lang={lang} />
        </div>
        <span className="text-[13px]">
          <bdi>{describe(r, rec ?? null, lang)}</bdi>
        </span>
        <span className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            {lang === "en" ? MODULES[moduleOf(r.entity)][1] : MODULES[moduleOf(r.entity)][0]}
          </span>
          <span className="tabular-nums">{fullTime(r.created_at, lang)}</span>
        </span>
      </button>
    </li>
  );
}

function Done({ lang }: { lang: Lang }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
      <CheckCircle2 className="size-3.5" />
      {lang === "en" ? "Done" : "تمت"}
    </span>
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
              <bdi>{describe(r, rec ?? null, lang)}</bdi>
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
                        <bdi>{describe(r, rec ?? null, lang)}</bdi>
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
      className="inline-flex h-9 items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium shadow-sm hover:border-primary/40 disabled:opacity-50"
    >
      {busy ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <FileSpreadsheet className="size-4 text-emerald-700" />
      )}
      {tr("تصدير Excel", "Export to Excel")}
    </button>
  );
}
