// «كشف الوصول»: every booking that isn't cancelled by hotel / company and date, as a sheet grouped by
// hotel or company. Search by anything, export Excel / PDF for the hotel (no selling prices), send it
// on WhatsApp, and mark «تأكيد التسكين» or «لم يسكن» from the arrival day.
import { CustomerLink } from "@/features/customers/CustomerLink";
import { SupplierLink } from "@/features/suppliers/SupplierLink";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { useMemo, useRef, useState } from "react";
import { useStackLabels } from "@/lib/stack-table";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileBadge,
  LayoutGrid,
  Map as MapIcon,
  MoonStar,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Clock,
  Briefcase,
  Bus,
  CheckCircle2,
  Download,
  FileText,
  Hotel as HotelIcon,
  LoaderCircle,
  DoorOpen,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  SlidersHorizontal,
  Phone,
  Plane,
  PlaneLanding,
  Search,
  Undo2,
  UserX,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { getLang, useI18n } from "@/lib/i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { ActionDialog } from "@/features/operations/components";
import { dateAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { useCompany } from "@/features/company/api";
import { ProviderSearch } from "./ProviderSearch";
import { hbKeys } from "@/features/hotel-bookings/api";
import { downloadBlob, shareOnWhatsApp } from "@/features/documents/pdf";
import {
  manifestKeys,
  manifestQuery,
  markRooms,
  markRoomsCollect,
  previewMarks,
  roomArrivalsQuery,
  setNoShow,
  type RoomArrival,
} from "./api";
import {
  blockedText,
  hotelExtra,
  hotelToAsk,
  lineInPhase,
  lineStatus,
  needsConfirm,
} from "./marks";
import {
  CheckinExDialog,
  checkinExWaitingQuery,
  type CheckinExMark,
} from "@/features/hotel-bookings/CheckinException";
import { useMarksConfirm } from "./MarksConfirm";
import { internalXlsx, manifestXlsx } from "./excel";
import { ManifestSheet } from "./ManifestSheet";
import { InternalManifestSheet } from "./InternalManifestSheet";
import { EmailButton } from "@/features/email/EmailComposer";
import { dayText } from "@/features/email/context";
import { BookingPageDialog } from "@/features/new-booking/BookingFollow";
import { CancelById, CheckInDialog } from "./RowActions";
import { RoomArrivalsDialog } from "./RoomArrivals";
import {
  STATUS_LABEL,
  byProvider,
  canCancel,
  canCheckIn,
  canNoShow,
  detailText,
  agentList,
  emptyFilters,
  filterManifest,
  guestLines,
  inPhase,
  manifestFileName,
  unitIsRoom,
  manifestBreakdown,
  typeLabel,
  typeOf,
  type DateMode,
  type ManifestFilters,
  type ManifestRow,
  type Phase,
  type Status,
  kidsText,
  countText,
  customerKindLabel,
  guestName,
  roomList,
  roomsCount,
  serviceKindLabel,
  sheetLines,
  supplierAndService,
  type SheetLine,
  type SheetUnit,
  TABS,
  TAB_WORDS,
  inTab,
  infoText,
  rowWords,
  tabService,
  leftAll,
  extraLeft,
  type MTab,
} from "./model";

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const monthEnd = (d: string) => {
  const x = new Date(`${d.slice(0, 7)}-01T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + 1);
  x.setUTCDate(0);
  return x.toISOString().slice(0, 10);
};

// Status pills: tinted, readable in both themes (light keeps a darker text tone on its pastel tint).
/** «24 نوفمبر» — the start of a range whose end already carries the year. */
const dayMonth = (v: string) =>
  new Date(`${v}T00:00:00`).toLocaleDateString("ar-EG", { day: "numeric", month: "short" });

const STATUS_TONE: Record<Status, string> = {
  awaiting: "border-border bg-muted text-muted-foreground",
  sent: "border-warn/35 bg-warn/15 text-[oklch(0.45_0.12_65)] dark:text-warn",
  coming: "border-good/30 bg-good/12 text-[oklch(0.42_0.11_150)] dark:text-good",
  today:
    "border-sky-300/70 bg-sky-100 text-sky-800 dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-200",
  late: "border-bad/30 bg-bad/10 text-[oklch(0.5_0.18_25)] dark:text-bad",
  in: "border-good/35 bg-good/15 text-[oklch(0.42_0.11_150)] dark:text-good",
  no_show: "border-bad bg-bad text-white",
};

// The six status cards of «كشف الوصول»: box tint, number colour and icon chip per status.
type KpiTone = { box: string; num: string; chip: string };
const KPI_TONE: Record<"" | "today" | "coming" | "late" | "in" | "no_show", KpiTone> = {
  "": { box: "border-border bg-card", num: "text-foreground", chip: "bg-primary/10 text-primary" },
  today: {
    box: "border-sky-200 bg-sky-50/80 dark:border-sky-400/25 dark:bg-sky-400/[0.07]",
    num: "text-sky-700 dark:text-sky-300",
    chip: "bg-sky-100 text-sky-600 dark:bg-sky-400/15 dark:text-sky-300",
  },
  coming: {
    box: "border-primary/25 bg-primary/[0.06]",
    num: "text-primary",
    chip: "bg-primary/12 text-primary",
  },
  late: {
    box: "border-warn/35 bg-warn/[0.09]",
    num: "text-[oklch(0.5_0.13_65)] dark:text-warn",
    chip: "bg-warn/15 text-[oklch(0.55_0.13_65)] dark:text-warn",
  },
  in: {
    box: "border-good/30 bg-good/[0.07]",
    num: "text-[oklch(0.45_0.12_150)] dark:text-good",
    chip: "bg-good/12 text-[oklch(0.5_0.13_150)] dark:text-good",
  },
  no_show: {
    box: "border-bad/30 bg-bad/[0.06]",
    num: "text-bad",
    chip: "bg-bad/10 text-bad",
  },
};

function TypeIcon({ t }: { t: string }) {
  const I = t.startsWith("hotel")
    ? HotelIcon
    : t === "transport"
      ? Bus
      : t === "flight"
        ? Plane
        : t === "daytrip" || t === "trip"
          ? MapIcon
          : t === "visa"
            ? FileBadge
            : t === "umrah" || t === "hajj" || t === "pilgrim"
              ? MoonStar
              : t === "all"
                ? LayoutGrid
                : Briefcase;
  return <I className="size-4 shrink-0" />;
}

// the kind tab is kept between the three pages (owner 2026-11-25: «في قيد التنفيذ نفس السكاشن»)
const TAB_KEY = "vx.manifest.tab";
function readTab(): MTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    return TABS.some((t) => t.id === v) ? (v as MTab) : "all";
  } catch {
    return "all";
  }
}

function Seg<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div>
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex rounded-full border bg-card p-0.5 text-sm"
      >
        {options.map(([k, v]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={value === k}
            onClick={() => onChange(k)}
            className={cn(
              "rounded-full px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-primary",
              value === k ? "bg-primary-solid text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Period: a quick preset picker and the from / to dates in one pill (same rules as before). */
function PeriodControls({
  from,
  to,
  today,
  onRange,
  onTo,
}: {
  from: string;
  to: string;
  today: string;
  onRange: (a: string, b: string) => void;
  onTo: (b: string) => void;
}) {
  const presets: [string, string, string][] = [
    ["النهارده", today, today],
    ["بكره", addDays(today, 1), addDays(today, 1)],
    ["7 أيام", today, addDays(today, 7)],
    ["الشهر ده", today, monthEnd(today)],
  ];
  const picked = presets.findIndex(([, a, b]) => a === from && b === to);
  const dateCls =
    "h-8 w-[8.6rem] rounded-md bg-transparent px-1 text-sm font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-primary";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative">
        <span className="sr-only">فترة سريعة</span>
        <CalendarRange className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <select
          value={picked < 0 ? "custom" : String(picked)}
          onChange={(e) => {
            const p = presets[Number(e.target.value)];
            if (p) onRange(p[1], p[2]);
          }}
          className="h-10 min-w-36 cursor-pointer rounded-full border bg-card ps-9 pe-4 text-sm font-semibold shadow-xs outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-primary"
        >
          {picked < 0 && <option value="custom">فترة مخصّصة</option>}
          {presets.map(([l], i) => (
            <option key={l} value={i}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <div className="flex h-10 items-center gap-1 rounded-full border bg-card px-3 shadow-xs">
        <label>
          <span className="sr-only">من يوم</span>
          <input
            type="date"
            dir="ltr"
            className={dateCls}
            value={from}
            onChange={(e) =>
              e.target.value && onRange(e.target.value, e.target.value > to ? e.target.value : to)
            }
          />
        </label>
        <span aria-hidden className="text-muted-foreground">
          –
        </span>
        <label>
          <span className="sr-only">لحد يوم</span>
          <input
            type="date"
            dir="ltr"
            className={dateCls}
            value={to}
            min={from}
            onChange={(e) => e.target.value && onTo(e.target.value < from ? from : e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

export function ManifestPage({ phase = "arrivals" }: { phase?: Phase } = {}) {
  const { allows } = useAuth();
  const { tr } = useI18n();
  const canAct = allows("hotel_bookings.manage");
  const company = useCompany();
  const qc = useQueryClient();
  const navigate = useNavigate();
  // phones: the sheet becomes one card per row (vx-stack)
  const stackRef = useRef<HTMLDivElement>(null);
  useStackLabels(stackRef);
  const today = todayCairo();
  const [from, setFrom] = useState(
    phase === "done" ? addDays(today, -30) : phase === "running" ? addDays(today, -14) : today,
  );
  const [to, setTo] = useState(phase === "done" ? today : addDays(today, 7));
  const [f, setF] = useState<ManifestFilters>(() => ({
    ...emptyFilters(),
    mode: phase === "arrivals" ? "arrival" : "stay",
  }));
  const [act, setAct] = useState<{ kind: "in" | "no" | "undo" | "rooms"; row: ManifestRow } | null>(
    null,
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "xlsx" | "internal" | "internalPdf" | "pdf" | "wa">("");
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  // the internal paper (PDF داخلي), drawn off screen only once asked for
  const [wantInternal, setWantInternal] = useState(false);
  const inSheetRef = useRef<HTMLDivElement | null>(null);

  // stays that began before the period still matter for «موجودين»: load a little earlier
  const q = useQuery(manifestQuery(f.mode === "stay" ? addDays(from, -60) : from, to));
  const everything = useMemo(
    () => (q.data ?? []).filter((r) => inPhase(r, today, phase)),
    [q.data, today, phase],
  );
  // one tab per kind of service, with its own words and columns (owner 2026-11-25)
  const [tab, setTabState] = useState<MTab>(readTab);
  const setTab = (t: MTab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* private mode: this page only */
    }
  };
  const w = TAB_WORDS[tab];
  const all = useMemo(() => everything.filter((r) => inTab(r, tab)), [everything, tab]);
  const providers = useMemo(() => byProvider(all), [all]);
  const agents = useMemo(() => agentList(all), [all]);
  const types = useMemo(() => [...new Set(all.map(typeOf))], [all]);
  const set = (p: Partial<ManifestFilters>) => setF((x) => ({ ...x, ...p }));
  const range = (a: string, b: string) => {
    setFrom(a);
    setTo(b);
  };
  const base = useMemo(
    () => filterManifest(all, { ...f, status: "" }, from, to, today),
    [all, f, from, to, today],
  );
  const inPeriod = useMemo(
    () => filterManifest(everything, { ...f, status: "" }, from, to, today),
    [everything, f, from, to, today],
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const moreCount = [f.type, f.source, f.channel, f.agent].filter(Boolean).length;
  const dir = getLang() === "ar" ? "rtl" : "ltr";
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: manifestKeys.all });
    void qc.invalidateQueries({ queryKey: hbKeys.all });
  };

  async function exportAs(kind: "xlsx" | "internal" | "internalPdf" | "pdf" | "wa") {
    setBusy(kind);
    try {
      if (kind === "internalPdf") {
        setWantInternal(true);
        // wait for the off-screen internal paper to be drawn
        let node = inSheetRef.current;
        for (let i = 0; i < 40 && !node?.querySelector("[data-pdf-page]"); i++) {
          await new Promise((r) => setTimeout(r, 50));
          node = inSheetRef.current;
        }
        if (!node) throw new Error("الكشف لسه بيتجهز");
        const pages = Array.from(node.querySelectorAll<HTMLElement>("[data-pdf-page]"));
        const { pagesToPdf } = await import("@/features/vouchers/pdf");
        const blob = await pagesToPdf(pages, { landscape: true });
        downloadBlob(blob, `${fileBase.replace("كشف وصول", "كشف داخلي")}.pdf`);
      } else if (kind === "xlsx") {
        downloadBlob(await manifestXlsx(groups, company, from, to), `${fileBase}.xlsx`);
      } else if (kind === "internal") {
        downloadBlob(
          await internalXlsx(rows, company, from, to),
          `${fileBase.replace("كشف وصول", "كشف داخلي")}.xlsx`,
        );
      } else {
        if (!sheet) throw new Error("الكشف لسه بيتجهز");
        // one A4 image per laid-out page, so no row is cut between two pages
        const pages = Array.from(sheet.querySelectorAll<HTMLElement>("[data-pdf-page]"));
        const { pagesToPdf } = await import("@/features/vouchers/pdf");
        const blob = await pagesToPdf(pages);
        if (kind === "pdf") downloadBlob(blob, `${fileBase}.pdf`);
        else {
          const msg = `أهلاً ${one?.provider ?? ""}، ده كشف الوصول ${from === to ? `يوم ${from}` : `من ${from} إلى ${to}`} (${rows.length} حجز). برجاء التأكيد.\n— ${company.name}`;
          const r = await shareOnWhatsApp(blob, `${fileBase}.pdf`, msg, one?.phone ?? null);
          if (r === "downloaded")
            toast.success("الملف اتنزل — اسحبه في محادثة الواتساب اللي اتفتحت", { duration: 7000 });
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تجهيز الملف");
    } finally {
      setBusy("");
    }
  }

  const showActions = canAct && phase === "arrivals";
  const exportBtn =
    "h-8 rounded-full border-border bg-background/60 px-3 text-xs font-semibold shadow-none";

  // ---- the sheet: columns, sorting (whole bookings move together), one row per guest + room type
  type SheetCol = {
    id: string;
    label: string;
    w: number;
    sort?: (r: ManifestRow) => string | number;
  };
  const sheetCols: SheetCol[] = [
    { id: "ref", label: "رقم الحجز", w: 8.5, sort: (r) => r.ref },
    { id: "guest", label: "اسم الضيف", w: 14, sort: (r) => guestName(r) },
    { id: "customer", label: "حجز تابع لـ", w: 12, sort: (r) => r.customer },
    { id: "kind", label: "الخدمة", w: 5.5, sort: (r) => serviceKindLabel(r) },
    { id: "supplier", label: "المورد", w: 10.5, sort: (r) => supplierAndService(r).supplier },
    {
      id: "service",
      label: w.service,
      w: 12.5,
      sort: (r) => tabService(r, supplierAndService(r).service),
    },
    { id: "count", label: "العدد", w: 5, sort: (r) => roomsCount(r) },
    { id: "type", label: w.type, w: 9 },
    ...(w.info ? [{ id: "info", label: w.info, w: 13 }] : []),
    { id: "in", label: w.start, w: 6, sort: (r) => r.start },
    { id: "out", label: w.end, w: 6, sort: (r) => r.end },
    { id: "value", label: "القيمة", w: 10, sort: (r) => leftAll(r) },
    ...(showActions ? [{ id: "act", label: "الإجراءات", w: 12.5 }] : []),
  ];
  const colWeight = sheetCols.reduce((a, c) => a + c.w, 0);
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const sortBy = sort ? sheetCols.find((c) => c.id === sort.id)?.sort : undefined;
  const ordered =
    sort && sortBy
      ? [...base].sort((a, b) => {
          const x = sortBy(a);
          const y = sortBy(b);
          const c =
            typeof x === "number" && typeof y === "number"
              ? x - y
              : String(x).localeCompare(String(y), "ar");
          return c * sort.dir || a.ref.localeCompare(b.ref);
        })
      : base;

  // rooms already marked room by room: which of a row's units are in
  const markedIds = [
    ...new Set(base.filter((r) => (r.rooms_marked ?? 0) > 0).map((r) => r.reservation_id)),
  ];
  const arrivals = useQueries({ queries: markedIds.map((id) => roomArrivalsQuery(id)) });
  const arrivalsOf = new Map(markedIds.map((id, i) => [id, arrivals[i]?.data]));
  const sameUnit = (a: RoomArrival, u: SheetUnit, service: boolean) =>
    a.unit_idx === u.idx && (service || (u.code ? a.code === u.code : a.name === u.name));
  function unitMarks(r: ManifestRow, l: SheetLine) {
    const list = r.leg === "return" ? undefined : arrivalsOf.get(r.reservation_id);
    const service = !roomList(r);
    const mine = list ? list.filter((a) => l.units.some((u) => sameUnit(a, u, service))) : [];
    return {
      total: list ? l.units.length : 0,
      marked: mine.filter((a) => a.status).length,
      in: mine.filter((a) => a.status === "in").length,
      noShow: mine.some((a) => a.status === "no_show"),
      postponed: mine.some((a) => a.status === "postponed"),
    };
  }

  // room by room (owner 2026-11-24, R26-00774): «قيد التنفيذ» lists only the rooms / people that went in,
  // «كشف الوصول» only the ones still to come — not the whole booking because one room went in
  // every line of this page with its own status (a line whose rooms all went in reads «اتسكن» even
  // while the booking waits for its final check-in), so the cards, the counts and the filter all count
  // exactly the rows the table shows (fix 2026-11-27: they used to count whole bookings)
  const phaseLines = ordered.flatMap((r, bi) =>
    sheetLines(r)
      .map((l) => ({ r, l, bi, m: unitMarks(r, l) }))
      .filter((x) => lineInPhase(x.m, phase))
      .map((x) => ({ ...x, st: lineStatus(x.r, x.m, today) })),
  );
  const countOf = (st: string) => phaseLines.filter((x) => x.st === st).length;
  const sheetRows = f.status ? phaseLines.filter((x) => x.st === f.status) : phaseLines;
  // the bookings behind the rows shown (exports, money, the hotel groups)
  const shownIds = new Set(sheetRows.map((x) => x.r.reservation_id + (x.r.leg ?? "")));
  const rows = base.filter((r) => shownIds.has(r.reservation_id + (r.leg ?? "")));
  const groups = byProvider(rows);
  // money once per booking (a round trip has two rows)
  const totals: Record<string, { due: number; paid: number; outstanding: number }> = {};
  for (const r of new Map(rows.map((x) => [x.reservation_id, x])).values()) {
    const t = (totals[r.currency] ??= { due: 0, paid: 0, outstanding: 0 });
    t.due += r.due;
    t.paid += r.paid;
    t.outstanding += leftAll(r);
  }
  // hotels count rooms, the rest count people: never add the two into one number — only the rows shown
  const roomsAll = sheetRows.reduce((n, x) => n + (unitIsRoom(x.r) ? x.l.count : 0), 0);
  const peopleAll = sheetRows.reduce((n, x) => n + (unitIsRoom(x.r) ? 0 : x.l.count), 0);
  // the rows shown, in words (owner 2026-11-29): rooms, room-nights, rooms by type; seats, tickets, visas…
  const breakdown = manifestBreakdown(sheetRows);
  const one = groups.length === 1 ? groups[0]! : null;
  const fileBase = manifestFileName(one ? one.provider : "كل الفنادق", from, to);
  const kpis: [keyof typeof KPI_TONE, string, number, typeof DoorOpen][] = [
    ["", "الكل", phaseLines.length, CalendarCheck],
    ["today", w.today, countOf("today"), DoorOpen],
    ["coming", "مؤكد — جاي", countOf("coming"), Building2],
    ["late", w.late, countOf("late"), Clock],
    ["in", w.done, countOf("in"), CheckCircle2],
    ["no_show", w.noShow, countOf("no_show"), UserX],
  ];

  // «تم التسكين» on a row: that row's rooms / people go in at once (the same room-by-room call as
  // «التسكين الفعلي»); when the whole booking is in, the usual check-in dialog closes it
  const [quick, setQuick] = useState("");
  const confirmMarks = useMarksConfirm();
  // a quick check-in refused for money → «اطلب استثناء من المدير العام» (owner 2026-11-27)
  const [exAsk, setExAsk] = useState<{
    id: string;
    blocked: string;
    marks: CheckinExMark[];
  } | null>(null);
  const exWaiting = useQuery(checkinExWaitingQuery).data;
  async function markIn(r: ManifestRow, l: SheetLine) {
    const id = r.reservation_id;
    setQuick(`${id}${r.leg ?? ""}:${l.key}`);
    try {
      const service = !roomList(r);
      const list = await qc.fetchQuery({ ...roomArrivalsQuery(id), staleTime: 0 });
      const mine = list.filter(
        (a) => a.status !== "in" && l.units.some((u) => sameUnit(a, u, service)),
      );
      if (mine.length) {
        const marks = mine.map((a) => ({
          room_type_id: a.room_type_id,
          unit_idx: a.unit_idx,
          status: "in" as const,
        }));
        // what these rooms take from the money paid, and what is left — asked first (owner 2026-11-24)
        const pv = await previewMarks(id, marks);
        if (pv && pv.blocked > 0) {
          setExAsk({
            id,
            blocked: blockedText(pv),
            marks: pv.rooms
              .filter((x) => !x.eligible)
              .map((x) => ({ room_type_id: x.room_type_id, unit_idx: x.unit_idx })),
          });
          return;
        }
        const atHotel = pv && needsConfirm(pv) ? await confirmMarks.ask(pv) : 0;
        if (atHotel === null) return;
        // asked «العميل دفع عند الفندق؟» → his answer is recorded (0 = «لأ»); not asked → «سكن» means he paid
        // what was agreed there, recorded by the server (owner 2026-12-18)
        if (atHotel > 0 || (pv && hotelToAsk(pv) > 0)) await markRoomsCollect(id, marks, atHotel);
        else await markRooms(id, marks);
        const extra = pv && atHotel > 0 ? hotelExtra(pv, atHotel) : 0;
        if (extra > 0.005)
          toast.success(
            `العميل دفع ${formatMoney(extra, pv?.currency ?? "")} زيادة عند الفندق — اتحطت رصيد له — ${r.ref}`,
            { duration: 10000 },
          );
      }
      const after = await qc.fetchQuery({ ...roomArrivalsQuery(id), staleTime: 0 });
      refresh();
      if (after.length > 0 && after.every((a) => a.status === "in")) {
        toast.success(
          r.kind === "hotel" || r.external
            ? "كل غرف الحجز اتسكنت — أكّد تسكين الحجز"
            : "كل أفراد الحجز اتنفذوا — أكّد التنفيذ",
        );
        setAct({ kind: "in", row: r });
      } else if (mine.length) {
        toast.success(`اتسجل ${countText(mine.length, l.unit)} — ${r.ref}`, {
          action: {
            label: "تراجع",
            onClick: () =>
              void markRooms(
                id,
                mine.map((a) => ({
                  room_type_id: a.room_type_id,
                  unit_idx: a.unit_idx,
                  status: "clear" as const,
                })),
              ).then(refresh, (e: unknown) =>
                toast.error(e instanceof Error ? e.message : "تعذر التراجع"),
              ),
          },
        });
      } else toast.info("الغرف دي متسجلة قبل كده");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر تسجيل التسكين");
    } finally {
      setQuick("");
    }
  }

  return (
    <div className="space-y-4">
      {confirmMarks.node}
      {exAsk && (
        <CheckinExDialog
          id={exAsk.id}
          marks={exAsk.marks}
          blocked={exAsk.blocked}
          onClose={() => {
            setExAsk(null);
            refresh();
          }}
        />
      )}
      {/* first row: the page title (arrivals) and the period */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {phase === "arrivals" ? (
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
              <PlaneLanding className="size-6" />
            </span>
            <div className="min-w-0">
              <h1 className="text-[1.6rem] font-bold leading-tight">
                {tr("كشف الوصول", "Arrivals manifest")}
              </h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {tr(
                  "متابعة وصول النزلاء والفنادق وتحديث تجربة الاستقبال مع عرض الحالة الفورية لكل حجز.",
                  "Follow guest arrivals by hotel, with the live status of every booking.",
                )}
              </p>
            </div>
          </div>
        ) : (
          <span />
        )}
        <PeriodControls from={from} to={to} today={today} onRange={range} onTo={setTo} />
      </div>

      {/* one tab per kind of service (owner 2026-11-25) — the same marks and rules, its own words */}
      <nav aria-label="نوع الخدمة" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const on = tab === t.id;
          // the bookings of this tab in the period and filters on screen (it used to count everything
          // loaded, 60 days back included)
          const n = inPeriod.filter((r) => t.id === "all" || inTab(r, t.id)).length;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                on
                  ? "border-primary bg-primary-solid text-primary-foreground"
                  : "bg-background hover:border-primary/50",
                !on && n === 0 && "text-muted-foreground",
              )}
            >
              <TypeIcon t={t.id} />
              {t.label}
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  on ? "bg-primary-foreground/20" : "bg-muted",
                )}
              >
                {n}
              </span>
            </button>
          );
        })}
      </nav>

      {/* status cards: each one filters the list (arrivals only) */}
      {phase === "arrivals" && (
        <section
          aria-label="حالة الحجوزات"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 min-[85rem]:grid-cols-6"
        >
          {kpis.map(([k, l, n, I]) => {
            const tone = KPI_TONE[k];
            const on = f.status === k;
            return (
              <button
                key={l}
                type="button"
                onClick={() => set({ status: k })}
                aria-pressed={on}
                className={cn(
                  "flex min-h-[4.75rem] items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-start shadow-xs transition hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  tone.box,
                  on && "border-primary ring-2 ring-primary/35",
                )}
              >
                <span className={cn("flex min-w-0 flex-col", k === "" && "flex-col-reverse")}>
                  <span
                    className={cn(
                      "font-semibold leading-snug",
                      k === "" ? "text-base" : "text-sm text-foreground/85",
                    )}
                  >
                    {l}
                  </span>
                  <span
                    className={cn(
                      "font-display text-[1.7rem] font-bold leading-tight tabular-nums",
                      tone.num,
                    )}
                  >
                    {n}
                  </span>
                </span>
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-xl sm:size-10",
                    tone.chip,
                  )}
                >
                  <I className="size-5" />
                </span>
              </button>
            );
          })}
        </section>
      )}

      {/* filters */}
      <section aria-label="الفلاتر" className="space-y-2">
        <div
          className={cn(
            "grid gap-2",
            phase === "arrivals"
              ? "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] min-[85rem]:grid-cols-[auto_minmax(0,1.5fr)_minmax(0,1fr)_auto]"
              : "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] min-[85rem]:grid-cols-[auto_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto]",
          )}
        >
          <div
            role="radiogroup"
            aria-label="التاريخ"
            className="flex flex-wrap gap-1.5 md:col-span-full min-[85rem]:col-span-1"
          >
            {(
              [
                ["arrival", "الوصول في الفترة"],
                ["stay", "موجودين في الفترة"],
                ["departure", "المغادرة في الفترة"],
              ] as [DateMode, string][]
            ).map(([k, v]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={f.mode === k}
                onClick={() => set({ mode: k })}
                className={cn(
                  "h-10 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  f.mode === k
                    ? "border-primary bg-primary-solid text-primary-foreground shadow-sm"
                    : "bg-card text-foreground/85 hover:bg-muted",
                )}
              >
                {v}
              </button>
            ))}
          </div>
          <label className="relative block">
            <span className="sr-only">بحث</span>
            <Search className="pointer-events-none absolute end-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={f.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="اسم ضيف، تليفون، رقم حجز، رقم تأكيد، عميل…"
              className="h-10 rounded-full bg-card ps-4 pe-10"
            />
          </label>
          <ProviderSearch
            value={f.provider}
            onChange={(provider) => set({ provider })}
            options={providers.map((p) => ({
              key: p.key,
              provider: p.provider,
              hint: typeLabel(
                p.type === "hotel_external" ? "hotel" : p.type,
                p.type === "hotel_external",
              ),
            }))}
          />
          {/* on «الوصول» the status cards above are the status filter: no second control */}
          {phase !== "arrivals" && (
            <NativeSelect
              aria-label="الحالة"
              value={f.status}
              onChange={(e) => set({ status: e.target.value as ManifestFilters["status"] })}
              className="h-10 cursor-pointer rounded-full bg-card px-4"
            >
              <option value="">كل الحالات</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          )}
          <Button
            type="button"
            variant={moreOpen ? "secondary" : "outline"}
            className="h-10 rounded-full bg-card px-4 font-semibold"
            aria-expanded={moreOpen}
            aria-controls="manifest-more-filters"
            onClick={() => setMoreOpen((o) => !o)}
          >
            <SlidersHorizontal className="size-4" /> فلاتر متقدمة
            {moreCount > 0 && (
              <span className="ms-1 rounded-full bg-primary px-1.5 text-[11px] tabular-nums text-primary-foreground">
                {moreCount}
              </span>
            )}
          </Button>
        </div>
        {moreOpen && (
          <div
            id="manifest-more-filters"
            className="flex flex-wrap items-end gap-3 rounded-2xl border bg-muted/40 p-3"
          >
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">النوع</span>
              <NativeSelect
                aria-label="النوع"
                value={f.type}
                onChange={(e) => set({ type: e.target.value })}
                className="h-9 w-44 rounded-full bg-card"
              >
                <option value="">كل الأنواع</option>
                {types.map((tk) => (
                  <option key={tk} value={tk}>
                    {typeLabel(tk === "hotel_external" ? "hotel" : tk, tk === "hotel_external")}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <Seg
              label="الفندق"
              value={f.source}
              onChange={(v) => set({ source: v })}
              options={[
                ["", "الكل"],
                ["internal", "داخلي (متعاقد)"],
                ["external", "خارجي"],
              ]}
            />
            <Seg
              label="الحجز جه"
              value={f.channel}
              onChange={(v) => set({ channel: v, agent: v === "agent" ? f.agent : "" })}
              options={[
                ["", "الكل"],
                ["direct", "مباشر"],
                ["agent", "عن طريق وسيط"],
              ]}
            />
            {f.channel === "agent" && (
              <label className="block">
                <span className="mb-1 block text-xs text-muted-foreground">شركة الوسيط</span>
                <NativeSelect
                  aria-label="شركة الوسيط"
                  value={f.agent}
                  onChange={(e) => set({ agent: e.target.value })}
                  className="h-9 w-64 rounded-full bg-card"
                >
                  <option value="">كل الشركات ({agents.length})</option>
                  {agents.map((a) => (
                    <option key={a.name} value={a.name}>
                      {a.name} ({a.count})
                    </option>
                  ))}
                </NativeSelect>
              </label>
            )}
            {moreCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => set({ type: "", source: "", channel: "", agent: "" })}
              >
                امسح الفلاتر دي
              </Button>
            )}
          </div>
        )}
      </section>

      {/* the list: count + exports on top, then the table grouped by hotel / company */}
      <section aria-label="الحجوزات" className="rounded-2xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2.5">
          <p className="text-[0.95rem] font-semibold">
            <b className="tabular-nums">{rows.length}</b> حجز في{" "}
            <b className="tabular-nums">{groups.length}</b>{" "}
            {groups.length === 1 ? "فندق / شركة" : "فنادق وشركات"}
            {sheetRows.length > rows.length && (
              <span className="ms-2 text-xs font-normal text-muted-foreground tabular-nums">
                · {sheetRows.length} صف
              </span>
            )}
            {(roomsAll > 0 || peopleAll > 0) && (
              <span className="ms-2 text-xs font-normal text-muted-foreground">
                {roomsAll > 0 && <span className="tabular-nums">· {roomsAll} غرفة </span>}
                {peopleAll > 0 && <span className="tabular-nums">· {peopleAll} فرد</span>}
              </span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={exportBtn}
              disabled={!rows.length || !!busy}
              onClick={() => void exportAs("xlsx")}
            >
              {busy === "xlsx" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Excel للفندق
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={exportBtn}
              disabled={!rows.length || !!busy}
              title="كل التفاصيل + اللي بيدفعه العميل في الفندق + كاش الخزنة عند الوصول"
              onClick={() => void exportAs("internal")}
            >
              {busy === "internal" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Excel داخلي
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={exportBtn}
              disabled={!rows.length || !!busy}
              title="نفس الكشف الداخلي بديزاين PDF الفندق — للاستخدام الداخلي بس"
              onClick={() => void exportAs("internalPdf")}
            >
              {busy === "internalPdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FileText className="size-4" />
              )}
              PDF داخلي
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={exportBtn}
              disabled={!rows.length || !!busy}
              onClick={() => void exportAs("pdf")}
            >
              {busy === "pdf" ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <FileText className="size-4" />
              )}
              PDF للفندق
            </Button>
            {/* a disabled button shows no tooltip: the wrapper carries the hint */}
            <span
              title={one ? `ابعت الكشف لـ ${one.provider}` : "اختار فندق أو شركة واحدة الأول"}
              className="inline-flex"
            >
              <Button
                type="button"
                size="sm"
                disabled={!one || !!busy}
                aria-describedby={!one ? "manifest-wa-hint" : undefined}
                className="h-8 max-w-64 rounded-full border border-good/40 bg-good/15 px-3 text-xs font-semibold text-[oklch(0.4_0.11_150)] shadow-none hover:bg-good/25 dark:bg-good/20 dark:text-good"
                onClick={() => void exportAs("wa")}
              >
                {busy === "wa" ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <MessageCircle className="size-4" />
                )}
                <span className="truncate">
                  {one ? `واتساب لـ ${one.provider}` : "واتساب للفندق"}
                </span>
              </Button>
            </span>
            {one && (
              <EmailButton
                size="sm"
                className={exportBtn}
                label={`إيميل لـ ${one.provider}`}
                disabled={!!busy}
                req={{
                  kind: "manifest",
                  // a hotel's own email goes first; a transport / service company gets its contacts
                  hotelId: one.type.startsWith("hotel") ? (one.rows[0]?.provider_id ?? null) : null,
                  partyId: one.rows[0]?.provider_id ?? null,
                  docRef: fileBase,
                  context: (lang) => ({
                    period:
                      from === to
                        ? lang === "en"
                          ? dayText(from, "en")
                          : `يوم ${dayText(from, "ar")}`
                        : lang === "en"
                          ? `${dayText(from, "en")} – ${dayText(to, "en")}`
                          : `من ${dayText(from, "ar")} إلى ${dayText(to, "ar")}`,
                    details:
                      lang === "en" ? `${rows.length} bookings` : `وعدد الحجوزات ${rows.length}`,
                  }),
                  attachments: [
                    {
                      name: `${fileBase}.pdf`,
                      make: async () => {
                        if (!sheet) throw new Error("الكشف لسه بيتجهز");
                        const pages = Array.from(
                          sheet.querySelectorAll<HTMLElement>("[data-pdf-page]"),
                        );
                        const { pagesToPdf } = await import("@/features/vouchers/pdf");
                        return pagesToPdf(pages);
                      },
                    },
                  ],
                }}
              />
            )}
            {!one && (
              <span id="manifest-wa-hint" className="sr-only">
                عشان تبعت واتساب: اختار فندق أو شركة واحدة من «كل الفنادق والشركات» أو دوس «الكشف ده
                بس».
              </span>
            )}
          </div>
        </div>

        {q.error ? (
          <div className="p-4">
            <ErrorBox error={q.error} />
          </div>
        ) : !q.data ? (
          <div className="p-4">
            <Loading label="جارٍ تحميل الكشف" />
          </div>
        ) : rows.length === 0 ? (
          <p className="m-4 rounded-xl border border-dashed py-12 text-center text-muted-foreground">
            مفيش حجوزات في الفترة دي بالفلاتر دي — غيّر التاريخ أو الفلاتر.
          </p>
        ) : (
          // the sheet of «كل الحجوزات»: one row per guest + room type, sortable columns, header
          // under the top bar from xl; narrower screens scroll inside the card, never the page
          <div className="vx-stack overflow-x-auto xl:overflow-visible" ref={stackRef}>
            <table className="w-full min-w-[1180px] table-fixed border-collapse text-[13px] xl:min-w-0">
              <colgroup>
                <col style={{ width: "1.75rem" }} />
                {sheetCols.map((c) => (
                  <col key={c.id} style={{ width: `${(c.w / colWeight) * 100}%` }} />
                ))}
              </colgroup>
              <thead className="bg-muted text-xs text-muted-foreground shadow-[0_1px_0_var(--border)] xl:sticky xl:top-14 xl:z-10">
                <tr>
                  <th scope="col" className="px-1 py-2 text-center font-normal">
                    #
                  </th>
                  {sheetCols.map((c) => {
                    const on = sort?.id === c.id;
                    const Icon = !on ? ArrowUpDown : sort!.dir === 1 ? ArrowUp : ArrowDown;
                    return (
                      <th
                        key={c.id}
                        scope="col"
                        aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
                        className={cn(
                          "px-1.5 py-2 font-semibold leading-tight",
                          c.id === "act" ? "text-center" : "text-start",
                        )}
                      >
                        {c.sort ? (
                          <button
                            type="button"
                            title={c.label}
                            className={cn(
                              "inline-flex max-w-full items-center gap-0.5 text-start hover:text-primary",
                              on && "text-primary",
                            )}
                            onClick={() =>
                              setSort(
                                on
                                  ? { id: c.id, dir: sort!.dir === 1 ? -1 : 1 }
                                  : { id: c.id, dir: 1 },
                              )
                            }
                          >
                            <span>{c.label}</span>
                            <Icon className={cn("size-3 shrink-0", !on && "opacity-30")} />
                          </button>
                        ) : (
                          c.label
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sheetRows.map(({ r, l, bi }, i) => {
                  const isReturn = r.leg === "return";
                  const hotelLike = r.kind === "hotel" || r.external;
                  const rw = rowWords(r);
                  const { supplier, service } = supplierAndService(r);
                  const roomingSearch = {
                    id: r.reservation_id,
                    ...(r.leg ? { leg: r.leg } : {}),
                  };
                  const marks = unitMarks(r, l);
                  const lineIn = marks.total > 0 && marks.in === marks.total;
                  // every booking is checked in unit by unit (owner 2026-11-23); a round trip's
                  // return leg is confirmed once from «التنفيذ الفعلي»
                  const canMark = !isReturn && canNoShow(r, today);
                  const quickIn = canMark && !lineIn;
                  const showRooming = isReturn
                    ? canCheckIn(r, today) || canNoShow(r, today)
                    : canNoShow(r, today);
                  const menu = {
                    rooming: showRooming,
                    // the whole booking page (every service, payments, «ضيف خدمة») — any kind, any live stage
                    edit: !isReturn && r.stage !== "cancelled",
                    cancel: !isReturn && canCancel(r),
                    undo: !!r.no_show_at && r.stage !== "checked_in",
                  };
                  const hasMenu = Object.values(menu).some(Boolean);
                  const rowKey = `${r.reservation_id}${r.leg ?? ""}:${l.key}`;
                  return (
                    <tr
                      key={rowKey}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-primary/[0.07]",
                        bi % 2 === 1 && "bg-muted/20",
                        l.first ? "border-t border-border/70" : "border-t border-border/25",
                      )}
                      onClick={() => void navigate({ to: "/rooming", search: roomingSearch })}
                    >
                      <td className="px-1 text-center text-xs tabular-nums text-muted-foreground">
                        {i + 1}
                      </td>
                      {/* رقم الحجز */}
                      <td className="px-1.5 py-1.5">
                        <Link
                          to="/rooming"
                          search={roomingSearch}
                          onClick={(e) => e.stopPropagation()}
                          dir="ltr"
                          className={cn(
                            "whitespace-nowrap font-bold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary",
                            l.first ? "text-primary" : "text-primary/60",
                          )}
                        >
                          {r.ref}
                        </Link>
                        {l.first && r.confirmation_no && (
                          <span
                            dir="ltr"
                            className="block truncate text-[11px] text-muted-foreground"
                          >
                            #{r.confirmation_no}
                          </span>
                        )}
                        {r.leg && (
                          <span className="block text-[11px] font-semibold text-primary">
                            {r.leg === "return" ? "رحلة العودة" : "رحلة الذهاب"}
                          </span>
                        )}
                      </td>
                      {/* اسم الضيف */}
                      <td
                        className="px-1.5 py-1.5 leading-tight"
                        title={[l.guest, l.phone, l.kids, l.note].filter(Boolean).join(" · ")}
                      >
                        <div className="line-clamp-2 break-words">
                          <bdi className="font-semibold">{l.guest || "— من غير اسم —"}</bdi>
                        </div>
                        {(l.phone || l.kids) && (
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {l.phone && <span dir="ltr">{l.phone}</span>}
                            {l.phone && l.kids && " · "}
                            {l.kids}
                          </span>
                        )}
                      </td>
                      {/* حجز تابع لـ */}
                      <td className="px-1.5 py-1.5 leading-tight" title={r.customer}>
                        <div className="line-clamp-2 break-words">
                          <bdi className="font-medium">
                            <CustomerLink reservation={r.reservation_id} name={r.customer} />
                          </bdi>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {customerKindLabel(r)}
                        </span>
                      </td>
                      {/* الخدمة */}
                      <td className="truncate px-1.5 py-1.5">
                        <span className="inline-flex items-center gap-1">
                          <span className="text-primary">
                            <TypeIcon t={hotelLike ? "hotel" : r.service_kind} />
                          </span>
                          {serviceKindLabel(r)}
                        </span>
                      </td>
                      {/* المورد: فاضي لو اتحجز مباشر */}
                      <td className="px-1.5 py-1.5 leading-tight" title={supplier}>
                        {supplier ? (
                          <div className="line-clamp-2 break-words">
                            <bdi>{supplier}</bdi>
                          </div>
                        ) : (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </td>
                      {/* اسم الخدمة */}
                      <td className="px-1.5 py-1.5 leading-tight" title={service}>
                        <div className="line-clamp-2 break-words">
                          {hotelLike && r.provider_id && !r.external ? (
                            <Link
                              to="/hotel"
                              search={{ id: r.provider_id }}
                              onClick={(e) => e.stopPropagation()}
                              className="font-medium underline-offset-2 hover:text-primary hover:underline"
                            >
                              {service}
                            </Link>
                          ) : (
                            <bdi className="font-medium">{tabService(r, service)}</bdi>
                          )}
                        </div>
                      </td>
                      {/* العدد */}
                      <td className="whitespace-nowrap px-1.5 py-1.5 tabular-nums">
                        {countText(l.count, l.unit)}
                      </td>
                      {/* النوع */}
                      <td
                        className="px-1.5 py-1.5 leading-tight"
                        title={[l.type, detailText(r), l.note].filter(Boolean).join(" · ")}
                      >
                        <div className="line-clamp-2 break-words">{l.type}</div>
                        {l.first && (
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {detailText(r)}
                          </span>
                        )}
                      </td>
                      {/* the tab's own column: pickup + driver, flight, meeting point, papers… */}
                      {w.info && (
                        <td className="px-1.5 py-1.5 text-xs leading-tight" title={infoText(r)}>
                          <div className="line-clamp-2 break-words">
                            {l.first ? infoText(r) || "—" : ""}
                          </div>
                        </td>
                      )}
                      {/* الدخول / الخروج */}
                      <td className="whitespace-nowrap px-1.5 py-1.5" title={dateAr(r.start)}>
                        <bdi>{dayMonth(r.start)}</bdi>
                      </td>
                      <td className="whitespace-nowrap px-1.5 py-1.5" title={dateAr(r.end)}>
                        <bdi>{r.end ? dayMonth(r.end) : "—"}</bdi>
                      </td>
                      {/* القيمة: مرة واحدة للحجز */}
                      <td className="px-1.5 py-1.5 text-xs leading-tight tabular-nums">
                        {!l.first ? (
                          <span className="text-muted-foreground/60">نفس الحجز</span>
                        ) : (
                          <>
                            {r.at_hotel <= 0 && leftAll(r) <= 0 && (
                              <span className="font-semibold text-[oklch(0.45_0.12_150)] dark:text-good">
                                خالص
                              </span>
                            )}
                            {leftAll(r) > 0 && (
                              <span className="block text-bad">
                                <span className="text-muted-foreground">عليه </span>
                                <b className="whitespace-nowrap" dir="ltr">
                                  {formatMoney(leftAll(r), r.currency)}
                                </b>
                                {extraLeft(r) > 0 && (
                                  <span className="block text-muted-foreground">
                                    منها {formatMoney(extraLeft(r), r.currency)} زيادة رصيد
                                    {r.extra_way === "hotel" ? ` ${rw.atProvider}` : ""}
                                  </span>
                                )}
                              </span>
                            )}
                            {r.at_hotel > 0 && (
                              <span
                                className={cn(
                                  "block",
                                  r.at_hotel_recorded
                                    ? "text-[oklch(0.45_0.12_150)] dark:text-good"
                                    : "text-[oklch(0.45_0.12_65)] dark:text-warn",
                                )}
                              >
                                <span className="text-muted-foreground">{rw.atProvider} </span>
                                <b className="whitespace-nowrap" dir="ltr">
                                  {formatMoney(r.at_hotel, r.currency)}
                                </b>
                              </span>
                            )}
                            {r.outstanding > 0 && r.on_arrival > 0 && (
                              <span className="block truncate text-muted-foreground">
                                عند الوصول في {r.arrival_account ?? "الخزنة"}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      {/* الإجراءات */}
                      {showActions && (
                        <td className="px-1 py-1.5">
                          <div
                            className="flex items-center justify-center gap-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {lineIn && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-good/15 px-2 py-0.5 text-xs font-semibold text-[oklch(0.42_0.11_150)] dark:text-good">
                                <CheckCircle2 className="size-3.5" />
                                {rw.done}
                              </span>
                            )}
                            {!lineIn && marks.in > 0 && (
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                {marks.in}/{marks.total}
                              </span>
                            )}
                            {l.first && exWaiting?.has(r.reservation_id) && (
                              <span className="rounded-full bg-warn/20 px-2 py-0.5 text-[11px] font-semibold">
                                مستني موافقة المدير على التسكين
                              </span>
                            )}
                            {l.first && r.no_show_at && (
                              <span
                                title={r.no_show_note || undefined}
                                className="rounded-full bg-bad px-2 py-0.5 text-[11px] font-semibold text-white"
                              >
                                {rw.noShow}
                              </span>
                            )}
                            {quickIn && (
                              <Button
                                type="button"
                                size="sm"
                                disabled={!!quick}
                                className="h-7 gap-1 rounded-full px-2 text-xs"
                                title={`سجّل ${countText(l.count, l.unit)} «${rw.done}» على طول`}
                                onClick={() => void markIn(r, l)}
                              >
                                {quick === rowKey ? (
                                  <LoaderCircle className="size-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="size-3.5" />
                                )}
                                {rw.act}
                              </Button>
                            )}
                            {isReturn && showRooming && (
                              <Link
                                to="/rooming"
                                search={roomingSearch}
                                className={cn(
                                  buttonVariants({ size: "sm" }),
                                  "h-7 rounded-full px-2.5 text-xs",
                                )}
                              >
                                <DoorOpen className="size-3.5" /> التنفيذ الفعلي
                              </Link>
                            )}
                            {hasMenu && (
                              <DropdownMenu dir={dir}>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="size-6 shrink-0 rounded-full p-0"
                                    aria-label={`إجراءات تانية للحجز ${r.ref}`}
                                  >
                                    <MoreHorizontal className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-48">
                                  {menu.rooming && (
                                    <DropdownMenuItem asChild>
                                      <Link to="/rooming" search={roomingSearch}>
                                        <DoorOpen className="size-4" /> {rw.detail}
                                      </Link>
                                    </DropdownMenuItem>
                                  )}
                                  {menu.edit && (
                                    <DropdownMenuItem onSelect={() => setEditing(r.reservation_id)}>
                                      <Pencil className="size-4" /> تعديل الحجز كله
                                    </DropdownMenuItem>
                                  )}
                                  {menu.undo && (
                                    <DropdownMenuItem
                                      onSelect={() => setAct({ kind: "undo", row: r })}
                                    >
                                      <Undo2 className="size-4" /> شيل «{rw.noShow}»
                                    </DropdownMenuItem>
                                  )}
                                  {menu.cancel && (menu.rooming || menu.edit || menu.undo) && (
                                    <DropdownMenuSeparator />
                                  )}
                                  {menu.cancel && (
                                    <DropdownMenuItem
                                      className="text-bad focus:text-bad"
                                      onSelect={() => setCancelling(r.reservation_id)}
                                    >
                                      <XCircle className="size-4" /> إلغاء الحجز
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 bg-muted/10 px-3 py-2 text-xs text-muted-foreground">
            {Object.entries(totals).map(([c, t]) => (
              <span key={c} className="tabular-nums">
                {c}: إجمالي <b className="text-foreground">{formatMoney(t.due, c)}</b> · مدفوع{" "}
                <b className="text-[oklch(0.45_0.12_150)] dark:text-good">
                  {formatMoney(t.paid, c)}
                </b>{" "}
                · متبقي <b className="text-bad">{formatMoney(t.outstanding, c)}</b>
              </span>
            ))}
            {breakdown.length > 0 && (
              <div className="w-full space-y-1 border-t border-border/40 pt-1.5 leading-relaxed">
                {breakdown.map((b) =>
                  b.tab === "hotel" ? (
                    // owner 2026-11-29: the number of rooms, then rooms × nights, then the room types
                    <div key={b.tab} className="space-y-0.5">
                      <p>
                        <b className="text-foreground">{b.label}:</b> {b.summary}
                      </p>
                      {b.byNights && b.byNights.length > 0 && (
                        <p className="ps-3">
                          <span className="text-foreground">الغرف بالليالي:</span>{" "}
                          {b.byNights.join("، ")}
                        </p>
                      )}
                      {b.parts.length > 0 && (
                        <p className="ps-3">
                          <span className="text-foreground">أنواع الغرف:</span> {b.parts.join("، ")}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p key={b.tab}>
                      <b className="text-foreground">{b.label}:</b> {b.summary}
                      {b.parts.length > 0 && <> — {b.parts.join("، ")}</>}
                    </p>
                  ),
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {editing && (
        <BookingPageDialog
          id={editing}
          onClose={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {cancelling && <CancelById reservationId={cancelling} onClose={() => setCancelling(null)} />}

      {/* the page that becomes the PDF (off-screen) */}
      <OffscreenStage width={794}>
        <div ref={setSheet}>
          {rows.length > 0 && (
            <ManifestSheet groups={groups} company={company} from={from} to={to} />
          )}
        </div>
      </OffscreenStage>
      {wantInternal && (
        <OffscreenStage width={1123}>
          <div ref={inSheetRef}>
            {rows.length > 0 && (
              <InternalManifestSheet groups={groups} company={company} from={from} to={to} />
            )}
          </div>
        </OffscreenStage>
      )}

      {act?.kind === "rooms" && <RoomArrivalsDialog row={act.row} onClose={() => setAct(null)} />}
      {act?.kind === "in" && <CheckInDialog row={act.row} onClose={() => setAct(null)} />}
      {act?.kind === "no" && (
        <ActionDialog
          title="لم يسكن (No-show)"
          description={`${act.row.ref} · ${act.row.provider ?? ""}. ده علامة بس: الحجز وفلوسه زي ما هم، والحسابات هتقرر رد أو غرامة.`}
          submitLabel="سجّل «لم يسكن»"
          destructive
          needReason
          reasonLabel="الفندق / الشركة بلّغ بإيه؟"
          onSubmit={async (note) => {
            await setNoShow(act.row.reservation_id, true, note);
            toast.success("اتسجل «لم يسكن»");
            refresh();
          }}
          onClose={() => setAct(null)}
        />
      )}
      {act?.kind === "undo" && (
        <ActionDialog
          title="شيل «لم يسكن»"
          description={`${act.row.ref} — لو الفندق رجع وقال إن الضيف وصل.`}
          submitLabel="شيل العلامة"
          needReason={false}
          reasonLabel="ملاحظة (اختياري)"
          onSubmit={async (note) => {
            await setNoShow(act.row.reservation_id, false, note);
            toast.success("اتشالت العلامة");
            refresh();
          }}
          onClose={() => setAct(null)}
        />
      )}
    </div>
  );
}
