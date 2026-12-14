// «كل العملاء والموردين» (owner 2026-12-02): every customer and supplier in one sheet, same look as «كل العملاء».
// A party that is both is ONE row (owner's choice) with what he owes us, what we owe him and the net. Data = the two
// existing directories (each with its own rights — a reader who can see only one side gets that side; money only for
// readers who may see it). A row opens the customer page, the supplier page, or «الكل» for a party that is both
// (finance / GM; others get the customer page).
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlarmClock,
  Banknote,
  Clock,
  Contact,
  Landmark,
  LayoutGrid,
  Search,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Input } from "@/components/ui/input";
import { Empty, ErrorBox, Loading, NativeSelect, PageHeader } from "@/components/app/ui";
import { dateAr, formatMoney } from "@/features/operations/model";
import { SupplierAvatar } from "@/features/suppliers/SuppliersPage";
import { customerDirectoryQuery } from "@/features/customers/api";
import { supplierDirectoryQuery } from "@/features/suppliers/api";
import { useLatePayables } from "@/features/finance-desk/useLatePayables";
import { todayCairo } from "@/features/finance/model";
import { useCanSeeNet } from "@/features/party-net/PartyNetBar";
import { PartnerTotals } from "./PartnerTotals";
import {
  PARTNER_FILTERS,
  PARTNER_SORTS,
  filterPartners,
  lateSupplierIds,
  mergePartners,
  partnerCounts,
  partnerTotals,
  type Money,
  type PartnerFilter,
  type PartnerRow,
  type PartnerSort,
} from "./model";

const FILTER_ICON: Record<PartnerFilter, LucideIcon> = {
  all: LayoutGrid,
  customers: Users,
  suppliers: Truck,
  both: Contact,
  owesUs: Banknote,
  weOwe: Landmark,
  custBalance: Wallet,
  ourBalance: ShieldCheck,
  late: Clock,
};

const SIDE: Record<PartnerRow["side"], [string, string]> = {
  customer: ["عميل", "bg-violet-500/12 text-violet-700 dark:text-violet-300"],
  supplier: ["مورد", "bg-rose-500/12 text-rose-700 dark:text-rose-300"],
  both: ["عميل ومورد", "bg-amber-500/14 text-amber-800 dark:text-amber-200"],
};

const moneyText = (m: Money | null | undefined, signed = false) => {
  const e = Object.entries(m ?? {}).filter(([, v]) => (signed ? Math.abs(v) > 0.005 : v > 0.005));
  return e.length ? e.map(([c, v]) => formatMoney(v, c)).join(" + ") : "—";
};

