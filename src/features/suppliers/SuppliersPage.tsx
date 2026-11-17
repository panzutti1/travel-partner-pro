// «الموردين»: every supplier in one place — contracted or outside, hotels, intermediaries, service
// companies, and those who are customers too. A card opens the supplier's full profile.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BedDouble, CalendarClock, Phone, Search, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Empty, ErrorBox, Loading, NativeSelect } from "@/components/app/ui";
import { coverUrl } from "@/features/hotel-bookings/api";
import { dateAr, formatMoney } from "@/features/operations/model";
import { supplierDirectoryQuery } from "./api";
import {
  DIR_FILTERS,
  KIND_LABEL,
  TAG_LABEL,
  filterCounts,
  filterSuppliers,
  initials,
  supplierTags,
  type DirFilter,
  type DirSort,
  type SupplierRow,
  type SupplierTag,
} from "./model";

export const TAG_TONE: Record<SupplierTag, string> = {
  hotel_contracted: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  hotel_outside: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
  agency: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
  service: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  both: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
};

export function SupplierAvatar({
  name,
  cover,
  className,
}: {
  name: string;
  cover: string | null | undefined;
  className?: string;
}) {
  const url = coverUrl(cover);
  return url ? (
    <img src={url} alt="" className={cn("rounded-xl object-cover", className)} />
  ) : (
    <span
      className={cn(
        "grid place-items-center rounded-xl bg-primary/10 font-display font-semibold text-primary",
        className,
      )}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

function SupplierCard({ r }: { r: SupplierRow }) {
  const tags = supplierTags(r);
  const owed = Object.entries(r.owed ?? {}).filter(([, v]) => Number(v) > 0);
  const ours = Object.entries(r.ours ?? {}).filter(
    ([, v]) => Number(v.balance) > 0 || Number(v.insurance) > 0,
  );
  return (
    <Link
      to="/suppliers"
      search={{ id: r.id }}
      className="vx-card group flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/50"
    >
      <div className="flex items-start gap-3">
        <SupplierAvatar
          name={r.name}
          cover={r.hotels.find((h) => h.cover_path)?.cover_path}
          className="size-12 shrink-0 text-base"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold group-hover:text-primary">{r.name}</p>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{r.code}</span>
            {r.category ? ` · ${r.category}` : ""}
            {r.status !== "active" ? " · موقوف" : ""}
            {r.is_demo ? " · تجريبي" : ""}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
            r.contracted ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {r.contracted ? "متعاقد" : "خارجي"}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {tags.map((t) => (
          <span key={t} className={cn("rounded-md px-1.5 py-0.5 text-[11px]", TAG_TONE[t])}>
            {TAG_LABEL[t]}
          </span>
        ))}
        {r.services
          .filter((k) => k !== "hotel")
          .map((k) => (
            <span key={k} className="rounded-md border px-1.5 py-0.5 text-[11px]">
              {KIND_LABEL[k] ?? k}
            </span>
          ))}
      </div>
      {r.hotels.length > 0 && (
        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
          <BedDouble className="size-3.5 shrink-0" />
          {r.hotels
            .slice(0, 3)
            .map((h) => h.name)
            .join("، ")}
          {r.hotels.length > 3 ? ` +${r.hotels.length - 3}` : ""}
        </p>
      )}
      <div className="mt-auto grid grid-cols-3 gap-2 border-t pt-3 text-center text-xs">
        <div>
          <p className="text-muted-foreground">حجوزات</p>
          <p className="text-sm font-semibold tabular-nums">{r.bookings}</p>
        </div>
        <div>
          <p className="text-muted-foreground">شغالة</p>
          <p className="text-sm font-semibold tabular-nums">{r.live}</p>
        </div>
        <div>
          <p className="text-muted-foreground">{r.owed ? "علينا" : "آخر حجز"}</p>
          <p className="truncate text-sm font-semibold tabular-nums">
            {r.owed
              ? owed.length
                ? owed.map(([c, v]) => formatMoney(Number(v), c)).join(" + ")
                : "—"
              : r.last_date
                ? dateAr(r.last_date)
                : "—"}
          </p>
        </div>
      </div>
      {ours.length > 0 && (
        <p className="rounded-lg bg-emerald-500/10 px-2 py-1 text-xs text-emerald-800 dark:text-emerald-200">
          رصيدنا عنده:{" "}
          {ours
            .map(
              ([c, v]) =>
                `${formatMoney(Number(v.balance), c)}${Number(v.insurance) > 0 ? ` + تأمين ${formatMoney(Number(v.insurance), c)}` : ""}`,
            )
            .join(" · ")}
        </p>
      )}
      {r.contact?.phone ? (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Phone className="size-3.5" />
          {r.contact.name ? `${r.contact.name} · ` : ""}
          <span dir="ltr" className="tabular-nums">
            {r.contact.phone}
          </span>
        </p>
      ) : r.last_date && r.owed ? (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <CalendarClock className="size-3.5" /> آخر حجز {dateAr(r.last_date)}
        </p>
      ) : null}
    </Link>
  );
}

export function SuppliersPage() {
  const { allows } = useAuth();
  const list = useQuery(supplierDirectoryQuery);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<DirFilter>("all");
  const [sort, setSort] = useState<DirSort>("bookings");
  const [demo, setDemo] = useState(true);
  const rows = useMemo(() => list.data ?? [], [list.data]);
  const shown = useMemo(
    () => filterSuppliers(rows, { q, filter, sort, demo }),
    [rows, q, filter, sort, demo],
  );
  const counts = useMemo(() => filterCounts(rows, demo), [rows, demo]);
  const money = rows.some((r) => r.owed !== null);
  const anyDemo = rows.some((r) => r.is_demo);

  if (list.isLoading) return <Loading label="بنحمّل الموردين" />;
  if (list.error) return <ErrorBox error={list.error} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="دوّر على مورد"
            placeholder="دوّر بالاسم، الكود، الفندق، المدينة، التليفون…"
            className="h-10 ps-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <NativeSelect
          aria-label="الترتيب"
          className="h-10 w-44"
          value={sort}
          onChange={(e) => setSort(e.target.value as DirSort)}
        >
          <option value="bookings">الأكتر حجوزات</option>
          <option value="recent">آخر حجز</option>
          <option value="name">الاسم</option>
          {money && <option value="owed">اللي علينا له أكتر</option>}
        </NativeSelect>
        {(allows("hotels.manage") || allows("suppliers.create")) && (
          <Button asChild variant="outline" className="h-10">
            <Link to="/add-supplier">
              <UserPlus className="size-4" /> إضافة مورد
            </Link>
          </Button>
        )}
      </div>

      <div
        className="flex flex-wrap items-center gap-1.5"
        role="radiogroup"
        aria-label="نوع المورد"
      >
        {DIR_FILTERS.map(([k, v]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={filter === k}
            onClick={() => setFilter(k)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors",
              filter === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            {v} <span className="tabular-nums opacity-70">{counts[k]}</span>
          </button>
        ))}
        {anyDemo && (
          <label className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="size-3.5"
              checked={demo}
              onChange={(e) => setDemo(e.target.checked)}
            />
            اعرض البيانات التجريبية
          </label>
        )}
      </div>

      {shown.length === 0 ? (
        <Empty title="مفيش موردين بالبحث ده">جرّب كلمة تانية أو اختار «الكل».</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => (
            <SupplierCard key={r.id} r={r} />
          ))}
        </div>
      )}
    </div>
  );
}
