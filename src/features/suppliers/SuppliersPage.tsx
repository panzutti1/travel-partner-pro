// «الموردين»: every supplier in one place — contracted or outside, hotels, intermediaries, service
// companies, and those who are customers too. Shown as a sheet (owner 2026-11-18); a row opens the profile.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Banknote,
  BedDouble,
  Building2,
  CalendarX,
  Clock,
  Handshake,
  Hotel,
  LayoutGrid,
  Plane,
  Repeat,
  Search,
  ShieldCheck,
  Store,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Empty, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { EmptyArt } from "@/features/customers/ProfileArt";
import { coverUrl } from "@/features/hotel-bookings/api";
import { dateAr, formatMoney, todayIso } from "@/features/operations/model";
import { useLatePayables } from "@/features/finance-desk/useLatePayables";
import { SupplierTotals } from "./SupplierTotals";
import { supplierDirectoryQuery } from "./api";
import {
  DIR_FILTERS,
  KIND_LABEL,
  TAG_LABEL,
  filterCounts,
  filterSuppliers,
  initials,
  lateSuppliers,
  supTotals,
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

const FILTER_ICON: Record<DirFilter, LucideIcon> = {
  all: LayoutGrid,
  contracted: Handshake,
  outside: Store,
  hotels: Hotel,
  agency: Building2,
  service: Plane,
  owed: Banknote,
  late: Clock,
  balance: Wallet,
  insurance: ShieldCheck,
  both: Repeat,
  none: CalendarX,
};

const moneyText = (m: [string, number][]) =>
  m.length ? m.map(([c, v]) => formatMoney(v, c)).join(" + ") : "—";

/** The directory as a sheet (owner 2026-11-18): one row per supplier; a row opens the profile. */
function SupplierSheet({ rows }: { rows: SupplierRow[] }) {
  const navigate = useNavigate();
  const costs = rows.some((r) => r.owed !== null);
  const pools = rows.some((r) => r.ours != null);
  const open = (id: string) =>
    void navigate({ to: "/suppliers" as never, search: { id } as never });
  return (
    <div className="vx-card overflow-x-auto rounded-2xl border border-primary/15 bg-card shadow-sm">
      <table className="w-full min-w-[56rem] text-sm">
        <thead className="sticky top-0 border-b border-primary/20 bg-primary/8 text-xs text-muted-foreground backdrop-blur">
          <tr>
            <th className="px-3 py-2.5 text-start font-semibold">المورد</th>
            <th className="px-3 py-2.5 text-start font-semibold">بيقدّم</th>
            <th className="px-3 py-2.5 text-start font-semibold">التعامل</th>
            <th className="px-3 py-2.5 text-start font-semibold">التواصل</th>
            <th className="px-3 py-2.5 text-center font-semibold">حجوزات</th>
            <th className="px-3 py-2.5 text-center font-semibold">شغالة</th>
            <th className="px-3 py-2.5 text-start font-semibold">آخر حجز</th>
            {costs && <th className="px-3 py-2.5 text-start font-semibold">علينا</th>}
            {pools && (
              <th className="px-3 py-2.5 text-start font-semibold">رصيدنا / تأميننا عنده</th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const tags = supplierTags(r);
            const owed = Object.entries(r.owed ?? {})
              .map(([c, v]) => [c, Number(v)] as [string, number])
              .filter(([, v]) => v > 0);
            const bal = Object.entries(r.ours ?? {})
              .map(([c, v]) => [c, Number(v.balance)] as [string, number])
              .filter(([, v]) => v > 0);
            const ins = Object.entries(r.ours ?? {})
              .map(([c, v]) => [c, Number(v.insurance)] as [string, number])
              .filter(([, v]) => v > 0);
            return (
              <tr
                key={r.id}
                role="link"
                tabIndex={0}
                aria-label={`افتح ${r.name}`}
                onClick={() => open(r.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open(r.id);
                  }
                }}
                className="cursor-pointer border-t border-border/60 transition-colors even:bg-muted/10 hover:bg-primary/10 hover:shadow-[inset_3px_0_0_var(--primary)] focus-visible:bg-primary/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2.5">
                    <SupplierAvatar
                      name={r.name}
                      cover={r.hotels.find((h) => h.cover_path)?.cover_path}
                      className="size-9 shrink-0 text-xs"
                    />
                    <div className="min-w-0">
                      <p className="max-w-64 truncate text-[15px] font-bold leading-tight">
                        {r.name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <span dir="ltr">{r.code}</span>
                        {r.status !== "active" ? " · موقوف" : ""}
                        {r.is_demo ? " · تجريبي" : ""}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2">
                  <div className="flex max-w-72 flex-wrap gap-1">
                    {tags.map((t) => (
                      <span
                        key={t}
                        className={cn(
                          "rounded-full border border-current/25 px-2 py-0.5 text-[11px] font-medium",
                          TAG_TONE[t],
                        )}
                      >
                        {TAG_LABEL[t]}
                      </span>
                    ))}
                    {r.services
                      .filter((k) => k !== "hotel")
                      .map((k) => (
                        <span key={k} className="rounded-full border px-2 py-0.5 text-[11px]">
                          {KIND_LABEL[k] ?? k}
                        </span>
                      ))}
                  </div>
                  {r.hotels.length > 1 && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <BedDouble className="size-3" /> {r.hotels.length} فنادق
                    </p>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      r.contracted
                        ? "bg-primary-solid text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {r.contracted ? "متعاقد" : "خارجي"}
                  </span>
                </td>
                <td className="px-3 py-2 text-xs">
                  {r.contact?.phone ? (
                    <>
                      {r.contact.name && <p className="truncate">{r.contact.name}</p>}
                      <p className="text-muted-foreground">
                        <span dir="ltr" className="tabular-nums">
                          {r.contact.phone}
                        </span>
                      </p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-center font-semibold tabular-nums">{r.bookings}</td>
                <td className="px-3 py-2 text-center tabular-nums">{r.live}</td>
                <td className="px-3 py-2 text-xs whitespace-nowrap">
                  {r.last_date ? dateAr(r.last_date) : "—"}
                </td>
                {costs && (
                  <td
                    className={cn(
                      "px-3 py-2 whitespace-nowrap tabular-nums",
                      owed.length ? "font-semibold text-bad" : "text-muted-foreground",
                    )}
                  >
                    {r.owed === null ? "" : moneyText(owed)}
                  </td>
                )}
                {pools && (
                  <td className="px-3 py-2 text-xs whitespace-nowrap tabular-nums">
                    {bal.length || ins.length ? (
                      <>
                        {bal.length > 0 && <p className="text-good">رصيد {moneyText(bal)}</p>}
                        {ins.length > 0 && (
                          <p className="text-muted-foreground">تأمين {moneyText(ins)}</p>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
  // «دفعات متأخرة» reads the payables, which only finance / the GM may see; the chip hides for everyone else
  const canLate =
    allows("finance.view") ||
    allows("transfer_requests.execute") ||
    allows("transfer_requests.approve");
  const payables = useLatePayables(canLate);
  const late = useMemo(() => lateSuppliers(payables.data ?? [], todayIso()), [payables.data]);
  const shown = useMemo(
    () => filterSuppliers(rows, { q, filter, sort, demo, late }),
    [rows, q, filter, sort, demo, late],
  );
  const counts = useMemo(() => filterCounts(rows, demo, late), [rows, demo, late]);
  const totals = useMemo(
    () => supTotals(shown, canLate ? (payables.data ?? []) : [], todayIso()),
    [shown, canLate, payables.data],
  );
  const money = rows.some((r) => r.owed !== null);
  const pools = rows.some((r) => r.ours != null);
  const chips = DIR_FILTERS.filter(
    ([k]) =>
      (k !== "late" || (canLate && !payables.error)) &&
      (k !== "owed" || money) &&
      ((k !== "balance" && k !== "insurance") || pools),
  );
  const anyDemo = rows.some((r) => r.is_demo);

  if (list.isLoading) return <Loading label="بنحمّل الموردين" />;
  if (list.error) return <ErrorBox error={list.error} />;

  return (
    <div className="space-y-2.5">
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 px-5 py-3">
        <img
          src="/customer-profile/customers-banner-alt.webp"
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          onError={(e) => (e.currentTarget.style.display = "none")}
          className="pointer-events-none absolute inset-0 size-full select-none object-cover object-[0%_30%]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-l from-background from-0% via-background/80 via-38% to-transparent to-62%"
        />
        <div className="relative lg:w-[48%]">
          <PageHeader
            title="الموردين"
            description="كل اللي بنتعامل معاهم: فنادق متعاقدة وخارجية، وسطاء، شركات نقل وطيران وتأشيرات وعمرة ورحلات، واللي مورد وعميل في نفس الوقت. دوس على أي مورد تفتح صفحته كاملة."
          />
        </div>
      </div>
      {list.data ? <SupplierTotals t={totals} late={canLate && !payables.error} /> : null}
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
        {chips.map(([k, v]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={filter === k}
            onClick={() => setFilter(k)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary",
              filter === k
                ? "border-primary bg-primary font-semibold text-primary-foreground"
                : "bg-muted/20 hover:border-primary/40 hover:bg-primary/8",
            )}
          >
            {(() => {
              const Icon = FILTER_ICON[k];
              return <Icon className="size-3.5" aria-hidden />;
            })()}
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
        <div>
          <EmptyArt name="bookings-hotel-room" />
          <Empty title="مفيش موردين بالبحث ده">جرّب كلمة تانية أو اختار «الكل».</Empty>
        </div>
      ) : (
        <SupplierSheet rows={shown} />
      )}
    </div>
  );
}