function PartnerSheet({ rows, late }: { rows: PartnerRow[]; late: ReadonlySet<string> }) {
  const navigate = useNavigate();
  // «الكل» is for finance / the GM; anyone else opens a both-sides party on its customer page
  const all = useCanSeeNet();
  const open = (r: PartnerRow) =>
    void navigate(
      (r.side === "both" && all
        ? { to: "/party", search: { id: r.id } }
        : r.side !== "supplier"
          ? { to: "/customer", search: { id: r.id } }
          : { to: "/suppliers", search: { id: r.id } }) as never,
    );
  return (
    <div className="vx-card overflow-x-auto rounded-2xl border border-primary/15 bg-card shadow-sm">
      <table className="w-full min-w-[60rem] text-sm">
        <thead className="sticky top-0 border-b border-primary/20 bg-primary/8 text-xs text-muted-foreground backdrop-blur">
          <tr>
            <th className="px-3 py-2.5 text-start font-semibold">الاسم</th>
            <th className="px-3 py-2.5 text-start font-semibold">النوع</th>
            <th className="px-3 py-2.5 text-start font-semibold">التواصل</th>
            <th className="px-3 py-2.5 text-center font-semibold">حجوزات</th>
            <th className="px-3 py-2.5 text-center font-semibold">شغالة</th>
            <th className="px-3 py-2.5 text-start font-semibold">آخر تعامل</th>
            <th className="px-3 py-2.5 text-start font-semibold">عليه لينا</th>
            <th className="px-3 py-2.5 text-start font-semibold">لينا عليه</th>
            <th className="px-3 py-2.5 text-start font-semibold">الصافي</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              role="link"
              tabIndex={0}
              aria-label={`افتح ${r.name}`}
              onClick={() => open(r)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  open(r);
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
                    "rounded-full border border-current/25 px-2 py-0.5 font-medium whitespace-nowrap",
                    SIDE[r.side][1],
                  )}
                >
                  {SIDE[r.side][0]}
                </span>
              </td>
              <td className="px-3 py-2 text-xs">
                {r.phone ? (
                  <>
                    {r.contact && <p className="truncate">{r.contact}</p>}
                    <p className="text-muted-foreground">
                      <span dir="ltr" className="tabular-nums">
                        {r.phone}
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
                {r.last ? dateAr(r.last) : "—"}
              </td>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                <span
                  className={
                    Object.keys(r.owesUs ?? {}).length
                      ? "font-semibold text-bad"
                      : "text-muted-foreground"
                  }
                >
                  {moneyText(r.owesUs)}
                </span>
                {(r.cust?.late ?? 0) > 0 && (
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-bad">
                    <AlarmClock className="size-3" /> دفعات متأخرة
                  </p>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                <span
                  className={
                    Object.keys(r.weOwe ?? {}).length ? "font-semibold" : "text-muted-foreground"
                  }
                >
                  {moneyText(r.weOwe)}
                </span>
                {late.has(r.id) && (
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-bad">
                    <AlarmClock className="size-3" /> عدّى ميعاد الدفع
                  </p>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                {r.net ? (
                  <span
                    className={cn(
                      Object.values(r.net).some((v) => v < 0) ? "text-bad" : "text-good",
                      "font-semibold",
                    )}
                  >
                    {moneyText(r.net, true)}
                  </span>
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

export function PartnersPage() {
  const { allows } = useAuth();
  const canCust =
    allows("customers.view") ||
    allows("hotel_bookings.manage") ||
    allows("receipts.create") ||
    allows("finance.view");
  const canSup =
    allows("suppliers.view") ||
    allows("hotel_bookings.manage") ||
    allows("finance.view") ||
    allows("hotels.manage");
  const custQ = useQuery({ ...customerDirectoryQuery, enabled: canCust, retry: false });
  const supQ = useQuery({ ...supplierDirectoryQuery, enabled: canSup, retry: false });
  const canLate =
    allows("finance.view") ||
    allows("transfer_requests.execute") ||
    allows("transfer_requests.approve");
  const payables = useLatePayables(canLate);
  const today = todayCairo();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<PartnerFilter>("all");
  const [sort, setSort] = useState<PartnerSort>("recent");
  const [demo, setDemo] = useState(false);
  const rows = useMemo(
    () => mergePartners(custQ.data ?? null, supQ.data ?? null),
    [custQ.data, supQ.data],
  );
  const lateSup = useMemo(
    () => lateSupplierIds(payables.data ?? [], today),
    [payables.data, today],
  );
  const shown = useMemo(
    () => filterPartners(rows, { q, filter, sort, demo, lateSup }),
    [rows, q, filter, sort, demo, lateSup],
  );
  const counts = useMemo(() => partnerCounts(rows, demo, lateSup), [rows, demo, lateSup]);
  const totals = useMemo(
    () => partnerTotals(shown, canLate ? (payables.data ?? []) : [], today),
    [shown, canLate, payables.data, today],
  );
  const anyDemo = rows.some((r) => r.is_demo);
  const loading = (canCust && custQ.isLoading) || (canSup && supQ.isLoading);
  const error = !custQ.data && !supQ.data ? (custQ.error ?? supQ.error) : null;
  const ready = Boolean(custQ.data || supQ.data);

  return (
    <div className="space-y-2.5">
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
            title="كل العملاء والموردين"
            description="العملاء والموردين اللي ليهم أو علينا فلوس أو رصيد أو تأمين (اللي أرقامه صفر مش بيظهر): حجزوا إيه، عليهم كام، لينا عليهم كام، والصافي. اللي عميل ومورد في نفس الوقت في صف واحد. دوس على أي صف تفتح صفحته."
          />
        </div>
      </div>
      {ready ? <PartnerTotals t={totals} late={canLate && !payables.error} /> : null}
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
          onChange={(e) => setSort(e.target.value as PartnerSort)}
        >
          {PARTNER_SORTS.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {PARTNER_FILTERS.map(([k, v]) => (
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
      {error ? (
        <ErrorBox error={error} />
      ) : loading && !ready ? (
        <Loading label="بنجمع العملاء والموردين" />
      ) : shown.length === 0 ? (
        <Empty title="مفيش حد بالبحث ده">
          مفيش حد بفلوس أو رصيد أو تأمين بالبحث ده. جرّب كلمة تانية أو اختار «الكل».
        </Empty>
      ) : (
        <PartnerSheet rows={shown} late={lateSup} />
      )}
    </div>
  );
}
