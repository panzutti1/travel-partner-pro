// «العملاء المحتملين» list (redesign 2026-12-11, owner's references): one filter bar (search · stage · source
// · employee · «تصفية متقدمة»), Excel export, a sortable table (cards on small screens), bulk assignment for
// managers and a real pager. Every action opens the drawer or calls the existing crm_* RPCs.
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownUp,
  Copy,
  Download,
  Eye,
  Filter,
  Layers,
  LoaderCircle,
  MessageCircle,
  MoreHorizontal,
  Phone,
  RotateCcw,
  Search,
  Shuffle,
  Tag,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NativeSelect } from "@/components/app/ui";
import { assignLeads, crmKeys } from "./api";
import {
  EMPTY_FILTER,
  STAGES,
  dueState,
  filterLeads,
  sortBy,
  sources,
  type Lead,
  type LeadFilter,
  type LeadsData,
  type SortKey,
} from "./model";
import { waLink } from "./LeadPanel";
import { download, leadsWorkbook } from "./excel";
import {
  Empty,
  ExistingBadge,
  NextChip,
  Owner,
  PAGE_SIZES,
  Pager,
  StageBadge,
  relDay,
  telHref,
  useCrmText,
} from "./ui";

export function LeadsList({
  data: d,
  filter: f,
  onFilter,
  onOpen,
  onDistribute,
}: {
  data: LeadsData;
  filter: LeadFilter;
  onFilter: (f: LeadFilter) => void;
  onOpen: (id: string) => void;
  onDistribute: (ids: string[]) => void;
}) {
  const { tr, num, stage, outcome, kind, lang } = useCrmText();
  const qc = useQueryClient();
  const [size, setSize] = useState<number>(25);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "due", desc: false });
  const [exporting, setExporting] = useState(false);
  const shown = useMemo(
    () => sortBy(filterLeads(d.leads, f, d.me), sort.key, sort.desc),
    [d.leads, f, d.me, sort],
  );
  const srcs = useMemo(() => sources(d.leads), [d.leads]);
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const at = Math.min(page, pages - 1);
  const rows = shown.slice(at * size, at * size + size);
  const set = (p: Partial<LeadFilter>) => {
    onFilter({ ...f, ...p });
    setPage(0);
  };
  const advanced = f.due !== "" || f.owner === "me" || f.owner === "none";
  const filtered =
    f.q !== "" || f.stage !== "open" || f.owner !== "" || f.source !== "" || f.due !== "";

  const assign = useMutation({
    mutationFn: () => assignLeads(picked, to || null),
    onSuccess: (n) => {
      toast.success(tr(`اتحول ${n}`, `${n} reassigned`));
      setPicked([]);
      void qc.invalidateQueries({ queryKey: crmKeys.all });
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : tr("تعذر التحويل", "Could not reassign")),
  });

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const blob = await leadsWorkbook(shown, { stage, outcome, kind, en: lang === "en" });
      download(
        blob,
        `${tr("العملاء المحتملين", "Leads")} ${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
    } catch {
      toast.error(tr("تعذر التصدير", "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const pageIds = rows.filter((l) => l.stage !== "won").map((l) => l.id);
  const allPicked = pageIds.length > 0 && pageIds.every((id) => picked.includes(id));
  const head = (key: SortKey | null, label: string, cls: string) => (
    <th className={cn("px-3 py-3 text-start", cls)}>
      {key ? (
        <button
          type="button"
          onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))}
          className={cn(
            "inline-flex items-center gap-1 hover:text-primary",
            sort.key === key && "text-primary",
          )}
        >
          {label}
          <ArrowDownUp className="size-3 opacity-60" aria-hidden />
        </button>
      ) : (
        label
      )}
    </th>
  );

  return (
    <div className="space-y-3">
      <section
        aria-label={tr("البحث والتصفية", "Search and filters")}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))_auto_auto]"
      >
        <label className="relative min-w-0 sm:col-span-2 lg:col-span-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={tr(
              "ابحث باسم الجهة أو الشخص أو رقم الهاتف…",
              "Search company, person or phone…",
            )}
            aria-label={tr("ابحث في العملاء المحتملين", "Search leads")}
            className="h-10 w-full rounded-xl border bg-card ps-9 pe-3 text-sm outline-none focus:border-primary/60"
          />
        </label>
        <Picker
          icon={Layers}
          value={f.stage}
          onChange={(v) => set({ stage: v as LeadFilter["stage"] })}
        >
          <option value="">{tr("كل المراحل", "All stages")}</option>
          <option value="open">{tr("المفتوحين", "Open")}</option>
          {STAGES.map((s) => (
            <option key={s.key} value={s.key}>
              {stage(s.key)}
            </option>
          ))}
        </Picker>
        <Picker icon={Tag} value={f.source} onChange={(v) => set({ source: v })}>
          <option value="">{tr("كل المصادر", "All sources")}</option>
          {srcs.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Picker>
        <Picker
          icon={UserRound}
          value={d.can_manage && f.owner !== "me" && f.owner !== "none" ? f.owner : ""}
          onChange={(v) => set({ owner: v })}
        >
          <option value="">
            {d.can_manage
              ? tr("كل الموظفين", "All employees")
              : tr("بتوعي والمش متوزعين", "Mine and unassigned")}
          </option>
          {d.can_manage &&
            d.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </Picker>
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold transition",
                advanced
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100 dark:border-primary/40 dark:bg-primary/10 dark:text-primary",
              )}
            >
              <Filter className="size-4" aria-hidden />
              {tr("تصفية متقدمة", "More filters")}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-72 space-y-3"
            dir={lang === "en" ? "ltr" : "rtl"}
          >
            <label className="block space-y-1 text-sm">
              <span className="font-semibold">{tr("حالة المتابعة", "Follow-up")}</span>
              <NativeSelect
                className="h-9"
                value={f.due}
                onChange={(e) => set({ due: e.target.value as LeadFilter["due"] })}
              >
                <option value="">{tr("الكل", "All")}</option>
                <option value="due">{tr("متأخر أو النهارده", "Overdue or today")}</option>
                <option value="late">{tr("متأخر", "Overdue")}</option>
                <option value="today">{tr("مستحق اليوم", "Due today")}</option>
                <option value="upcoming">{tr("قادمة", "Upcoming")}</option>
                <option value="none">{tr("بدون موعد", "No date")}</option>
              </NativeSelect>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-semibold">{tr("الملكية", "Ownership")}</span>
              <NativeSelect
                className="h-9"
                value={f.owner === "me" || f.owner === "none" ? f.owner : ""}
                onChange={(e) => set({ owner: e.target.value })}
              >
                <option value="">{tr("الكل", "All")}</option>
                <option value="me">{tr("بتوعي بس", "Mine only")}</option>
                <option value="none">{tr("مش متوزعين", "Unassigned")}</option>
              </NativeSelect>
            </label>
            <button
              type="button"
              disabled={!filtered}
              onClick={() => {
                onFilter(EMPTY_FILTER);
                setPage(0);
              }}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold text-primary disabled:text-muted-foreground"
            >
              <RotateCcw className="size-4" aria-hidden />
              {tr("رجّع الفلاتر", "Reset filters")}
            </button>
          </PopoverContent>
        </Popover>
        <button
          type="button"
          onClick={() => void exportXlsx()}
          disabled={exporting || shown.length === 0}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border bg-card px-3.5 text-sm font-semibold transition hover:border-primary/40 disabled:opacity-50"
        >
          {exporting ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
          ) : (
            <Download className="size-4 text-emerald-600" aria-hidden />
          )}
          {tr("تصدير Excel", "Export Excel")}
        </button>
      </section>

      {d.can_manage && picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-primary/[0.05] p-3 text-sm">
          <span className="font-semibold">
            {tr(`${picked.length} متعلّمين`, `${picked.length} selected`)}
          </span>
          <span className="text-muted-foreground">{tr("حوّلهم لـ", "Assign to")}</span>
          <NativeSelect className="h-9 w-auto" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">{tr("— مش متوزعين —", "— Unassigned —")}</option>
            {d.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
          <button
            type="button"
            disabled={assign.isPending}
            onClick={() => assign.mutate()}
            className="inline-flex h-9 items-center rounded-lg bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-60"
          >
            {tr("حوّل", "Assign")}
          </button>
          <button
            type="button"
            onClick={() => onDistribute(picked)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 font-semibold"
          >
            <Shuffle className="size-4" aria-hidden />
            {tr("وزّعهم على أكتر من موظف", "Split between employees")}
          </button>
          <button
            type="button"
            onClick={() => setPicked([])}
            className="h-9 px-2 text-muted-foreground hover:text-foreground"
          >
            {tr("إلغاء", "Cancel")}
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <Empty>
          {d.leads.length === 0
            ? tr(
                "لسه مفيش عملاء محتملين. ارفع شيت أو ضيف واحد.",
                "No leads yet. Import a sheet or add one.",
              )
            : tr("مفيش حد بالفلتر ده.", "Nothing matches these filters.")}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="hidden xl:block">
            <table className="w-full table-fixed text-sm">
              <thead className="bg-orange-50/70 text-xs font-bold text-foreground/80 dark:bg-primary/10">
                <tr>
                  {d.can_manage && (
                    <th className="w-10 px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={tr("علّم الصفحة", "Select page")}
                        checked={allPicked}
                        onChange={(e) =>
                          setPicked((p) =>
                            e.target.checked
                              ? [...new Set([...p, ...pageIds])]
                              : p.filter((x) => !pageIds.includes(x)),
                          )
                        }
                        className="accent-[var(--primary)]"
                      />
                    </th>
                  )}
                  {head(null, "#", "w-10 px-2")}
                  {head("name", tr("اسم الجهة / الشخص", "Company / person"), "w-[21%]")}
                  {head(null, tr("رقم الهاتف", "Phone"), "w-[12%]")}
                  {head(null, tr("المصدر", "Source"), "w-[10%]")}
                  {head("stage", tr("المرحلة", "Stage"), "w-[11%]")}
                  {head(null, tr("الموظف المسؤول", "Owner"), "w-[12%]")}
                  {head("last", tr("آخر تواصل", "Last contact"), "w-[12%]")}
                  {head("next", tr("المتابعة القادمة", "Next follow-up"), "w-[14%]")}
                  {head(null, tr("الإجراءات", "Actions"), "w-[132px]")}
                </tr>
              </thead>
              <tbody>
                {rows.map((l, i) => (
                  <Row
                    key={l.id}
                    l={l}
                    n={at * size + i + 1}
                    manage={d.can_manage}
                    picked={picked.includes(l.id)}
                    onPick={(on) =>
                      setPicked((p) => (on ? [...p, l.id] : p.filter((x) => x !== l.id)))
                    }
                    onOpen={() => onOpen(l.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y xl:hidden">
            {rows.map((l) => (
              <LeadCard
                key={l.id}
                l={l}
                manage={d.can_manage}
                picked={picked.includes(l.id)}
                onPick={(on) => setPicked((p) => (on ? [...p, l.id] : p.filter((x) => x !== l.id)))}
                onOpen={() => onOpen(l.id)}
              />
            ))}
          </ul>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              {tr(
                `عرض ${num(at * size + 1)} إلى ${num(at * size + rows.length)} من إجمالي ${num(shown.length)} عميل محتمل`,
                `Showing ${num(at * size + 1)}–${num(at * size + rows.length)} of ${num(shown.length)} leads`,
              )}
            </span>
            <Pager page={at} pages={pages} onPage={setPage} />
            <label className="flex items-center gap-2 text-muted-foreground">
              {tr("عدد النتائج في الصفحة", "Rows per page")}
              <NativeSelect
                className="h-9 w-20"
                value={size}
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(0);
                }}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </footer>
        </div>
      )}
    </div>
  );
}

function Picker({
  icon: I,
  value,
  onChange,
  children,
}: {
  icon: typeof Phone;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="relative min-w-0">
      <I
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <NativeSelect
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-10 w-full rounded-xl bg-card ps-9",
          value && "border-primary/50 bg-primary/[0.04]",
        )}
      >
        {children}
      </NativeSelect>
    </label>
  );
}

function LastContact({ l }: { l: Lead }) {
  const { tr, lang, outcome } = useCrmText();
  if (!l.last_call_at) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span className="block min-w-0 text-xs">
      <span className="flex items-center gap-1 tabular-nums">
        <Phone className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        {relDay(l.last_call_at, lang)}
      </span>
      <span className="mt-0.5 block truncate text-muted-foreground">
        {outcome(l.last_outcome)} · {tr(`${l.calls} مكالمة`, `${l.calls} calls`)}
      </span>
    </span>
  );
}

function RowMenu({ l, onOpen }: { l: Lead; onOpen: () => void }) {
  const { tr } = useCrmText();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={tr(`إجراءات ${l.company}`, `Actions for ${l.company}`)}
          className="grid size-8 place-items-center rounded-lg border bg-card text-muted-foreground hover:text-foreground"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onSelect={onOpen}>
          <Eye className="size-4" /> {tr("افتح ملف العميل", "Open lead")}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={waLink(l.phone)} target="_blank" rel="noreferrer">
            <MessageCircle className="size-4 text-emerald-600" /> {tr("واتساب", "WhatsApp")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            void navigator.clipboard?.writeText(l.phone).then(
              () => toast.success(tr("اتنسخ الرقم", "Number copied")),
              () => undefined,
            )
          }
        >
          <Copy className="size-4" /> {tr("نسخ الرقم", "Copy number")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Actions({ l, onOpen }: { l: Lead; onOpen: () => void }) {
  const { tr } = useCrmText();
  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <RowMenu l={l} onOpen={onOpen} />
      <a
        href={telHref(l.phone)}
        aria-label={tr(`اتصل بـ ${l.company}`, `Call ${l.company}`)}
        className="grid size-8 place-items-center rounded-lg border border-orange-200 bg-orange-50 text-orange-600 hover:bg-orange-100 dark:border-orange-500/30 dark:bg-orange-500/10"
      >
        <Phone className="size-4" />
      </a>
      <button
        type="button"
        onClick={onOpen}
        aria-label={tr(`عرض ${l.company}`, `View ${l.company}`)}
        className="grid size-8 place-items-center rounded-lg border bg-card text-muted-foreground hover:text-primary"
      >
        <Eye className="size-4" />
      </button>
    </div>
  );
}

function Row({
  l,
  n,
  manage,
  picked,
  onPick,
  onOpen,
}: {
  l: Lead;
  n: number;
  manage: boolean;
  picked: boolean;
  onPick: (on: boolean) => void;
  onOpen: () => void;
}) {
  const { tr, kind } = useCrmText();
  const due = dueState(l);
  return (
    <tr
      onClick={onOpen}
      className={cn(
        "cursor-pointer border-t transition-colors hover:bg-orange-50/50 dark:hover:bg-primary/[0.06]",
        picked && "bg-primary/[0.05]",
        due === "late" && "bg-rose-50/40 dark:bg-rose-500/[0.04]",
      )}
    >
      {manage && (
        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            aria-label={tr(`علّم ${l.company}`, `Select ${l.company}`)}
            disabled={l.stage === "won"}
            checked={picked}
            onChange={(e) => onPick(e.target.checked)}
            className="accent-[var(--primary)]"
          />
        </td>
      )}
      <td className="px-2 py-2.5 text-xs tabular-nums text-muted-foreground">{n}</td>
      <td className="px-3 py-2.5">
        <span className="block truncate font-bold" title={l.company}>
          {l.company}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {l.contact_name || kind(l.kind)}
        </span>
        <ExistingBadge lead={l} className="mt-1" />
      </td>
      <td className="px-3 py-2.5 text-sm tabular-nums" dir="ltr">
        <span className="block truncate text-end rtl:text-start">{l.phone}</span>
      </td>
      <td className="truncate px-3 py-2.5 text-xs" title={l.source}>
        {l.source || <span className="text-muted-foreground">{tr("غير محدد", "Not set")}</span>}
      </td>
      <td className="px-3 py-2.5">
        <StageBadge stage={l.stage} />
      </td>
      <td className="px-3 py-2.5">
        <Owner name={l.owner_name} />
      </td>
      <td className="px-3 py-2.5">
        <LastContact l={l} />
      </td>
      <td className="px-3 py-2.5">
        <NextChip lead={l} />
      </td>
      <td className="px-3 py-2.5">
        <Actions l={l} onOpen={onOpen} />
      </td>
    </tr>
  );
}

function LeadCard({
  l,
  manage,
  picked,
  onPick,
  onOpen,
}: {
  l: Lead;
  manage: boolean;
  picked: boolean;
  onPick: (on: boolean) => void;
  onOpen: () => void;
}) {
  const { tr, kind } = useCrmText();
  return (
    <li className={cn("space-y-2.5 p-3.5", picked && "bg-primary/[0.05]")}>
      <div className="flex items-start gap-2.5">
        {manage && (
          <input
            type="checkbox"
            aria-label={tr(`علّم ${l.company}`, `Select ${l.company}`)}
            disabled={l.stage === "won"}
            checked={picked}
            onChange={(e) => onPick(e.target.checked)}
            className="mt-1 accent-[var(--primary)]"
          />
        )}
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-start">
          <span className="block truncate font-bold">{l.company}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {[l.contact_name || kind(l.kind), l.source].filter(Boolean).join(" · ")}
          </span>
          <ExistingBadge lead={l} className="mt-1" />
        </button>
        <StageBadge stage={l.stage} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Owner name={l.owner_name} />
        <NextChip lead={l} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm tabular-nums" dir="ltr">
          {l.phone}
        </span>
        <Actions l={l} onOpen={onOpen} />
      </div>
    </li>
  );
}
