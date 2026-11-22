// The table around a rooms sheet: toolbar (search · filter · sort), a header row and the rows in the picked order.
// Each screen draws its own row (they edit different things); this keeps the look and the controls the same.
import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownUp, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/app/ui";
import { formatMoney } from "@/features/operations/model";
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
