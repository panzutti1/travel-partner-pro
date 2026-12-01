// «العملاء» (owner 2026-11-18): every customer in one sheet — companies and individuals, what they booked,
// what they owe, their balance with us, late instalments. A row opens the customer's own page.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlarmClock,
  Banknote,
  Building2,
  CalendarX,
  Clock,
  CreditCard,
  Landmark,
  LayoutGrid,
  Search,
  Truck,
  User,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Empty, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import { SupplierAvatar } from "@/features/suppliers/SuppliersPage";
import { customerDirectoryQuery } from "./api";
import { CustomerCreateDialog } from "./CustomerCreateDialog";
import { CustomerTotals } from "./CustomerTotals";
import { ClassifyButton, ClassifyCompaniesDialog } from "./ClassifyCompanies";
import {
  CUST_FILTERS,
  CUST_SORTS,
  custCounts,
  custTotals,
  filterCustomers,
  type CustFilter,
  type CustSort,
  type CustomerRow,
  type Money,
  CUST_KIND_LABEL,
  custKind,
} from "./model";

const FILTER_ICON: Record<CustFilter, LucideIcon> = {
  all: LayoutGrid,
  company: Building2,
  authority: Landmark,
  individual: User,
  credit: CreditCard,
  owes: Banknote,
  late: Clock,
  balance: Wallet,
  supplier: Truck,
  none: CalendarX,
};

const moneyText = (m: Money | null | undefined) => {
  const e = Object.entries(m ?? {}).filter(([, v]) => Number(v) > 0);
  return e.length ? e.map(([c, v]) => formatMoney(Number(v), c)).join(" + ") : "—";
};

