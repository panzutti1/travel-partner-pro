// The table around a rooms sheet: toolbar (search · filter · sort), a header row and the rows in the picked order.
// Each screen draws its own row (they edit different things); this keeps the look and the controls the same.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ArrowDownUp, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
import { nightsBetween } from "@/lib/format";
import {
  FILTER_LABEL,
  GRID_DEFAULT,
  SORT_LABEL,
  gridCounts,
  viewRows,
  type GridFilter,
  type GridItem,
  type GridSort,
  type GridView,
} from "./grid";

/** Below this many rooms the toolbar is noise. */
export const BAR_FROM = 4;

export function useGridView<T extends GridItem>(items: readonly T[], initial?: Partial<GridView>) {
  const [v, setV] = useState<GridView>({ ...GRID_DEFAULT, ...initial });
  const rows = useMemo(() => viewRows(items, v), [items, v]);
  const counts = useMemo(() => gridCounts(items), [items]);
  return { v, setV, rows, counts, total: items.length };
}
export type GridState<T extends GridItem> = ReturnType<typeof useGridView<T>>;

export function RoomGridBar<T extends GridItem>({
  g,
  className,
  filters = ["all", "unnamed", "named", "kids"],
  sorts = ["no", "name", "type", "price"],
}: {
  g: GridState<T>;
  className?: string;
  filters?: readonly GridFilter[];
  sorts?: readonly GridSort[];
}) {
  const { v, setV } = g;
  return (
    <div
      className={cn("flex flex-wrap items-center gap-2", className)}
      role="search"
      aria-label="بحث وتصفية وترتيب الغرف"
    >
      <div className="relative min-w-[12rem] flex-1">
        <Search className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input
          aria-label="بحث في الغرف"
          placeholder="ابحث بالاسم أو التليفون أو النوع أو رقم الغرفة…"
          className="h-9 ps-8 pe-8"
          value={v.q}
          onChange={(e) => setV({ ...v, q: e.target.value })}
        />
        {v.q && (
          <button
            type="button"
            aria-label="امسح البحث"
            className="absolute end-2 top-2.5 text-muted-foreground hover:text-foreground"
            onClick={() => setV({ ...v, q: "" })}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <NativeSelect
        aria-label="تصفية الغرف"
        className="h-9 w-auto min-w-[9rem]"
        value={v.filter}
        onChange={(e) => setV({ ...v, filter: e.target.value as GridFilter })}
      >
        {filters.map((f) => (
          <option key={f} value={f}>
            {FILTER_LABEL[f]} ({g.counts[f]})
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="ترتيب الغرف"
        className="h-9 w-auto min-w-[8rem]"
        value={v.sort}
        onChange={(e) => setV({ ...v, sort: e.target.value as GridSort })}
      >
        {sorts.map((s) => (
          <option key={s} value={s}>
            ترتيب: {SORT_LABEL[s]}
          </option>
        ))}
      </NativeSelect>
      <button
        type="button"
        aria-label={v.desc ? "ترتيب تنازلي" : "ترتيب تصاعدي"}
        title={v.desc ? "تنازلي" : "تصاعدي"}
        className={cn(
          "inline-flex h-9 items-center gap-1 rounded-md border px-2.5 text-xs hover:bg-muted",
          v.desc && "bg-muted",
        )}
        onClick={() => setV({ ...v, desc: !v.desc })}
      >
        <ArrowDownUp className="size-3.5" /> {v.desc ? "تنازلي" : "تصاعدي"}
      </button>
      <span className="text-xs tabular-nums text-muted-foreground">
        {g.rows.length} من {g.total} غرفة
      </span>
    </div>
  );
}

/** The column heads of the rows below (same grid classes as the rows). */
export function RoomGridHead({
  cols,
  labels,
  className,
}: {
  /** the Tailwind grid-template classes the rows use */
  cols: string;
  labels: readonly ReactNode[];
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "hidden gap-x-2 rounded-lg bg-primary/10 px-2 py-1.5 text-xs font-medium text-muted-foreground md:grid",
        cols,
        className,
      )}
    >
      {labels.map((l, i) => (
        <span key={i} className="min-w-0 truncate">
          {l}
        </span>
      ))}
    </div>
  );
}

/** «سعر الليلة + الإجمالي» of one room. */
export function RoomPrice({
  perNight,
  total,
  currency,
  className,
}: {
  perNight: number | null;
  total: number | null;
  currency: string;
  className?: string;
}) {
  if (total === null && perNight === null)
    return <span className={cn("text-xs text-muted-foreground", className)}>—</span>;
  return (
    <span className={cn("block leading-tight tabular-nums", className)}>
      <b className="block text-[13px] font-semibold">{formatMoney(total, currency)}</b>
      <span className="text-[11px] text-muted-foreground">
        {formatMoney(perNight, currency)} / ليلة
      </span>
    </span>
  );
}

export function NoRooms() {
  return (
    <p className="rounded-lg border border-dashed p-3 text-center text-sm text-muted-foreground">
      مفيش غرف مطابقة للبحث أو التصفية.
    </p>
  );
}

// ------------------------------------------------------------------ one sheet for every period
// «إنشاء حجز» with several periods of the same hotel (owner 2026-11-22: «كل الفترات في شيت واحد مش منفصلين»): each
// period publishes its rooms here and draws its lines into ONE list; the toolbar sorts / filters across periods.
export type SheetItem = GridItem & {
  periodKey: number;
  period: number;
  room: number;
  checkIn: string;
  checkOut: string;
};

type SheetCtx = {
  publish: (key: number, items: SheetItem[]) => void;
  rowsHost: HTMLElement | null;
  setRowsHost: (el: HTMLElement | null) => void;
  /** where each room stands after search / filter / sort (missing = filtered out) */
  rank: Map<string, number>;
  grid: GridState<SheetItem & { no: number }>;
  /** every room of the sheet (not filtered) */
  all: readonly SheetItem[];
  /** more than one period in the sheet: rows say which one they belong to */
  multi: boolean;
  /** some room has a price: every row carries the price column */
  hasPrice: boolean;
};
const SheetContext = createContext<SheetCtx | null>(null);
export const useRoomSheet = () => useContext(SheetContext);

export function RoomSheetProvider({ children }: { children: ReactNode }) {
  const [reg, setReg] = useState<Record<number, SheetItem[]>>({});
  const [rowsHost, setRowsHost] = useState<HTMLElement | null>(null);
  const items = useMemo(
    () =>
      Object.values(reg)
        .flat()
        .sort((a, b) => a.period - b.period || a.room - b.room)
        .map((x, i) => ({ ...x, no: i + 1 })),
    [reg],
  );
  const grid = useGridView(items);
  const rank = useMemo(() => new Map(grid.rows.map((r, i) => [r.id, i])), [grid.rows]);
  const publish = useCallback((key: number, list: SheetItem[]) => {
    setReg((r) => {
      const prev = r[key];
      if (prev ? JSON.stringify(prev) === JSON.stringify(list) : list.length === 0) return r;
      const n = { ...r };
      if (list.length === 0) delete n[key];
      else n[key] = list;
      return n;
    });
  }, []);
  const multi = new Set(items.map((x) => x.period)).size > 1;
  const hasPrice = items.some((x) => x.total !== null && x.total > 0);
  const value = useMemo(
    () => ({ publish, rowsHost, setRowsHost, rank, grid, all: items, multi, hasPrice }),
    [publish, rowsHost, rank, grid, items, multi, hasPrice],
  );
  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
}

/** A period publishes its rooms to the sheet (and takes them back when it goes away). */
export function usePublishRooms(periodKey: number, items: readonly SheetItem[]) {
  const ctx = useRoomSheet();
  const publish = ctx?.publish;
  const sig = JSON.stringify(items);
  useEffect(() => {
    publish?.(periodKey, JSON.parse(sig) as SheetItem[]);
  }, [publish, periodKey, sig]);
  useEffect(() => () => publish?.(periodKey, []), [publish, periodKey]);
}

/** The one table: toolbar, heading row and the list every period draws its lines into. */
export function RoomSheetTable({ cols, labels }: { cols: string; labels: readonly ReactNode[] }) {
  const ctx = useRoomSheet();
  if (!ctx) return null;
  const { grid } = ctx;
  return (
    <div className="space-y-2" data-room-sheet>
      {grid.total >= BAR_FROM && (
        <RoomGridBar g={grid} sorts={["no", "date", "name", "type", "price"]} />
      )}
      <RoomGridHead cols={cols} labels={labels} />
      <ol ref={ctx.setRowsHost} className="flex flex-col gap-1.5" aria-label="شيت التسكين" />
      {grid.total > 0 && grid.rows.length === 0 && <NoRooms />}
    </div>
  );
}

/** One room's line: drawn into the sheet's list (in the sorted place, hidden when filtered out). */
export function SheetLi({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const ctx = useRoomSheet();
  if (!ctx) return <li className={className}>{children}</li>;
  if (!ctx.rowsHost) return null;
  const at = ctx.rank.get(id);
  return createPortal(
    <li
      className={cn(className, at === undefined && "hidden")}
      style={{ order: at ?? 0 }}
      data-room={id}
    >
      {children}
    </li>,
    ctx.rowsHost,
  );
}

/** Counts of the sheet: rooms, room-nights, and per room type how many rooms / nights (all periods together). */
export function SheetSummary() {
  const ctx = useRoomSheet();
  const all = ctx?.all ?? [];
  if (all.length === 0) return null;
  const nightsOf = (x: SheetItem) => Math.max(0, nightsBetween(x.checkIn, x.checkOut));
  const byType = new Map<string, { rooms: number; nights: number }>();
  for (const x of all) {
    const t = byType.get(x.type) ?? { rooms: 0, nights: 0 };
    t.rooms += 1;
    t.nights += nightsOf(x);
    byType.set(x.type, t);
  }
  const nightsAll = all.reduce((a, x) => a + nightsOf(x), 0);
  return (
    <div
      className="flex flex-wrap items-stretch gap-2 rounded-lg border bg-muted/30 p-2 text-sm"
      aria-label="ملخص الشيت"
      data-testid="sheet-summary"
    >
      <div className="flex gap-4 rounded-md bg-primary/10 px-3 py-1.5">
        <span>
          <span className="block text-[11px] text-muted-foreground">إجمالي الغرف</span>
          <b className="tabular-nums">{all.length}</b>
        </span>
        <span>
          <span className="block text-[11px] text-muted-foreground">إجمالي الليالي</span>
          <b className="tabular-nums">{nightsAll}</b>
        </span>
      </div>
      {[...byType].map(([name, t]) => (
        <div key={name} className="rounded-md border bg-card px-3 py-1.5">
          <span className="block text-[11px] text-muted-foreground">{name || "غرفة"}</span>
          <b className="tabular-nums">{t.rooms}</b> غرفة
          <span className="text-muted-foreground"> · {t.nights} ليلة</span>
        </div>
      ))}
    </div>
  );
}
