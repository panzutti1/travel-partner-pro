// «مركز الموافقات» = «كل اللي مستنيك» (owner 2026-11-30, reference screenshot + specification): KPI cards,
// the real queues as categories, one table of every request and a details panel that keeps the existing
// decision card of each queue (its own RPC, note and rules — nothing decided on the client).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlarmClock,
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Ban,
  Banknote,
  BookCheck,
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  CreditCard,
  DoorOpen,
  ExternalLink,
  FileText,
  Filter,
  Inbox,
  LogOut,
  Search,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  Vault,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ErrorBox, Loading } from "@/components/app/ui";
import { cn } from "@/lib/utils";
import { money } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { dateAr, dateTimeAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { supabase } from "@/integrations/supabase/client";
import { overpaidQuery, type Overpaid } from "@/features/cancellations/api";
import { OverpaidCard } from "@/features/cancellations/OverpaidCard";
import { RoomNoShowCard } from "@/features/cancellations/RoomNoShowCard";
import { EarlyExitCard } from "@/features/cancellations/EarlyExitCard";
import { CancellationCard } from "@/features/cancellations/CancellationCard";
import { CheckinExCard, type CheckinEx } from "@/features/hotel-bookings/CheckinException";
import type { LateInstallment, PriceApproval } from "@/features/hotel-bookings/api";
import type { Cancellation } from "@/features/cancellations/model";
import type { EarlyExitRequest, RoomNoShowRequest } from "@/features/manifest/api";
import { shortDay } from "@/features/new-booking/facts";
import { lateDays } from "@/features/hotel-bookings/LateInstallments";
import {
  AttendanceCard,
  BillCard,
  CheckCard,
  CheckGroupCard,
  CreditCard_,
  GoCard,
  LeaveCard,
  PriceCard,
  TransferCard,
  monthName,
} from "./GmDesk";
import {
  gmInboxQuery,
  gmKeys,
  type InboxAttendance,
  type InboxBill,
  type InboxCheck,
  type InboxCredit,
  type InboxLeave,
  type InboxTransfer,
} from "./api";
import {
  CATS,
  GROUP_LABEL,
  PRIORITY_LABEL,
  STATUS_LABEL,
  catCounts,
  emptyFilters,
  filterItems,
  kpis,
  priorityOf,
  sortItems,
  toItems,
  vsYesterday,
  type ApprovalItem,
  type CatGroup,
  type CatKey,
  type Filters,
  type Priority,
  type SortKey,
} from "./approvals";

const CAT_ICON: Record<CatKey | "all", typeof Inbox> = {
  all: ShieldCheck,
  transfers: ArrowLeftRight,
  checks: CheckCircle2,
  cashbox: Vault,
  bills: FileText,
  overpaid: Undo2,
  prices: ShieldAlert,
  credit: CreditCard,
  late_pay: AlarmClock,
  checkin_ex: DoorOpen,
  rooms: CalendarClock,
  early_exits: LogOut,
  cancels: Ban,
  leaves: CalendarOff,
  attendance: Clock,
  admin: BookCheck,
};

const PAGE = 10;

const decisionsQuery = {
  queryKey: [...gmKeys.inbox, "decided-today"] as const,
  queryFn: async (): Promise<{ today: number; yesterday: number } | null> => {
    const r = await supabase.rpc("gm_decisions_today");
    if (r.error) return null; // not installed yet / no right: the card shows a dash
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { today: Number(d["today"]) || 0, yesterday: Number(d["yesterday"]) || 0 };
  },
  staleTime: 30_000,
  refetchInterval: 120_000,
};

/** Desktop = three columns; under 1024 px the details open in a sheet. */
function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function ApprovalCenter() {
  const { tr } = useI18n();
  const inbox = useQuery(gmInboxQuery);
  const over = useQuery({ ...overpaidQuery("pending"), retry: false });
  const decided = useQuery(decisionsQuery);
  const wide = useWide();
  const [f, setF] = useState<Filters>(emptyFilters);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "priority",
    dir: "asc",
  });
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const today = todayCairo();
  const now = Date.now();
  const items = useMemo(
    () => (inbox.data ? toItems(inbox.data, (over.data ?? []) as Overpaid[]) : []),
    [inbox.data, over.data],
  );
  const pri = useMemo(() => {
    const m = new Map(items.map((it) => [it.key, priorityOf(it, today, now)]));
    return (it: ApprovalItem): Priority => m.get(it.key) ?? "normal";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, today]);
  const counts = useMemo(() => catCounts(items), [items]);
  const k = useMemo(() => kpis(items, pri), [items, pri]);
  const shown = useMemo(
    () => sortItems(filterItems(items, f, pri), sort.key, sort.dir, pri),
    [items, f, sort, pri],
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const rows = shown.slice(cur * PAGE, cur * PAGE + PAGE);
  const selected = items.find((it) => it.key === sel) ?? null;

  // after a decision the request leaves the list: the next one of the page takes its place
  useEffect(() => {
    if (sel && !selected) setSel(wide ? (rows[0]?.key ?? null) : null);
    if (!sel && wide && rows[0]) setSel(rows[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, sel, selected, wide]);
  // the «approved today» card follows every decision
  useEffect(() => {
    void decided.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);

  const set = (p: Partial<Filters>) => {
    setF((x) => ({ ...x, ...p }));
    setPage(0);
  };
  const pick = (key: string) => {
    setSel(key);
    if (!wide) setSheet(true);
  };
  const sortBy = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  if (inbox.error) return <ErrorBox error={inbox.error} />;
  if (!inbox.data) return <Loading label={tr("بنجمع اللي مستنيك", "Loading your approvals")} />;

  const pct = decided.data ? vsYesterday(decided.data.today, decided.data.yesterday) : null;
  const valueRows = Object.entries(k.value).sort((a, b) =>
    a[0] === "EGP" ? -1 : b[0] === "EGP" ? 1 : a[0].localeCompare(b[0]),
  );

  return (
    <div className="vxa space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-11 place-items-center rounded-xl border border-primary/40 bg-primary/10 text-primary">
          <ShieldCheck className="size-6" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-bold">{tr("مركز الموافقات", "Approval Center")}</h1>
          <p className="text-sm text-muted-foreground">
            {tr(
              "جميع الطلبات التي تنتظر مراجعتك واتخاذ القرار بشأنها.",
              "Every request waiting for your review and decision.",
            )}
          </p>
        </div>
      </header>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi
          icon={Inbox}
          label={tr("بانتظار موافقتك", "Waiting for you")}
          tone="primary"
          active
        >
          <b className="text-3xl tabular-nums text-primary">{k.pending}</b>
        </Kpi>
        <Kpi icon={Coins} label={tr("إجمالي القيمة (قيد الموافقة)", "Total value (pending)")}>
          {valueRows.length === 0 ? (
            <b className="text-xl">—</b>
          ) : (
            <span className="flex flex-col">
              {valueRows.map(([c, v], i) => (
                <b
                  key={c}
                  dir="ltr"
                  className={cn("tabular-nums", i === 0 ? "text-xl" : "text-sm text-muted-foreground")}
                >
                  {money(v, c)}
                </b>
              ))}
            </span>
          )}
        </Kpi>
        <Kpi icon={AlertTriangle} label={tr("طلبات عاجلة", "Urgent")} tone="bad">
          <b className="text-3xl tabular-nums text-bad">{k.urgent}</b>
        </Kpi>
        <Kpi icon={CalendarCheck} label={tr("تمت الموافقة اليوم", "Approved today")} tone="good">
          <span className="flex items-baseline gap-2">
            <b className="text-3xl tabular-nums">{decided.data ? decided.data.today : "—"}</b>
            {pct !== null && (
              <span
                className={cn(
                  "inline-flex items-center text-xs font-medium",
                  pct >= 0 ? "text-good" : "text-bad",
                )}
                title={tr("مقارنة بإمبارح", "vs yesterday")}
              >
                {pct >= 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
                {Math.abs(pct)}%
              </span>
            )}
          </span>
        </Kpi>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(13rem,17%)_minmax(0,1fr)_minmax(20rem,32%)]">
        {/* categories (start side in RTL = right; the design shows them on the left: details first, then table) */}
        <aside className="vx-card rounded-2xl border bg-card p-3 lg:order-3">
          <h2 className="mb-2 flex items-center gap-2 px-1 font-semibold">
            <BookCheck className="size-4 text-primary" /> {tr("الفئات", "Categories")}
          </h2>
          <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible">
            <CatButton
              icon={CAT_ICON.all}
              label={tr("الكل", "All")}
              n={counts.all}
              on={f.cat === "all"}
              onClick={() => set({ cat: "all" })}
            />
            {(Object.keys(GROUP_LABEL) as CatGroup[]).map((g) => (
              <div key={g} className="contents lg:block">
                <p className="hidden px-2 pb-1 pt-3 text-[0.7rem] font-medium text-muted-foreground lg:block">
                  {GROUP_LABEL[g]}
                </p>
                {CATS.filter((c) => c.group === g).map((c) => (
                  <CatButton
                    key={c.key}
                    icon={CAT_ICON[c.key]}
                    label={c.label}
                    n={counts[c.key]}
                    warn={c.warn}
                    on={f.cat === c.key}
                    onClick={() => set({ cat: c.key })}
                  />
                ))}
              </div>
            ))}
          </div>
        </aside>

        {/* requests table */}
        <section className="vx-card min-w-0 rounded-2xl border bg-card lg:order-2">
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="relative min-w-[12rem] flex-1">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={f.q}
                onChange={(e) => set({ q: e.target.value })}
                placeholder={tr("بحث برقم الطلب أو مقدمه أو العميل / المورد…", "Search…")}
                className="ps-8"
                aria-label={tr("بحث", "Search")}
              />
            </div>
            <Button
              variant={showFilters ? "default" : "outline"}
              size="icon"
              onClick={() => setShowFilters((v) => !v)}
              aria-label={tr("فلاتر", "Filters")}
            >
              <Filter className="size-4" />
            </Button>
          </div>
          {showFilters && (
            <div className="grid gap-2 border-b p-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <Select
                label={tr("الأولوية", "Priority")}
                value={f.priority}
                onChange={(v) => set({ priority: v as Filters["priority"] })}
                options={[
                  ["", tr("الكل", "All")],
                  ["urgent", PRIORITY_LABEL.urgent],
                  ["medium", PRIORITY_LABEL.medium],
                  ["normal", PRIORITY_LABEL.normal],
                ]}
              />
              <Select
                label={tr("الحالة", "Status")}
                value={f.status}
                onChange={(v) => set({ status: v as Filters["status"] })}
                options={[
                  ["", tr("الكل", "All")],
                  ["pending", STATUS_LABEL.pending],
                  ["disputed", STATUS_LABEL.disputed],
                  ["warning", STATUS_LABEL.warning],
                ]}
              />
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">{tr("من يوم", "From")}</span>
                <Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">{tr("لحد يوم", "To")}</span>
                <Input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
              </label>
              {(f.priority || f.status || f.from || f.to || f.q) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => set({ ...emptyFilters(), cat: f.cat })}
                >
                  <X className="size-4" /> {tr("امسح الفلاتر", "Clear filters")}
                </Button>
              )}
            </div>
          )}

          {shown.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-muted-foreground">
              {items.length === 0
                ? tr("مفيش حاجة مستنياك دلوقتي.", "Nothing is waiting for you.")
                : tr("مفيش طلبات بالفلاتر دي.", "No requests match these filters.")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b">
                    <Th onClick={() => sortBy("type")} on={sort.key === "type"} dir={sort.dir}>
                      {tr("نوع الطلب", "Type")}
                    </Th>
                    <th className="px-3 py-2 text-start font-medium">
                      {tr("مقدم الطلب / الجهة", "Requester / party")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">{tr("رقم المرجع", "Ref")}</th>
                    <Th onClick={() => sortBy("amount")} on={sort.key === "amount"} dir={sort.dir}>
                      {tr("القيمة المالية", "Amount")}
                    </Th>
                    <Th onClick={() => sortBy("at")} on={sort.key === "at"} dir={sort.dir}>
                      {tr("تاريخ الطلب", "Date")}
                    </Th>
                    <Th onClick={() => sortBy("priority")} on={sort.key === "priority"} dir={sort.dir}>
                      {tr("الأولوية", "Priority")}
                    </Th>
                    <th className="px-3 py-2 text-start font-medium">{tr("الحالة", "Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((it) => {
                    const Icon = CAT_ICON[it.cat];
                    const on = it.key === sel;
                    return (
                      <tr
                        key={it.key}
                        onClick={() => pick(it.key)}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && pick(it.key)}
                        tabIndex={0}
                        aria-selected={on}
                        className={cn(
                          "cursor-pointer border-b border-border/60 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/50",
                          on && "bg-primary/10 hover:bg-primary/10",
                        )}
                      >
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-2 font-medium">
                            <Icon className="size-4 shrink-0 text-primary" />
                            {it.type}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium">{it.by ?? "—"}</p>
                          {it.party && it.party !== it.by && (
                            <p className="text-xs text-muted-foreground">{it.party}</p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs" dir="ltr">
                          {it.ref ?? "—"}
                        </td>
                        <td className="px-3 py-2.5 font-medium tabular-nums" dir="ltr">
                          {it.amount && it.currency ? money(it.amount, it.currency) : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-xs tabular-nums">{dateAr(it.at.slice(0, 10))}</td>
                        <td className="px-3 py-2.5">
                          <PriorityBadge p={pri(it)} />
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge s={it.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {shown.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-muted-foreground">
              <span>
                {tr(
                  `عرض ${rows.length} من ${shown.length} طلب`,
                  `Showing ${rows.length} of ${shown.length}`,
                )}
              </span>
              {pages > 1 && (
                <span className="flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={cur === 0}
                    onClick={() => setPage(cur - 1)}
                    aria-label={tr("اللي قبل", "Previous")}
                  >
                    <ChevronRight className="size-4 ltr:rotate-180" />
                  </Button>
                  {Array.from({ length: pages }, (_, i) => (
                    <Button
                      key={i}
                      size="sm"
                      variant={i === cur ? "default" : "ghost"}
                      className="size-8 p-0 tabular-nums"
                      onClick={() => setPage(i)}
                    >
                      {i + 1}
                    </Button>
                  ))}
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={cur >= pages - 1}
                    onClick={() => setPage(cur + 1)}
                    aria-label={tr("اللي بعد", "Next")}
                  >
                    <ChevronLeft className="size-4 ltr:rotate-180" />
                  </Button>
                </span>
              )}
            </div>
          )}
        </section>

        {/* details */}
        {wide && (
          <aside className="vx-card self-start rounded-2xl border bg-card lg:sticky lg:top-[4.5rem] lg:order-1 lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto">
            <Details it={selected} pri={selected ? pri(selected) : "normal"} />
          </aside>
        )}
      </div>

      {!wide && (
        <Sheet open={sheet && !!selected} onOpenChange={setSheet}>
          <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto p-0">
            <SheetTitle className="sr-only">{tr("تفاصيل الطلب", "Request details")}</SheetTitle>
            <Details it={selected} pri={selected ? pri(selected) : "normal"} />
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  tone,
  active,
  children,
}: {
  icon: typeof Inbox;
  label: string;
  tone?: "primary" | "bad" | "good" | undefined;
  active?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "vx-card flex items-center gap-3 rounded-2xl border bg-card p-4",
        active && "border-primary/60 ring-1 ring-primary/30",
      )}
    >
      <span
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-xl",
          tone === "bad"
            ? "bg-bad/10 text-bad"
            : tone === "good"
              ? "bg-good/10 text-good"
              : "bg-primary/10 text-primary",
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        {children}
      </div>
    </div>
  );
}

function CatButton({
  icon: Icon,
  label,
  n,
  on,
  warn,
  onClick,
}: {
  icon: typeof Inbox;
  label: string;
  n: number;
  on: boolean;
  warn?: boolean | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-xl border border-transparent px-2.5 py-2 text-start text-sm transition-colors hover:bg-muted/50",
        on && "border-primary/50 bg-primary/10 font-semibold",
      )}
    >
      <Icon className={cn("size-4 shrink-0", on ? "text-primary" : "text-muted-foreground")} />
      <span className="min-w-0 flex-1 whitespace-nowrap lg:whitespace-normal">{label}</span>
      <span
        className={cn(
          "min-w-6 rounded-full px-1.5 text-center text-xs tabular-nums",
          n === 0
            ? "bg-muted text-muted-foreground"
            : warn
              ? "bg-warn/15 text-warn"
              : on
                ? "bg-primary text-primary-foreground"
                : "bg-primary/15 text-primary",
        )}
      >
        {n}
      </span>
    </button>
  );
}

function Th({
  children,
  onClick,
  on,
  dir,
}: {
  children: ReactNode;
  onClick: () => void;
  on: boolean;
  dir: "asc" | "desc";
}) {
  return (
    <th className="px-3 py-2 text-start font-medium">
      <button type="button" onClick={onClick} className="inline-flex items-center gap-1 hover:text-foreground">
        {children}
        {on && (dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </th>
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
  options: [string, string][];
}) {
  return (
    <label className="space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <select
        className="h-9 w-full rounded-md border bg-background px-2"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PriorityBadge({ p }: { p: Priority }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
        p === "urgent"
          ? "border-bad/40 bg-bad/10 text-bad"
          : p === "medium"
            ? "border-warn/40 bg-warn/10 text-warn"
            : "border-good/40 bg-good/10 text-good",
      )}
    >
      {PRIORITY_LABEL[p]}
    </span>
  );
}

function StatusBadge({ s }: { s: ApprovalItem["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
        s === "pending"
          ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300"
          : "border-warn/40 bg-warn/10 text-warn",
      )}
    >
      {STATUS_LABEL[s]}
    </span>
  );
}

function Fact({ k, v }: { k: string; v: ReactNode }) {
  if (v === null || v === undefined || v === "") return null;
  return (
    <div className="rounded-xl border bg-muted/30 px-3 py-2">
      <p className="text-[0.7rem] text-muted-foreground">{k}</p>
      <div className="min-w-0 break-words text-sm font-medium">{v}</div>
    </div>
  );
}

function Details({ it, pri }: { it: ApprovalItem | null; pri: Priority }) {
  const { tr } = useI18n();
  if (!it)
    return (
      <p className="px-4 py-16 text-center text-sm text-muted-foreground">
        {tr("اختار طلب من الجدول عشان تشوف تفاصيله.", "Pick a request to see its details.")}
      </p>
    );
  const Icon = CAT_ICON[it.cat];
  const cat = CATS.find((c) => c.key === it.cat);
  return (
    <div className="space-y-4 p-4">
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{tr("تفاصيل الطلب", "Request details")}</p>
          <h2 className="font-display text-lg font-bold leading-snug">
            {it.type}
            {it.party ? ` — ${it.party}` : ""}
          </h2>
          {it.ref && (
            <p className="font-mono text-xs text-muted-foreground" dir="ltr">
              {it.ref}
            </p>
          )}
        </div>
        <PriorityBadge p={pri} />
      </header>

      <div className="grid grid-cols-2 gap-2">
        <Fact k={tr("مقدم الطلب", "Requested by")} v={it.by} />
        <Fact k={tr("الفئة", "Category")} v={cat?.label} />
        <Fact k={tr("العميل / المورد / الموظف", "Party")} v={it.party !== it.by ? it.party : null} />
        <Fact k={tr("تاريخ الطلب", "Requested")} v={dateTimeAr(it.at)} />
        <Fact k={tr("يوم الخدمة", "Service day")} v={it.day ? dateAr(it.day) : null} />
        <Fact
          k={tr("القيمة", "Amount")}
          v={
            it.amount && it.currency ? (
              <span dir="ltr" className="tabular-nums">
                {money(it.amount, it.currency)}
              </span>
            ) : null
          }
        />
      </div>

      {it.reason && (
        <section className="space-y-1">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <FileText className="size-4 text-primary" /> {tr("سبب الطلب", "Reason")}
          </h3>
          <p className="max-h-40 overflow-y-auto whitespace-pre-line rounded-xl border bg-muted/30 p-3 text-sm leading-relaxed">
            {it.reason}
          </p>
        </section>
      )}

      <section className="space-y-1">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Clock className="size-4 text-primary" /> {tr("سجل الطلب", "History")}
        </h3>
        <ol className="space-y-1 border-s-2 border-primary/30 ps-3 text-sm">
          <li>
            <p className="font-medium">
              {it.status === "warning" ? tr("ميعاد الدفع", "Due") : tr("اتقدّم الطلب", "Requested")}
            </p>
            <p className="text-xs text-muted-foreground">
              {it.by ? `${it.by} · ` : ""}
              {dateTimeAr(it.at)}
            </p>
          </li>
        </ol>
        {it.reservationId && (
          <Link
            to="/booking-stages"
            search={{ open: it.reservationId } as never}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            <ExternalLink className="size-3" /> {tr("افتح الحجز وسجله كامل", "Open the booking")}
          </Link>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <ShieldCheck className="size-4 text-primary" /> {tr("القرار", "Decision")}
        </h3>
        <DecisionCard it={it} />
      </section>
    </div>
  );
}

/** The queue's own card: its facts, financial impact, note and buttons — the existing RPC decides. */
function DecisionCard({ it }: { it: ApprovalItem }) {
  switch (it.cat) {
    case "transfers":
      return <TransferCard t={it.raw as InboxTransfer} />;
    case "checks":
    case "cashbox": {
      const g = it.raw as InboxCheck[];
      return g.length > 1 ? <CheckGroupCard rows={g} /> : <CheckCard c={g[0]!} />;
    }
    case "bills":
      return <BillCard b={it.raw as InboxBill} />;
    case "overpaid":
      return <OverpaidCard o={it.raw as Overpaid} />;
    case "prices":
      return <PriceCard p={it.raw as PriceApproval} />;
    case "credit":
      return <CreditCard_ c={it.raw as InboxCredit} />;
    case "checkin_ex":
      return <CheckinExCard x={it.raw as CheckinEx} />;
    case "rooms":
      return <RoomNoShowCard c={it.raw as RoomNoShowRequest} />;
    case "early_exits":
      return <EarlyExitCard c={it.raw as EarlyExitRequest} />;
    case "cancels":
      return <CancellationCard c={it.raw as Cancellation} />;
    case "leaves":
      return <LeaveCard l={it.raw as InboxLeave} />;
    case "attendance":
      return <AttendanceCard a={it.raw as InboxAttendance} />;
    case "late_pay": {
      const r = it.raw as LateInstallment;
      return (
        <GoCard
          icon={AlarmClock}
          title={`${r.customer ?? "عميل"} — ${money(Number(r.late_amount), r.currency)} فات ميعادها`}
          text={`${r.ref} · ${r.late_count === 1 ? "دفعة" : `${r.late_count} دفعات`} ميعادها ${shortDay(r.first_date)} (${lateDays(Number(r.days))}) · تنبيه بس، الحجز ماشي`}
          to="/booking-stages"
          search={{ open: r.reservation_id }}
          action="افتح الحجز"
        />
      );
    }
    case "admin": {
      const r = it.raw as { kind: string; year?: number; month?: string; at?: string; notes?: string };
      if (r.kind === "budget")
        return (
          <GoCard
            icon={Banknote}
            title={`موازنة سنة ${r.year} مستنية اعتمادك`}
            text={`آخر تعديل ${dateTimeAr(r.at ?? "")}${r.notes ? ` — ${r.notes}` : ""}`}
            to="/budgets"
            search={{ year: r.year }}
            action="راجعها واعتمدها"
          />
        );
      if (r.kind === "payroll")
        return (
          <GoCard
            icon={Coins}
            title={`مرتبات ${monthName(r.month ?? "")} لسه مااتعتمدتش`}
            text="المرتبات والعمولات والسلف — بعد الاعتماد الحسابات تقدر تصرف."
            to="/payroll"
            search={{ tab: "month", month: r.month }}
            action="راجع المرتبات"
          />
        );
      return (
        <GoCard
          icon={BookCheck}
          title={`سنة ${r.year} المالية لسه ماتقفلتش`}
          text="قفل السنة بيرحّل الأرباح ويقفل القيود على اللي فات."
          to="/year-close"
          search={{ year: r.year }}
          action="افتح قفل السنة"
        />
      );
    }
  }
}