function CustomerSheet({ rows }: { rows: CustomerRow[] }) {
  const navigate = useNavigate();
  const open = (id: string) => void navigate({ to: "/customer" as never, search: { id } as never });
  return (
    <div className="vx-card overflow-x-auto rounded-2xl border border-primary/15 bg-card shadow-sm">
      <table className="w-full min-w-[60rem] text-sm">
        <thead className="sticky top-0 border-b border-primary/20 bg-primary/8 text-xs text-muted-foreground backdrop-blur">
          <tr>
            <th className="px-3 py-2.5 text-start font-semibold">العميل</th>
            <th className="px-3 py-2.5 text-start font-semibold">النوع</th>
            <th className="px-3 py-2.5 text-start font-semibold">التعامل</th>
            <th className="px-3 py-2.5 text-start font-semibold">التواصل</th>
            <th className="px-3 py-2.5 text-center font-semibold">حجوزات</th>
            <th className="px-3 py-2.5 text-center font-semibold">شغالة</th>
            <th className="px-3 py-2.5 text-start font-semibold">آخر حجز</th>
            <th className="px-3 py-2.5 text-start font-semibold">اتباعله بـ</th>
            <th className="px-3 py-2.5 text-start font-semibold">عليه لينا</th>
            <th className="px-3 py-2.5 text-start font-semibold">رصيده عندنا</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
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
                  <SupplierAvatar name={r.name} cover={null} className="size-9 shrink-0 text-xs" />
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
              <td className="px-3 py-2 text-xs">
                <span
                  className={cn(
                    "rounded-full border border-current/25 px-2 py-0.5 font-medium",
                    custKind(r) === "individual"
                      ? "bg-sky-500/12 text-sky-700 dark:text-sky-300"
                      : custKind(r) === "authority"
                        ? "bg-amber-500/14 text-amber-800 dark:text-amber-200"
                        : "bg-violet-500/12 text-violet-700 dark:text-violet-300",
                  )}
                >
                  {CUST_KIND_LABEL[custKind(r)]}
                </span>
                {r.is_supplier && (
                  <span className="ms-1.5 rounded-full border border-current/25 bg-rose-500/12 px-2 py-0.5 font-medium text-rose-700 dark:text-rose-300">
                    مورد كمان
                  </span>
                )}
              </td>
              <td className="px-3 py-2 text-xs whitespace-nowrap">
                {r.payment_mode === "credit" ? (
                  <span className="rounded-full bg-primary px-2 py-0.5 font-medium text-primary-foreground">
                    كريديت {formatMoney(Number(r.credit_limit), r.currency)}
                  </span>
                ) : (
                  <span className="rounded-full bg-muted px-2 py-0.5">كاش</span>
                )}
              </td>
              <td className="px-3 py-2 text-xs">
                {r.contact?.phone ? (
                  <>
                    {r.contact.name && r.contact.name !== r.name && (
                      <p className="truncate">{r.contact.name}</p>
                    )}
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
              <td className="px-3 py-2.5 text-center font-semibold tabular-nums">{r.bookings}</td>
              <td className="px-3 py-2 text-center tabular-nums">{r.live}</td>
              <td className="px-3 py-2 text-xs whitespace-nowrap">
                {r.last_booked ? dateAr(r.last_booked.slice(0, 10)) : "—"}
              </td>
              <td className="px-3 py-2 text-xs whitespace-nowrap tabular-nums">
                {moneyText(r.sold)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                <span
                  className={cn(
                    Object.keys(r.owes ?? {}).length
                      ? "font-semibold text-bad"
                      : "text-muted-foreground",
                  )}
                >
                  {moneyText(r.owes)}
                </span>
                {r.late > 0 && (
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-bad">
                    <AlarmClock className="size-3" />{" "}
                    {r.late === 1 ? "دفعة متأخرة" : `${r.late} حجوزات فيها دفعات متأخرة`}
                  </p>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                {Number(r.balance) > 0 ? (
                  <span className="text-good">{formatMoney(Number(r.balance), r.currency)}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `startCreating`: opened from «إضافة عميل» in the side menu, the «عميل جديد» form starts open. */
export function CustomersPage({ startCreating = false }: { startCreating?: boolean } = {}) {
  const { allows } = useAuth();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(startCreating);
  const [classifying, setClassifying] = useState(false);
  const list = useQuery(customerDirectoryQuery);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<CustFilter>("all");
  const [sort, setSort] = useState<CustSort>("recent");
  const [demo, setDemo] = useState(false);
  const rows = list.data ?? [];
  const anyDemo = rows.some((r) => r.is_demo);
  const shown = useMemo(
    () => filterCustomers(rows, { q, filter, sort, demo }),
    [rows, q, filter, sort, demo],
  );
  const counts = useMemo(() => custCounts(rows, demo), [rows, demo]);
  // the cards follow the chip and the search (owner 2026-12-01: «ليه مش شغالة مع الفلتر والبحث»)
  const totals = useMemo(() => custTotals(shown, true), [shown]);
  return (
    <div className="space-y-2.5">
      {classifying && <ClassifyCompaniesDialog onClose={() => setClassifying(false)} />}
      {creating && (
        <CustomerCreateDialog
          onClose={() => setCreating(false)}
          onSaved={(c) => {
            setCreating(false);
            void navigate({ to: "/customer" as never, search: { id: c.id } as never });
          }}
        />
      )}
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 px-5 py-3">
        <img
          src="/customer-profile/customers-banner.webp"
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          onError={(e) => (e.currentTarget.style.display = "none")}
          className="pointer-events-none absolute inset-0 size-full select-none object-cover object-[0%_14%]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-l from-background from-0% via-background/80 via-38% to-transparent to-62%"
        />
        <div className="relative lg:w-[48%]">
          <PageHeader
            title="العملاء"
            description="كل عملائنا — شركات وهيئات وأفراد: حجزوا إيه، عليهم كام، رصيدهم عندنا، والدفعات المتأخرة. دوس على أي عميل تفتح صفحته بكل تفاصيله وحركاته معانا."
          />
        </div>
      </div>
      {list.data ? <CustomerTotals t={totals} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">بحث</span>
          <Search className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="دوّر بالاسم، الكود، التليفون…"
            className="h-10 pe-9"
          />
        </label>
        <NativeSelect
          aria-label="الترتيب"
          className="h-10 w-44"
          value={sort}
          onChange={(e) => setSort(e.target.value as CustSort)}
        >
          {CUST_SORTS.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        {(allows("customers.create") || allows("hotel_bookings.manage")) && (
          <Button className="h-10" onClick={() => setCreating(true)}>
            <UserPlus className="size-4" /> عميل جديد
          </Button>
        )}
        {allows("customers.classify") && <ClassifyButton onOpen={() => setClassifying(true)} />}
        {allows("hotel_bookings.manage") && (
          <Button asChild variant="outline" className="h-10">
            <Link to={"/new-booking" as never}>
              <UserPlus className="size-4" /> حجز لعميل جديد
            </Link>
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {CUST_FILTERS.map(([k, v]) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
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
      {list.error ? (
        <ErrorBox error={list.error} />
      ) : list.isLoading ? (
        <Loading label="بنجمع العملاء" />
      ) : shown.length === 0 ? (
        <Empty title="مفيش عملاء بالبحث ده">جرّب كلمة تانية أو اختار «الكل».</Empty>
      ) : (
        <CustomerSheet rows={shown} />
      )}
    </div>
  );
}
